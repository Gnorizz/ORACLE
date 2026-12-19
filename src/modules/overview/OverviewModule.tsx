import { useState } from 'react';
import {
  Activity,
  Bell,
  Cpu,
  FolderOpen,
  Settings2,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import { useOracle } from '../../app/providers/OracleProvider';
import { PerformanceChartPanel } from '../../components/charts/PerformanceChartPanel';
import { ConfirmDialog } from '../../components/common/ConfirmDialog';
import { SystemSummaryGrid } from '../../components/widgets/SystemSummaryGrid';
import { oracleClient } from '../../services/oracleClient';
import type { QuickActionId } from '../../types/oracle';
import { formatLongDate, formatTimestamp, getGreeting } from '../../utils/format';

const ACTION_ICONS: Record<QuickActionId, typeof Activity> = {
  'open-task-manager': Activity,
  'open-downloads': FolderOpen,
  'open-windows-settings': Settings2,
  'open-device-manager': Cpu,
};

export function OverviewModule() {
  const {
    identity,
    snapshot,
    isElectron,
    settings,
    updateSettings,
    activity,
    refreshActivity,
    clearActivity,
    setNotificationsOpen,
    unreadCount,
    showToast,
    navigate,
  } = useOracle();

  const [configuringActions, setConfiguringActions] = useState(false);
  const [confirmClearActivity, setConfirmClearActivity] = useState(false);

  const densityPadding = settings.appearance.density === 'compact' ? 'p-4 lg:p-5' : 'p-6 lg:p-8';
  const enabledQuickActions = settings.quickActions.filter((action) => action.enabled);

  const handleRunAction = async (actionId: QuickActionId) => {
    const result = await oracleClient.system.runQuickAction(actionId);
    await refreshActivity();
    showToast(result.message, result.ok ? 'success' : 'info');
  };

  const toggleQuickAction = async (actionId: QuickActionId) => {
    await updateSettings((prev) => ({
      ...prev,
      quickActions: prev.quickActions.map((item) =>
        item.id === actionId ? { ...item, enabled: !item.enabled } : item
      ),
    }));
  };

  const overallStatus = isElectron
    ? snapshot.available
      ? 'Desktop runtime connected'
      : 'Waiting for initial sample'
    : 'Browser preview mode';

  return (
    <div className={`mx-auto w-full max-w-[1320px] space-y-6 ${densityPadding}`}>
      {/* Header */}
      <div className="flex flex-col gap-4 border-b border-[var(--border-subtle)] pb-5 md:flex-row md:items-end md:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
            {getGreeting()}
          </h1>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--text-secondary)]">
            <span>{formatLongDate()}</span>
            <span aria-hidden="true">·</span>
            <span>{identity.hostname}</span>
            <span aria-hidden="true">·</span>
            <span className={isElectron ? 'text-[var(--status-success)]' : 'text-[var(--status-warning)]'}>
              {overallStatus}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => navigate('workspace')}
            className="whitespace-nowrap rounded border border-[var(--border-default)] bg-[var(--bg-card)] px-3.5 py-2 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)]"
          >
            Open workspace
          </button>
          <button
            type="button"
            onClick={() => setNotificationsOpen(true)}
            className="inline-flex whitespace-nowrap items-center gap-2 rounded border border-[var(--border-default)] bg-[var(--bg-card)] px-3.5 py-2 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)]"
          >
            <Bell className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
            <span>Notifications</span>
            {unreadCount > 0 && (
              <span className="font-mono-tabular text-[var(--accent)]">{unreadCount}</span>
            )}
          </button>
        </div>
      </div>

      {/* System Summary */}
      {settings.dashboardWidgets.showSystemSummary && (
        <SystemSummaryGrid snapshot={snapshot} />
      )}

      {/* Performance Chart */}
      {settings.dashboardWidgets.showPerformanceCharts && (
        <PerformanceChartPanel />
      )}

      {/* Quick Actions + Recent Activity */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {settings.dashboardWidgets.showQuickActions && (
          <section className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] p-5 lg:col-span-5">
            <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-3.5">
              <div>
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">Quick actions</h2>
                <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
                  Allowlisted desktop shortcuts
                </p>
              </div>
              <button
                type="button"
                onClick={() => setConfiguringActions((prev) => !prev)}
                className="inline-flex items-center gap-1.5 rounded px-2 py-1 text-[11px] font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                <span>{configuringActions ? 'Done' : 'Configure'}</span>
              </button>
            </div>

            {configuringActions ? (
              <ul className="mt-3 divide-y divide-[var(--border-subtle)]">
                {settings.quickActions.map((action) => (
                  <li key={action.id} className="flex items-center justify-between py-2.5">
                    <div>
                      <p className="text-xs font-medium text-[var(--text-primary)]">{action.label}</p>
                      <p className="text-[11px] text-[var(--text-muted)]">{action.description}</p>
                    </div>
                    <input
                      type="checkbox"
                      checked={action.enabled}
                      onChange={() => void toggleQuickAction(action.id)}
                      className="h-4 w-4 accent-[var(--accent)]"
                      aria-label={`Show ${action.label}`}
                    />
                  </li>
                ))}
              </ul>
            ) : enabledQuickActions.length === 0 ? (
              <p className="py-8 text-center text-xs text-[var(--text-secondary)]">
                No quick actions selected. Use Configure to enable shortcuts.
              </p>
            ) : (
              <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {enabledQuickActions.map((action) => {
                  const Icon = ACTION_ICONS[action.id];
                  return (
                    <button
                      key={action.id}
                      type="button"
                      onClick={() => void handleRunAction(action.id)}
                      className="flex flex-col items-start rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)] p-3.5 text-left transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)]"
                    >
                      <Icon className="h-4 w-4 text-[var(--accent)]" />
                      <span className="mt-2.5 text-xs font-medium text-[var(--text-primary)]">
                        {action.label}
                      </span>
                      <span className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-[var(--text-muted)]">
                        {action.windowsOnly && !isElectron
                          ? 'Requires Windows desktop runtime'
                          : action.description}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {settings.dashboardWidgets.showRecentActivity && (
          <section
            className={`rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] p-5 ${
              settings.dashboardWidgets.showQuickActions ? 'lg:col-span-7' : 'lg:col-span-12'
            }`}
          >
            <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-3.5">
              <div>
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">Recent activity</h2>
                <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
                  Persisted local log of workspace and system events
                </p>
              </div>
              {activity.length > 0 && (
                <button
                  type="button"
                  onClick={() => setConfirmClearActivity(true)}
                  className="inline-flex items-center gap-1.5 rounded px-2 py-1 text-[11px] font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--status-error)]"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Clear</span>
                </button>
              )}
            </div>

            {activity.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-10 text-center">
                <p className="text-xs font-medium text-[var(--text-primary)]">No recorded activity yet</p>
                <p className="mt-1 max-w-sm text-[11px] leading-relaxed text-[var(--text-secondary)]">
                  Notes, completed tasks, settings updates, and quick action invocations will appear here automatically.
                </p>
              </div>
            ) : (
              <ul className="oracle-scroll mt-2 max-h-[260px] divide-y divide-[var(--border-subtle)] overflow-y-auto">
                {activity.slice(0, 14).map((entry) => (
                  <li key={entry.id} className="flex items-start justify-between gap-4 py-2.5">
                    <div className="min-w-0">
                      <p className="truncate text-xs font-medium text-[var(--text-primary)]">
                        {entry.title}
                      </p>
                      <p className="mt-0.5 truncate text-[11px] text-[var(--text-secondary)]">
                        {entry.category} · {entry.detail}
                      </p>
                    </div>
                    <span className="shrink-0 font-mono-tabular text-[11px] text-[var(--text-muted)]">
                      {formatTimestamp(entry.createdAt)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
      </div>

      {/* Note about desktop-hidden widgets if user turned everything off */}
      {!settings.dashboardWidgets.showSystemSummary &&
        !settings.dashboardWidgets.showPerformanceCharts &&
        !settings.dashboardWidgets.showQuickActions &&
        !settings.dashboardWidgets.showRecentActivity && (
          <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] p-8 text-center">
            <p className="text-sm font-medium text-[var(--text-primary)]">
              All Overview widgets are hidden
            </p>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">
              Re-enable widgets under Workspace → Dashboard widgets.
            </p>
            <button
              type="button"
              onClick={() => navigate('workspace')}
              className="mt-4 rounded bg-[var(--accent)] px-4 py-2 text-xs font-medium text-[var(--accent-contrast)] hover:bg-[var(--accent-secondary)]"
            >
              Configure widgets
            </button>
          </div>
        )}

      <ConfirmDialog
        open={confirmClearActivity}
        title="Clear activity history?"
        description="This removes recorded activity entries from local storage. Your notes, tasks, and settings will not be affected."
        confirmLabel="Clear history"
        destructive
        onCancel={() => setConfirmClearActivity(false)}
        onConfirm={() => {
          setConfirmClearActivity(false);
          void clearActivity();
        }}
      />
    </div>
  );
}
