import { useCallback, useEffect, useState } from 'react';
import {
  Camera,
  Clock,
  History,
  RefreshCw,
  Trash2,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useOracle } from '../../app/providers/OracleProvider';
import { ConfirmDialog } from '../../components/common/ConfirmDialog';
import { oracleClient } from '../../services/oracleClient';
import type {
  TimeMachineEventCategory,
  TimeMachinePeriodComparison,
  TimeMachineQueryResult,
  TimeMachineRange,
} from '../../types/oracle';
import { formatTimeOnly, formatTimestamp } from '../../utils/format';

const RANGES: Array<{ id: TimeMachineRange; label: string }> = [
  { id: '1h', label: '1h' },
  { id: '24h', label: '24h' },
  { id: '7d', label: '7d' },
  { id: '30d', label: '30d' },
  { id: 'all', label: 'All' },
];

const CATEGORIES: Array<{ id: TimeMachineEventCategory | 'all'; label: string }> = [
  { id: 'all', label: 'All events' },
  { id: 'alert', label: 'Alerts' },
  { id: 'system', label: 'System' },
  { id: 'maintenance', label: 'Maintenance' },
  { id: 'startup', label: 'Startup' },
  { id: 'applications', label: 'Applications' },
  { id: 'command', label: 'Commands' },
  { id: 'automation', label: 'Automation' },
  { id: 'workspace', label: 'Workspace' },
];

function formatDelta(value: number | null, suffix = '%'): string {
  if (value === null || !Number.isFinite(value)) return 'Insufficient baseline';
  const sign = value > 0 ? '+' : '';
  return `${sign}${value.toFixed(1)}${suffix}`;
}

export function TimeMachinePanel() {
  const { isElectron, openBlackBoxWithContext, showToast } = useOracle();
  const [range, setRange] = useState<TimeMachineRange>('24h');
  const [category, setCategory] = useState<TimeMachineEventCategory | 'all'>('all');
  const [compareWindow, setCompareWindow] = useState<'24h' | '7d'>('24h');
  const [data, setData] = useState<TimeMachineQueryResult | null>(null);
  const [comparison, setComparison] = useState<TimeMachinePeriodComparison | null>(null);
  const [loading, setLoading] = useState(true);
  const [capturing, setCapturing] = useState(false);
  const [savingConfig, setSavingConfig] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [queryRes, compareRes] = await Promise.all([
        oracleClient.timeMachine.query(range, category),
        oracleClient.timeMachine.compare(compareWindow),
      ]);
      setData(queryRes);
      setComparison(compareRes);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to load Time Machine history.', 'error');
    } finally {
      setLoading(false);
    }
  }, [range, category, compareWindow, showToast]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleCaptureNow = async () => {
    setCapturing(true);
    try {
      const snap = await oracleClient.timeMachine.captureNow();
      if (snap) {
        showToast('Captured system snapshot to Time Machine.', 'success');
        await loadData();
      } else {
        showToast('Telemetry baseline is not ready yet or running in browser preview.', 'warning');
      }
    } finally {
      setCapturing(false);
    }
  };

  const handleUpdateInterval = async (intervalMs: number) => {
    setSavingConfig(true);
    try {
      const cfg = await oracleClient.timeMachine.updateConfig({ sampleIntervalMs: intervalMs });
      setData((prev) => (prev ? { ...prev, config: cfg } : prev));
      showToast(`Snapshot interval set to ${Math.round(cfg.sampleIntervalMs / 1000)}s.`, 'success');
    } finally {
      setSavingConfig(false);
    }
  };

  const handleUpdateRetention = async (maxAgeDays: number) => {
    setSavingConfig(true);
    try {
      const cfg = await oracleClient.timeMachine.updateConfig({ maxAgeDays });
      setData((prev) => (prev ? { ...prev, config: cfg } : prev));
      showToast(`Time Machine retention set to ${cfg.maxAgeDays} days.`, 'success');
    } finally {
      setSavingConfig(false);
    }
  };

  const handleToggleEnabled = async (enabled: boolean) => {
    setSavingConfig(true);
    try {
      const cfg = await oracleClient.timeMachine.updateConfig({ enabled });
      setData((prev) => (prev ? { ...prev, config: cfg } : prev));
      showToast(enabled ? 'Time Machine recording enabled.' : 'Time Machine recording paused.', 'info');
    } finally {
      setSavingConfig(false);
    }
  };

  const handleClear = async () => {
    const res = await oracleClient.timeMachine.clearHistory(true);
    setConfirmClear(false);
    showToast(res.message, res.ok ? 'success' : 'warning');
    if (res.ok) {
      await loadData();
    }
  };

  const chartData = (data?.snapshots ?? []).map((s) => ({
    label: range === '1h' ? formatTimeOnly(s.capturedAt) : formatTimestamp(s.capturedAt),
    cpu: s.cpuUsagePercent,
    memory: s.memoryUsagePercent,
    storage: s.storageUsagePercent,
  }));

  return (
    <div className="space-y-6">
      {/* Toolbar */}
      <div className="flex flex-col gap-3 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
            <Clock className="h-4 w-4 text-[var(--accent)]" />
            <span>System Time Machine</span>
          </h2>
          <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
            Persistent SQLite hardware snapshots &amp; observed system timeline
            {data ? ` · ${data.totalStoredSnapshots} snapshots · ${data.totalStoredEvents} events stored` : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] p-0.5">
            {RANGES.map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => setRange(r.id)}
                className={`rounded px-2.5 py-1 font-mono-tabular text-[11px] transition-colors ${
                  range === r.id
                    ? 'bg-[var(--accent-soft)] font-medium text-[var(--accent)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {r.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            disabled={!isElectron || capturing}
            onClick={() => void handleCaptureNow()}
            className="inline-flex items-center gap-1.5 rounded bg-[var(--accent)] px-3 py-1.5 text-xs font-medium text-[var(--accent-contrast)] hover:bg-[var(--accent-secondary)] disabled:opacity-40"
          >
            <Camera className="h-3.5 w-3.5" />
            <span>{capturing ? 'Capturing...' : 'Capture now'}</span>
          </button>

          <button
            type="button"
            onClick={() =>
              openBlackBoxWithContext({
                categories: category === 'all' ? undefined : [category],
                sourceRoute: 'oracle-ai',
              })
            }
            className="inline-flex items-center gap-1.5 rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--accent)]/60"
          >
            <History className="h-3.5 w-3.5 text-[var(--accent)]" />
            <span>Open in Black Box</span>
          </button>

          <button
            type="button"
            disabled={loading}
            onClick={() => void loadData()}
            aria-label="Refresh Time Machine"
            className="rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] p-1.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Period Comparison Row */}
      <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3">
          <div>
            <h3 className="text-xs font-semibold text-[var(--text-primary)]">
              {comparison?.windowLabel ?? 'Period comparison'}
            </h3>
            <p className="text-[11px] text-[var(--text-muted)]">
              {comparison?.note ?? 'Waiting for snapshot baseline.'}
            </p>
          </div>
          <div className="flex rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)] p-0.5">
            {(['24h', '7d'] as const).map((w) => (
              <button
                key={w}
                type="button"
                onClick={() => setCompareWindow(w)}
                className={`rounded px-2.5 py-1 font-mono-tabular text-[11px] ${
                  compareWindow === w
                    ? 'bg-[var(--accent-soft)] font-medium text-[var(--accent)]'
                    : 'text-[var(--text-secondary)]'
                }`}
              >
                {w === '24h' ? '24h delta' : '7d delta'}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {[
            {
              label: 'Avg CPU',
              current:
                data?.summary.avgCpuPercent !== null && data?.summary.avgCpuPercent !== undefined
                  ? `${data.summary.avgCpuPercent.toFixed(1)}%`
                  : 'Unavailable',
              delta: comparison?.deltas.cpuPercentDelta ?? null,
              suffix: '%',
            },
            {
              label: 'Peak CPU',
              current:
                data?.summary.maxCpuPercent !== null && data?.summary.maxCpuPercent !== undefined
                  ? `${data.summary.maxCpuPercent.toFixed(1)}%`
                  : 'Unavailable',
              delta: null,
              suffix: '%',
            },
            {
              label: 'Avg Memory',
              current:
                data?.summary.avgMemoryPercent !== null && data?.summary.avgMemoryPercent !== undefined
                  ? `${data.summary.avgMemoryPercent.toFixed(1)}%`
                  : 'Unavailable',
              delta: comparison?.deltas.memoryPercentDelta ?? null,
              suffix: '%',
            },
            {
              label: 'Avg Storage',
              current:
                data?.summary.avgStoragePercent !== null && data?.summary.avgStoragePercent !== undefined
                  ? `${data.summary.avgStoragePercent.toFixed(1)}%`
                  : 'Unavailable',
              delta: comparison?.deltas.storagePercentDelta ?? null,
              suffix: '%',
            },
          ].map((stat) => (
            <div
              key={stat.label}
              className="rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)] px-3.5 py-3"
            >
              <p className="text-[11px] text-[var(--text-muted)]">{stat.label}</p>
              <p className="mt-1 font-mono-tabular text-lg font-semibold text-[var(--text-primary)]">
                {stat.current}
              </p>
              {stat.delta !== null ? (
                <p className="mt-1 flex items-center gap-1 font-mono-tabular text-[11px] text-[var(--text-secondary)]">
                  {stat.delta > 0 ? (
                    <TrendingUp className="h-3 w-3 text-[var(--status-warning)]" />
                  ) : (
                    <TrendingDown className="h-3 w-3 text-[var(--status-success)]" />
                  )}
                  <span>{formatDelta(stat.delta, stat.suffix)} vs prior period</span>
                </p>
              ) : (
                <p className="mt-1 text-[10px] text-[var(--text-muted)]">
                  {data?.summary.sampleCount ?? 0} sample(s) in range
                </p>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Historical Chart + Events Split */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <section className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] p-5 lg:col-span-7">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h3 className="text-xs font-semibold text-[var(--text-primary)]">
                Historical CPU, Memory &amp; Storage Trends
              </h3>
              <p className="text-[11px] text-[var(--text-muted)]">
                Only persisted real telemetry samples are plotted; unavailable metrics remain null.
              </p>
            </div>
          </div>

          {chartData.length === 0 ? (
            <div className="flex h-[260px] flex-col items-center justify-center rounded border border-dashed border-[var(--border-subtle)] bg-[var(--bg-secondary)]/50 px-6 text-center">
              <p className="text-xs font-medium text-[var(--text-primary)]">
                {isElectron
                  ? 'No snapshots recorded in this window yet'
                  : 'Time Machine requires the Windows Electron runtime'}
              </p>
              <p className="mt-1 max-w-md text-[11px] text-[var(--text-secondary)]">
                {isElectron
                  ? 'Snapshots capture automatically at your configured interval, or click "Capture now" to store the current sample immediately.'
                  : 'Browser preview never fabricates historical telemetry.'}
              </p>
            </div>
          ) : (
            <div className="h-[260px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={chartData} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                  <CartesianGrid stroke="var(--border-subtle)" strokeDasharray="3 3" vertical={false} />
                  <XAxis
                    dataKey="label"
                    tick={{ fill: 'var(--text-muted)', fontSize: 10 }}
                    minTickGap={28}
                  />
                  <YAxis
                    domain={[0, 100]}
                    tick={{ fill: 'var(--text-muted)', fontSize: 10 }}
                    tickFormatter={(v) => `${v}%`}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: 'var(--bg-elevated)',
                      border: '1px solid var(--border-default)',
                      borderRadius: '6px',
                      fontSize: '11px',
                    }}
                  />
                  <Line
                    type="monotone"
                    dataKey="cpu"
                    name="CPU %"
                    stroke="#C5A66A"
                    strokeWidth={2}
                    dot={false}
                    connectNulls={false}
                  />
                  <Line
                    type="monotone"
                    dataKey="memory"
                    name="Memory %"
                    stroke="#60A5FA"
                    strokeWidth={1.75}
                    dot={false}
                    connectNulls={false}
                  />
                  <Line
                    type="monotone"
                    dataKey="storage"
                    name="Storage %"
                    stroke="#34D399"
                    strokeWidth={1.5}
                    dot={false}
                    connectNulls={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>

        {/* Observed Event Timeline */}
        <section className="flex flex-col rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] lg:col-span-5">
          <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-4 py-3">
            <h3 className="text-xs font-semibold text-[var(--text-primary)]">Observed Event Timeline</h3>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as TimeMachineEventCategory | 'all')}
              className="rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-2 py-1 text-[11px] text-[var(--text-primary)]"
            >
              {CATEGORIES.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>

          <div className="oracle-scroll max-h-[290px] flex-1 overflow-y-auto">
            {!data || data.events.length === 0 ? (
              <p className="px-4 py-10 text-center text-xs text-[var(--text-secondary)]">
                No observed system, maintenance, alert, or command events recorded in this range.
              </p>
            ) : (
              <ul className="divide-y divide-[var(--border-subtle)]">
                {data.events.map((evt) => (
                  <li key={evt.id} className="px-4 py-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono-tabular text-[10px] uppercase tracking-wide text-[var(--accent)]">
                        {evt.category} · {evt.source}
                      </span>
                      <span className="font-mono-tabular text-[10px] text-[var(--text-muted)]">
                        {formatTimestamp(evt.occurredAt)}
                      </span>
                    </div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="mt-1 text-xs font-medium text-[var(--text-primary)]">{evt.title}</p>
                        <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">{evt.detail}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          const occurredMs = new Date(evt.occurredAt).getTime();
                          const windowHalf = 30 * 60_000;
                          openBlackBoxWithContext({
                            selectedEventId: evt.id,
                            startAt: Number.isFinite(occurredMs)
                              ? new Date(occurredMs - windowHalf).toISOString()
                              : undefined,
                            endAt: Number.isFinite(occurredMs)
                              ? new Date(occurredMs + windowHalf).toISOString()
                              : undefined,
                            sourceRoute: 'oracle-ai',
                          });
                        }}
                        className="mt-1 shrink-0 rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)] px-2 py-0.5 text-[10px] font-medium text-[var(--accent)] hover:border-[var(--accent)]"
                      >
                        Inspect
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      </div>

      {/* Retention & Recording Controls */}
      <div className="flex flex-col gap-4 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-4 text-xs">
          <label className="flex items-center gap-2 text-[var(--text-primary)]">
            <input
              type="checkbox"
              disabled={!isElectron || savingConfig}
              checked={data?.config.enabled ?? true}
              onChange={(e) => void handleToggleEnabled(e.target.checked)}
              className="h-4 w-4 accent-[var(--accent)]"
            />
            <span>Automatic recording</span>
          </label>

          <label className="flex items-center gap-2 text-[var(--text-secondary)]">
            <span>Interval:</span>
            <select
              disabled={!isElectron || savingConfig}
              value={data?.config.sampleIntervalMs ?? 60_000}
              onChange={(e) => void handleUpdateInterval(Number(e.target.value))}
              className="rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-2 py-1 font-mono-tabular text-xs text-[var(--text-primary)]"
            >
              <option value={15000}>15 seconds</option>
              <option value={30000}>30 seconds</option>
              <option value={60000}>1 minute</option>
              <option value={300000}>5 minutes</option>
              <option value={900000}>15 minutes</option>
            </select>
          </label>

          <label className="flex items-center gap-2 text-[var(--text-secondary)]">
            <span>Retention:</span>
            <select
              disabled={!isElectron || savingConfig}
              value={data?.config.maxAgeDays ?? 30}
              onChange={(e) => void handleUpdateRetention(Number(e.target.value))}
              className="rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-2 py-1 font-mono-tabular text-xs text-[var(--text-primary)]"
            >
              <option value={7}>7 days</option>
              <option value={30}>30 days</option>
              <option value={90}>90 days</option>
              <option value={180}>180 days</option>
            </select>
          </label>
        </div>

        <button
          type="button"
          disabled={!isElectron}
          onClick={() => setConfirmClear(true)}
          className="inline-flex items-center gap-1.5 rounded border border-[var(--status-error)]/50 px-3 py-1.5 text-xs font-medium text-[var(--status-error)] hover:bg-[var(--status-error)]/10 disabled:opacity-40"
        >
          <Trash2 className="h-3.5 w-3.5" />
          <span>Clear history</span>
        </button>
      </div>

      <ConfirmDialog
        open={confirmClear}
        title="Clear System Time Machine history?"
        description="This permanently erases all stored historical telemetry snapshots and observed timeline events from SQLite."
        confirmLabel="Clear Time Machine"
        destructive
        onCancel={() => setConfirmClear(false)}
        onConfirm={() => void handleClear()}
      />
    </div>
  );
}
