import { useCallback, useEffect, useState } from 'react';
import { Sparkles } from 'lucide-react';
import { useOracle } from '../../app/providers/OracleProvider';
import { oracleClient } from '../../services/oracleClient';
import type {
  AppSettings,
  FocusIntelligenceSnapshot,
  NoteRecord,
  TaskRecord,
  WorkspaceTabId,
} from '../../types/oracle';
import { ConversationsPanel } from './ConversationsPanel';
import { FocusIntelligencePanel } from './FocusIntelligencePanel';
import { NotesPanel } from './NotesPanel';
import { ProductivityToolsPanel } from './ProductivityToolsPanel';
import { TasksPanel } from './TasksPanel';
import { WorkspacePresetsPanel } from './WorkspacePresetsPanel';

const PREFERRED_TAB_KEY = 'oracle.workspace.preferredTab';

function readPreferredTab(): WorkspaceTabId {
  try {
    const raw = window.localStorage.getItem(PREFERRED_TAB_KEY);
    if (
      raw === 'notes' ||
      raw === 'tasks' ||
      raw === 'conversations' ||
      raw === 'tools' ||
      raw === 'presets' ||
      raw === 'intelligence' ||
      raw === 'widgets'
    ) {
      return raw;
    }
  } catch {
    // Ignore storage access errors
  }
  return 'notes';
}

function writePreferredTab(tab: WorkspaceTabId): void {
  try {
    window.localStorage.setItem(PREFERRED_TAB_KEY, tab);
  } catch {
    // Ignore quota errors
  }
}

export function WorkspaceModule() {
  const {
    settings,
    sidebarCollapsed,
    setSidebarCollapsed,
    updateSettings,
    navigate,
    refreshActivity,
    pushNotification,
    setAssistantOpen,
    showToast,
  } = useOracle();

  const [tab, setTab] = useState<WorkspaceTabId>(() => readPreferredTab());
  const [notes, setNotes] = useState<NoteRecord[]>([]);
  const [tasks, setTasks] = useState<TaskRecord[]>([]);
  const [intelligence, setIntelligence] = useState<FocusIntelligenceSnapshot | null>(null);
  const [intelLoading, setIntelLoading] = useState(false);

  const densityPadding = settings.appearance.density === 'compact' ? 'p-4 lg:p-5' : 'p-6 lg:p-8';

  const refreshIntelligence = useCallback(async () => {
    setIntelLoading(true);
    try {
      const snap = await oracleClient.intelligence.getSnapshot();
      setIntelligence(snap);
    } catch (error) {
      showToast(
        error instanceof Error ? error.message : 'Unable to refresh focus intelligence.',
        'error'
      );
    } finally {
      setIntelLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    void (async () => {
      try {
        const [loadedNotes, loadedTasks, loadedIntel] = await Promise.all([
          oracleClient.notes.list(),
          oracleClient.tasks.list(),
          oracleClient.intelligence.getSnapshot(),
        ]);
        setNotes(loadedNotes);
        setTasks(loadedTasks);
        setIntelligence(loadedIntel);
      } catch (error) {
        showToast(error instanceof Error ? error.message : 'Unable to load workspace.', 'error');
      }
    })();
  }, [showToast]);

  const handleTabChange = (nextTab: WorkspaceTabId) => {
    setTab(nextTab);
    if (nextTab === 'intelligence') {
      void refreshIntelligence();
    }
  };

  const handleTasksChange = (next: TaskRecord[]) => {
    setTasks(next);
    void refreshIntelligence();
  };

  const handleApplyLiveSettings = async (
    nextSettings: AppSettings,
    nextSidebarCollapsed: boolean,
    preferredTab: WorkspaceTabId
  ) => {
    await updateSettings(nextSettings);
    setSidebarCollapsed(nextSidebarCollapsed);
    writePreferredTab(preferredTab);
    setTab(preferredTab);
  };

  const activeNoteCount = notes.filter((n) => !n.archived).length;
  const activeTaskCount = tasks.filter((t) => !t.completed && t.status !== 'done').length;

  return (
    <div className={`mx-auto flex h-full w-full max-w-[1360px] flex-col ${densityPadding}`}>
      <div className="flex flex-col gap-4 border-b border-[var(--border-subtle)] pb-5 xl:flex-row xl:items-end xl:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
            Workspace
          </h1>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            Local-first notes, tasks, conversations, productivity tools, presets, and focus insights.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap items-center gap-0.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)] p-0.5">
            {(
              [
                { id: 'notes', label: `Notes (${activeNoteCount})` },
                { id: 'tasks', label: `Tasks (${activeTaskCount})` },
                { id: 'conversations', label: 'Conversations' },
                { id: 'tools', label: 'Tools' },
                { id: 'presets', label: 'Presets' },
                { id: 'intelligence', label: 'Focus Intel' },
                { id: 'widgets', label: 'Widgets' },
              ] as Array<{ id: WorkspaceTabId; label: string }>
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => handleTabChange(item.id)}
                className={`whitespace-nowrap rounded-sm px-3 py-1.5 text-xs font-medium transition-colors ${
                  tab === item.id
                    ? 'bg-[var(--bg-elevated)] text-[var(--accent)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => setAssistantOpen(true)}
            className="inline-flex whitespace-nowrap shrink-0 items-center gap-1.5 rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--accent)]/60"
          >
            <Sparkles className="h-3.5 w-3.5 text-[var(--accent)]" />
            <span>Ask ORACLE</span>
          </button>
        </div>
      </div>

      {tab === 'notes' && (
        <NotesPanel
          notes={notes}
          onNotesChange={setNotes}
          onRefreshActivity={refreshActivity}
          showToast={showToast}
        />
      )}

      {tab === 'tasks' && (
        <TasksPanel
          tasks={tasks}
          onTasksChange={handleTasksChange}
          onRefreshActivity={refreshActivity}
          showToast={showToast}
        />
      )}

      {tab === 'conversations' && (
        <ConversationsPanel
          onOpenOracleAI={() => navigate('oracle-ai')}
          showToast={showToast}
        />
      )}

      {tab === 'tools' && (
        <ProductivityToolsPanel
          onFocusRecorded={refreshIntelligence}
          pushNotification={pushNotification}
          showToast={showToast}
        />
      )}

      {tab === 'presets' && (
        <WorkspacePresetsPanel
          settings={settings}
          sidebarCollapsed={sidebarCollapsed}
          activeTab={tab}
          onApplyLiveSettings={handleApplyLiveSettings}
          onRefreshActivity={refreshActivity}
          showToast={showToast}
        />
      )}

      {tab === 'intelligence' && (
        <FocusIntelligencePanel
          snapshot={intelligence}
          loading={intelLoading}
          onRefresh={refreshIntelligence}
          showToast={showToast}
        />
      )}

      {tab === 'widgets' && (
        <div className="mt-6 max-w-2xl rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] p-6">
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">
            Overview dashboard widgets
          </h2>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            Choose which sections appear on the Overview landing page. Changes persist locally.
          </p>
          <ul className="mt-5 divide-y divide-[var(--border-subtle)]">
            {(
              [
                {
                  key: 'showSystemSummary',
                  label: 'System summary panels',
                  desc: 'CPU, Memory, Storage, and GPU tiles at the top of Overview.',
                },
                {
                  key: 'showPerformanceCharts',
                  label: 'Performance history charts',
                  desc: 'Recharts time-series view for CPU, Memory, and Network.',
                },
                {
                  key: 'showQuickActions',
                  label: 'Quick actions panel',
                  desc: 'Allowlisted Windows utilities and Downloads folder shortcut.',
                },
                {
                  key: 'showRecentActivity',
                  label: 'Recent activity feed',
                  desc: 'Local history of workspace actions and quick-action invocations.',
                },
              ] as const
            ).map((item) => (
              <li key={item.key} className="flex items-center justify-between gap-4 py-4">
                <div>
                  <p className="text-xs font-medium text-[var(--text-primary)]">{item.label}</p>
                  <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">{item.desc}</p>
                </div>
                <input
                  type="checkbox"
                  checked={settings.dashboardWidgets[item.key]}
                  onChange={() =>
                    void updateSettings((prev) => ({
                      ...prev,
                      dashboardWidgets: {
                        ...prev.dashboardWidgets,
                        [item.key]: !prev.dashboardWidgets[item.key],
                      },
                    }))
                  }
                  className="h-4 w-4 shrink-0 accent-[var(--accent)]"
                />
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
