import { ArrowRight, Shield } from 'lucide-react';
import { useOracle } from '../../app/providers/OracleProvider';

interface PlannedModuleViewProps {
  title: string;
  phase: 'Phase 2' | 'Phase 3';
  summary: string;
  capabilities: string[];
  securityBoundary: string;
}

export function PlannedModuleView({
  title,
  phase,
  summary,
  capabilities,
  securityBoundary,
}: PlannedModuleViewProps) {
  const { settings, navigate, isElectron } = useOracle();
  const densityPadding = settings.appearance.density === 'compact' ? 'p-4 lg:p-5' : 'p-6 lg:p-8';

  return (
    <div className={`mx-auto w-full max-w-[1040px] ${densityPadding}`}>
      <div className="border-b border-[var(--border-subtle)] pb-5">
        <p className="text-xs font-medium text-[var(--status-warning)]">
          Not yet implemented · Scheduled for {phase}
        </p>
        <h1 className="mt-1.5 text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
          {title}
        </h1>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-[var(--text-secondary)]">
          {summary}
        </p>
      </div>

      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-12">
        <section className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] p-6 lg:col-span-7">
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">Planned scope</h2>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            This module deliberately omits placeholder statistics or simulated actions until native desktop integration is complete.
          </p>
          <ul className="mt-4 divide-y divide-[var(--border-subtle)] text-xs text-[var(--text-primary)]">
            {capabilities.map((item, idx) => (
              <li key={item} className="flex items-start gap-3 py-3">
                <span className="font-mono-tabular text-[var(--text-muted)]">
                  {String(idx + 1).padStart(2, '0')}
                </span>
                <span className="leading-relaxed">{item}</span>
              </li>
            ))}
          </ul>
        </section>

        <section className="flex flex-col justify-between gap-6 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] p-6 lg:col-span-5">
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)]">
              <Shield className="h-4 w-4 text-[var(--accent)]" />
              <span>Security boundary</span>
            </div>
            <p className="mt-2.5 text-xs leading-relaxed text-[var(--text-secondary)]">
              {securityBoundary}
            </p>
            <p className="mt-4 border-t border-[var(--border-subtle)] pt-4 text-[11px] text-[var(--text-muted)]">
              Runtime detected: {isElectron ? 'Electron desktop process' : 'Browser preview (native Windows APIs unavailable)'}
            </p>
          </div>

          <button
            type="button"
            onClick={() => navigate('overview')}
            className="inline-flex w-full items-center justify-between rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-4 py-2.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)]"
          >
            <span>Return to Overview</span>
            <ArrowRight className="h-3.5 w-3.5 text-[var(--text-muted)]" />
          </button>
        </section>
      </div>
    </div>
  );
}
