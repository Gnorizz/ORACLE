import { useMemo } from 'react';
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
  NetworkAdapterOption,
  NetworkThroughputHistory,
  TelemetryWindow,
} from '../../types/oracle';
import { formatBytesPerSecond } from '../../utils/format';
import { summarizeNetworkSamples } from './networkUtils';

interface NetworkThroughputChartProps {
  isElectron: boolean;
  history: NetworkThroughputHistory | null;
  loading: boolean;
  error: string | null;
  windowKey: TelemetryWindow;
  onChangeWindow: (window: TelemetryWindow) => void;
  adapterId: string;
  onChangeAdapterId: (adapterId: string) => void;
  availableAdapters: NetworkAdapterOption[];
}

interface ChartPoint {
  timestampMs: number;
  time: string;
  fullTime: string;
  rx: number | null;
  tx: number | null;
}

const RX_COLOR = 'var(--accent)';
const TX_COLOR = '#8ca4bd';
const WINDOW_OPTIONS: TelemetryWindow[] = ['5m', '15m', '1h'];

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

export function NetworkThroughputChart({
  isElectron,
  history,
  loading,
  error,
  windowKey,
  onChangeWindow,
  adapterId,
  onChangeAdapterId,
  availableAdapters,
}: NetworkThroughputChartProps) {
  const samples = history?.samples ?? [];
  const summary = useMemo(() => summarizeNetworkSamples(samples), [samples]);

  const data = useMemo<ChartPoint[]>(
    () =>
      samples.map((s) => ({
        timestampMs: s.timestampMs,
        time: formatAxisTime(s.timestampMs, windowKey),
        fullTime: formatTooltipTime(s.timestampMs),
        rx: s.rxBytesPerSec,
        tx: s.txBytesPerSec,
      })),
    [samples, windowKey]
  );

  const isUnavailable = !isElectron || (history !== null && !history.available);
  const selectedLabel =
    adapterId === 'aggregate-physical'
      ? 'Aggregate active physical adapters'
      : availableAdapters.find((a) => a.id === adapterId)?.name ?? adapterId;

  return (
    <section
      aria-label="Network throughput history"
      className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] p-5"
    >
      <div className="flex flex-col gap-4 border-b border-[var(--border-subtle)] pb-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <div className="flex flex-wrap items-baseline gap-2.5">
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">Throughput history</h2>
            <span className="text-[11px] text-[var(--text-secondary)]">
              {selectedLabel} · {samples.length} samples in {windowKey}
            </span>
          </div>
          <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
            Session-only in-memory ring buffer (max 1,800 samples / 1 hour, polled every 5 seconds).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <label className="sr-only" htmlFor="network-adapter-select">
            Select network adapter for throughput chart
          </label>
          <select
            id="network-adapter-select"
            value={adapterId}
            onChange={(e) => onChangeAdapterId(e.target.value)}
            className="max-w-[240px] rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
          >
            <option value="aggregate-physical">All active physical adapters</option>
            {availableAdapters.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.name} ({opt.kind})
              </option>
            ))}
          </select>

          <div
            role="tablist"
            aria-label="Throughput time window"
            className="flex items-center rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)] p-0.5"
          >
            {WINDOW_OPTIONS.map((key) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={windowKey === key}
                onClick={() => onChangeWindow(key)}
                className={`whitespace-nowrap shrink-0 rounded-sm px-2.5 py-1.5 font-mono-tabular text-[11px] transition-colors ${
                  windowKey === key
                    ? 'bg-[var(--bg-elevated)] text-[var(--accent)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {key}
              </button>
            ))}
          </div>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="mt-4 rounded border border-[var(--status-error)]/40 bg-[var(--status-error)]/10 px-3.5 py-2 text-xs text-[var(--status-error)]"
        >
          {error}
        </div>
      )}

      <div className="mt-4 flex flex-wrap items-baseline gap-x-8 gap-y-2">
        <div className="flex flex-wrap items-baseline gap-2">
          <span
            className="inline-block h-2 w-2 rounded-full"
            style={{ backgroundColor: RX_COLOR }}
            aria-hidden="true"
          />
          <span className="text-xs font-medium text-[var(--text-secondary)]">Receive (RX)</span>
          <span className="font-mono-tabular text-xl font-semibold text-[var(--text-primary)]">
            {formatBytesPerSecond(summary.latestRx)}
          </span>
          {summary.avgRx !== null && summary.peakRx !== null && (
            <span className="font-mono-tabular text-[11px] text-[var(--text-muted)]">
              Avg {formatBytesPerSecond(summary.avgRx)} · Peak {formatBytesPerSecond(summary.peakRx)}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-baseline gap-2">
          <span
            className="inline-block h-2 w-2 rounded-full"
            style={{ backgroundColor: TX_COLOR }}
            aria-hidden="true"
          />
          <span className="text-xs font-medium text-[var(--text-secondary)]">Send (TX)</span>
          <span className="font-mono-tabular text-xl font-semibold text-[var(--text-primary)]">
            {formatBytesPerSecond(summary.latestTx)}
          </span>
          {summary.avgTx !== null && summary.peakTx !== null && (
            <span className="font-mono-tabular text-[11px] text-[var(--text-muted)]">
              Avg {formatBytesPerSecond(summary.avgTx)} · Peak {formatBytesPerSecond(summary.peakTx)}
            </span>
          )}
        </div>
      </div>

      <div className="mt-4 h-[250px] w-full">
        {loading && data.length === 0 ? (
          <div className="flex h-full items-center justify-center rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)]/50">
            <p className="text-xs text-[var(--text-secondary)]">Connecting to network sampler...</p>
          </div>
        ) : isUnavailable ? (
          <div className="flex h-full flex-col items-center justify-center rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)]/40 px-6 text-center">
            <p className="text-xs font-medium text-[var(--text-primary)]">
              Live throughput history is unavailable
            </p>
            <p className="mt-1.5 max-w-md text-[11px] leading-relaxed text-[var(--text-secondary)]">
              {history?.reason ??
                'Launch the Windows Electron desktop build to sample real receive and send rates.'}
            </p>
          </div>
        ) : !summary.hasNumericPoints ? (
          <div className="flex h-full flex-col items-center justify-center rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)]/40 px-6 text-center">
            <p className="text-xs font-medium text-[var(--text-primary)]">
              Establishing counter baseline
            </p>
            <p className="mt-1 max-w-md text-[11px] text-[var(--text-secondary)]">
              Two samples polled 5 seconds apart are required to calculate receive and send rates.
            </p>
          </div>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={data} margin={{ top: 8, right: 12, left: 4, bottom: 0 }}>
              <defs>
                <linearGradient id="oracle-net-mod-rx" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor={RX_COLOR} stopOpacity={0.22} />
                  <stop offset="95%" stopColor={RX_COLOR} stopOpacity={0.0} />
                </linearGradient>
                <linearGradient id="oracle-net-mod-tx" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor={TX_COLOR} stopOpacity={0.18} />
                  <stop offset="95%" stopColor={TX_COLOR} stopOpacity={0.0} />
                </linearGradient>
              </defs>
              <CartesianGrid stroke="var(--border-subtle)" strokeDasharray="3 3" vertical={false} />
              <XAxis
                dataKey="time"
                minTickGap={28}
                tick={{ fill: 'var(--text-muted)', fontSize: 11 }}
                axisLine={{ stroke: 'var(--border-subtle)' }}
                tickLine={false}
              />
              <YAxis
                width={68}
                domain={[0, 'auto']}
                tickFormatter={(val: number) => formatBytesPerSecond(val)}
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
                labelStyle={{ color: 'var(--text-secondary)', marginBottom: '2px' }}
                labelFormatter={(_label, payload) => {
                  const point = payload?.[0]?.payload as ChartPoint | undefined;
                  return point ? point.fullTime : String(_label);
                }}
                formatter={(value: unknown, name: unknown) => {
                  const label = name === 'rx' ? 'Receive (RX)' : 'Send (TX)';
                  if (typeof value !== 'number' || !Number.isFinite(value)) {
                    return ['Unavailable', label];
                  }
                  return [formatBytesPerSecond(value), label];
                }}
              />
              <Area
                type="monotone"
                dataKey="rx"
                name="rx"
                stroke={RX_COLOR}
                strokeWidth={1.8}
                fill="url(#oracle-net-mod-rx)"
                connectNulls={false}
                isAnimationActive={false}
              />
              <Area
                type="monotone"
                dataKey="tx"
                name="tx"
                stroke={TX_COLOR}
                strokeWidth={1.6}
                fill="url(#oracle-net-mod-tx)"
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
