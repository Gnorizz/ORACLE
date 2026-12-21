import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { oracleClient } from '../../services/oracleClient';
import type { ProcessHistoryResult, ProcessInfo } from '../../types/oracle';
import {
  buildProcessHistoryChartPoints,
  computeHistorySeriesStats,
  computeHistoryTimeDomain,
  formatHistoryAxisTime,
  getProcessIdentityKey,
  resolveProcessHistoryViewState,
  type ProcessHistoryChartPoint,
} from './processUtils';

type HistoryMetricView = 'combined' | 'cpu' | 'memory';

const HISTORY_LIMIT = 60;

const METRIC_OPTIONS: Array<{ id: HistoryMetricView; label: string }> = [
  { id: 'combined', label: 'CPU + Memory' },
  { id: 'cpu', label: 'CPU' },
  { id: 'memory', label: 'Memory' },
];

interface ProcessHistoryChartProps {
  process: ProcessInfo;
  snapshotCollectedAt: string | null;
  isElectron: boolean;
  fetchHistory?: (pid: number, limit?: number) => Promise<ProcessHistoryResult>;
}

export function ProcessHistoryChart({
  process,
  snapshotCollectedAt,
  isElectron,
  fetchHistory = oracleClient.processes.getHistory,
}: ProcessHistoryChartProps) {
  const [metricView, setMetricView] = useState<HistoryMetricView>('combined');
  const [history, setHistory] = useState<ProcessHistoryResult | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const identityKey = getProcessIdentityKey(process);
  const requestSeqRef = useRef(0);
  const activeIdentityRef = useRef(identityKey);

  // Immediately clear stale chart points when selected process or startTime changes (PID reuse safe)
  useEffect(() => {
    activeIdentityRef.current = identityKey;
    setHistory(null);
    setError(null);
    setLoading(isElectron);
  }, [identityKey, isElectron]);

  // Refresh history strictly in response to selected process identity or new snapshot collection
  useEffect(() => {
    if (!isElectron) {
      setHistory(null);
      setLoading(false);
      setError(null);
      return;
    }

    let cancelled = false;
    const seq = ++requestSeqRef.current;
    const targetIdentity = identityKey;

    void fetchHistory(process.pid, HISTORY_LIMIT)
      .then((res) => {
        if (
          cancelled ||
          seq !== requestSeqRef.current ||
          activeIdentityRef.current !== targetIdentity
        ) {
          return;
        }
        if (res.active && res.startTime !== process.startTime) {
          // Guard against mid-flight PID reuse where backend active history belongs to another lifecycle
          setHistory(null);
          setError('Process lifecycle changed (PID reuse detected); cleared stale history.');
          setLoading(false);
          return;
        }
        setHistory(res);
        setError(null);
        setLoading(false);
      })
      .catch((err) => {
        if (
          cancelled ||
          seq !== requestSeqRef.current ||
          activeIdentityRef.current !== targetIdentity
        ) {
          return;
        }
        setHistory(null);
        setError(err instanceof Error ? err.message : 'Unable to load process resource history.');
        setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isElectron, process.pid, process.startTime, identityKey, snapshotCollectedAt, fetchHistory]);

  const samples = history?.samples ?? [];

  const chartData = useMemo(
    () => buildProcessHistoryChartPoints(samples),
    [samples]
  );

  const timeDomain = useMemo(
    () => computeHistoryTimeDomain(chartData),
    [chartData]
  );

  const hasTimeGaps = useMemo(
    () => chartData.some((point) => point.isGap),
    [chartData]
  );

  const realPointCount = useMemo(
    () => chartData.filter((point) => !point.isGap).length,
    [chartData]
  );

  const stats = useMemo(() => computeHistorySeriesStats(samples), [samples]);

  const headerState = useMemo(
    () =>
      resolveProcessHistoryViewState({
        isElectron,
        loading,
        error,
        history,
      }),
    [isElectron, loading, error, history]
  );

  const hasEnoughPoints = realPointCount >= 2;
  const hasVisibleSeriesData =
    metricView === 'cpu'
      ? stats.hasAnyCpu
      : metricView === 'memory'
      ? stats.hasAnyMemory
      : stats.hasAnyCpu || stats.hasAnyMemory;

  return (
    <section
      aria-label="Selected process resource history"
      className="mt-4 border-t border-[var(--border-subtle)] pt-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
            Resource trend
          </p>
          <p className="mt-0.5 font-mono-tabular text-[11px] text-[var(--text-secondary)]">
            {headerState.subtitle}
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Process history metric view"
          className="flex items-center rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)] p-0.5"
        >
          {METRIC_OPTIONS.map((option) => (
            <button
              key={option.id}
              type="button"
              role="tab"
              aria-selected={metricView === option.id}
              onClick={() => setMetricView(option.id)}
              className={`whitespace-nowrap rounded-sm px-2 py-1 text-[11px] font-medium transition-colors ${
                metricView === option.id
                  ? 'bg-[var(--bg-elevated)] text-[var(--accent)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>

      {/* Compact stats summary */}
      {isElectron && samples.length > 0 && (
        <div className="mt-3 grid grid-cols-2 gap-2 rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)]/60 p-2.5 text-[11px]">
          <div>
            <span className="text-[var(--text-muted)]">CPU current / peak</span>
            <p className="mt-0.5 font-mono-tabular font-medium text-[var(--accent)]">
              {stats.cpuCurrent !== null ? `${stats.cpuCurrent.toFixed(1)}%` : '—'}
              <span className="mx-1 text-[var(--text-muted)]">/</span>
              <span className="text-[var(--text-secondary)]">
                {stats.cpuPeak !== null ? `${stats.cpuPeak.toFixed(1)}%` : '—'}
              </span>
            </p>
          </div>
          <div>
            <span className="text-[var(--text-muted)]">Memory current / peak</span>
            <p className="mt-0.5 font-mono-tabular font-medium text-[var(--status-success)]">
              {stats.memCurrent !== null ? `${stats.memCurrent.toFixed(1)}%` : '—'}
              <span className="mx-1 text-[var(--text-muted)]">/</span>
              <span className="text-[var(--text-secondary)]">
                {stats.memPeak !== null ? `${stats.memPeak.toFixed(1)}%` : '—'}
              </span>
            </p>
          </div>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="mt-3 rounded border border-[var(--status-error)]/40 bg-[var(--status-error)]/10 px-3 py-2 text-[11px] text-[var(--status-error)]"
        >
          {error}
        </div>
      )}

      <div className="mt-3 h-[168px] w-full">
        {!isElectron ? (
          <div className="flex h-full flex-col items-center justify-center rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)]/40 px-4 text-center">
            <p className="text-xs font-medium text-[var(--text-primary)]">
              Process history unavailable in browser preview
            </p>
            <p className="mt-1 text-[11px] text-[var(--text-secondary)]">
              Launch the Windows Electron desktop build to track per-process CPU and memory history.
            </p>
          </div>
        ) : headerState.status === 'loading' ? (
          <div className="flex h-full items-center justify-center rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)]/40">
            <p className="text-[11px] text-[var(--text-secondary)]">Loading process history...</p>
          </div>
        ) : headerState.status === 'error' && samples.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)]/40 px-4 text-center">
            <p className="text-xs font-medium text-[var(--text-primary)]">
              Unable to load process resource history
            </p>
            <p className="mt-1 text-[11px] leading-relaxed text-[var(--text-secondary)]">
              Refresh the process snapshot or re-select this process to retry history retrieval.
            </p>
          </div>
        ) : headerState.status === 'inactive' && samples.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)]/40 px-4 text-center">
            <p className="text-xs font-medium text-[var(--text-primary)]">
              History tracking inactive or evicted for this process
            </p>
            <p className="mt-1 text-[11px] leading-relaxed text-[var(--text-secondary)]">
              Keep this process selected to prioritize and retain consecutive resource samples.
            </p>
          </div>
        ) : !hasEnoughPoints || !hasVisibleSeriesData ? (
          <div className="flex h-full flex-col items-center justify-center rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)]/40 px-4 text-center">
            <p className="text-xs font-medium text-[var(--text-primary)]">
              {samples.length === 0
                ? 'No resource history recorded yet'
                : !hasEnoughPoints
                ? 'Collecting trend points (1 of 2 minimum)'
                : metricView === 'cpu'
                ? 'CPU baseline pending or restricted'
                : 'Memory metrics unavailable for this process'}
            </p>
            <p className="mt-1 text-[11px] leading-relaxed text-[var(--text-secondary)]">
              {samples.length < 2
                ? 'Keep Processes open to record consecutive snapshots for this process.'
                : 'OS access restrictions prevented reading this metric for the selected process.'}
            </p>
          </div>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={chartData} margin={{ top: 6, right: 8, left: -22, bottom: 0 }}>
              <defs>
                <linearGradient id="oracle-proc-cpu-grad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="var(--accent)" stopOpacity={0.26} />
                  <stop offset="95%" stopColor="var(--accent)" stopOpacity={0.0} />
                </linearGradient>
                <linearGradient id="oracle-proc-mem-grad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="var(--status-success)" stopOpacity={0.22} />
                  <stop offset="95%" stopColor="var(--status-success)" stopOpacity={0.0} />
                </linearGradient>
              </defs>
              <CartesianGrid stroke="var(--border-subtle)" strokeDasharray="3 3" vertical={false} />
              <XAxis
                dataKey="timestampMs"
                type="number"
                scale="time"
                domain={timeDomain}
                tickFormatter={(val: number) => formatHistoryAxisTime(val)}
                minTickGap={28}
                tick={{ fill: 'var(--text-muted)', fontSize: 10 }}
                axisLine={{ stroke: 'var(--border-subtle)' }}
                tickLine={false}
              />
              <YAxis
                domain={[0, 100]}
                tickFormatter={(val: number) => `${val}%`}
                tick={{ fill: 'var(--text-muted)', fontSize: 10 }}
                axisLine={false}
                tickLine={false}
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor: 'var(--border-default)',
                  borderRadius: '4px',
                  fontSize: '11px',
                  color: 'var(--text-primary)',
                }}
                labelStyle={{ color: 'var(--text-secondary)', marginBottom: '2px' }}
                labelFormatter={(label, payload) => {
                  const point = payload?.[0]?.payload as ProcessHistoryChartPoint | undefined;
                  if (point) {
                    return point.isGap ? `${point.fullTime} (polling gap)` : point.fullTime;
                  }
                  const numeric = typeof label === 'number' ? label : Number(label);
                  return Number.isFinite(numeric) ? formatHistoryAxisTime(numeric) : String(label);
                }}
                formatter={(value: unknown, name: unknown, item: { payload?: ProcessHistoryChartPoint }) => {
                  const key = String(name);
                  const metricLabel = key === 'cpu' ? 'CPU' : key === 'memory' ? 'Memory' : key;
                  if (item?.payload?.isGap) {
                    return ['Polling gap (>30s)', metricLabel];
                  }
                  if (typeof value !== 'number' || !Number.isFinite(value)) {
                    return ['Baseline / Unavailable', metricLabel];
                  }
                  return [`${value.toFixed(1)}%`, metricLabel];
                }}
              />
              {(metricView === 'combined' || metricView === 'cpu') && (
                <Area
                  type="monotone"
                  dataKey="cpu"
                  name="cpu"
                  stroke="var(--accent)"
                  strokeWidth={1.7}
                  fill="url(#oracle-proc-cpu-grad)"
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
                  strokeWidth={1.5}
                  fill="url(#oracle-proc-mem-grad)"
                  connectNulls={false}
                  isAnimationActive={false}
                />
              )}
            </AreaChart>
          </ResponsiveContainer>
        )}
      </div>

      {hasTimeGaps && hasEnoughPoints && (
        <p className="mt-1.5 text-[10px] text-[var(--text-muted)]">
          Horizontal spacing reflects elapsed time; breaks mark polling pauses longer than 30s.
        </p>
      )}
    </section>
  );
}
