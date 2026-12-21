import { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type {
  SystemTelemetryHistory,
  SystemTelemetryState,
  TelemetrySample,
  TelemetryWindow,
} from '../../types/oracle';
import { formatBytes } from '../../utils/format';

type TelemetryMetricView = 'combined' | 'cpu' | 'memory' | 'storage';

interface ChartPoint {
  timestampMs: number;
  label: string;
  fullTime: string;
  cpu: number | null;
  memory: number | null;
  storage: number | null;
}

interface SystemTelemetryChartProps {
  isElectron: boolean;
  loading: boolean;
  error: string | null;
  telemetryState: SystemTelemetryState | null;
  history: SystemTelemetryHistory | null;
  selectedWindow: TelemetryWindow;
  onWindowChange: (window: TelemetryWindow) => void;
}

const WINDOW_OPTIONS: TelemetryWindow[] = ['5m', '15m', '1h'];

const METRIC_OPTIONS: Array<{ id: TelemetryMetricView; label: string }> = [
  { id: 'combined', label: 'CPU + Memory' },
  { id: 'cpu', label: 'CPU' },
  { id: 'memory', label: 'Memory' },
  { id: 'storage', label: 'Storage' },
];

function formatAxisTime(timestampMs: number, windowKey: TelemetryWindow): string {
  const date = new Date(timestampMs);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleTimeString(undefined, {
    hour: '2-digit',
    minute: '2-digit',
    second: windowKey === '5m' ? '2-digit' : undefined,
  });
}

function formatTooltipTime(timestampMs: number): string {
  const date = new Date(timestampMs);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleTimeString(undefined, {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function computeSeriesStats(
  samples: TelemetrySample[],
  selector: (s: TelemetrySample) => number | null
): { current: number | null; peak: number | null; avg: number | null } {
  let sum = 0;
  let count = 0;
  let peak: number | null = null;
  let current: number | null = null;

  for (const sample of samples) {
    const val = selector(sample);
    if (val === null || !Number.isFinite(val)) continue;
    current = val;
    sum += val;
    count += 1;
    if (peak === null || val > peak) peak = val;
  }

  return {
    current,
    peak,
    avg: count > 0 ? Math.round((sum / count) * 10) / 10 : null,
  };
}

export function SystemTelemetryChart({
  isElectron,
  loading,
  error,
  telemetryState,
  history,
  selectedWindow,
  onWindowChange,
}: SystemTelemetryChartProps) {
  const [metricView, setMetricView] = useState<TelemetryMetricView>('combined');

  const samples = history?.samples ?? [];
  const latest = telemetryState?.latest ?? (samples.length > 0 ? samples[samples.length - 1] : null);

  const chartData = useMemo<ChartPoint[]>(
    () =>
      samples.map((sample) => ({
        timestampMs: sample.timestampMs,
        label: formatAxisTime(sample.timestampMs, selectedWindow),
        fullTime: formatTooltipTime(sample.timestampMs),
        cpu: sample.cpuUsagePercent,
        memory: sample.memoryUsagePercent,
        storage: sample.storageUsagePercent,
      })),
    [samples, selectedWindow]
  );

  const cpuStats = useMemo(() => computeSeriesStats(samples, (s) => s.cpuUsagePercent), [samples]);
  const memoryStats = useMemo(
    () => computeSeriesStats(samples, (s) => s.memoryUsagePercent),
    [samples]
  );
  const storageStats = useMemo(
    () => computeSeriesStats(samples, (s) => s.storageUsagePercent),
    [samples]
  );

  const activeStats =
    metricView === 'memory' ? memoryStats : metricView === 'storage' ? storageStats : cpuStats;

  const isUnavailable = !isElectron || (telemetryState !== null && !telemetryState.available);
  const hasSamples = chartData.length > 0;
  const serviceError = error ?? telemetryState?.lastError ?? null;

  return (
    <section
      aria-label="Live telemetry history"
      className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] p-5"
    >
      <div className="flex flex-col gap-4 border-b border-[var(--border-subtle)] pb-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <div className="flex flex-wrap items-baseline gap-2.5">
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">Live telemetry</h2>
            <span className="text-[11px] text-[var(--text-secondary)]">
              {isUnavailable
                ? 'Desktop runtime required'
                : telemetryState?.running
                ? `Sampling every ${Math.round((telemetryState.fastIntervalMs || 2000) / 1000)}s · ${samples.length} points in ${selectedWindow}`
                : 'Telemetry service idle'}
            </span>
          </div>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            In-memory OS sampling across CPU, system memory, and primary volume utilisation.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div
            role="tablist"
            aria-label="Telemetry metric view"
            className="flex items-center rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)] p-0.5"
          >
            {METRIC_OPTIONS.map((option) => (
              <button
                key={option.id}
                type="button"
                role="tab"
                aria-selected={metricView === option.id}
                onClick={() => setMetricView(option.id)}
                className={`whitespace-nowrap shrink-0 rounded-sm px-2.5 py-1.5 text-xs font-medium transition-colors ${
                  metricView === option.id
                    ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {option.label}
              </button>
            ))}
          </div>

          <div
            role="tablist"
            aria-label="Telemetry time window"
            className="flex items-center rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)] p-0.5"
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
      </div>

      {serviceError && (
        <div
          role="alert"
          className="mt-4 rounded border border-[var(--status-error)]/40 bg-[var(--status-error)]/10 px-3.5 py-2.5 text-xs text-[var(--status-error)]"
        >
          Telemetry collection issue: {serviceError}
        </div>
      )}

      {/* Window statistics row */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-baseline gap-6">
          {metricView === 'combined' ? (
            <>
              <div>
                <span className="text-[11px] text-[var(--text-muted)]">CPU current · avg · peak</span>
                <p className="mt-0.5 font-mono-tabular text-sm font-semibold text-[var(--accent)]">
                  {cpuStats.current !== null ? `${cpuStats.current.toFixed(1)}%` : '—'}
                  <span className="mx-1.5 text-[var(--text-muted)]">/</span>
                  <span className="font-normal text-[var(--text-secondary)]">
                    {cpuStats.avg !== null ? `${cpuStats.avg.toFixed(1)}%` : '—'}
                  </span>
                  <span className="mx-1.5 text-[var(--text-muted)]">/</span>
                  <span className="font-normal text-[var(--text-secondary)]">
                    {cpuStats.peak !== null ? `${cpuStats.peak.toFixed(1)}%` : '—'}
                  </span>
                </p>
              </div>
              <div>
                <span className="text-[11px] text-[var(--text-muted)]">Memory current · avg · peak</span>
                <p className="mt-0.5 font-mono-tabular text-sm font-semibold text-[var(--status-success)]">
                  {memoryStats.current !== null ? `${memoryStats.current.toFixed(1)}%` : '—'}
                  <span className="mx-1.5 text-[var(--text-muted)]">/</span>
                  <span className="font-normal text-[var(--text-secondary)]">
                    {memoryStats.avg !== null ? `${memoryStats.avg.toFixed(1)}%` : '—'}
                  </span>
                  <span className="mx-1.5 text-[var(--text-muted)]">/</span>
                  <span className="font-normal text-[var(--text-secondary)]">
                    {memoryStats.peak !== null ? `${memoryStats.peak.toFixed(1)}%` : '—'}
                  </span>
                </p>
              </div>
            </>
          ) : (
            <div className="flex flex-wrap items-baseline gap-6">
              <div>
                <span className="text-[11px] text-[var(--text-muted)]">Current</span>
                <p className="mt-0.5 font-mono-tabular text-xl font-semibold text-[var(--text-primary)]">
                  {activeStats.current !== null ? `${activeStats.current.toFixed(1)}%` : '—'}
                </p>
              </div>
              <div>
                <span className="text-[11px] text-[var(--text-muted)]">Window average</span>
                <p className="mt-0.5 font-mono-tabular text-sm font-medium text-[var(--text-secondary)]">
                  {activeStats.avg !== null ? `${activeStats.avg.toFixed(1)}%` : '—'}
                </p>
              </div>
              <div>
                <span className="text-[11px] text-[var(--text-muted)]">Window peak</span>
                <p className="mt-0.5 font-mono-tabular text-sm font-medium text-[var(--text-secondary)]">
                  {activeStats.peak !== null ? `${activeStats.peak.toFixed(1)}%` : '—'}
                </p>
              </div>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3 text-[11px] text-[var(--text-muted)]">
          {latest?.storageVolume && latest.storageUsedBytes !== null && latest.storageTotalBytes !== null && (
            <span className="font-mono-tabular">
              {latest.storageVolume} {formatBytes(latest.storageUsedBytes)} / {formatBytes(latest.storageTotalBytes)}
            </span>
          )}
          {telemetryState?.lastFastSampleAt && (
            <span className="font-mono-tabular">
              Updated {formatTooltipTime(Date.parse(telemetryState.lastFastSampleAt))}
            </span>
          )}
        </div>
      </div>

      {/* Chart viewport */}
      <div className="mt-4 h-[250px] w-full">
        {loading && !hasSamples ? (
          <div className="flex h-full items-center justify-center rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)]/50">
            <p className="text-xs text-[var(--text-secondary)]">Connecting to live telemetry stream...</p>
          </div>
        ) : isUnavailable ? (
          <div className="flex h-full flex-col items-center justify-center rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)]/40 px-6 text-center">
            <p className="text-xs font-medium text-[var(--text-primary)]">
              Live telemetry is unavailable in browser preview
            </p>
            <p className="mt-1.5 max-w-md text-[11px] leading-relaxed text-[var(--text-secondary)]">
              {telemetryState?.reason ??
                'Launch the Windows Electron build to stream real CPU, memory, and storage samples across 5m, 15m, and 1h windows.'}
            </p>
          </div>
        ) : !hasSamples ? (
          <div className="flex h-full flex-col items-center justify-center rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)]/40 px-6 text-center">
            <p className="text-xs font-medium text-[var(--text-primary)]">
              Waiting for telemetry samples
            </p>
            <p className="mt-1 max-w-md text-[11px] text-[var(--text-secondary)]">
              The main-process sampler buffers observations every{' '}
              {Math.round((telemetryState?.fastIntervalMs ?? 2000) / 1000)} seconds.
            </p>
          </div>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={chartData} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
              <defs>
                <linearGradient id="oracle-sys-cpu-grad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="var(--accent)" stopOpacity={0.24} />
                  <stop offset="95%" stopColor="var(--accent)" stopOpacity={0.0} />
                </linearGradient>
                <linearGradient id="oracle-sys-mem-grad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="var(--status-success)" stopOpacity={0.2} />
                  <stop offset="95%" stopColor="var(--status-success)" stopOpacity={0.0} />
                </linearGradient>
                <linearGradient id="oracle-sys-disk-grad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#8ca4bd" stopOpacity={0.22} />
                  <stop offset="95%" stopColor="#8ca4bd" stopOpacity={0.0} />
                </linearGradient>
              </defs>
              <CartesianGrid stroke="var(--border-subtle)" strokeDasharray="3 3" vertical={false} />
              <XAxis
                dataKey="label"
                minTickGap={28}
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
                  const point = payload?.[0]?.payload as ChartPoint | undefined;
                  return point ? point.fullTime : String(_label);
                }}
                formatter={(value: unknown, name: unknown) => {
                  if (typeof value !== 'number' || !Number.isFinite(value)) {
                    return ['Unavailable', String(name)];
                  }
                  const labelMap: Record<string, string> = {
                    cpu: 'CPU',
                    memory: 'Memory',
                    storage: 'Storage',
                  };
                  const key = String(name);
                  return [`${value.toFixed(1)}%`, labelMap[key] ?? key];
                }}
              />
              {(metricView === 'combined' || metricView === 'cpu') && (
                <Area
                  type="monotone"
                  dataKey="cpu"
                  name="cpu"
                  stroke="var(--accent)"
                  strokeWidth={1.8}
                  fill="url(#oracle-sys-cpu-grad)"
                  connectNulls={false}
                  isAnimationActive={false}
                />
              )}
              {(metricView === 'combined' || metricView === 'memory') && (
                <Area
                  type="monotone"
                  dataKey="memory"
                  name="memory"
                  stroke="var(--status-success)"
                  strokeWidth={1.6}
                  fill="url(#oracle-sys-mem-grad)"
                  connectNulls={false}
                  isAnimationActive={false}
                />
              )}
              {metricView === 'storage' && (
                <Area
                  type="monotone"
                  dataKey="storage"
                  name="storage"
                  stroke="#8ca4bd"
                  strokeWidth={1.8}
                  fill="url(#oracle-sys-disk-grad)"
                  connectNulls={false}
                  isAnimationActive={false}
                />
              )}
            </AreaChart>
          </ResponsiveContainer>
        )}
      </div>
    </section>
  );
}
