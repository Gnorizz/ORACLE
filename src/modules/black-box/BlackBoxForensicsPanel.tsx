import { useState } from 'react';
import { HelpCircle, Search, Sparkles } from 'lucide-react';
import type { BlackBoxAiInvestigationResult } from '../../types/oracle';
import { formatTimestamp } from '../../utils/format';

interface BlackBoxForensicsPanelProps {
  isElectron: boolean;
  aiAllowed: boolean;
  aiPolicyReason: string | null;
  analyzing: boolean;
  result: BlackBoxAiInvestigationResult | null;
  hasSelectedEvent: boolean;
  onInvestigate: (question: string, useAi: boolean) => Promise<void>;
}

const SUGGESTED_QUESTIONS = [
  'What changed before the latest high-severity event?',
  'Did any CPU or memory spikes align with alert triggers?',
  'Are there any recording gaps or missing telemetry in this range?',
];

export function BlackBoxForensicsPanel({
  isElectron,
  aiAllowed,
  aiPolicyReason,
  analyzing,
  result,
  hasSelectedEvent,
  onInvestigate,
}: BlackBoxForensicsPanelProps) {
  const [question, setQuestion] = useState(
    'What happened in this timeframe and what evidence supports it?'
  );
  const [useAi, setUseAi] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!question.trim()) return;
    await onInvestigate(question.trim(), useAi && aiAllowed);
  };

  return (
    <section
      aria-label="Black Box Forensic Intelligence"
      className="space-y-4 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] p-5"
    >
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="flex items-center gap-1.5 text-sm font-semibold text-[var(--text-primary)]">
            <Sparkles className="h-4 w-4 text-[var(--accent)]" />
            <span>Forensic Investigation Q&amp;A</span>
          </h2>
          <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
            Analyzes {hasSelectedEvent ? 'the selected event and ' : ''}your active timeline range.
            Separates observed facts, temporal correlations, cautious hypotheses, and missing evidence.
          </p>
        </div>
      </div>

      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-2.5">
        <div className="flex flex-col gap-2 sm:flex-row">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-[var(--text-muted)]" />
            <input
              type="text"
              value={question}
              maxLength={600}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Ask a forensic question about this time window..."
              className="w-full rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] py-1.5 pl-8 pr-3 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={!isElectron || analyzing || !question.trim()}
            className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded bg-[var(--accent)] px-3.5 py-1.5 text-xs font-medium text-[var(--accent-contrast)] hover:bg-[var(--accent-secondary)] disabled:opacity-45"
          >
            <span>{analyzing ? 'Analyzing...' : 'Investigate'}</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <div className="flex flex-wrap gap-1.5">
            {SUGGESTED_QUESTIONS.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => setQuestion(q)}
                className="rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)] px-2 py-1 text-[10px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
              >
                {q}
              </button>
            ))}
          </div>

          <label
            className="flex items-center gap-1.5 text-[var(--text-secondary)]"
            title={aiPolicyReason ?? undefined}
          >
            <input
              type="checkbox"
              disabled={!aiAllowed || analyzing}
              checked={useAi && aiAllowed}
              onChange={(e) => setUseAi(e.target.checked)}
              className="h-3.5 w-3.5 accent-[var(--accent)]"
            />
            <span>Use configured AI</span>
          </label>
        </div>

        {aiPolicyReason && (
          <p className="flex items-center gap-1 text-[11px] text-[var(--text-muted)]">
            <HelpCircle className="h-3 w-3 shrink-0" />
            <span>{aiPolicyReason}</span>
          </p>
        )}
      </form>

      {result && (
        <div className="space-y-3 border-t border-[var(--border-subtle)] pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
            <span>
              {result.note} ({result.analyzedEventCount} events · {result.analyzedSnapshotCount}{' '}
              snapshots)
            </span>
            <span className="font-mono-tabular">{formatTimestamp(result.generatedAt)}</span>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)] p-3.5">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--accent)]">
                OBSERVED FACTS
              </p>
              <ul className="mt-1.5 space-y-1 text-xs leading-relaxed text-[var(--text-primary)]">
                {result.observedFacts.map((line, i) => (
                  <li key={i}>• {line}</li>
                ))}
              </ul>
            </div>

            <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)] p-3.5">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--status-success)]">
                CORRELATIONS
              </p>
              <ul className="mt-1.5 space-y-1 text-xs leading-relaxed text-[var(--text-primary)]">
                {result.correlations.map((line, i) => (
                  <li key={i}>• {line}</li>
                ))}
              </ul>
            </div>

            <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)] p-3.5">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--status-warning)]">
                HYPOTHESES
              </p>
              <ul className="mt-1.5 space-y-1 text-xs leading-relaxed text-[var(--text-secondary)]">
                {result.hypotheses.map((line, i) => (
                  <li key={i}>— {line}</li>
                ))}
              </ul>
            </div>

            <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)] p-3.5">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--status-error)]">
                MISSING EVIDENCE
              </p>
              <ul className="mt-1.5 space-y-1 text-xs leading-relaxed text-[var(--text-secondary)]">
                {result.missingEvidence.map((line, i) => (
                  <li key={i}>! {line}</li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
