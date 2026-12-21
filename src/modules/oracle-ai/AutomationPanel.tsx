import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Play,
  Plus,
  ShieldAlert,
  Trash2,
  Zap,
} from 'lucide-react';
import { useOracle } from '../../app/providers/OracleProvider';
import { ConfirmDialog } from '../../components/common/ConfirmDialog';
import { oracleClient } from '../../services/oracleClient';
import type {
  AutomationConditionMetric,
  AutomationOracleEventKind,
  AutomationRunRecord,
  AutomationTriggerType,
  AutomationWorkflowRecord,
  CommandActionDefinition,
} from '../../types/oracle';
import { formatTimestamp } from '../../utils/format';

export function AutomationPanel() {
  const { isElectron, refreshActivity, showToast } = useOracle();
  const [workflows, setWorkflows] = useState<AutomationWorkflowRecord[]>([]);
  const [runs, setRuns] = useState<AutomationRunRecord[]>([]);
  const [registry, setRegistry] = useState<CommandActionDefinition[]>([]);
  const [loading, setLoading] = useState(true);

  // Create workflow form
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [triggerType, setTriggerType] = useState<AutomationTriggerType>('manual');
  const [intervalMinutes, setIntervalMinutes] = useState(30);
  const [conditionMetric, setConditionMetric] = useState<AutomationConditionMetric>('cpu-high');
  const [thresholdPercent, setThresholdPercent] = useState(85);
  const [cooldownMinutes, setCooldownMinutes] = useState(10);
  const [eventKind, setEventKind] = useState<AutomationOracleEventKind>('maintenance-completed');
  const [selectedActionId, setSelectedActionId] = useState('system.get_summary');
  const [actionParamText, setActionParamText] = useState('{}');
  const [creating, setCreating] = useState(false);

  // Confirmations
  const [confirmDeleteWorkflow, setConfirmDeleteWorkflow] =
    useState<AutomationWorkflowRecord | null>(null);
  const [runConfirmationTarget, setRunConfirmationTarget] = useState<{
    mode: 'manual' | 'pending';
    workflow?: AutomationWorkflowRecord;
    pendingRun?: AutomationRunRecord;
    destructive: boolean;
  } | null>(null);
  const [destructiveAck, setDestructiveAck] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [wfList, runList, reg] = await Promise.all([
        oracleClient.automation.listWorkflows(),
        oracleClient.automation.listRuns(60),
        oracleClient.commandArchitect.getRegistry(),
      ]);
      setWorkflows(wfList);
      setRuns(runList);
      setRegistry(reg);
      if (reg.length > 0 && !reg.some((r) => r.id === selectedActionId)) {
        setSelectedActionId(reg[0].id);
      }
    } finally {
      setLoading(false);
    }
  }, [selectedActionId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleActionSelect = (id: string) => {
    setSelectedActionId(id);
    if (id === 'workspace.create_task') {
      setActionParamText(JSON.stringify({ title: 'Review automated check', priority: 'normal' }));
    } else if (id === 'workspace.create_note') {
      setActionParamText(JSON.stringify({ title: 'Automation Check Note', content: 'Triggered check summary.' }));
    } else if (id === 'app.navigate') {
      setActionParamText(JSON.stringify({ route: 'system' }));
    } else if (id === 'network.diagnostic_dns') {
      setActionParamText(JSON.stringify({ hostname: 'localhost' }));
    } else if (id === 'maintenance.cleanup_categories') {
      setActionParamText(JSON.stringify({ categoryIds: ['user-temp'] }));
    } else {
      setActionParamText('{}');
    }
  };

  const handleCreateWorkflow = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !isElectron) return;
    let parsedParams: Record<string, unknown> = {};
    try {
      const raw = JSON.parse(actionParamText || '{}') as unknown;
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        throw new Error('Parameters must be a JSON object');
      }
      parsedParams = raw as Record<string, unknown>;
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Invalid JSON parameters.', 'error');
      return;
    }

    setCreating(true);
    try {
      const triggerConfig =
        triggerType === 'in-app-interval'
          ? { intervalMinutes }
          : triggerType === 'system-condition'
          ? { conditionMetric, thresholdPercent, cooldownMinutes }
          : triggerType === 'oracle-event'
          ? { eventKind, cooldownMinutes }
          : {};

      await oracleClient.automation.createWorkflow({
        name: name.trim(),
        description: description.trim() || `Allowlisted workflow running ${selectedActionId}`,
        enabled: true,
        triggerType,
        triggerConfig,
        actions: [{ actionId: selectedActionId, params: parsedParams }],
      });

      setName('');
      setDescription('');
      await loadData();
      showToast('Automation workflow saved.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to create workflow.', 'error');
    } finally {
      setCreating(false);
    }
  };

  const handleToggle = async (wf: AutomationWorkflowRecord) => {
    const updated = await oracleClient.automation.toggleWorkflow(wf.id, !wf.enabled);
    setWorkflows((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
    showToast(updated.enabled ? 'Workflow enabled.' : 'Workflow paused (history preserved).', 'info');
  };

  const handleRunWorkflowClick = async (wf: AutomationWorkflowRecord) => {
    const hasDestructive = wf.actions.some((a) => a.riskTier === 'destructive');
    const needsConfirm = wf.requiresManualApproval || wf.actions.some((a) => a.riskTier === 'sensitive');
    if (needsConfirm || hasDestructive) {
      setDestructiveAck(false);
      setRunConfirmationTarget({ mode: 'manual', workflow: wf, destructive: hasDestructive });
      return;
    }
    const run = await oracleClient.automation.runNow({ workflowId: wf.id, confirmed: true });
    await loadData();
    await refreshActivity();
    showToast(run.summary, run.status === 'completed' ? 'success' : 'warning');
  };

  const handleConfirmRunModal = async () => {
    if (!runConfirmationTarget) return;
    if (runConfirmationTarget.destructive && !destructiveAck) {
      showToast('Confirm destructive safety acknowledgement before running.', 'warning');
      return;
    }

    if (runConfirmationTarget.mode === 'manual' && runConfirmationTarget.workflow) {
      const wf = runConfirmationTarget.workflow;
      setRunConfirmationTarget(null);
      const run = await oracleClient.automation.runNow({
        workflowId: wf.id,
        confirmed: true,
        destructiveConfirmed: runConfirmationTarget.destructive,
      });
      await loadData();
      await refreshActivity();
      showToast(run.summary, run.status === 'completed' ? 'success' : 'warning');
      return;
    }

    if (runConfirmationTarget.mode === 'pending' && runConfirmationTarget.pendingRun) {
      const pending = runConfirmationTarget.pendingRun;
      setRunConfirmationTarget(null);
      const run = await oracleClient.automation.confirmPendingRun({
        runId: pending.id,
        confirmed: true,
        destructiveConfirmed: runConfirmationTarget.destructive,
      });
      await loadData();
      await refreshActivity();
      showToast(run.summary, run.status === 'completed' ? 'success' : 'warning');
    }
  };

  const handleDelete = async () => {
    if (!confirmDeleteWorkflow) return;
    await oracleClient.automation.deleteWorkflow(confirmDeleteWorkflow.id);
    setConfirmDeleteWorkflow(null);
    await loadData();
    showToast('Workflow deleted.', 'info');
  };

  const pendingApprovals = runs.filter((r) => r.status === 'pending-approval');

  return (
    <div className="space-y-6">
      {/* Scope & Safety Disclosure */}
      <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4">
        <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
              <Zap className="h-4 w-4 text-[var(--accent)]" />
              <span>Controlled In-App Automation</span>
            </h2>
            <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
              Scheduled &amp; condition triggers run strictly while ORACLE desktop is open using allowlisted Command Architect actions. Workflows containing sensitive or destructive steps never execute silently and queue for explicit confirmation below.
            </p>
          </div>
          <span className="shrink-0 font-mono-tabular text-[11px] text-[var(--text-muted)]">
            {workflows.length} workflow(s) · {runs.length} run(s)
          </span>
        </div>
      </div>

      {/* Pending Manual Approvals Queue */}
      {pendingApprovals.length > 0 && (
        <section className="rounded-md border border-[var(--status-warning)]/50 bg-[var(--status-warning)]/10 p-4">
          <h3 className="flex items-center gap-1.5 text-xs font-semibold text-[var(--status-warning)]">
            <ShieldAlert className="h-4 w-4" />
            <span>Pending User Confirmation ({pendingApprovals.length})</span>
          </h3>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            Triggered workflows containing sensitive or destructive actions were paused safely until you approve or review them.
          </p>
          <ul className="mt-3 space-y-2">
            {pendingApprovals.map((run) => {
              const wf = workflows.find((w) => w.id === run.workflowId);
              const isDestructive = Boolean(
                wf?.actions.some((a) => a.riskTier === 'destructive')
              );
              return (
                <li
                  key={run.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded border border-[var(--border-subtle)] bg-[var(--bg-card)] px-3.5 py-2.5 text-xs"
                >
                  <div>
                    <p className="font-semibold text-[var(--text-primary)]">{run.workflowName}</p>
                    <p className="text-[11px] text-[var(--text-secondary)]">
                      {run.summary} · Triggered via {run.triggerSource} at {formatTimestamp(run.startedAt)}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={!isElectron}
                    onClick={() => {
                      setDestructiveAck(false);
                      setRunConfirmationTarget({
                        mode: 'pending',
                        pendingRun: run,
                        workflow: wf,
                        destructive: isDestructive,
                      });
                    }}
                    className="rounded bg-[var(--accent)] px-3 py-1.5 text-xs font-medium text-[var(--accent-contrast)] hover:bg-[var(--accent-secondary)]"
                  >
                    Approve &amp; execute
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Builder Form */}
        <form
          onSubmit={(e) => void handleCreateWorkflow(e)}
          className="space-y-4 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] p-5 lg:col-span-5"
        >
          <h3 className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
            <Plus className="h-3.5 w-3.5 text-[var(--accent)]" />
            <span>Create allowlisted workflow</span>
          </h3>

          <div>
            <label className="block text-[11px] font-medium text-[var(--text-primary)]">Workflow name</label>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Periodic Maintenance Scan"
              className="mt-1 w-full rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-3 py-1.5 text-xs text-[var(--text-primary)]"
            />
          </div>

          <div>
            <label className="block text-[11px] font-medium text-[var(--text-primary)]">Description</label>
            <input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="What this rule checks or logs..."
              className="mt-1 w-full rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-3 py-1.5 text-xs text-[var(--text-primary)]"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-[11px] font-medium text-[var(--text-primary)]">Trigger type</label>
              <select
                value={triggerType}
                onChange={(e) => setTriggerType(e.target.value as AutomationTriggerType)}
                className="mt-1 w-full rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
              >
                <option value="manual">Manual only</option>
                <option value="in-app-interval">In-app schedule</option>
                <option value="system-condition">System threshold condition</option>
                <option value="oracle-event">ORACLE event</option>
              </select>
            </div>

            {triggerType === 'in-app-interval' && (
              <div>
                <label className="block text-[11px] font-medium text-[var(--text-primary)]">Every (minutes)</label>
                <input
                  type="number"
                  min={1}
                  max={1440}
                  value={intervalMinutes}
                  onChange={(e) => setIntervalMinutes(Number(e.target.value) || 15)}
                  className="mt-1 w-full rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-2.5 py-1.5 font-mono-tabular text-xs text-[var(--text-primary)]"
                />
              </div>
            )}

            {triggerType === 'system-condition' && (
              <>
                <div>
                  <label className="block text-[11px] font-medium text-[var(--text-primary)]">Condition metric</label>
                  <select
                    value={conditionMetric}
                    onChange={(e) => setConditionMetric(e.target.value as AutomationConditionMetric)}
                    className="mt-1 w-full rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
                  >
                    <option value="cpu-high">CPU &gt;= threshold</option>
                    <option value="memory-high">Memory &gt;= threshold</option>
                    <option value="storage-high">Storage &gt;= threshold</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-[var(--text-primary)]">Threshold (%)</label>
                  <input
                    type="number"
                    min={50}
                    max={98}
                    value={thresholdPercent}
                    onChange={(e) => setThresholdPercent(Number(e.target.value) || 85)}
                    className="mt-1 w-full rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-2.5 py-1.5 font-mono-tabular text-xs text-[var(--text-primary)]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-[var(--text-primary)]">Cooldown (min)</label>
                  <input
                    type="number"
                    min={1}
                    max={240}
                    value={cooldownMinutes}
                    onChange={(e) => setCooldownMinutes(Number(e.target.value) || 10)}
                    className="mt-1 w-full rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-2.5 py-1.5 font-mono-tabular text-xs text-[var(--text-primary)]"
                  />
                </div>
              </>
            )}

            {triggerType === 'oracle-event' && (
              <div>
                <label className="block text-[11px] font-medium text-[var(--text-primary)]">Event source</label>
                <select
                  value={eventKind}
                  onChange={(e) => setEventKind(e.target.value as AutomationOracleEventKind)}
                  className="mt-1 w-full rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
                >
                  <option value="maintenance-completed">Maintenance cleanup completed</option>
                  <option value="focus-session-completed">Focus session completed</option>
                  <option value="alert-triggered">System alert triggered</option>
                </select>
              </div>
            )}
          </div>

          <div>
            <label className="block text-[11px] font-medium text-[var(--text-primary)]">Allowlisted action</label>
            <select
              value={selectedActionId}
              onChange={(e) => handleActionSelect(e.target.value)}
              className="mt-1 w-full rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
            >
              {registry.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label} [{item.riskTier}]
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-[var(--text-primary)]">Parameters JSON</label>
            <textarea
              rows={2}
              value={actionParamText}
              onChange={(e) => setActionParamText(e.target.value)}
              className="mt-1 w-full rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-3 py-1.5 font-mono-tabular text-[11px] text-[var(--text-primary)]"
            />
          </div>

          <button
            type="submit"
            disabled={!isElectron || creating || !name.trim()}
            className="w-full rounded bg-[var(--accent)] px-4 py-2 text-xs font-medium text-[var(--accent-contrast)] hover:bg-[var(--accent-secondary)] disabled:opacity-45"
          >
            {isElectron
              ? creating
                ? 'Saving workflow...'
                : 'Save automation workflow'
              : 'Workflow saving requires Windows Electron runtime'}
          </button>
        </form>

        {/* Workflows & Audit Runs */}
        <div className="space-y-5 lg:col-span-7">
          <section className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)]">
            <div className="border-b border-[var(--border-subtle)] px-4 py-3">
              <h3 className="text-xs font-semibold text-[var(--text-primary)]">
                Configured workflows {loading ? '· loading...' : ''}
              </h3>
            </div>
            {workflows.length === 0 ? (
              <p className="px-4 py-8 text-center text-xs text-[var(--text-secondary)]">
                No automation workflows configured yet.
              </p>
            ) : (
              <ul className="divide-y divide-[var(--border-subtle)]">
                {workflows.map((wf) => (
                  <li key={wf.id} className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-xs font-semibold text-[var(--text-primary)]">{wf.name}</p>
                        <span className="font-mono-tabular text-[10px] text-[var(--accent)]">
                          {wf.triggerType}
                        </span>
                        {wf.requiresManualApproval && (
                          <span className="font-mono-tabular text-[10px] text-[var(--status-warning)]">
                            manual-approval-required
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">{wf.description}</p>
                      <p className="mt-1 font-mono-tabular text-[10px] text-[var(--text-muted)]">
                        Actions: {wf.actions.map((a) => a.actionId).join(', ')} · Last: {wf.lastStatus}
                        {wf.nextRunAt ? ` · Next: ${formatTimestamp(wf.nextRunAt)}` : ''}
                      </p>
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      <label className="flex items-center gap-1.5 text-[11px] text-[var(--text-secondary)]">
                        <input
                          type="checkbox"
                          disabled={!isElectron}
                          checked={wf.enabled}
                          onChange={() => void handleToggle(wf)}
                          className="h-3.5 w-3.5 accent-[var(--accent)]"
                        />
                        <span>Enabled</span>
                      </label>
                      <button
                        type="button"
                        disabled={!isElectron}
                        onClick={() => void handleRunWorkflowClick(wf)}
                        className="inline-flex items-center gap-1 rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-primary)] hover:border-[var(--border-strong)] disabled:opacity-45"
                      >
                        <Play className="h-3 w-3" />
                        <span>Run now</span>
                      </button>
                      <button
                        type="button"
                        disabled={!isElectron}
                        onClick={() => setConfirmDeleteWorkflow(wf)}
                        aria-label="Delete workflow"
                        className="rounded p-1 text-[var(--text-muted)] hover:text-[var(--status-error)]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)]">
            <div className="border-b border-[var(--border-subtle)] px-4 py-3">
              <h3 className="text-xs font-semibold text-[var(--text-primary)]">Execution Run History</h3>
            </div>
            <ul className="oracle-scroll max-h-[260px] divide-y divide-[var(--border-subtle)] overflow-y-auto">
              {runs.length === 0 ? (
                <li className="px-4 py-8 text-center text-xs text-[var(--text-secondary)]">
                  No automation runs recorded yet.
                </li>
              ) : (
                runs.map((run) => (
                  <li key={run.id} className="px-4 py-3 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5 font-medium text-[var(--text-primary)]">
                        <CheckCircle2 className="h-3.5 w-3.5 text-[var(--accent)]" />
                        <span>{run.workflowName}</span>
                      </span>
                      <span className="font-mono-tabular text-[10px] text-[var(--text-muted)]">
                        {run.triggerSource} · {run.status} · {formatTimestamp(run.startedAt)}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] text-[var(--text-secondary)]">{run.summary}</p>
                  </li>
                ))
              )}
            </ul>
          </section>
        </div>
      </div>

      {/* Confirmation for manual/pending sensitive or destructive workflow runs */}
      <ConfirmDialog
        open={Boolean(runConfirmationTarget)}
        title={`Confirm workflow execution: ${
          runConfirmationTarget?.workflow?.name ?? runConfirmationTarget?.pendingRun?.workflowName ?? ''
        }`}
        description="This workflow includes sensitive or destructive allowlisted actions that require explicit confirmation before running."
        confirmLabel="Confirm & run workflow"
        destructive={Boolean(runConfirmationTarget?.destructive)}
        onCancel={() => setRunConfirmationTarget(null)}
        onConfirm={() => void handleConfirmRunModal()}
      >
        {runConfirmationTarget?.destructive && (
          <label className="mt-3 flex items-start gap-2 rounded border border-[var(--status-error)]/40 bg-[var(--status-error)]/10 p-3 text-xs text-[var(--status-error)]">
            <input
              type="checkbox"
              checked={destructiveAck}
              onChange={(e) => setDestructiveAck(e.target.checked)}
              className="mt-0.5 h-3.5 w-3.5 accent-[var(--status-error)]"
            />
            <span>
              <AlertTriangle className="mr-1 inline h-3.5 w-3.5" />
              Secondary destructive confirmation: I approve running permanent cleanup or state-changing actions.
            </span>
          </label>
        )}
      </ConfirmDialog>

      <ConfirmDialog
        open={Boolean(confirmDeleteWorkflow)}
        title="Delete automation workflow?"
        description={`Delete "${confirmDeleteWorkflow?.name ?? ''}"? Past audit run logs remain preserved.`}
        confirmLabel="Delete workflow"
        destructive
        onCancel={() => setConfirmDeleteWorkflow(null)}
        onConfirm={() => void handleDelete()}
      />
    </div>
  );
}
