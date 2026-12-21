import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Play,
  ShieldCheck,
  TerminalSquare,
  Trash2,
} from 'lucide-react';
import { useOracle } from '../../app/providers/OracleProvider';
import { ConfirmDialog } from '../../components/common/ConfirmDialog';
import { oracleClient } from '../../services/oracleClient';
import type {
  CommandActionDefinition,
  CommandActionRiskTier,
  CommandExecutionRecord,
  CommandPlanRecord,
} from '../../types/oracle';
import { formatTimestamp } from '../../utils/format';

function riskTone(tier: CommandActionRiskTier): string {
  switch (tier) {
    case 'destructive':
      return 'text-[var(--status-error)]';
    case 'sensitive':
      return 'text-[var(--status-warning)]';
    case 'low-risk':
      return 'text-[var(--accent)]';
    default:
      return 'text-[var(--status-success)]';
  }
}

export function CommandArchitectPanel({ initialPrompt }: { initialPrompt?: string | null }) {
  const { isElectron, settings, navigate, refreshActivity, showToast } = useOracle();
  const [intention, setIntention] = useState(initialPrompt ?? '');
  const [useAi, setUseAi] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [executing, setExecuting] = useState(false);
  const [registry, setRegistry] = useState<CommandActionDefinition[]>([]);
  const [plans, setPlans] = useState<CommandPlanRecord[]>([]);
  const [executions, setExecutions] = useState<CommandExecutionRecord[]>([]);
  const [activePlan, setActivePlan] = useState<CommandPlanRecord | null>(null);
  const [lastExecution, setLastExecution] = useState<CommandExecutionRecord | null>(null);
  const [confirmExecuteOpen, setConfirmExecuteOpen] = useState(false);
  const [destructiveAck, setDestructiveAck] = useState(false);
  const [confirmDeletePlan, setConfirmDeletePlan] = useState<CommandPlanRecord | null>(null);

  const aiAllowed =
    isElectron &&
    settings.ai.provider !== 'none' &&
    !(settings.privacy.localOnlyMode && settings.ai.provider === 'gemini');

  useEffect(() => {
    if (initialPrompt) {
      setIntention(initialPrompt);
    }
  }, [initialPrompt]);

  const loadAll = useCallback(async () => {
    const [reg, savedPlans, execs] = await Promise.all([
      oracleClient.commandArchitect.getRegistry(),
      oracleClient.commandArchitect.listPlans(30),
      oracleClient.commandArchitect.listExecutions(30),
    ]);
    setRegistry(reg);
    setPlans(savedPlans);
    setExecutions(execs);
    setActivePlan((prev) => {
      if (prev) {
        const refreshed = savedPlans.find((p) => p.id === prev.id);
        if (refreshed) return refreshed;
      }
      return savedPlans[0] ?? null;
    });
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = intention.trim();
    if (!trimmed || generating) return;
    setGenerating(true);
    setLastExecution(null);
    try {
      const plan = await oracleClient.commandArchitect.generatePlan({
        intention: trimmed,
        useAi: useAi && aiAllowed,
      });
      setActivePlan(plan);
      setPlans((prev) => [plan, ...prev.filter((p) => p.id !== plan.id)]);
      showToast('Command plan generated for review.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to generate command plan.', 'error');
    } finally {
      setGenerating(false);
    }
  };

  const handleToggleStepSkip = async (stepId: string) => {
    if (!activePlan) return;
    const nextSkipped = activePlan.steps
      .map((s) => (s.stepId === stepId ? !s.skipped : s.skipped))
      .map((skipped, i) => (skipped ? activePlan.steps[i].stepId : null))
      .filter((id): id is string => id !== null);

    if (!isElectron) {
      setActivePlan({
        ...activePlan,
        steps: activePlan.steps.map((s) =>
          s.stepId === stepId ? { ...s, skipped: !s.skipped } : s
        ),
      });
      return;
    }

    const updated = await oracleClient.commandArchitect.updatePlanSteps({
      planId: activePlan.id,
      skippedStepIds: nextSkipped,
    });
    setActivePlan(updated);
    setPlans((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
  };

  const activeSteps = (activePlan?.steps ?? []).filter((s) => !s.skipped);
  const hasDestructiveStep = activeSteps.some((s) => s.riskTier === 'destructive');
  const needsSecondaryDestructiveConfirm =
    hasDestructiveStep && settings.ai.requireConfirmationForDestructive;

  const handleExecuteConfirmed = async () => {
    if (!activePlan) return;
    if (hasDestructiveStep && !destructiveAck) {
      showToast('Tick secondary confirmation for destructive actions before proceeding.', 'warning');
      return;
    }
    setConfirmExecuteOpen(false);
    setExecuting(true);
    try {
      const exec = await oracleClient.commandArchitect.executePlan({
        planId: activePlan.id,
        confirmed: true,
        destructiveConfirmed: hasDestructiveStep ? destructiveAck : false,
      });
      setLastExecution(exec);
      setDestructiveAck(false);
      await loadAll();
      await refreshActivity();
      showToast(
        `Execution ${exec.status}: ${exec.stepsSucceeded} succeeded, ${exec.stepsSkipped} skipped, ${exec.stepsFailed} failed.`,
        exec.status === 'completed' ? 'success' : exec.status === 'partial' ? 'warning' : 'error'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Execution failed.', 'error');
    } finally {
      setExecuting(false);
    }
  };

  const handleDeletePlan = async () => {
    if (!confirmDeletePlan) return;
    await oracleClient.commandArchitect.deletePlan(confirmDeletePlan.id);
    const remaining = plans.filter((p) => p.id !== confirmDeletePlan.id);
    setPlans(remaining);
    if (activePlan?.id === confirmDeletePlan.id) {
      setActivePlan(remaining[0] ?? null);
    }
    setConfirmDeletePlan(null);
    showToast('Plan removed.', 'info');
  };

  return (
    <div className="space-y-6">
      {/* Planner Form */}
      <form
        onSubmit={(e) => void handleGenerate(e)}
        className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] p-5"
      >
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
              <TerminalSquare className="h-4 w-4 text-[var(--accent)]" />
              <span>Command Architect</span>
            </h2>
            <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
              Translates plain-English intentions into strictly allowlisted steps. No shell, PowerShell injection, or unapproved execution is ever permitted.
            </p>
          </div>
          <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
            <input
              type="checkbox"
              disabled={!aiAllowed || generating}
              checked={useAi && aiAllowed}
              onChange={(e) => setUseAi(e.target.checked)}
              className="h-3.5 w-3.5 accent-[var(--accent)]"
            />
            <span>Use configured AI planner</span>
          </label>
        </div>

        <div className="mt-4 flex flex-col gap-2.5 sm:flex-row">
          <input
            value={intention}
            onChange={(e) => setIntention(e.target.value)}
            placeholder="e.g. Run disk maintenance scan, check gateway reachability, or create a backup review task..."
            className="flex-1 rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-3.5 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
          />
          <button
            type="submit"
            disabled={generating || !intention.trim()}
            className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded bg-[var(--accent)] px-4 py-2 text-xs font-medium text-[var(--accent-contrast)] hover:bg-[var(--accent-secondary)] disabled:opacity-45"
          >
            <span>{generating ? 'Planning...' : 'Generate preview plan'}</span>
          </button>
        </div>
      </form>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Saved Plans Rail */}
        <aside className="flex flex-col rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] lg:col-span-3">
          <div className="border-b border-[var(--border-subtle)] px-4 py-3">
            <h3 className="text-xs font-semibold text-[var(--text-primary)]">Saved plans</h3>
            <p className="text-[11px] text-[var(--text-muted)]">{plans.length} plan(s)</p>
          </div>
          <div className="oracle-scroll max-h-[420px] flex-1 overflow-y-auto">
            {plans.length === 0 ? (
              <p className="px-4 py-8 text-center text-xs text-[var(--text-secondary)]">
                Generate a plan above to inspect steps before running.
              </p>
            ) : (
              <ul className="divide-y divide-[var(--border-subtle)]">
                {plans.map((plan) => (
                  <li
                    key={plan.id}
                    className={`flex items-start justify-between gap-2 px-3 py-2.5 ${
                      activePlan?.id === plan.id ? 'bg-[var(--accent-soft)]' : 'hover:bg-[var(--bg-elevated)]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setActivePlan(plan);
                        setLastExecution(null);
                      }}
                      className="min-w-0 flex-1 text-left"
                    >
                      <p className="truncate text-xs font-medium text-[var(--text-primary)]">
                        {plan.title}
                      </p>
                      <p className="mt-0.5 font-mono-tabular text-[10px] text-[var(--text-muted)]">
                        {plan.status} · {plan.steps.length} step(s)
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeletePlan(plan)}
                      aria-label="Delete plan"
                      className="shrink-0 rounded p-1 text-[var(--text-muted)] hover:text-[var(--status-error)]"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </aside>

        {/* Active Plan Preview & Execution */}
        <section className="flex flex-col rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] p-5 lg:col-span-6">
          {!activePlan ? (
            <div className="flex min-h-[260px] flex-col items-center justify-center text-center">
              <ShieldCheck className="h-6 w-6 text-[var(--accent)]" />
              <p className="mt-2 text-xs font-medium text-[var(--text-primary)]">
                No command plan selected
              </p>
              <p className="mt-1 max-w-sm text-[11px] text-[var(--text-secondary)]">
                Describe an administrative goal above. ORACLE maps your request strictly to verified actions you can inspect, skip, or confirm.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-col gap-2 border-b border-[var(--border-subtle)] pb-4 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <div className="flex items-center gap-2 font-mono-tabular text-[10px] uppercase text-[var(--accent)]">
                    <span>{activePlan.sourceMode}</span>
                    <span>·</span>
                    <span>{activePlan.status}</span>
                  </div>
                  <h3 className="mt-1 text-sm font-semibold text-[var(--text-primary)]">
                    {activePlan.title}
                  </h3>
                  <p className="mt-0.5 text-xs text-[var(--text-secondary)]">{activePlan.summary}</p>
                </div>

                <button
                  type="button"
                  disabled={!isElectron || executing || activeSteps.length === 0}
                  onClick={() => {
                    setDestructiveAck(false);
                    setConfirmExecuteOpen(true);
                  }}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded bg-[var(--accent)] px-3.5 py-2 text-xs font-medium text-[var(--accent-contrast)] hover:bg-[var(--accent-secondary)] disabled:opacity-45"
                >
                  <Play className="h-3.5 w-3.5" />
                  <span>{executing ? 'Running...' : 'Review & execute'}</span>
                </button>
              </div>

              {activePlan.warnings.length > 0 && (
                <div className="rounded border border-[var(--status-warning)]/40 bg-[var(--status-warning)]/10 p-3 text-xs text-[var(--status-warning)]">
                  {activePlan.warnings.map((w, i) => (
                    <p key={i}>• {w}</p>
                  ))}
                </div>
              )}

              <ol className="space-y-2.5">
                {activePlan.steps.map((step) => (
                  <li
                    key={step.stepId}
                    className={`rounded border p-3.5 transition-opacity ${
                      step.skipped
                        ? 'border-[var(--border-subtle)] bg-[var(--bg-secondary)]/40 opacity-60'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-secondary)]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2 font-mono-tabular text-[10px]">
                          <span className="text-[var(--text-muted)]">Step {step.order}</span>
                          <span className={`font-semibold uppercase ${riskTone(step.riskTier)}`}>
                            {step.riskTier}
                          </span>
                          <span className="text-[var(--text-muted)]">· {step.reversibility}</span>
                        </div>
                        <p className="mt-1 text-xs font-semibold text-[var(--text-primary)]">
                          {step.actionLabel}{' '}
                          <span className="font-mono-tabular text-[10px] font-normal text-[var(--text-muted)]">
                            ({step.actionId})
                          </span>
                        </p>
                        <p className="mt-1 text-[11px] text-[var(--text-secondary)]">
                          {step.expectedOutcome}
                        </p>
                        <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                          Rationale: {step.rationale}
                        </p>
                      </div>

                      {step.canSkip && (
                        <label className="flex shrink-0 items-center gap-1.5 text-[11px] text-[var(--text-secondary)]">
                          <input
                            type="checkbox"
                            checked={!step.skipped}
                            onChange={() => void handleToggleStepSkip(step.stepId)}
                            className="h-3.5 w-3.5 accent-[var(--accent)]"
                          />
                          <span>Include</span>
                        </label>
                      )}
                    </div>
                  </li>
                ))}
              </ol>

              {lastExecution && (
                <div className="rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] p-4">
                  <div className="flex items-center justify-between">
                    <p className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
                      <CheckCircle2 className="h-3.5 w-3.5 text-[var(--accent)]" />
                      <span>Execution summary ({lastExecution.status})</span>
                    </p>
                    <span className="font-mono-tabular text-[10px] text-[var(--text-muted)]">
                      {formatTimestamp(lastExecution.completedAt)}
                    </span>
                  </div>
                  <ul className="mt-2.5 space-y-2 text-xs">
                    {lastExecution.stepResults.map((res, idx) => (
                      <li
                        key={`${res.stepId}-${idx}`}
                        className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-2"
                      >
                        <div>
                          <span
                            className={`mr-2 font-mono-tabular text-[10px] uppercase ${
                              res.status === 'succeeded'
                                ? 'text-[var(--status-success)]'
                                : res.status === 'skipped'
                                ? 'text-[var(--text-muted)]'
                                : 'text-[var(--status-error)]'
                            }`}
                          >
                            {res.status}
                          </span>
                          <span className="text-[var(--text-primary)]">{res.message}</span>
                        </div>
                        {res.navigateTo && (
                          <button
                            type="button"
                            onClick={() => navigate(res.navigateTo!)}
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--accent)] hover:underline"
                          >
                            <span>Open {res.navigateTo}</span>
                            <ArrowUpRight className="h-3 w-3" />
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </section>

        {/* Approved Registry & Execution History */}
        <aside className="flex flex-col space-y-4 lg:col-span-3">
          <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)]">
            <div className="border-b border-[var(--border-subtle)] px-4 py-3">
              <h3 className="text-xs font-semibold text-[var(--text-primary)]">
                Allowlisted Actions ({registry.length})
              </h3>
              <p className="text-[11px] text-[var(--text-muted)]">
                Only actions below can be planned
              </p>
            </div>
            <ul className="oracle-scroll max-h-[220px] divide-y divide-[var(--border-subtle)] overflow-y-auto">
              {registry.map((act) => (
                <li key={act.id} className="px-4 py-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-medium text-[var(--text-primary)]">{act.label}</p>
                    <span className={`font-mono-tabular text-[10px] ${riskTone(act.riskTier)}`}>
                      {act.riskTier}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[10px] text-[var(--text-muted)]">{act.id}</p>
                </li>
              ))}
            </ul>
          </div>

          <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)]">
            <div className="border-b border-[var(--border-subtle)] px-4 py-3">
              <h3 className="text-xs font-semibold text-[var(--text-primary)]">Execution Audit Log</h3>
            </div>
            <ul className="oracle-scroll max-h-[200px] divide-y divide-[var(--border-subtle)] overflow-y-auto">
              {executions.length === 0 ? (
                <li className="px-4 py-6 text-center text-xs text-[var(--text-secondary)]">
                  No plans executed yet.
                </li>
              ) : (
                executions.map((ex) => (
                  <li key={ex.id} className="px-4 py-2.5 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-mono-tabular text-[10px] uppercase text-[var(--accent)]">
                        {ex.status}
                      </span>
                      <span className="font-mono-tabular text-[10px] text-[var(--text-muted)]">
                        {formatTimestamp(ex.startedAt)}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
                      {ex.stepsSucceeded} ok · {ex.stepsSkipped} skipped · {ex.stepsFailed} failed
                    </p>
                  </li>
                ))
              )}
            </ul>
          </div>
        </aside>
      </div>

      {/* Confirmation Modal */}
      <ConfirmDialog
        open={confirmExecuteOpen}
        title={`Execute "${activePlan?.title ?? 'Command plan'}"?`}
        description={`Runs ${activeSteps.length} selected step(s) sequentially through ORACLE main-process allowlist validators.${
          hasDestructiveStep
            ? ' WARNING: This plan contains destructive or permanent actions.'
            : ''
        }`}
        confirmLabel="Confirm & run steps"
        destructive={hasDestructiveStep}
        onCancel={() => setConfirmExecuteOpen(false)}
        onConfirm={() => void handleExecuteConfirmed()}
      >
        {hasDestructiveStep && (
          <label className="mt-3 flex items-start gap-2 rounded border border-[var(--status-error)]/40 bg-[var(--status-error)]/10 p-3 text-xs text-[var(--status-error)]">
            <input
              type="checkbox"
              checked={destructiveAck}
              onChange={(e) => setDestructiveAck(e.target.checked)}
              className="mt-0.5 h-3.5 w-3.5 accent-[var(--status-error)]"
            />
            <span>
              <AlertTriangle className="mr-1 inline h-3.5 w-3.5" />
              {needsSecondaryDestructiveConfirm
                ? 'Secondary confirmation: I understand permanent deletion/disruptive steps cannot be undone.'
                : 'Confirm execution of destructive step(s).'}
            </span>
          </label>
        )}
      </ConfirmDialog>

      <ConfirmDialog
        open={Boolean(confirmDeletePlan)}
        title="Delete saved command plan?"
        description={`Remove "${confirmDeletePlan?.title ?? ''}" from Command Architect history. Execution audit entries remain preserved.`}
        confirmLabel="Delete plan"
        destructive
        onCancel={() => setConfirmDeletePlan(null)}
        onConfirm={() => void handleDeletePlan()}
      />
    </div>
  );
}
