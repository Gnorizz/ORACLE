import React from 'react';
import { Check, Layers, Sparkles, X } from 'lucide-react';
import type { SimulationComparisonResult, SimulationScenarioRecord } from '../../types/oracle';

interface SimulationCompareModalProps {
  comparisonResult: SimulationComparisonResult;
  onClose: () => void;
  onSelectScenario: (scenario: SimulationScenarioRecord) => void;
}

export function SimulationCompareModal({
  comparisonResult,
  onClose,
  onSelectScenario,
}: SimulationCompareModalProps): React.ReactElement {
  const { scenarios, comparisonSummary, metricComparisons, tradeOffMatrix } = comparisonResult;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      <div className="flex max-h-[85vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-6 py-4">
          <div className="flex items-center gap-2.5">
            <Layers className="h-5 w-5 text-[var(--accent)]" />
            <div>
              <h2 className="text-sm font-bold text-[var(--text-primary)]">
                Side-by-Side Scenario Comparison
              </h2>
              <p className="text-xs text-[var(--text-secondary)]">
                Evaluating {scenarios.length} saved scenario(s).
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close comparison"
            className="cursor-pointer rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-card)] hover:text-[var(--text-primary)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Content */}
        <div className="oracle-scroll flex-1 space-y-6 overflow-y-auto p-6">
          <div className="flex items-start gap-3 rounded-lg border border-[var(--accent)]/30 bg-[var(--accent-soft)] p-3.5 text-xs text-[var(--text-primary)]">
            <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent)]" />
            <div>
              <span className="font-semibold text-[var(--accent)]">Summary:</span>{' '}
              {comparisonSummary}
            </div>
          </div>

          {/* Metric Comparison Table */}
          <div className="overflow-x-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)]">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)]">
                  <th className="w-48 p-3 font-semibold text-[var(--text-muted)]">Metric</th>
                  <th className="p-3 font-semibold text-[var(--text-muted)]">Baseline</th>
                  {scenarios.map((sc) => (
                    <th key={sc.id} className="p-3 font-semibold text-[var(--text-primary)]">
                      <div className="max-w-[160px] truncate">{sc.title}</div>
                      <div className="text-[10px] font-normal uppercase text-[var(--text-muted)]">
                        {sc.scenarioType}
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {metricComparisons.map((row) => (
                  <tr key={row.metricName}>
                    <td className="p-3 font-medium text-[var(--text-primary)]">{row.metricName}</td>
                    <td className="p-3 font-mono-tabular text-[var(--text-secondary)]">
                      {row.baselineValue}
                    </td>
                    {scenarios.map((sc) => (
                      <td key={sc.id} className="p-3 font-mono-tabular text-[var(--text-primary)]">
                        <span>{row.valuesByScenarioId[sc.id] ?? '—'}</span>
                        <span className="ml-1.5 text-[10px] capitalize text-[var(--text-muted)]">
                          ({row.confidenceByScenarioId[sc.id] ?? 'cautious'})
                        </span>
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Trade-off Matrix */}
          {tradeOffMatrix.length > 0 && (
            <div className="overflow-x-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)]">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)]">
                    <th className="p-3 font-semibold text-[var(--text-muted)]">Scenario</th>
                    <th className="p-3 font-semibold text-[var(--text-muted)]">Primary Benefit</th>
                    <th className="p-3 font-semibold text-[var(--text-muted)]">Primary Risk</th>
                    <th className="p-3 font-semibold text-[var(--text-muted)]">Confidence</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {tradeOffMatrix.map((row) => (
                    <tr key={row.scenarioId}>
                      <td className="p-3 font-semibold text-[var(--text-primary)]">{row.title}</td>
                      <td className="p-3 text-[var(--text-secondary)]">{row.primaryBenefit}</td>
                      <td className="p-3 text-[var(--text-secondary)]">{row.primaryRisk}</td>
                      <td className="p-3 capitalize text-[var(--text-primary)]">{row.confidence}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-6 py-3.5">
          <span className="text-xs text-[var(--text-muted)]">
            Select a scenario to inspect full details.
          </span>
          <div className="flex flex-wrap items-center gap-2">
            {scenarios.map((sc) => (
              <button
                key={sc.id}
                type="button"
                onClick={() => {
                  onSelectScenario(sc);
                  onClose();
                }}
                className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--border-default)] bg-[var(--bg-card)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--border-strong)]"
              >
                <Check className="h-3 w-3" />
                <span>Open &ldquo;{sc.title.slice(0, 18)}&rdquo;</span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
