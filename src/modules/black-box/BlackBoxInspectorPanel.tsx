import {
  AlertTriangle,
  ArrowUpRight,
  Clock,
  Link2,
  Pin,
  PinOff,
} from 'lucide-react';
import type {
  BlackBoxEventDetail,
  NavRouteId,
} from '../../types/oracle';
import { formatTimestamp } from '../../utils/format';
import {
  formatSignedMetricDelta,
  formatThroughputBps,
  getCategoryLabel,
  getSeverityColorClass,
  resolveModuleRouteForCategory,
} from './blackBoxUtils';

interface BlackBoxInspectorPanelProps {
  detail: BlackBoxEventDetail | null;
  loading: boolean;
  windowMinutes: number;
  isPinned: boolean;
  onWindowMinutesChange: (minutes: number) => void;
  onSelectEvent: (eventId: string) => void;
  onTogglePin: (eventId: string) => void;
  onNavigateModule: (route: NavRouteId) => void;
}

const CORRELATION_WINDOWS = [5, 15, 60] as const;

export function BlackBoxInspectorPanel({
  detail,
  loading,
  windowMinutes,
  isPinned,
  onWindowMinutesChange,
  onSelectEvent,
  onTogglePin,
  onNavigateModule,
}: BlackBoxInspectorPanelProps) {
  if (loading && !detail) {
    return (
      <section className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] p-5">
        <div className="space-y-3" aria-busy="true">
          <div className="h-5 w-52 rounded bg-[var(--bg-elevated)]" />
          <div className="h-4 w-80 rounded bg-[var(--bg-elevated)]" />
          <div className="h-32 rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)]" />
        </div>
      </section>
    );
  }

  if (!detail) {
    return (
      <section className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] p-6 text-center">
        <p className="text-xs font-medium text-[var(--text-primary)]">
          Select an event from the timeline to inspect telemetry &amp; correlation
        </p>
        <p className="mt-1 text-[11px] text-[var(--text-secondary)]">
          View exact occurred vs recorded timestamps, redacted metadata, related events, and measured
          before / during / after system state.
        </p>
      </section>
    );
  }

  const { event, closestBefore, closestDuring, closestAfter, deltas, relatedEvents, gaps, limitations } = detail;
  const targetModule = resolveModuleRouteForCategory(event.category);
  const metadataEntries = Object.entries(event.metadata ?? {});

  const rows: Array<{
    label: string;
    before: string;
    during: string;
    after: string;
    delta: string;
  }> = [
    {
      label: 'CPU %',
      before:
        closestBefore?.cpuUsagePercent !== null && closestBefore?.cpuUsagePercent !== undefined
          ? `${closestBefore.cpuUsagePercent.toFixed(1)}%`
          : 'Unavailable',
      during:
        closestDuring?.cpuUsagePercent !== null && closestDuring?.cpuUsagePercent !== undefined
          ? `${closestDuring.cpuUsagePercent.toFixed(1)}%`
          : 'Unavailable',
      after:
        closestAfter?.cpuUsagePercent !== null && closestAfter?.cpuUsagePercent !== undefined
          ? `${closestAfter.cpuUsagePercent.toFixed(1)}%`
          : 'Unavailable',
      delta: formatSignedMetricDelta(deltas.cpuPercentDelta, '%'),
    },
    {
      label: 'Memory %',
      before:
        closestBefore?.memoryUsagePercent !== null && closestBefore?.memoryUsagePercent !== undefined
          ? `${closestBefore.memoryUsagePercent.toFixed(1)}%`
          : 'Unavailable',
      during:
        closestDuring?.memoryUsagePercent !== null && closestDuring?.memoryUsagePercent !== undefined
          ? `${closestDuring.memoryUsagePercent.toFixed(1)}%`
          : 'Unavailable',
      after:
        closestAfter?.memoryUsagePercent !== null && closestAfter?.memoryUsagePercent !== undefined
          ? `${closestAfter.memoryUsagePercent.toFixed(1)}%`
          : 'Unavailable',
      delta: formatSignedMetricDelta(deltas.memoryPercentDelta, '%'),
    },
    {
      label: 'Disk %',
      before:
        closestBefore?.storageUsagePercent !== null && closestBefore?.storageUsagePercent !== undefined
          ? `${closestBefore.storageUsagePercent.toFixed(1)}%`
          : 'Unavailable',
      during:
        closestDuring?.storageUsagePercent !== null && closestDuring?.storageUsagePercent !== undefined
          ? `${closestDuring.storageUsagePercent.toFixed(1)}%`
          : 'Unavailable',
      after:
        closestAfter?.storageUsagePercent !== null && closestAfter?.storageUsagePercent !== undefined
          ? `${closestAfter.storageUsagePercent.toFixed(1)}%`
          : 'Unavailable',
      delta: formatSignedMetricDelta(deltas.storagePercentDelta, '%'),
    },
    {
      label: 'Net RX',
      before: formatThroughputBps(closestBefore?.networkRxBps),
      during: formatThroughputBps(closestDuring?.networkRxBps),
      after: formatThroughputBps(closestAfter?.networkRxBps),
      delta:
        deltas.networkRxBpsDelta !== null
          ? `${deltas.networkRxBpsDelta >= 0 ? '+' : ''}${formatThroughputBps(Math.abs(deltas.networkRxBpsDelta))}`
          : 'Unavailable',
    },
    {
      label: 'Net TX',
      before: formatThroughputBps(closestBefore?.networkTxBps),
      during: formatThroughputBps(closestDuring?.networkTxBps),
      after: formatThroughputBps(closestAfter?.networkTxBps),
      delta:
        deltas.networkTxBpsDelta !== null
          ? `${deltas.networkTxBpsDelta >= 0 ? '+' : ''}${formatThroughputBps(Math.abs(deltas.networkTxBpsDelta))}`
          : 'Unavailable',
    },
  ];

  return (
    <section
      aria-label="Black Box Event Inspector"
      className="space-y-4 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] p-5"
    >
      {/* Header */}
      <div className="flex flex-col gap-3 border-b border-[var(--border-subtle)] pb-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 font-mono-tabular text-[11px]">
            <span className="font-semibold uppercase text-[var(--accent)]">
              {getCategoryLabel(event.category)}
            </span>
            <span aria-hidden="true" className="text-[var(--text-muted)]">·</span>
            <span className={`font-medium uppercase ${getSeverityColorClass(event.severity)}`}>
              {event.severity}
            </span>
            <span aria-hidden="true" className="text-[var(--text-muted)]">·</span>
            <span className="text-[var(--text-secondary)]">{event.eventType}</span>
            <span aria-hidden="true" className="text-[var(--text-muted)]">·</span>
            <span className="text-[var(--text-muted)]">
              Visibility: {event.dataAvailability}
            </span>
          </div>
          <h2 className="mt-1.5 text-base font-semibold text-[var(--text-primary)]">
            {event.title}
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
            {event.detail}
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onTogglePin(event.id)}
            className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-1.5 text-xs font-medium transition-colors ${
              isPinned
                ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                : 'border-[var(--border-default)] bg-[var(--bg-secondary)] text-[var(--text-primary)] hover:border-[var(--border-strong)]'
            }`}
          >
            {isPinned ? <PinOff className="h-3.5 w-3.5" /> : <Pin className="h-3.5 w-3.5" />}
            <span>{isPinned ? 'Pinned' : 'Pin event'}</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigateModule(targetModule.route)}
            className="inline-flex items-center gap-1 rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--accent)]/60"
          >
            <span>{targetModule.label}</span>
            <ArrowUpRight className="h-3.5 w-3.5 text-[var(--accent)]" />
          </button>
        </div>
      </div>

      {/* Timestamps & Metadata */}
      <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-3">
        <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)] px-3 py-2">
          <p className="text-[10px] uppercase tracking-wide text-[var(--text-muted)]">Occurred at</p>
          <p className="mt-0.5 font-mono-tabular text-[11px] text-[var(--text-primary)]">
            {formatTimestamp(event.occurredAt)}
          </p>
        </div>
        <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)] px-3 py-2">
          <p className="text-[10px] uppercase tracking-wide text-[var(--text-muted)]">Recorded at</p>
          <p className="mt-0.5 font-mono-tabular text-[11px] text-[var(--text-primary)]">
            {formatTimestamp(event.recordedAt)}
          </p>
        </div>
        <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)] px-3 py-2">
          <p className="text-[10px] uppercase tracking-wide text-[var(--text-muted)]">Source &amp; Correlation</p>
          <p className="mt-0.5 truncate font-mono-tabular text-[11px] text-[var(--text-primary)]" title={event.correlationId ?? event.source}>
            {event.source}{event.correlationId ? ` · ${event.correlationId.slice(0, 8)}` : ''}
          </p>
        </div>
      </div>

      {metadataEntries.length > 0 && (
        <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)] px-3.5 py-2.5">
          <p className="text-[10px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
            Recorded Metadata (Redacted)
          </p>
          <div className="mt-1.5 grid grid-cols-1 gap-x-4 gap-y-1 sm:grid-cols-2">
            {metadataEntries.map(([key, value]) => (
              <div key={key} className="flex items-baseline justify-between gap-2 text-[11px]">
                <span className="text-[var(--text-muted)]">{key}</span>
                <span className="truncate font-mono-tabular text-[var(--text-primary)]" title={typeof value === 'string' ? value : JSON.stringify(value)}>
                  {value === null ? 'null' : typeof value === 'object' ? JSON.stringify(value) : String(value)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* System State Around Event */}
      <div>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
              <Clock className="h-3.5 w-3.5 text-[var(--accent)]" />
              <span>System State Around Event</span>
            </h3>
            <p className="text-[11px] text-[var(--text-muted)]">
              Measured Time Machine snapshots within ±{windowMinutes}m. Unrecorded points stay unavailable.
            </p>
          </div>
          <div className="flex rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)] p-0.5">
            {CORRELATION_WINDOWS.map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => onWindowMinutesChange(m)}
                className={`rounded px-2 py-0.5 font-mono-tabular text-[11px] ${
                  windowMinutes === m
                    ? 'bg-[var(--accent-soft)] font-medium text-[var(--accent)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                ±{m}m
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto rounded border border-[var(--border-subtle)]">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[var(--border-subtle)] bg-[var(--bg-secondary)] text-[10px] uppercase tracking-wide text-[var(--text-muted)]">
              <tr>
                <th className="px-3 py-2 font-medium">Metric</th>
                <th className="px-3 py-2 font-medium">
                  Before {closestBefore ? `(${formatTimestamp(closestBefore.capturedAt)})` : ''}
                </th>
                <th className="px-3 py-2 font-medium">
                  Closest {closestDuring ? `(${formatTimestamp(closestDuring.capturedAt)})` : ''}
                </th>
                <th className="px-3 py-2 font-medium">
                  After {closestAfter ? `(${formatTimestamp(closestAfter.capturedAt)})` : ''}
                </th>
                <th className="px-3 py-2 font-medium">
                  Delta {deltas.elapsedSeconds !== null ? `(${deltas.elapsedSeconds}s)` : ''}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)] font-mono-tabular text-[11px]">
              {rows.map((row) => (
                <tr key={row.label} className="hover:bg-[var(--bg-elevated)]/40">
                  <td className="px-3 py-2 font-sans font-medium text-[var(--text-primary)]">
                    {row.label}
                  </td>
                  <td className="px-3 py-2 text-[var(--text-secondary)]">{row.before}</td>
                  <td className="px-3 py-2 text-[var(--text-primary)]">{row.during}</td>
                  <td className="px-3 py-2 text-[var(--text-secondary)]">{row.after}</td>
                  <td className="px-3 py-2 text-[var(--text-primary)]">{row.delta}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Gaps & Limitations */}
      {(gaps.length > 0 || limitations.length > 0) && (
        <div className="rounded border border-[var(--status-warning)]/35 bg-[var(--status-warning)]/8 px-3.5 py-2.5 text-[11px]">
          <p className="flex items-center gap-1.5 font-medium text-[var(--status-warning)]">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            <span>Telemetry gaps &amp; evidence boundaries</span>
          </p>
          <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[var(--text-secondary)]">
            {gaps.map((g, idx) => (
              <li key={`gap-${idx}`}>{g}</li>
            ))}
            {limitations.map((lim, idx) => (
              <li key={`lim-${idx}`}>{lim}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Related / Correlated Events */}
      <div>
        <h3 className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
          <Link2 className="h-3.5 w-3.5 text-[var(--accent)]" />
          <span>Correlated &amp; Nearby Events ({relatedEvents.length})</span>
        </h3>
        {relatedEvents.length === 0 ? (
          <p className="mt-1 text-[11px] text-[var(--text-muted)]">
            No other events shared this correlation ID or occurred within ±2 minutes.
          </p>
        ) : (
          <ul className="mt-2 divide-y divide-[var(--border-subtle)] rounded border border-[var(--border-subtle)]">
            {relatedEvents.map((rel) => (
              <li key={rel.id}>
                <button
                  type="button"
                  onClick={() => onSelectEvent(rel.id)}
                  className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-xs transition-colors hover:bg-[var(--bg-elevated)]"
                >
                  <div className="min-w-0">
                    <p className="truncate font-medium text-[var(--text-primary)]">{rel.title}</p>
                    <p className="font-mono-tabular text-[10px] text-[var(--text-muted)]">
                      {getCategoryLabel(rel.category)} · {rel.source}
                    </p>
                  </div>
                  <span className="shrink-0 font-mono-tabular text-[10px] text-[var(--text-muted)]">
                    {formatTimestamp(rel.occurredAt)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
