import { useState } from 'react';
import { RefreshCw, Trash2 } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ConfirmDialog } from '../../components/common/ConfirmDialog';
import { oracleClient } from '../../services/oracleClient';
import type { FocusIntelligenceSnapshot, FocusSessionRecord } from '../../types/oracle';
import { formatTimestamp } from '../../utils/format';

function formatDurationCompact(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds)) return '—';
  const safe = Math.max(0, Math.round(seconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) return `${hrs}h ${mins}m`;
  if (mins > 0) return `${mins}m ${secs > 0 ? `${secs}s` : ''}`.trim();
  return `${secs}s`;
}

interface FocusIntelligencePanelProps {
  snapshot: FocusIntelligenceSnapshot | null;
  loading: boolean;
  onRefresh: () => Promise<void>;
  showToast: (message: string, level?: 'info' | 'success' | 'warning' | 'error') => void;
}

export function FocusIntelligencePanel({
  snapshot,
  loading,
  onRefresh,
  showToast,
}: FocusIntelligencePanelProps) {
  const [sessionToDelete, setSessionToDelete] = useState<FocusSessionRecord | null>(null);

  const handleDeleteSession = async () => {
    if (!sessionToDelete) return;
    try {
      await oracleClient.focusSessions.remove(sessionToDelete.id);
      await onRefresh();
      showToast('Recorded session removed.', 'info');
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Unable to delete session.', 'error');
    } finally {
      setSessionToDelete(null);
    }
  };

  if (loading && !snapshot) {
    return (
      <div className="mt-6 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] px-6 py-12 text-center text-xs text-[var(--text-muted)]">
        Computing local focus intelligence…
      </div>
    );
  }

  const data = snapshot;
  const hasAnyFocus = Boolean(data && (data.completedFocusSessions > 0 || data.interruptedFocusSessions > 0));
  const hasChartData = Boolean(
    data && data.dailyBuckets.some((b) => b.focusMinutes > 0 || b.tasksCompleted > 0)
  );

  return (
    <div className="mt-6 flex min-h-0 flex-1 flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">Focus intelligence</h2>
          <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
            Computed locally strictly from your recorded Focus Timer sessions and tasks.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void onRefresh()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded border border-[var(--border-default)] bg-[var(--bg-card)] px-3 py-1.5 text-xs text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      {/* KPI Row */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4">
          <p className="text-[11px] text-[var(--text-secondary)]">Today focus time</p>
          <p className="mt-1 font-mono-tabular text-xl font-semibold text-[var(--text-primary)]">
            {formatDurationCompact(data?.todayFocusSeconds ?? 0)}
          </p>
        </div>
        <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4">
          <p className="text-[11px] text-[var(--text-secondary)]">7-day focus time</p>
          <p className="mt-1 font-mono-tabular text-xl font-semibold text-[var(--text-primary)]">
            {formatDurationCompact(data?.weekFocusSeconds ?? 0)}
          </p>
        </div>
        <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4">
          <p className="text-[11px] text-[var(--text-secondary)]">Total recorded</p>
          <p className="mt-1 font-mono-tabular text-xl font-semibold text-[var(--accent)]">
            {formatDurationCompact(data?.totalFocusSeconds ?? 0)}
          </p>
        </div>
        <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4">
          <p className="text-[11px] text-[var(--text-secondary)]">Sessions (done / stopped)</p>
          <p className="mt-1 font-mono-tabular text-xl font-semibold text-[var(--text-primary)]">
            {data?.completedFocusSessions ?? 0}
            <span className="text-sm font-normal text-[var(--text-muted)]">
              {' '}/ {data?.interruptedFocusSessions ?? 0}
            </span>
          </p>
        </div>
        <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4">
          <p className="text-[11px] text-[var(--text-secondary)]">Average completed</p>
          <p className="mt-1 font-mono-tabular text-xl font-semibold text-[var(--text-primary)]">
            {formatDurationCompact(data?.averageFocusSessionSec ?? null)}
          </p>
        </div>
      </div>

      {/* Observations + Task Breakdown */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] p-5 lg:col-span-7">
          <h3 className="text-xs font-semibold text-[var(--text-primary)]">Local observations</h3>
          <ul className="mt-3 space-y-2">
            {(data?.observations ?? ['No data available yet.']).map((line, i) => (
              <li
                key={i}
                className="border-l-2 border-[var(--accent)]/50 pl-3 text-xs leading-relaxed text-[var(--text-secondary)]"
              >
                {line}
              </li>
            ))}
          </ul>
        </div>

        <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] p-5 lg:col-span-5">
          <h3 className="text-xs font-semibold text-[var(--text-primary)]">Task overview</h3>
          <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2.5 text-xs">
            <div>
              <dt className="text-[11px] text-[var(--text-muted)]">Total tasks</dt>
              <dd className="font-mono-tabular text-base font-semibold text-[var(--text-primary)]">
                {data?.tasksTotal ?? 0}
              </dd>
            </div>
            <div>
              <dt className="text-[11px] text-[var(--text-muted)]">Completed</dt>
              <dd className="font-mono-tabular text-base font-semibold text-[var(--status-success)]">
                {data?.tasksCompleted ?? 0}
              </dd>
            </div>
            <div>
              <dt className="text-[11px] text-[var(--text-muted)]">Pending</dt>
              <dd className="font-mono-tabular text-base font-semibold text-[var(--text-primary)]">
                {data?.tasksPending ?? 0}
              </dd>
            </div>
            <div>
              <dt className="text-[11px] text-[var(--text-muted)]">Overdue</dt>
              <dd
                className={`font-mono-tabular text-base font-semibold ${
                  (data?.tasksOverdue ?? 0) > 0
                    ? 'text-[var(--status-error)]'
                    : 'text-[var(--text-primary)]'
                }`}
              >
                {data?.tasksOverdue ?? 0}
              </dd>
            </div>
            <div>
              <dt className="text-[11px] text-[var(--text-muted)]">Done today</dt>
              <dd className="font-mono-tabular text-sm text-[var(--text-secondary)]">
                {data?.tasksCompletedToday ?? 0}
              </dd>
            </div>
            <div>
              <dt className="text-[11px] text-[var(--text-muted)]">Done this week</dt>
              <dd className="font-mono-tabular text-sm text-[var(--text-secondary)]">
                {data?.tasksCompletedThisWeek ?? 0}
              </dd>
            </div>
          </dl>
        </div>
      </div>

      {/* 7-Day Activity Chart */}
      <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] p-5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-semibold text-[var(--text-primary)]">
            Past 7 days — focus minutes & completed tasks
          </h3>
          <span className="text-[10px] text-[var(--text-muted)]">Local calendar days</span>
        </div>

        {!hasChartData ? (
          <div className="flex h-52 items-center justify-center text-center">
            <div>
              <p className="text-xs font-medium text-[var(--text-primary)]">No 7-day activity yet</p>
              <p className="mt-1 text-[11px] text-[var(--text-secondary)]">
                Complete a Focus Timer session or finish a task to populate this chart.
              </p>
            </div>
          </div>
        ) : (
          <div className="mt-4 h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={data?.dailyBuckets ?? []}
                margin={{ top: 8, right: 12, left: -16, bottom: 0 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fill: '#9ca3af', fontSize: 11 }}
                  axisLine={{ stroke: 'rgba(255,255,255,0.1)' }}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fill: '#9ca3af', fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  allowDecimals={false}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#141519',
                    borderColor: 'rgba(255,255,255,0.12)',
                    borderRadius: 6,
                    fontSize: 12,
                  }}
                />
                <Bar
                  dataKey="focusMinutes"
                  name="Focus minutes"
                  fill="var(--accent)"
                  radius={[3, 3, 0, 0]}
                />
                <Bar
                  dataKey="tasksCompleted"
                  name="Tasks completed"
                  fill="var(--status-success)"
                  radius={[3, 3, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>

      {/* Recent Session History */}
      <div className="flex flex-col overflow-hidden rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)]">
        <div className="border-b border-[var(--border-subtle)] px-5 py-3">
          <h3 className="text-xs font-semibold text-[var(--text-primary)]">
            Recorded focus & break history
          </h3>
        </div>
        {!hasAnyFocus && (!data || data.recentSessions.length === 0) ? (
          <p className="px-5 py-10 text-center text-xs text-[var(--text-secondary)]">
            No sessions recorded yet. Start the Focus Timer under Productivity Tools to begin tracking.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[var(--border-subtle)] bg-[var(--bg-secondary)]/50 text-[11px] text-[var(--text-muted)]">
                <tr>
                  <th className="px-5 py-2.5 font-medium">Session</th>
                  <th className="px-4 py-2.5 font-medium">Mode</th>
                  <th className="px-4 py-2.5 font-medium">Outcome</th>
                  <th className="px-4 py-2.5 font-medium">Duration</th>
                  <th className="px-4 py-2.5 font-medium">Recorded</th>
                  <th className="px-4 py-2.5 text-right font-medium">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {(data?.recentSessions ?? []).map((session) => (
                  <tr key={session.id} className="hover:bg-[var(--bg-elevated)]/35">
                    <td className="px-5 py-2.5 font-medium text-[var(--text-primary)]">
                      {session.label || 'Untitled session'}
                    </td>
                    <td className="px-4 py-2.5 capitalize text-[var(--text-secondary)]">
                      {session.mode.replace('-', ' ')}
                    </td>
                    <td className="px-4 py-2.5">
                      <span
                        className={`text-[11px] font-medium capitalize ${
                          session.status === 'completed'
                            ? 'text-[var(--status-success)]'
                            : 'text-[var(--status-warning)]'
                        }`}
                      >
                        {session.status}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 font-mono-tabular text-[var(--text-secondary)]">
                      {formatDurationCompact(session.actualDurationSec)} /{' '}
                      {formatDurationCompact(session.targetDurationSec)}
                    </td>
                    <td className="px-4 py-2.5 font-mono-tabular text-[var(--text-muted)]">
                      {formatTimestamp(session.completedAt)}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => setSessionToDelete(session)}
                        aria-label="Delete session record"
                        className="rounded p-1 text-[var(--text-muted)] hover:text-[var(--status-error)]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <ConfirmDialog
        open={Boolean(sessionToDelete)}
        title="Delete session record?"
        description="This recorded focus session will be permanently removed from your local history and insights."
        confirmLabel="Delete record"
        destructive
        onCancel={() => setSessionToDelete(null)}
        onConfirm={() => void handleDeleteSession()}
      />
    </div>
  );
}
