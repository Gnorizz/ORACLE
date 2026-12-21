import React, { useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BookmarkPlus,
  Bot,
  CheckCircle2,
  Cpu,
  HardDrive,
  Info,
  Power,
  RotateCcw,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import type {
  SimulationAiExplanationResult,
  SimulationModelOutputs,
  SimulationScenarioRecord,
  SimulationScenarioType,
} from '../../types/oracle';
import {
  formatBytes,
  formatPercent,
  getConfidenceBadgeMeta,
  getScenarioTypeMeta,
} from './simulationUtils';

interface SimulationResultsPanelProps {
  outputs: SimulationModelOutputs;
  scenarioType: SimulationScenarioType;
  scenarioTitle: string;
  scenarioDescription: string;
  savedScenarioId: string | null;
  onSaveScenario: (title: string, description: string) => Promise<SimulationScenarioRecord>;
  onHandOffToCommandArchitect: (handoff: SimulationModelOutputs['commandArchitectHandoff']) => void;
  onRequestAiExplanation: (scenarioId: string) => Promise<SimulationAiExplanationResult>;
  onBackToBuilder: () => void;
  isSaving: boolean;
}

export function SimulationResultsPanel({
  outputs,
  scenarioType,
  scenarioTitle,
  scenarioDescription,
  savedScenarioId,
  onSaveScenario,
  onHandOffToCommandArchitect,
  onRequestAiExplanation,
  onBackToBuilder,
  isSaving,
}: SimulationResultsPanelProps): React.ReactElement {
  const [saveTitle, setSaveTitle] = useState(scenarioTitle);
  const [saveDesc, setSaveDesc] = useState(scenarioDescription);
  const [showSaveModal, setShowSaveModal] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [activeSavedId, setActiveSavedId] = useState<string | null>(savedScenarioId);

  const [aiExplanation, setAiExplanation] = useState<SimulationAiExplanationResult | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);
  const [isAiLoading, setIsAiLoading] = useState(false);

  const mem = outputs.metrics.memory;
  const cpu = outputs.metrics.cpu;
  const storage = outputs.metrics.storage;
  const startup = outputs.metrics.startup;
  const conf = outputs.confidence;
  const handoff = outputs.commandArchitectHandoff;
  const confMeta = getConfidenceBadgeMeta(conf.overall);
  const typeMeta = getScenarioTypeMeta(scenarioType);

  const ramDelta =
    mem.proposedUsagePercent !== null && mem.currentUsagePercent !== null
      ? Math.round((mem.proposedUsagePercent - mem.currentUsagePercent) * 10) / 10
      : null;

  const primaryVol = storage.affectedVolumes[0] ?? null;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!saveTitle.trim()) return;
    setSaveError(null);
    try {
      const saved = await onSaveScenario(saveTitle.trim(), saveDesc.trim());
      setActiveSavedId(saved.id);
      setShowSaveModal(false);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Failed to save scenario.');
    }
  };

  const handleAiDeepDive = async () => {
    setAiError(null);
    setIsAiLoading(true);
    try {
      let targetId = activeSavedId;
      if (!targetId) {
        const saved = await onSaveScenario(scenarioTitle.trim() || 'Simulation', scenarioDescription.trim());
        targetId = saved.id;
        setActiveSavedId(targetId);
      }
      const res = await onRequestAiExplanation(targetId);
      setAiExplanation(res);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Failed to generate explanation.');
    } finally {
      setIsAiLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Banner */}
      <div className="flex flex-col justify-between gap-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-5 sm:flex-row sm:items-center">
        <div>
          <div className="mb-1 flex flex-wrap items-center gap-2">
            <span className="rounded bg-[var(--accent-soft)] px-2 py-0.5 text-[11px] font-semibold text-[var(--accent)]">
              {typeMeta.label}
            </span>
            <div
              className={`flex items-center gap-1.5 rounded border px-2 py-0.5 text-[11px] font-semibold ${confMeta.bgClass} ${confMeta.textClass} ${confMeta.borderClass}`}
            >
              <span>{confMeta.label}</span>
              <span className="font-mono-tabular">({conf.scorePercent}%)</span>
            </div>
          </div>
          <h2 className="text-lg font-bold text-[var(--text-primary)]">{scenarioTitle}</h2>
          {scenarioDescription && (
            <p className="mt-0.5 text-xs text-[var(--text-secondary)]">{scenarioDescription}</p>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={onBackToBuilder}
            className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--border-default)] bg-[var(--bg-elevated)] px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Adjust Inputs
          </button>
          <button
            type="button"
            onClick={() => setShowSaveModal(true)}
            className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--border-default)] bg-[var(--bg-elevated)] px-3.5 py-1.5 text-xs font-semibold text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-secondary)]"
          >
            <BookmarkPlus className="h-3.5 w-3.5" />
            {activeSavedId ? 'Saved' : 'Save Scenario'}
          </button>
        </div>
      </div>

      {/* KPI Comparison Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {/* RAM */}
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4">
          <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
            <span className="flex items-center gap-1.5 font-medium">
              <Cpu className="h-3.5 w-3.5 text-[var(--accent)]" />
              Projected RAM
            </span>
            {ramDelta !== null && (
              <span
                className={`font-mono-tabular text-xs font-semibold ${
                  ramDelta < 0
                    ? 'text-[var(--status-success)]'
                    : ramDelta > 0
                      ? 'text-[var(--status-error)]'
                      : 'text-[var(--text-muted)]'
                }`}
              >
                {ramDelta > 0 ? `+${ramDelta.toFixed(1)}%` : `${ramDelta.toFixed(1)}%`}
              </span>
            )}
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="font-mono-tabular text-2xl font-bold text-[var(--text-primary)]">
              {formatPercent(mem.proposedUsagePercent)}
            </span>
            {mem.currentUsagePercent !== null && (
              <span className="font-mono-tabular text-xs text-[var(--text-muted)] line-through">
                {formatPercent(mem.currentUsagePercent)}
              </span>
            )}
          </div>
          <div className="mt-2 text-[11px] text-[var(--text-secondary)]">
            {mem.estimatedReclaimableBytesMax > 0
              ? `Est. band: ${formatBytes(mem.estimatedReclaimableBytesMin)} – ${formatBytes(mem.estimatedReclaimableBytesMax)}`
              : mem.reclaimableUncertaintyNote}
          </div>
        </div>

        {/* Storage */}
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4">
          <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
            <span className="flex items-center gap-1.5 font-medium">
              <HardDrive className="h-3.5 w-3.5 text-[var(--accent)]" />
              {primaryVol ? `Volume ${primaryVol.mount}` : 'Storage Impact'}
            </span>
            {primaryVol && (
              <span className="font-mono-tabular text-xs font-semibold text-[var(--text-secondary)]">
                {primaryVol.netChangeBytes < 0 ? '-' : '+'}
                {formatBytes(Math.abs(primaryVol.netChangeBytes))}
              </span>
            )}
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="font-mono-tabular text-2xl font-bold text-[var(--text-primary)]">
              {primaryVol ? formatPercent(primaryVol.proposedUsagePercent) : '—'}
            </span>
            {primaryVol && (
              <span className="font-mono-tabular text-xs text-[var(--text-muted)] line-through">
                {formatPercent(primaryVol.currentUsagePercent)}
              </span>
            )}
          </div>
          <div className="mt-2 text-[11px] text-[var(--text-secondary)]">
            {primaryVol
              ? primaryVol.warningThresholdBreached
                ? 'Remains at or above 85% warning threshold.'
                : 'Below 85% capacity warning threshold.'
              : 'No storage operations modeled.'}
          </div>
        </div>

        {/* Startup */}
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4">
          <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
            <span className="flex items-center gap-1.5 font-medium">
              <Power className="h-3.5 w-3.5 text-[var(--accent)]" />
              Startup Entries
            </span>
            {startup.disabledCount > 0 && (
              <span className="font-mono-tabular text-xs font-semibold text-[var(--status-success)]">
                -{startup.disabledCount}
              </span>
            )}
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="font-mono-tabular text-2xl font-bold text-[var(--text-primary)]">
              {startup.proposedEnabledCount}
            </span>
            <span className="text-xs text-[var(--text-muted)] line-through">
              {startup.currentEnabledCount} enabled
            </span>
          </div>
          <div className="mt-2 text-[11px] text-[var(--text-secondary)]">
            Impact tier:{' '}
            <span className="font-semibold capitalize text-[var(--text-primary)]">
              {startup.estimatedColdBootImpact}
            </span>
          </div>
        </div>

        {/* Confidence */}
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4">
          <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
            <span className="flex items-center gap-1.5 font-medium">
              <Sparkles className="h-3.5 w-3.5 text-[var(--accent)]" />
              Confidence Score
            </span>
            <span className="font-mono-tabular text-xs font-bold text-[var(--accent)]">
              {conf.scorePercent}%
            </span>
          </div>
          <div className="mt-2 text-xs font-semibold text-[var(--text-primary)]">{conf.summary}</div>
          <div className="mt-2 text-[10px] text-[var(--text-muted)]">
            {cpu.note}
          </div>
        </div>
      </div>

      {/* Modeled Metric Deltas */}
      {outputs.deltas.length > 0 && (
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-5">
          <h3 className="mb-3 text-sm font-semibold text-[var(--text-primary)]">
            Modeled Metric Deltas
          </h3>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--border-subtle)] text-[var(--text-muted)]">
                  <th className="py-2 pr-4 font-medium">Metric</th>
                  <th className="py-2 pr-4 font-medium">Current</th>
                  <th className="py-2 pr-4 font-medium">Proposed</th>
                  <th className="py-2 pr-4 font-medium">Delta</th>
                  <th className="py-2 font-medium">Confidence</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {outputs.deltas.map((d, idx) => (
                  <tr key={idx}>
                    <td className="py-2.5 pr-4 font-medium text-[var(--text-primary)]">
                      <div>{d.metric}</div>
                      {d.uncertaintyReason && (
                        <div className="mt-0.5 text-[10px] font-normal text-[var(--text-muted)]">
                          {d.uncertaintyReason}
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 pr-4 font-mono-tabular text-[var(--text-secondary)]">
                      {d.currentValue !== null ? `${d.currentValue} ${d.unit}` : '—'}
                    </td>
                    <td className="py-2.5 pr-4 font-mono-tabular font-semibold text-[var(--text-primary)]">
                      {d.proposedValue !== null ? `${d.proposedValue} ${d.unit}` : '—'}
                    </td>
                    <td className="py-2.5 pr-4 font-mono-tabular text-[var(--text-secondary)]">
                      {d.deltaValue !== null
                        ? `${d.deltaValue > 0 ? '+' : ''}${d.deltaValue} ${d.unit}`
                        : '—'}
                    </td>
                    <td className="py-2.5 capitalize text-[var(--text-secondary)]">{d.confidence}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Boot-time integrity notice */}
      <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-4 text-xs text-[var(--text-secondary)]">
        <div className="flex items-start gap-2.5">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent)]" />
          <div className="space-y-1">
            <span className="font-semibold text-[var(--text-primary)]">Measurement Integrity</span>
            <p className="text-[11px] leading-relaxed">{startup.bootTimeNotice}</p>
          </div>
        </div>
      </div>

      {/* Risks & Safety Warnings */}
      {outputs.risks.length > 0 && (
        <div className="space-y-3 rounded-xl border border-[var(--status-error)]/35 bg-[var(--status-error)]/10 p-5">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-[var(--status-error)]">
            <AlertTriangle className="h-4 w-4" />
            Risk Evaluations ({outputs.risks.length})
          </h3>
          <div className="space-y-2">
            {outputs.risks.map((risk) => (
              <div
                key={risk.id}
                className="rounded-lg border border-[var(--status-error)]/25 bg-[var(--bg-card)] p-3 text-xs"
              >
                <div className="flex items-center gap-2">
                  <span className="rounded bg-[var(--status-error)]/15 px-1.5 py-0.5 text-[10px] font-bold uppercase text-[var(--status-error)]">
                    {risk.severity}
                  </span>
                  <span className="font-semibold text-[var(--text-primary)]">{risk.title}</span>
                </div>
                <p className="mt-1 text-[11px] leading-relaxed text-[var(--text-secondary)]">
                  {risk.detail}
                </p>
                <p className="mt-1 text-[11px] text-[var(--text-muted)]">
                  Mitigation: {risk.mitigation}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Assumptions & Limitations */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4">
          <h4 className="mb-2 flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)]">
            <ShieldAlert className="h-3.5 w-3.5 text-[var(--accent)]" />
            Assumptions
          </h4>
          <ul className="space-y-1.5 text-[11px] text-[var(--text-secondary)]">
            {outputs.assumptions.map((a, idx) => (
              <li key={idx} className="flex items-start gap-2">
                <span className="text-[var(--accent)]">&bull;</span>
                <span>{a}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4">
          <h4 className="mb-2 flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)]">
            <Info className="h-3.5 w-3.5 text-[var(--accent)]" />
            Limitations &amp; Missing Evidence
          </h4>
          <ul className="space-y-1 text-[11px] text-[var(--text-secondary)]">
            {outputs.limitations.map((l, idx) => (
              <li key={`l-${idx}`} className="flex items-start gap-1.5">
                <span className="text-[var(--accent)]">&bull;</span>
                <span>{l}</span>
              </li>
            ))}
            {conf.missingEvidence.map((m, idx) => (
              <li key={`m-${idx}`} className="flex items-start gap-1.5 text-[var(--status-warning)]">
                <span>&bull;</span>
                <span>Missing: {m}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>

      {/* Command Architect Handoff */}
      <div className="space-y-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-5">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
              <CheckCircle2 className="h-4 w-4 text-[var(--status-success)]" />
              Command Architect Handoff
            </h3>
            <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
              Prepare a reviewable action plan in ORACLE AI Command Architect without running anything automatically.
            </p>
          </div>

          {handoff.available && (
            <button
              type="button"
              onClick={() => onHandOffToCommandArchitect(handoff)}
              className="flex shrink-0 cursor-pointer items-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-[var(--accent-contrast)] transition-opacity hover:opacity-90"
            >
              <span>Open in Command Architect</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {handoff.unsupportedSimulationsNote && (
          <p className="rounded border border-[var(--status-warning)]/30 bg-[var(--status-warning)]/10 p-2.5 text-[11px] text-[var(--text-primary)]">
            {handoff.unsupportedSimulationsNote}
          </p>
        )}

        {handoff.suggestedIntentions.length > 0 && (
          <ul className="space-y-1 text-xs text-[var(--text-secondary)]">
            {handoff.suggestedIntentions.map((intent, idx) => (
              <li key={idx} className="flex items-center gap-2">
                <span className="font-mono text-[10px] text-[var(--accent)]">
                  [{handoff.actionIds[idx] ?? 'plan'}]
                </span>
                <span>{intent}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* ORACLE Intelligence Explanation */}
      <div className="space-y-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-5">
        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-2">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
            <Bot className="h-4 w-4 text-[var(--accent)]" />
            Analytical Explanation
          </h3>
          {!aiExplanation && (
            <button
              type="button"
              onClick={() => void handleAiDeepDive()}
              disabled={isAiLoading}
              className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--accent)]/40 bg-[var(--accent-soft)] px-3 py-1 text-xs font-semibold text-[var(--accent)] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Sparkles className="h-3.5 w-3.5" />
              {isAiLoading ? 'Analyzing...' : 'Explain Scenario'}
            </button>
          )}
        </div>

        {aiError && (
          <p className="rounded border border-[var(--status-error)]/30 bg-[var(--status-error)]/10 p-2.5 text-xs text-[var(--status-error)]">
            {aiError}
          </p>
        )}

        {aiExplanation ? (
          <div className="space-y-3 text-xs">
            <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3">
              <p className="whitespace-pre-line leading-relaxed text-[var(--text-primary)]">
                {aiExplanation.explanationText}
              </p>
              <p className="mt-2 text-[11px] text-[var(--text-muted)]">{aiExplanation.note}</p>
            </div>
            {aiExplanation.recommendations.length > 0 && (
              <ul className="space-y-1 text-[11px] text-[var(--text-secondary)]">
                {aiExplanation.recommendations.map((rec, i) => (
                  <li key={i} className="flex items-start gap-1.5">
                    <span className="text-[var(--accent)]">&bull;</span>
                    <span>{rec}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : (
          <p className="text-xs text-[var(--text-muted)]">
            Select &ldquo;Explain Scenario&rdquo; to save this run and generate a deterministic breakdown (with optional AI synthesis when configured and permitted by privacy settings).
          </p>
        )}
      </div>

      {/* Save Scenario Modal */}
      {showSaveModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
          <form
            onSubmit={(e) => void handleSave(e)}
            className="w-full max-w-md space-y-4 rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-6 shadow-2xl"
          >
            <h3 className="text-sm font-bold text-[var(--text-primary)]">Save Scenario</h3>
            <p className="text-xs text-[var(--text-secondary)]">
              Store this scenario for comparison and future review.
            </p>

            {saveError && (
              <p className="rounded border border-[var(--status-error)]/30 bg-[var(--status-error)]/10 p-2 text-xs text-[var(--status-error)]">
                {saveError}
              </p>
            )}

            <div>
              <label htmlFor="sim-save-title" className="mb-1 block text-xs font-medium text-[var(--text-muted)]">
                Title
              </label>
              <input
                id="sim-save-title"
                type="text"
                value={saveTitle}
                onChange={(e) => setSaveTitle(e.target.value)}
                required
                maxLength={120}
                className="w-full rounded-md border border-[var(--border-default)] bg-[var(--bg-card)] px-3 py-1.5 text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="sim-save-desc" className="mb-1 block text-xs font-medium text-[var(--text-muted)]">
                Description / Notes
              </label>
              <textarea
                id="sim-save-desc"
                value={saveDesc}
                onChange={(e) => setSaveDesc(e.target.value)}
                rows={3}
                maxLength={400}
                className="w-full rounded-md border border-[var(--border-default)] bg-[var(--bg-card)] px-3 py-1.5 text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowSaveModal(false)}
                className="cursor-pointer rounded-lg border border-[var(--border-default)] bg-[var(--bg-card)] px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSaving}
                className="cursor-pointer rounded-lg bg-[var(--accent)] px-4 py-1.5 text-xs font-semibold text-[var(--accent-contrast)] hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isSaving ? 'Saving...' : 'Save Scenario'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
