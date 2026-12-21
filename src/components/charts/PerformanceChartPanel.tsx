import { useMemo, useState } from 'react';
import { ArrowUpRight } from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useOracle } from '../../app/providers/OracleProvider';
import type { TelemetryWindow } from '../../types/oracle';
import { formatBytesPerSecond } from '../../utils/format';

type MetricTab = 'cpu' | 'memory' | 'storage' | 'network';

interface SystemChartPoint {
  timestampMs: number;
  time: string;
  fullTime: string;
  cpu: number | null;
  memory: number | null;
  storage: number | null;
}

interface NetworkChartPoint {
  timestampMs: number;
  time: string;
  fullTime: string;
  rx: number | null;
  tx: number | null;
}

const TAB_META: Record<MetricTab, { label: string; unit: string; color: string }> = {
  cpu: { label: 'CPU', unit: '%', color: 'var(--accent)' },
  memory: { label: 'Memory', unit: '%', color: 'var(--status-success)' },
  storage: { label: 'Storage', unit: '%', color: '#8ca4bd' },
  network: { label: 'Network', unit: 'B/s', color: 'var(--accent)' },
};

const NETWORK_RX_COLOR = 'var(--accent)';
const NETWORK_TX_COLOR = '#8ca4bd';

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

export function PerformanceChartPanel() {
  const {
    isElectron,
    telemetryWindow,
    setTelemetryWindow,
    telemetryState,
    telemetryHistory,
    telemetryLoading,
    telemetryError,
    networkSnapshot,
    networkHistory,
    networkWindow,
    setNetworkWindow,
    networkLoading,
    networkError,
    navigate,
  } = useOracle();

  const [activeTab, setActiveTab] = useState<MetricTab>('cpu');
  const isNetworkTab = activeTab === 'network';
  const meta = TAB_META[activeTab];
  const activeWindow = isNetworkTab ? networkWindow : telemetryWindow;

  const systemSamples = telemetryHistory?.samples ?? [];
  const networkSamples = networkHistory?.samples ?? [];

  const systemData = useMemo<SystemChartPoint[]>(
    () =>
      systemSamples.map((sample) => ({
        timestampMs: sample.timestampMs,
        time: formatAxisTime(sample.timestampMs, telemetryWindow),
        fullTime: formatTooltipTime(sample.timestampMs),
        cpu: sample.cpuUsagePercent,
        memory: sample.memoryUsagePercent,
        storage: sample.storageUsagePercent,
      })),
    [systemSamples, telemetryWindow]
  );

  const networkData = useMemo<NetworkChartPoint[]>(
    () =>
      networkSamples.map((sample) => ({
        timestampMs: sample.timestampMs,
        time: formatAxisTime(sample.timestampMs, networkWindow),
        fullTime: formatTooltipTime(sample.timestampMs),
        rx: sample.rxBytesPerSec,
        tx: sample.txBytesPerSec,
      })),
    [networkSamples, networkWindow]
  );

  const systemSummary = useMemo(() => {
    if (isNetworkTab) return { latest: null, avg: null, peak: null };
    let latest: number | null = null;
    let sum = 0;
    let count = 0;
    let peak: number | null = null;

    for (const point of systemData) {
      const value = point[activeTab];
      if (value === null || !Number.isFinite(value)) continue;
      latest = value;
      sum += value;
      count += 1;
      if (peak === null || value > peak) peak = value;
    }

    return {
      latest,
      avg: count > 0 ? Math.round((sum / count) * 10) / 10 : null,
      peak,
    };
  }, [systemData, activeTab, isNetworkTab]);

  const networkSummary = useMemo(() => {
    let latestRx: number | null = null;
    let latestTx: number | null = null;
    let rxSum = 0;
    let rxCount = 0;
    let txSum = 0;
    let txCount = 0;
    let peakRx: number | null = null;
    let peakTx: number | null = null;

    for (const point of networkData) {
      if (point.rx !== null && Number.isFinite(point.rx)) {
        latestRx = point.rx;
        rxSum += point.rx;
        rxCount += 1;
        if (peakRx === null || point.rx > peakRx) peakRx = point.rx;
      }
      if (point.tx !== null && Number.isFinite(point.tx)) {
        latestTx = point.tx;
        txSum += point.tx;
        txCount += 1;
        if (peakTx === null || point.tx > peakTx) peakTx = point.tx;
      }
    }

    return {
      latestRx,
      latestTx,
      avgRx: rxCount > 0 ? rxSum / rxCount : null,
      avgTx: txCount > 0 ? txSum / txCount : null,
      peakRx,
      peakTx,
    };
  }, [networkData]);

  const isUnavailable = isNetworkTab
    ? !isElectron || (networkHistory !== null && !networkHistory.available)
    : !isElectron || (telemetryState !== null && !telemetryState.available);

  const serviceError = isNetworkTab
    ? networkError
    : telemetryError ?? telemetryState?.lastError ?? null;

  const hasSamples = isNetworkTab ? networkData.length > 0 : systemData.length > 0;
  const isLoading = isNetworkTab ? networkLoading : telemetryLoading;

  const handleWindowClick = (key: TelemetryWindow) => {
    if (isNetworkTab) {
      void setNetworkWindow(key);
    } else {
      void setTelemetryWindow(key);
    }
  };

  const hasNumericNetworkPoint = networkData.some(
    (p) =>
      (p.rx !== null && Number.isFinite(p.rx)) || (p.tx !== null && Number.isFinite(p.tx))
  );

  return (
    <section
      aria-label="Performance history"
      className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] p-5"
    >
      <div className="flex flex-col gap-4 border-b border-[var(--border-subtle)] pb-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <div className="flex flex-wrap items-baseline gap-2.5">
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">Performance history</h2>
            <span className="text-[11px] text-[var(--text-secondary)]">
              {isUnavailable
                ? isNetworkTab && isElectron
                  ? 'Windows counters unavailable'
                  : 'Desktop runtime required'
                : isNetworkTab
                ? `Aggregate active physical adapters · ${networkSamples.length} samples in ${networkWindow}`
                : telemetryState?.running
                ? `Live telemetry · ${systemSamples.length} samples in ${telemetryWindow}`
                : 'Telemetry service idle'}
            </span>
          </div>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            {isNetworkTab
              ? 'Real-time receive (RX) and send (TX) throughput polled every 5 seconds.'
              : `Real-time ${meta.label.toLowerCase()} utilisation collected by the main-process telemetry service.`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div
            role="tablist"
            aria-label="Performance metric"
            className="flex items-center rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)] p-0.5"
          >
            {(['cpu', 'memory', 'storage', 'network'] as MetricTab[]).map((tab) => (
              <button
                key={tab}
                type="button"
                role="tab"
                aria-selected={activeTab === tab}
                onClick={() => setActiveTab(tab)}
                className={`whitespace-nowrap shrink-0 rounded-sm px-3 py-1.5 text-xs font-medium transition-colors ${
                  activeTab === tab
                    ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {TAB_META[tab].label}
              </button>
            ))}
          </div>

          <div
            role="tablist"
            aria-label="Performance time window"
            className="flex items-center rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)] p-0.5"
          >
            {WINDOW_OPTIONS.map((key) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={activeWindow === key}
                onClick={() => handleWindowClick(key)}
                className={`whitespace-nowrap shrink-0 rounded-sm px-2.5 py-1.5 font-mono-tabular text-[11px] transition-colors ${
                  activeWindow === key
                    ? 'bg-[var(--bg-elevated)] text-[var(--accent)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {key}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => navigate(isNetworkTab ? 'network' : 'system')}
            className="inline-flex whitespace-nowrap shrink-0 items-center gap-1 rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)]"
          >
            <span>{isNetworkTab ? 'Network' : 'System'}</span>
            <ArrowUpRight className="h-3.5 w-3.5 text-[var(--accent)]" />
          </button>
        </div>
      </div>

      {serviceError && (
        <div
          role="alert"
          className="mt-4 rounded border border-[var(--status-error)]/40 bg-[var(--status-error)]/10 px-3.5 py-2 text-xs text-[var(--status-error)]"
        >
          {isNetworkTab ? 'Network sampling issue' : 'Telemetry collection issue'}: {serviceError}
        </div>
      )}

      {isNetworkTab ? (
        <div className="mt-4 flex flex-wrap items-baseline justify-between gap-3">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            <div className="flex items-baseline gap-2">
              <span
                className="inline-block h-2 w-2 rounded-full"
                style={{ backgroundColor: NETWORK_RX_COLOR }}
                aria-hidden="true"
              />
              <span className="text-[11px] font-medium text-[var(--text-secondary)]">RX</span>
              <span className="font-mono-tabular text-xl font-semibold text-[var(--text-primary)]">
                {formatBytesPerSecond(networkSummary.latestRx)}
              </span>
              {networkSummary.peakRx !== null && (
                <span className="font-mono-tabular text-[11px] text-[var(--text-muted)]">
                  Peak {formatBytesPerSecond(networkSummary.peakRx)}
                </span>
              )}
            </div>

            <div className="flex items-baseline gap-2">
              <span
                className="inline-block h-2 w-2 rounded-full"
                style={{ backgroundColor: NETWORK_TX_COLOR }}
                aria-hidden="true"
              />
              <span className="text-[11px] font-medium text-[var(--text-secondary)]">TX</span>
              <span className="font-mono-tabular text-xl font-semibold text-[var(--text-primary)]">
                {formatBytesPerSecond(networkSummary.latestTx)}
              </span>
              {networkSummary.peakTx !== null && (
                <span className="font-mono-tabular text-[11px] text-[var(--text-muted)]">
                  Peak {formatBytesPerSecond(networkSummary.peakTx)}
                </span>
              )}
            </div>
          </div>

          {networkSnapshot?.collectedAt && (
            <span className="font-mono-tabular text-[11px] text-[var(--text-muted)]">
              Updated {formatTooltipTime(Date.parse(networkSnapshot.collectedAt))}
            </span>
          )}
        </div>
      ) : (
        <div className="mt-4 flex flex-wrap items-baseline justify-between gap-3">
          <div className="flex flex-wrap items-baseline gap-2">
            <span className="font-mono-tabular text-2xl font-semibold text-[var(--text-primary)]">
              {systemSummary.latest !== null ? systemSummary.latest.toFixed(1) : '—'}
            </span>
            <span className="text-xs text-[var(--text-secondary)]">
              {systemSummary.latest !== null ? meta.unit : isUnavailable ? 'Unavailable' : 'Sampling'}
            </span>
            {systemSummary.avg !== null && systemSummary.peak !== null && (
              <span className="ml-2 font-mono-tabular text-[11px] text-[var(--text-muted)]">
                Avg {systemSummary.avg.toFixed(1)}% · Peak {systemSummary.peak.toFixed(1)}% ({telemetryWindow})
              </span>
            )}
          </div>

          {telemetryState?.lastFastSampleAt && (
            <span className="font-mono-tabular text-[11px] text-[var(--text-muted)]">
              Updated {formatTooltipTime(Date.parse(telemetryState.lastFastSampleAt))}
            </span>
          )}
        </div>
      )}

      <div className="mt-4 h-[230px] w-full">
        {isLoading && !hasSamples ? (
          <div className="flex h-full items-center justify-center rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)]/50">
            <p className="text-xs text-[var(--text-secondary)]">
              {isNetworkTab
                ? 'Connecting to network throughput sampler...'
                : 'Connecting to live telemetry stream...'}
            </p>
          </div>
        ) : isUnavailable ? (
          <div className="flex h-full flex-col items-center justify-center rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)]/40 px-6 text-center">
            <p className="text-xs font-medium text-[var(--text-primary)]">
              {isNetworkTab
                ? 'Live network throughput is unavailable'
                : 'Live performance history is unavailable in browser preview'}
            </p>
            <p className="mt-1.5 max-w-md text-[11px] leading-relaxed text-[var(--text-secondary)]">
              {isNetworkTab
                ? networkHistory?.reason ??
                  networkSnapshot?.reason ??
                  'Launch the Windows Electron desktop build to view real receive/send rates.'
                : telemetryState?.reason ??
                  'Launch the Windows Electron desktop build to view real CPU, memory, and storage telemetry.'}
            </p>
          </div>
        ) : !hasSamples || (isNetworkTab && !hasNumericNetworkPoint) ? (
          <div className="flex h-full flex-col items-center justify-center rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)]/40 px-6 text-center">
            <p className="text-xs font-medium text-[var(--text-primary)]">
              {isNetworkTab
                ? 'Establishing network counter baseline'
                : 'Waiting for initial telemetry samples'}
            </p>
            <p className="mt-1 max-w-md text-[11px] text-[var(--text-secondary)]">
              {isNetworkTab
                ? 'Receive/send rates require two samples polled every 5 seconds.'
                : `Metrics buffer every ${Math.round((telemetryState?.fastIntervalMs ?? 2000) / 1000)} seconds.`}
            </p>
          </div>
        ) : isNetworkTab ? (
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={networkData} margin={{ top: 8, right: 12, left: 4, bottom: 0 }}>
              <defs>
                <linearGradient id="oracle-grad-net-rx" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor={NETWORK_RX_COLOR} stopOpacity={0.22} />
                  <stop offset="95%" stopColor={NETWORK_RX_COLOR} stopOpacity={0.0} />
                </linearGradient>
                <linearGradient id="oracle-grad-net-tx" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor={NETWORK_TX_COLOR} stopOpacity={0.18} />
                  <stop offset="95%" stopColor={NETWORK_TX_COLOR} stopOpacity={0.0} />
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
                  const point = payload?.[0]?.payload as NetworkChartPoint | undefined;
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
                stroke={NETWORK_RX_COLOR}
                strokeWidth={1.8}
                fill="url(#oracle-grad-net-rx)"
                connectNulls={false}
                isAnimationActive={false}
              />
              <Area
                type="monotone"
                dataKey="tx"
                name="tx"
                stroke={NETWORK_TX_COLOR}
                strokeWidth={1.6}
                fill="url(#oracle-grad-net-tx)"
                connectNulls={false}
                isAnimationActive={false}
              />
            </AreaChart>
          </ResponsiveContainer>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={systemData} margin={{ top: 8, right: 12, left: -18, bottom: 0 }}>
              <defs>
                <linearGradient id={`oracle-grad-${activeTab}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor={meta.color} stopOpacity={0.22} />
                  <stop offset="95%" stopColor={meta.color} stopOpacity={0.0} />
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
                labelStyle={{ color: 'var(--text-secondary)', marginBottom: '2px' }}
                labelFormatter={(_label, payload) => {
                  const point = payload?.[0]?.payload as SystemChartPoint | undefined;
                  return point ? point.fullTime : String(_label);
                }}
                formatter={(value: unknown) => {
                  if (typeof value !== 'number' || !Number.isFinite(value)) {
                    return ['Unavailable', meta.label];
                  }
                  return [`${value.toFixed(1)} ${meta.unit}`, meta.label];
                }}
              />
              <Area
                type="monotone"
                dataKey={activeTab}
                stroke={meta.color}
                strokeWidth={1.8}
                fill={`url(#oracle-grad-${activeTab})`}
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
