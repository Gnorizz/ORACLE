import crypto from 'node:crypto';
import type {
  AIProviderId,
  CommandActionDefinition,
  CommandExecutionRecord,
  CommandPlanRecord,
  CommandPlanStep,
  CommandStepExecutionResult,
  MaintenanceCategoryId,
  QuickActionId,
  SystemControlId,
} from '../../../src/types/oracle';
import {
  COMMAND_ACTION_MAP,
  listApprovedCommandActions,
  validateActionBinding,
  type CommandExecutionRuntime,
} from './commandRegistry.js';

export interface CommandArchitectStore {
  savePlan: (plan: CommandPlanRecord) => CommandPlanRecord;
  getPlan: (planId: string) => CommandPlanRecord | null;
  listPlans: (limit?: number) => CommandPlanRecord[];
  deletePlan: (planId: string) => void;
  recordExecution: (execution: CommandExecutionRecord) => CommandExecutionRecord;
  listExecutions: (limit?: number) => CommandExecutionRecord[];
}

export interface CommandArchitectOptions {
  store: CommandArchitectStore;
  runtime: CommandExecutionRuntime;
  getAiConfig: () => {
    provider: AIProviderId;
    localOnlyMode: boolean;
    hasConfiguredProvider: boolean;
  };
  proposeStepsWithAi?: (
    prompt: string,
    systemInstruction: string
  ) => Promise<{ ok: boolean; text: string | null; message: string }>;
  recordTimeMachineEvent?: (input: {
    category: 'command';
    source: string;
    title: string;
    detail: string;
    severity: 'info' | 'warning' | 'error' | 'success';
  }) => void;
  recordActivity?: (title: string, detail: string) => void;
}

interface RawProposedStep {
  actionId: string;
  params?: Record<string, unknown>;
  rationale?: string;
}

const SHELL_INJECTION_PATTERNS = [
  /powershell/i,
  /\bcmd(\.exe)?\b/i,
  /rm\s+-rf/i,
  /del\s+\/s/i,
  /format\s+[a-z]:/i,
  /reg\s+delete/i,
  /drop\s+table/i,
  /;\s*--/,
];

function makeStep(
  order: number,
  actionId: string,
  rawParams: Record<string, unknown>,
  rationale: string
): CommandPlanStep {
  const { entry, params, riskTier } = validateActionBinding(actionId, rawParams);
  return {
    stepId: crypto.randomUUID(),
    order,
    actionId: entry.id,
    actionLabel: entry.label,
    category: entry.category,
    params,
    rationale: rationale.slice(0, 240),
    expectedOutcome: entry.formatSummary(params),
    riskTier,
    reversibility: entry.reversibility,
    requiresConfirmation: entry.requiresConfirmation || riskTier === 'destructive' || riskTier === 'sensitive',
    canSkip: true,
    skipped: false,
  };
}

function buildDeterministicSteps(intention: string): {
  title: string;
  summary: string;
  steps: CommandPlanStep[];
  warnings: string[];
} {
  const lower = intention.toLowerCase();
  const steps: CommandPlanStep[] = [];
  const warnings: string[] = [];

  for (const pattern of SHELL_INJECTION_PATTERNS) {
    if (pattern.test(intention)) {
      warnings.push(
        'Arbitrary shell, PowerShell, registry deletion, and raw SQL execution are blocked by ORACLE security policy. Only allowlisted ORACLE actions are included.'
      );
      break;
    }
  }

  // Cleanup / maintenance intents
  const wantsCleanup =
    /(clean|cleanup|clear|purge|free up|reclaim)/i.test(lower) &&
    /(temp|cache|recycle|trash|junk|browser|chrome|edge|firefox|disk|storage)/i.test(lower);
  const wantsInspectMaintenance =
    /(inspect|check|scan|review)/i.test(lower) &&
    /(maintenance|temp|cache|recycle|junk|disk health)/i.test(lower);

  if (wantsCleanup) {
    const categories: MaintenanceCategoryId[] = [];
    if (/temp/i.test(lower)) categories.push('user-temp');
    if (/recycle|trash/i.test(lower)) categories.push('recycle-bin');
    if (/chrome/i.test(lower)) categories.push('browser-cache-chrome');
    if (/edge/i.test(lower)) categories.push('browser-cache-edge');
    if (/firefox/i.test(lower)) categories.push('browser-cache-firefox');
    if (/browser|cache/i.test(lower) && !/chrome|edge|firefox/i.test(lower)) {
      categories.push('browser-cache-chrome', 'browser-cache-edge');
    }
    if (categories.length === 0) {
      categories.push('user-temp');
    }

    steps.push(
      makeStep(
        steps.length + 1,
        'maintenance.inspect',
        {},
        'Measure reclaimable size and skipped items before cleanup.'
      )
    );
    steps.push(
      makeStep(
        steps.length + 1,
        'maintenance.cleanup',
        { categoryIds: categories },
        `Execute reviewed cleanup for selected categories (${categories.join(', ')}).`
      )
    );
  } else if (wantsInspectMaintenance) {
    steps.push(
      makeStep(
        steps.length + 1,
        'maintenance.inspect',
        {},
        'Inspect cleanable space across approved maintenance categories.'
      )
    );
  }

  // Network diagnostics
  if (/(network|internet|dns|gateway|ping|connection|wifi|ethernet)/i.test(lower)) {
    steps.push(
      makeStep(
        steps.length + 1,
        'network.diagnostic_gateway',
        {},
        'Test default gateway reachability on active interfaces.'
      )
    );
    const domainMatch = intention.match(/\b([a-zA-Z0-9-]+\.(?:com|org|net|io|dev|local))\b/);
    if (domainMatch || /\bdns\b/i.test(lower)) {
      steps.push(
        makeStep(
          steps.length + 1,
          'network.diagnostic_dns',
          { hostname: domainMatch ? domainMatch[1] : 'localhost' },
          'Verify hostname resolution using system DNS.'
        )
      );
    }
  }

  // Startup inspection
  if (/\bstartup\b/i.test(lower) && /(inspect|check|audit|review|slow|boot)/i.test(lower)) {
    steps.push(
      makeStep(
        steps.length + 1,
        'startup.inspect',
        {},
        'List Windows sign-in entries and detect missing target executables.'
      )
    );
  }

  // Snapshot / system health
  if (
    /(health|snapshot|summary|diagnose|diagnostic|check pc|check system|cpu|ram|memory)/i.test(lower) ||
    /time machine/i.test(lower)
  ) {
    steps.push(
      makeStep(
        steps.length + 1,
        'system.get_summary',
        {},
        'Read current live CPU, RAM, and primary disk metrics.'
      )
    );
    if (/snapshot|time machine|record|save/i.test(lower)) {
      steps.push(
        makeStep(
          steps.length + 1,
          'time_machine.capture_snapshot',
          {},
          'Persist snapshot to local Time Machine history.'
        )
      );
    }
  }

  // Quick actions / tools
  const quickActionMatches: Array<[RegExp, QuickActionId, string]> = [
    [/task manager/i, 'open-task-manager', 'Launch Windows Task Manager.'],
    [/device manager/i, 'open-device-manager', 'Open Windows Device Manager.'],
    [/control panel/i, 'open-control-panel', 'Open Windows Control Panel.'],
    [/disk management/i, 'open-disk-management', 'Open Windows Disk Management.'],
    [/event viewer/i, 'open-event-viewer', 'Open Windows Event Viewer.'],
    [/services\b/i, 'open-services', 'Open Windows Services console.'],
    [/downloads/i, 'open-downloads', 'Open user Downloads directory.'],
  ];
  for (const [re, actionId, rationale] of quickActionMatches) {
    if (re.test(lower)) {
      steps.push(makeStep(steps.length + 1, 'quick_action.execute', { actionId }, rationale));
    }
  }

  // System controls
  const controlMatches: Array<[RegExp, SystemControlId, string]> = [
    [/\block(\s+pc|\s+screen|\s+workstation)?\b/i, 'lock-workstation', 'Lock the active Windows session.'],
    [/display off|turn off (monitor|display|screen)/i, 'display-off', 'Turn off attached displays safely.'],
    [/\bsleep\b/i, 'sleep', 'Put Windows into sleep mode.'],
    [/windows update/i, 'open-windows-update', 'Open Windows Update settings.'],
  ];
  for (const [re, controlId, rationale] of controlMatches) {
    if (re.test(lower)) {
      steps.push(makeStep(steps.length + 1, 'system.control', { controlId }, rationale));
    }
  }

  // Task or Note creation
  if (/(create|add|make)\s+(a\s+)?task\b/i.test(lower)) {
    const cleanedTitle = intention
      .replace(/^.*?\btask\b\s*(?:to|for|:|-)?\s*/i, '')
      .trim()
      .slice(0, 120) || 'Follow-up review task';
    steps.push(
      makeStep(
        steps.length + 1,
        'workspace.create_task',
        {
          title: cleanedTitle,
          notes: `Generated from Command Architect request: ${intention.slice(0, 200)}`,
          priority: /urgent|high/i.test(lower) ? 'high' : 'normal',
          category: 'System',
        },
        'Track action item in ORACLE Workspace Tasks.'
      )
    );
  }
  if (/(create|add|save|make)\s+(a\s+)?note\b/i.test(lower)) {
    const cleanedTitle = intention
      .replace(/^.*?\bnote\b\s*(?:about|for|:|-)?\s*/i, '')
      .trim()
      .slice(0, 120) || 'System Note';
    steps.push(
      makeStep(
        steps.length + 1,
        'workspace.create_note',
        {
          title: cleanedTitle,
          content: intention,
          category: 'System',
        },
        'Save note inside ORACLE Workspace Notes.'
      )
    );
  }

  // Navigation requests
  const navMatches: Array<[RegExp, string]> = [
    [/open\s+(?:the\s+)?processes/i, 'processes'],
    [/open\s+(?:the\s+)?storage/i, 'storage'],
    [/open\s+(?:the\s+)?network/i, 'network'],
    [/open\s+(?:the\s+)?applications/i, 'applications'],
    [/open\s+(?:the\s+)?startup/i, 'startup'],
    [/open\s+(?:the\s+)?maintenance/i, 'maintenance'],
    [/open\s+(?:the\s+)?files/i, 'files'],
    [/open\s+(?:the\s+)?workspace/i, 'workspace'],
    [/open\s+(?:the\s+)?settings/i, 'settings'],
  ];
  for (const [re, route] of navMatches) {
    if (re.test(lower)) {
      steps.push(
        makeStep(
          steps.length + 1,
          'app.navigate',
          { route },
          `Switch ORACLE view to ${route}.`
        )
      );
    }
  }

  // Fallback safe inspection plan if nothing specific matched
  if (steps.length === 0) {
    warnings.push(
      'No direct destructive or custom action matched this phrasing. Prepared a safe read-only system health summary step instead; edit or compose workflows via the Action Registry.'
    );
    steps.push(
      makeStep(
        1,
        'system.get_summary',
        {},
        'Gather verified CPU, RAM, and disk baseline safely without side effects.'
      )
    );
  }

  const title =
    intention.length > 64 ? `${intention.slice(0, 61).trim()}...` : intention.trim();
  const summary = `${steps.length} validated step${steps.length === 1 ? '' : 's'} mapped strictly from ORACLE's allowlisted Action Registry.`;
  return { title, summary, steps, warnings };
}

function tryExtractJsonSteps(text: string): RawProposedStep[] | null {
  const jsonMatch = text.match(/\{[\s\S]*\}|\[[\s\S]*\]/);
  if (!jsonMatch) return null;
  try {
    const parsed = JSON.parse(jsonMatch[0]) as unknown;
    const arr = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === 'object' && Array.isArray((parsed as { steps?: unknown }).steps)
      ? (parsed as { steps: unknown[] }).steps
      : null;
    if (!arr) return null;
    return arr.filter(
      (item): item is RawProposedStep =>
        Boolean(item) && typeof item === 'object' && typeof (item as { actionId?: unknown }).actionId === 'string'
    );
  } catch {
    return null;
  }
}

export class CommandArchitectService {
  private readonly store: CommandArchitectStore;
  private readonly runtime: CommandExecutionRuntime;
  private readonly options: CommandArchitectOptions;
  private executing = false;

  constructor(options: CommandArchitectOptions) {
    this.options = options;
    this.store = options.store;
    this.runtime = options.runtime;
  }

  getRegistry(): CommandActionDefinition[] {
    return listApprovedCommandActions();
  }

  listPlans(limit = 30): CommandPlanRecord[] {
    return this.store.listPlans(limit);
  }

  listExecutions(limit = 40): CommandExecutionRecord[] {
    return this.store.listExecutions(limit);
  }

  deletePlan(planId: string): void {
    this.store.deletePlan(planId);
  }

  async generatePlan(input: { intention: string; useAi?: boolean }): Promise<CommandPlanRecord> {
    const intention = input.intention.trim();
    const now = new Date().toISOString();
    const deterministic = buildDeterministicSteps(intention);
    let finalSteps = deterministic.steps;
    let sourceMode: CommandPlanRecord['sourceMode'] = 'deterministic';
    const warnings = [...deterministic.warnings];

    if (input.useAi && this.options.proposeStepsWithAi) {
      const aiConfig = this.options.getAiConfig();
      if (aiConfig.localOnlyMode && aiConfig.provider === 'gemini') {
        warnings.push('AI-assisted planning bypassed because Local-only privacy mode is enabled. Using deterministic planner.');
      } else if (aiConfig.provider === 'none' || !aiConfig.hasConfiguredProvider) {
        warnings.push('No AI provider configured; using deterministic Command Architect planner.');
      } else {
        const registryText = listApprovedCommandActions()
          .map((a) => `- ${a.id} (${a.riskTier}): ${a.description} | params: ${a.parameterHint}`)
          .join('\n');
        const prompt = [
          `User intention: "${intention}"`,
          'Return ONLY JSON matching {"steps":[{"actionId":"...","params":{},"rationale":"..."}]} using ONLY approved actionId values from:',
          registryText,
        ].join('\n\n');
        const aiRes = await this.options.proposeStepsWithAi(
          prompt,
          'You are ORACLE Command Architect. Output ONLY valid JSON selecting from the approved action registry.'
        );
        if (aiRes.ok && aiRes.text) {
          const proposed = tryExtractJsonSteps(aiRes.text);
          if (proposed && proposed.length > 0) {
            const validated: CommandPlanStep[] = [];
            for (const item of proposed.slice(0, 8)) {
              try {
                validated.push(
                  makeStep(
                    validated.length + 1,
                    item.actionId,
                    item.params ?? {},
                    item.rationale || `Planned step for ${item.actionId}`
                  )
                );
              } catch {
                warnings.push(`Rejected invalid or unapproved AI step "${item.actionId}".`);
              }
            }
            if (validated.length > 0) {
              finalSteps = validated;
              sourceMode = 'ai-assisted';
            }
          }
        } else {
          warnings.push(`AI planning fallback: ${aiRes.message}`);
        }
      }
    }

    const plan: CommandPlanRecord = {
      id: crypto.randomUUID(),
      title: deterministic.title,
      intention,
      summary: `${finalSteps.length} allowlisted step${finalSteps.length === 1 ? '' : 's'} ready for review.`,
      sourceMode,
      status: 'ready',
      steps: finalSteps,
      warnings,
      createdAt: now,
      updatedAt: now,
      executedAt: null,
    };

    return this.store.savePlan(plan);
  }

  updatePlanSteps(input: { planId: string; skippedStepIds: string[] }): CommandPlanRecord {
    const plan = this.store.getPlan(input.planId);
    if (!plan) {
      throw new Error('Command plan not found');
    }
    const skipSet = new Set(input.skippedStepIds);
    const updated: CommandPlanRecord = {
      ...plan,
      steps: plan.steps.map((s) => ({
        ...s,
        skipped: s.canSkip ? skipSet.has(s.stepId) : false,
      })),
      updatedAt: new Date().toISOString(),
    };
    return this.store.savePlan(updated);
  }

  async executePlan(input: {
    planId: string;
    confirmed: boolean;
    destructiveConfirmed?: boolean;
  }): Promise<CommandExecutionRecord> {
    const plan = this.store.getPlan(input.planId);
    if (!plan) {
      throw new Error('Command plan not found');
    }
    if (this.executing) {
      throw new Error('Another Command Architect execution is already running.');
    }

    const activeSteps = plan.steps.filter((s) => !s.skipped);
    const requiresConfirm = activeSteps.some((s) => s.requiresConfirmation);
    const hasDestructive = activeSteps.some((s) => s.riskTier === 'destructive');

    if (requiresConfirm && !input.confirmed) {
      throw new Error('Explicit user confirmation is required before running this plan.');
    }
    if (hasDestructive && !input.destructiveConfirmed) {
      throw new Error('Secondary destructive confirmation is required for destructive steps.');
    }

    this.executing = true;
    const startedAt = new Date().toISOString();
    const stepResults: CommandStepExecutionResult[] = [];
    let succeeded = 0;
    let skipped = 0;
    let failed = 0;
    let halted = false;

    try {
      for (const step of plan.steps) {
        if (step.skipped) {
          skipped++;
          stepResults.push({
            stepId: step.stepId,
            actionId: step.actionId,
            status: 'skipped',
            message: 'Skipped by user during plan review.',
          });
          continue;
        }
        if (halted) {
          stepResults.push({
            stepId: step.stepId,
            actionId: step.actionId,
            status: 'aborted',
            message: 'Aborted because an earlier sensitive/destructive step failed.',
          });
          continue;
        }

        // Strict main-process revalidation before running every single step
        let validated;
        try {
          validated = validateActionBinding(step.actionId, step.params);
        } catch (err) {
          failed++;
          halted = true;
          stepResults.push({
            stepId: step.stepId,
            actionId: step.actionId,
            status: 'failed',
            code: 'VALIDATION_FAILED',
            message: err instanceof Error ? err.message : 'Step failed security validation.',
          });
          continue;
        }

        if (!COMMAND_ACTION_MAP.has(validated.entry.id)) {
          failed++;
          halted = true;
          stepResults.push({
            stepId: step.stepId,
            actionId: step.actionId,
            status: 'failed',
            code: 'UNAPPROVED_ACTION',
            message: 'Action is not allowlisted.',
          });
          continue;
        }

        try {
          const outcome = await validated.entry.execute(validated.params, this.runtime);
          if (outcome.ok) {
            succeeded++;
            stepResults.push({
              stepId: step.stepId,
              actionId: step.actionId,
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
              stepId: step.stepId,
              actionId: step.actionId,
              status: 'failed',
              code: outcome.code,
              message: outcome.message,
            });
          }
        } catch (err) {
          failed++;
          if (validated.riskTier === 'destructive' || validated.riskTier === 'sensitive') {
            halted = true;
          }
          stepResults.push({
            stepId: step.stepId,
            actionId: step.actionId,
            status: 'failed',
            code: 'EXEC_FAILED',
            message: err instanceof Error ? err.message : 'Step execution error.',
          });
        }
      }
    } finally {
      this.executing = false;
    }

    const completedAt = new Date().toISOString();
    const overallStatus: CommandExecutionRecord['status'] =
      failed === 0 ? 'completed' : succeeded > 0 ? 'partial' : 'failed';

    const execution: CommandExecutionRecord = {
      id: crypto.randomUUID(),
      planId: plan.id,
      status: overallStatus,
      startedAt,
      completedAt,
      stepsTotal: plan.steps.length,
      stepsSucceeded: succeeded,
      stepsSkipped: skipped,
      stepsFailed: failed,
      stepResults,
    };

    this.store.savePlan({
      ...plan,
      status: overallStatus === 'completed' ? 'executed' : overallStatus,
      executedAt: completedAt,
      updatedAt: completedAt,
    });
    this.store.recordExecution(execution);

    this.options.recordTimeMachineEvent?.({
      category: 'command',
      source: 'CommandArchitect',
      title: `Executed plan: ${plan.title}`,
      detail: `Status: ${overallStatus} (${succeeded} succeeded, ${skipped} skipped, ${failed} failed)`,
      severity: failed === 0 ? 'success' : succeeded > 0 ? 'warning' : 'error',
    });
    this.options.recordActivity?.(
      `Command plan: ${plan.title}`,
      `${overallStatus} — ${succeeded} ok, ${skipped} skipped, ${failed} failed`
    );

    return execution;
  }
}
