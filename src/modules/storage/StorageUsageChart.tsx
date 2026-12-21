import { useMemo } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type {
  SystemTelemetryHistory,
  SystemTelemetryState,
  TelemetryWindow,
} from '../../types/oracle';
import { formatBytes } from '../../utils/format';
import { buildStorageTrendData, type StorageTrendPoint } from './storageUtils';

interface StorageUsageChartProps {
  isElectron: boolean;
  loading: boolean;
  error: string | null;
  telemetryState: SystemTelemetryState | null;
  history: SystemTelemetryHistory | null;
  selectedWindow: TelemetryWindow;
  warningThreshold: number;
  onWindowChange: (window: TelemetryWindow) => void;
}

const WINDOW_OPTIONS: TelemetryWindow[] = ['5m', '15m', '1h'];

export function StorageUsageChart({
  isElectron,
  loading,
  error,
  telemetryState,
  history,
  selectedWindow,
  warningThreshold,
  onWindowChange,
}: StorageUsageChartProps) {
  const samples = history?.samples ?? [];
  const { points, stats } = useMemo(
    () => buildStorageTrendData(samples, selectedWindow),
    [samples, selectedWindow]
  );

  const isUnavailable = !isElectron || (telemetryState !== null && !telemetryState.available);
  const hasValidPoints = stats.validPoints > 0;
  const latest = telemetryState?.latest ?? (samples.length > 0 ? samples[samples.length - 1] : null);

  return (
    <section
      aria-label="Storage usage trends"
      className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] p-5"
    >
      <div className="flex flex-col gap-3 border-b border-[var(--border-subtle)] pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex flex-wrap items-baseline gap-2.5">
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              Storage usage trend
            </h2>
            <span className="font-mono-tabular text-[11px] text-[var(--text-muted)]">
              {stats.volumeLabel ? `Primary volume (${stats.volumeLabel})` : 'Primary volume'} ·
              in-memory session history
            </span>
          </div>
          <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
            Reuses Module 1 slow telemetry buffer (no multi-day SQLite storage). Dashed line shows
            your {warningThreshold}% warning threshold.
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Storage trend window"
          className="flex shrink-0 items-center self-start rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)] p-0.5 sm:self-auto"
        >
          {WINDOW_OPTIONS.map((win) => (
            <button
              key={win}
              type="button"
              role="tab"
              aria-selected={selectedWindow === win}
              onClick={() => onWindowChange(win)}
              className={`whitespace-nowrap shrink-0 rounded-sm px-2.5 py-1.5 font-mono-tabular text-[11px] transition-colors ${
                selectedWindow === win
                  ? 'bg-[var(--bg-elevated)] text-[var(--accent)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {win}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="mt-4 rounded border border-[var(--status-error)]/40 bg-[var(--status-error)]/10 px-3.5 py-2.5 text-xs text-[var(--status-error)]"
        >
          Telemetry trend unavailable: {error}
        </div>
      )}

      <div className="mt-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-baseline gap-6">
          <div>
            <span className="text-[11px] text-[var(--text-muted)]">Current</span>
            <p className="mt-0.5 font-mono-tabular text-lg font-semibold text-[var(--text-primary)]">
              {stats.current !== null ? `${stats.current.toFixed(1)}%` : '—'}
            </p>
          </div>
          <div>
            <span className="text-[11px] text-[var(--text-muted)]">Window avg</span>
            <p className="mt-0.5 font-mono-tabular text-sm font-medium text-[var(--text-secondary)]">
              {stats.avg !== null ? `${stats.avg.toFixed(1)}%` : '—'}
            </p>
          </div>
          <div>
            <span className="text-[11px] text-[var(--text-muted)]">Window peak</span>
            <p className="mt-0.5 font-mono-tabular text-sm font-medium text-[var(--text-secondary)]">
              {stats.peak !== null ? `${stats.peak.toFixed(1)}%` : '—'}
            </p>
          </div>
          <div>
            <span className="text-[11px] text-[var(--text-muted)]">Samples</span>
            <p className="mt-0.5 font-mono-tabular text-sm font-medium text-[var(--text-secondary)]">
              {stats.validPoints}
            </p>
          </div>
        </div>

        {latest && latest.storageUsedBytes !== null && latest.storageTotalBytes !== null && (
          <span className="font-mono-tabular text-[11px] text-[var(--text-muted)]">
            {formatBytes(latest.storageUsedBytes)} used · {formatBytes(latest.storageFreeBytes)} free
            of {formatBytes(latest.storageTotalBytes)}
          </span>
        )}
      </div>

      <div className="mt-4 h-[210px] w-full">
        {loading && !hasValidPoints ? (
          <div className="flex h-full items-center justify-center rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)]/50">
            <p className="text-xs text-[var(--text-secondary)]">Loading session storage history…</p>
          </div>
        ) : isUnavailable ? (
          <div className="flex h-full flex-col items-center justify-center rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)]/40 px-6 text-center">
            <p className="text-xs font-medium text-[var(--text-primary)]">
              Live storage trends unavailable in browser preview
            </p>
            <p className="mt-1 max-w-md text-[11px] text-[var(--text-secondary)]">
              {telemetryState?.reason ??
                'Launch the Windows Electron build to observe real primary-volume capacity trends across 5m, 15m, and 1h windows.'}
            </p>
          </div>
        ) : !hasValidPoints ? (
          <div className="flex h-full flex-col items-center justify-center rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)]/40 px-6 text-center">
            <p className="text-xs font-medium text-[var(--text-primary)]">
              Waiting for primary-volume telemetry samples
            </p>
            <p className="mt-1 max-w-md text-[11px] text-[var(--text-secondary)]">
              Slow disk telemetry refreshes every{' '}
              {Math.round((telemetryState?.slowIntervalMs ?? 30_000) / 1000)} seconds in the main
              process.
            </p>
          </div>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={points} margin={{ top: 10, right: 14, left: -14, bottom: 0 }}>
              <defs>
                <linearGradient id="oracle-storage-trend-grad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="var(--accent)" stopOpacity={0.25} />
                  <stop offset="95%" stopColor="var(--accent)" stopOpacity={0.0} />
                </linearGradient>
              </defs>
              <CartesianGrid stroke="var(--border-subtle)" strokeDasharray="3 3" vertical={false} />
              <XAxis
                dataKey="label"
                minTickGap={30}
                tick={{ fill: 'var(--text-muted)', fontSize: 11 }}
                axisLine={{ stroke: 'var(--border-subtle)' }}
                tickLine={false}
              />
              <YAxis
                domain={[0, 100]}
                tickFormatter={(val: number) => `${val}%`}
                tick={{ fill: 'var(--text-muted)', fontSize: 11 }}
                axisLine={false}
                tickLine={false}
              />
              <ReferenceLine
                y={warningThreshold}
                stroke="var(--status-warning)"
                strokeDasharray="4 4"
                strokeOpacity={0.8}
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor: 'var(--border-default)',
                  borderRadius: '4px',
                  fontSize: '12px',
                  color: 'var(--text-primary)',
                }}
                labelStyle={{ color: 'var(--text-secondary)', marginBottom: '4px' }}
                labelFormatter={(_label, payload) => {
                  const pt = payload?.[0]?.payload as StorageTrendPoint | undefined;
                  return pt ? pt.fullTime : String(_label);
                }}
                formatter={(value: unknown, _name: unknown, item: { payload?: StorageTrendPoint }) => {
                  if (typeof value !== 'number' || !Number.isFinite(value)) {
                    return ['Unavailable', 'Used'];
                  }
                  const freeText =
                    item?.payload?.freeBytes !== null && item?.payload?.freeBytes !== undefined
                      ? ` (${formatBytes(item.payload.freeBytes)} free)`
                      : '';
                  return [`${value.toFixed(1)}%${freeText}`, 'Used'];
                }}
              />
              <Area
                type="monotone"
                dataKey="usagePercent"
                name="Used"
                stroke="var(--accent)"
                strokeWidth={1.8}
                fill="url(#oracle-storage-trend-grad)"
                connectNulls={false}
                isAnimationActive={false}
              />
            </AreaChart>
          </ResponsiveContainer>
        )}
      </div>
    </section>
  );
}
