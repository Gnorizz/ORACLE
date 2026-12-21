import crypto from 'node:crypto';
import type {
  AutomationActionBinding,
  AutomationOracleEventKind,
  AutomationRunRecord,
  AutomationTriggerConfig,
  AutomationWorkflowInput,
  AutomationWorkflowRecord,
  AutomationWorkflowUpdateInput,
  CommandStepExecutionResult,
  TelemetrySample,
} from '../../../src/types/oracle';
import { validateActionBinding, type CommandExecutionRuntime } from './commandRegistry.js';

export interface AutomationStore {
  listWorkflows: () => AutomationWorkflowRecord[];
  getWorkflow: (id: string) => AutomationWorkflowRecord | null;
  upsertWorkflow: (workflow: AutomationWorkflowRecord) => AutomationWorkflowRecord;
  deleteWorkflow: (id: string) => void;
  appendRun: (run: AutomationRunRecord) => AutomationRunRecord;
  getRun: (runId: string) => AutomationRunRecord | null;
  updateRun: (run: AutomationRunRecord) => AutomationRunRecord;
  listRuns: (limit?: number) => AutomationRunRecord[];
}

export interface ControlledAutomationOptions {
  store: AutomationStore;
  runtime: CommandExecutionRuntime;
  canReadDb?: () => boolean;
  canWriteDb?: () => boolean;
  subscribeTelemetry?: (cb: (payload: { sample: TelemetrySample | null; error: string | null }) => void) => () => void;
  pushNotification?: (level: 'info' | 'warning' | 'error' | 'success', title: string, message: string) => void;
  recordTimeMachineEvent?: (input: {
    category: 'automation';
    source: string;
    title: string;
    detail: string;
    severity: 'info' | 'warning' | 'error' | 'success';
  }) => void;
  recordActivity?: (title: string, detail: string) => void;
}

function normalizeTriggerConfig(
  triggerType: AutomationWorkflowInput['triggerType'],
  raw: AutomationTriggerConfig
): AutomationTriggerConfig {
  if (triggerType === 'in-app-interval') {
    const intervalMinutes =
      typeof raw.intervalMinutes === 'number' && Number.isFinite(raw.intervalMinutes)
        ? Math.max(1, Math.min(1440, Math.round(raw.intervalMinutes)))
        : 30;
    return { intervalMinutes };
  }
  if (triggerType === 'system-condition') {
    const conditionMetric =
      raw.conditionMetric === 'memory-high' || raw.conditionMetric === 'storage-high'
        ? raw.conditionMetric
        : 'cpu-high';
    const thresholdPercent =
      typeof raw.thresholdPercent === 'number' && Number.isFinite(raw.thresholdPercent)
        ? Math.max(50, Math.min(98, Math.round(raw.thresholdPercent)))
        : 85;
    const cooldownMinutes =
      typeof raw.cooldownMinutes === 'number' && Number.isFinite(raw.cooldownMinutes)
        ? Math.max(1, Math.min(240, Math.round(raw.cooldownMinutes)))
        : 10;
    return { conditionMetric, thresholdPercent, cooldownMinutes };
  }
  if (triggerType === 'oracle-event') {
    const eventKind: AutomationOracleEventKind =
      raw.eventKind === 'focus-session-completed' || raw.eventKind === 'alert-triggered'
        ? raw.eventKind
        : 'maintenance-completed';
    const cooldownMinutes =
      typeof raw.cooldownMinutes === 'number' && Number.isFinite(raw.cooldownMinutes)
        ? Math.max(0, Math.min(240, Math.round(raw.cooldownMinutes)))
        : 1;
    return { eventKind, cooldownMinutes };
  }
  return {};
}

function computeNextRunAt(
  enabled: boolean,
  triggerType: AutomationWorkflowInput['triggerType'],
  config: AutomationTriggerConfig,
  baseMs = Date.now()
): string | null {
  if (!enabled || triggerType !== 'in-app-interval') return null;
  const mins = config.intervalMinutes ?? 30;
  return new Date(baseMs + mins * 60_000).toISOString();
}

export class ControlledAutomationService {
  private readonly store: AutomationStore;
  private readonly runtime: CommandExecutionRuntime;
  private readonly options: ControlledAutomationOptions;
  private readonly canReadDb: () => boolean;
  private readonly canWriteDb: () => boolean;

  private readonly runningWorkflowIds = new Set<string>();
  private readonly lastConditionTriggerMs = new Map<string, number>();
  private schedulerTimer: ReturnType<typeof setInterval> | null = null;
  private unsubscribeTelemetry: (() => void) | null = null;
  private shuttingDown = false;

  constructor(options: ControlledAutomationOptions) {
    this.options = options;
    this.store = options.store;
    this.runtime = options.runtime;
    this.canReadDb = options.canReadDb ?? (() => true);
    this.canWriteDb = options.canWriteDb ?? (() => true);
  }

  start(): void {
    if (this.shuttingDown) return;
    if (!this.schedulerTimer) {
      this.schedulerTimer = setInterval(() => {
        void this.tickSchedules();
      }, 15_000);
    }
    if (!this.unsubscribeTelemetry && this.options.subscribeTelemetry) {
      this.unsubscribeTelemetry = this.options.subscribeTelemetry(({ sample }) => {
        if (!sample || this.shuttingDown) return;
        void this.evaluateTelemetryCondition(sample);
      });
    }
  }

  beginShutdown(): void {
    this.shuttingDown = true;
    if (this.schedulerTimer) {
      clearInterval(this.schedulerTimer);
      this.schedulerTimer = null;
    }
    if (this.unsubscribeTelemetry) {
      this.unsubscribeTelemetry();
      this.unsubscribeTelemetry = null;
    }
  }

  listWorkflows(): AutomationWorkflowRecord[] {
    return this.store.listWorkflows();
  }

  listRuns(limit = 60): AutomationRunRecord[] {
    return this.store.listRuns(limit);
  }

  private buildValidatedActions(
    rawActions: AutomationWorkflowInput['actions']
  ): { actions: AutomationActionBinding[]; requiresManualApproval: boolean } {
    if (!Array.isArray(rawActions) || rawActions.length === 0 || rawActions.length > 6) {
      throw new Error('Workflow must contain between 1 and 6 allowlisted actions.');
    }
    const bindings: AutomationActionBinding[] = rawActions.map((item) => {
      const { entry, params, riskTier } = validateActionBinding(item.actionId, item.params);
      return {
        id: crypto.randomUUID(),
        actionId: entry.id,
        label: entry.label,
        params,
        riskTier,
      };
    });
    const requiresManualApproval = bindings.some(
      (b) => b.riskTier === 'destructive' || b.riskTier === 'sensitive'
    );
    return { actions: bindings, requiresManualApproval };
  }

  createWorkflow(input: AutomationWorkflowInput): AutomationWorkflowRecord {
    const now = new Date().toISOString();
    const triggerConfig = normalizeTriggerConfig(input.triggerType, input.triggerConfig);
    const { actions, requiresManualApproval } = this.buildValidatedActions(input.actions);
    const enabled = input.enabled !== undefined ? Boolean(input.enabled) : true;
    const workflow: AutomationWorkflowRecord = {
      id: crypto.randomUUID(),
      name: input.name.trim(),
      description: input.description.trim(),
      enabled,
      triggerType: input.triggerType,
      triggerConfig,
      actions,
      requiresManualApproval,
      lastRunAt: null,
      lastStatus: 'never',
      nextRunAt: computeNextRunAt(enabled, input.triggerType, triggerConfig),
      createdAt: now,
      updatedAt: now,
    };
    return this.store.upsertWorkflow(workflow);
  }

  updateWorkflow(input: AutomationWorkflowUpdateInput): AutomationWorkflowRecord {
    const existing = this.store.getWorkflow(input.id);
    if (!existing) throw new Error('Automation workflow not found');
    const now = new Date().toISOString();
    const triggerConfig = normalizeTriggerConfig(input.triggerType, input.triggerConfig);
    const { actions, requiresManualApproval } = this.buildValidatedActions(input.actions);
    const enabled = input.enabled !== undefined ? Boolean(input.enabled) : existing.enabled;
    const updated: AutomationWorkflowRecord = {
      ...existing,
      name: input.name.trim(),
      description: input.description.trim(),
      enabled,
      triggerType: input.triggerType,
      triggerConfig,
      actions,
      requiresManualApproval,
      nextRunAt: computeNextRunAt(enabled, input.triggerType, triggerConfig),
      updatedAt: now,
    };
    return this.store.upsertWorkflow(updated);
  }

  toggleWorkflow(id: string, enabled: boolean): AutomationWorkflowRecord {
    const existing = this.store.getWorkflow(id);
    if (!existing) throw new Error('Automation workflow not found');
    const updated: AutomationWorkflowRecord = {
      ...existing,
      enabled,
      nextRunAt: computeNextRunAt(enabled, existing.triggerType, existing.triggerConfig),
      updatedAt: new Date().toISOString(),
    };
    return this.store.upsertWorkflow(updated);
  }

  deleteWorkflow(id: string): void {
    this.store.deleteWorkflow(id);
  }

  async tickSchedules(nowMs = Date.now()): Promise<void> {
    if (this.shuttingDown || !this.canReadDb() || !this.canWriteDb()) return;
    const workflows = this.store.listWorkflows();
    for (const wf of workflows) {
      if (!wf.enabled || wf.triggerType !== 'in-app-interval' || !wf.nextRunAt) continue;
      const dueMs = new Date(wf.nextRunAt).getTime();
      if (Number.isNaN(dueMs) || nowMs < dueMs) continue;
      // Advance schedule before firing to avoid tight re-entry
      this.store.upsertWorkflow({
        ...wf,
        nextRunAt: computeNextRunAt(true, wf.triggerType, wf.triggerConfig, nowMs),
        updatedAt: new Date(nowMs).toISOString(),
      });
      await this.dispatchWorkflowTrigger(wf.id, 'schedule', false, false);
    }
  }

  async evaluateTelemetryCondition(sample: TelemetrySample, nowMs = Date.now()): Promise<void> {
    if (this.shuttingDown || !this.canReadDb() || !this.canWriteDb()) return;
    const workflows = this.store.listWorkflows();
    for (const wf of workflows) {
      if (!wf.enabled || wf.triggerType !== 'system-condition') continue;
      const metric = wf.triggerConfig.conditionMetric ?? 'cpu-high';
      const threshold = wf.triggerConfig.thresholdPercent ?? 85;
      const cooldownMs = (wf.triggerConfig.cooldownMinutes ?? 10) * 60_000;

      const observedValue =
        metric === 'cpu-high'
          ? sample.cpuUsagePercent
          : metric === 'memory-high'
          ? sample.memoryUsagePercent
          : sample.storageUsagePercent;

      if (typeof observedValue !== 'number' || observedValue < threshold) continue;
      const lastFired = this.lastConditionTriggerMs.get(wf.id) ?? 0;
      if (nowMs - lastFired < cooldownMs) continue;

      this.lastConditionTriggerMs.set(wf.id, nowMs);
      await this.dispatchWorkflowTrigger(wf.id, 'condition', false, false);
    }
  }

  async emitOracleEvent(eventKind: AutomationOracleEventKind, nowMs = Date.now()): Promise<void> {
    if (this.shuttingDown || !this.canReadDb() || !this.canWriteDb()) return;
    const workflows = this.store.listWorkflows();
    for (const wf of workflows) {
      if (!wf.enabled || wf.triggerType !== 'oracle-event') continue;
      if ((wf.triggerConfig.eventKind ?? 'maintenance-completed') !== eventKind) continue;
      const cooldownMs = (wf.triggerConfig.cooldownMinutes ?? 1) * 60_000;
      const lastFired = this.lastConditionTriggerMs.get(wf.id) ?? 0;
      if (nowMs - lastFired < cooldownMs) continue;
      this.lastConditionTriggerMs.set(wf.id, nowMs);
      await this.dispatchWorkflowTrigger(wf.id, 'event', false, false);
    }
  }

  async runNow(input: {
    workflowId: string;
    confirmed?: boolean;
    destructiveConfirmed?: boolean;
  }): Promise<AutomationRunRecord> {
    return this.dispatchWorkflowTrigger(
      input.workflowId,
      'manual',
      Boolean(input.confirmed),
      Boolean(input.destructiveConfirmed)
    );
  }

  async confirmPendingRun(input: {
    runId: string;
    confirmed: boolean;
    destructiveConfirmed?: boolean;
  }): Promise<AutomationRunRecord> {
    const pending = this.store.getRun(input.runId);
    if (!pending) throw new Error('Automation run not found');
    if (pending.status !== 'pending-approval') {
      throw new Error('This automation run is no longer awaiting approval.');
    }
    if (!input.confirmed) {
      const updated: AutomationRunRecord = {
        ...pending,
        status: 'skipped',
        completedAt: new Date().toISOString(),
        summary: 'Execution declined by user.',
      };
      this.store.updateRun(updated);
      const wf = this.store.getWorkflow(pending.workflowId);
      if (wf) {
        this.store.upsertWorkflow({
          ...wf,
          lastRunAt: updated.completedAt,
          lastStatus: 'skipped',
          updatedAt: updated.completedAt,
        });
      }
      return updated;
    }

    const wf = this.store.getWorkflow(pending.workflowId);
    if (!wf) throw new Error('Associated workflow no longer exists');

    const hasDestructive = wf.actions.some((a) => a.riskTier === 'destructive');
    if (hasDestructive && !input.destructiveConfirmed) {
      throw new Error('Secondary destructive confirmation is required for destructive workflow actions.');
    }

    return this.executeWorkflowActions(wf, 'approval-confirmed', pending);
  }

  private async dispatchWorkflowTrigger(
    workflowId: string,
    triggerSource: 'manual' | 'schedule' | 'condition' | 'event',
    confirmed: boolean,
    destructiveConfirmed: boolean
  ): Promise<AutomationRunRecord> {
    const wf = this.store.getWorkflow(workflowId);
    if (!wf) throw new Error('Automation workflow not found');

    const now = new Date().toISOString();
    if (this.runningWorkflowIds.has(workflowId)) {
      return this.store.appendRun({
        id: crypto.randomUUID(),
        workflowId: wf.id,
        workflowName: wf.name,
        triggerSource,
        status: 'skipped',
        startedAt: now,
        completedAt: now,
        summary: 'Skipped overlapping execution because a run for this workflow is already active.',
        stepResults: [],
      });
    }

    const hasDestructive = wf.actions.some((a) => a.riskTier === 'destructive');
    const hasSensitiveOrDestructive = wf.actions.some(
      (a) => a.riskTier === 'destructive' || a.riskTier === 'sensitive'
    );

    // Background triggers NEVER execute destructive or sensitive workflows without interactive approval
    if (triggerSource !== 'manual' && hasSensitiveOrDestructive) {
      const pendingRun = this.store.appendRun({
        id: crypto.randomUUID(),
        workflowId: wf.id,
        workflowName: wf.name,
        triggerSource,
        status: 'pending-approval',
        startedAt: now,
        completedAt: now,
        summary: `Triggered (${triggerSource}) — paused awaiting explicit user confirmation because workflow includes ${hasDestructive ? 'destructive' : 'sensitive'} actions.`,
        stepResults: [],
      });
      this.store.upsertWorkflow({
        ...wf,
        lastRunAt: now,
        lastStatus: 'pending-approval',
        updatedAt: now,
      });
      this.options.pushNotification?.(
        'warning',
        `Automation approval required: ${wf.name}`,
        pendingRun.summary
      );
      this.options.recordTimeMachineEvent?.({
        category: 'automation',
        source: 'ControlledAutomation',
        title: `Workflow paused for confirmation: ${wf.name}`,
        detail: pendingRun.summary,
        severity: 'warning',
      });
      return pendingRun;
    }

    // Manual runs also enforce explicit confirmation flags when sensitive/destructive
    if (hasSensitiveOrDestructive && !confirmed) {
      throw new Error('Explicit user confirmation is required to run workflows containing sensitive or destructive actions.');
    }
    if (hasDestructive && !destructiveConfirmed) {
      throw new Error('Secondary destructive confirmation is required to execute destructive automation actions.');
    }

    return this.executeWorkflowActions(wf, triggerSource, null);
  }

  private async executeWorkflowActions(
    wf: AutomationWorkflowRecord,
    triggerSource: AutomationRunRecord['triggerSource'],
    existingPendingRun: AutomationRunRecord | null
  ): Promise<AutomationRunRecord> {
    this.runningWorkflowIds.add(wf.id);
    const startedAt = existingPendingRun?.startedAt ?? new Date().toISOString();
    const stepResults: CommandStepExecutionResult[] = [];
    let succeeded = 0;
    let failed = 0;
    let halted = false;

    try {
      for (const action of wf.actions) {
        if (halted) {
          stepResults.push({
            stepId: action.id,
            actionId: action.actionId,
            status: 'aborted',
            message: 'Aborted due to earlier sensitive/destructive failure.',
          });
          continue;
        }
        try {
          const validated = validateActionBinding(action.actionId, action.params);
          const outcome = await validated.entry.execute(validated.params, this.runtime);
          if (outcome.ok) {
            succeeded++;
            stepResults.push({
              stepId: action.id,
              actionId: action.actionId,
              status: 'succeeded',
              code: outcome.code,
              message: outcome.message,
              navigateTo: outcome.navigateTo,
            });
          } else {
            failed++;
            if (validated.riskTier === 'destructive' || validated.riskTier === 'sensitive') {
              halted = true;
            }
            stepResults.push({
              stepId: action.id,
              actionId: action.actionId,
              status: 'failed',
              code: outcome.code,
              message: outcome.message,
            });
          }
        } catch (err) {
          failed++;
          halted = true;
          stepResults.push({
            stepId: action.id,
            actionId: action.actionId,
            status: 'failed',
            code: 'VALIDATION_OR_EXEC_FAILED',
            message: err instanceof Error ? err.message : 'Action failed.',
          });
        }
      }
    } finally {
      this.runningWorkflowIds.delete(wf.id);
    }

    const completedAt = new Date().toISOString();
    const status: AutomationRunRecord['status'] =
      failed === 0 ? 'completed' : succeeded > 0 ? 'partial' : 'failed';
    const summary = `${status}: ${succeeded}/${wf.actions.length} actions succeeded${failed > 0 ? `, ${failed} failed` : ''}.`;

    const runRecord: AutomationRunRecord = existingPendingRun
      ? this.store.updateRun({
          ...existingPendingRun,
          triggerSource,
          status,
          completedAt,
          summary,
          stepResults,
        })
      : this.store.appendRun({
          id: crypto.randomUUID(),
          workflowId: wf.id,
          workflowName: wf.name,
          triggerSource,
          status,
          startedAt,
          completedAt,
          summary,
          stepResults,
        });

    this.store.upsertWorkflow({
      ...wf,
      lastRunAt: completedAt,
      lastStatus: status,
      nextRunAt: computeNextRunAt(wf.enabled, wf.triggerType, wf.triggerConfig),
      updatedAt: completedAt,
    });

    this.options.recordTimeMachineEvent?.({
      category: 'automation',
      source: 'ControlledAutomation',
      title: `Workflow ran: ${wf.name}`,
      detail: `${triggerSource} — ${summary}`,
      severity: failed === 0 ? 'success' : succeeded > 0 ? 'warning' : 'error',
    });
    this.options.recordActivity?.(`Automation: ${wf.name}`, summary);

    return runRecord;
  }
}
