import { useEffect, useState } from 'react';
import {
  Check,
  Edit3,
  Play,
  Plus,
  RotateCcw,
  Star,
  Trash2,
} from 'lucide-react';
import { ConfirmDialog } from '../../components/common/ConfirmDialog';
import { DEFAULT_APP_SETTINGS, oracleClient } from '../../services/oracleClient';
import type {
  AccentPreset,
  AppSettings,
  DashboardWidgetConfig,
  InterfaceDensity,
  NavRouteId,
  ThemeMode,
  WorkspacePresetConfig,
  WorkspacePresetRecord,
  WorkspaceTabId,
} from '../../types/oracle';

const ROUTE_OPTIONS: Array<{ id: NavRouteId; label: string }> = [
  { id: 'overview', label: 'Overview' },
  { id: 'applications', label: 'Applications' },
  { id: 'storage', label: 'Storage' },
  { id: 'processes', label: 'Processes' },
  { id: 'network', label: 'Network' },
  { id: 'files', label: 'Files' },
  { id: 'startup', label: 'Startup' },
  { id: 'maintenance', label: 'Maintenance' },
  { id: 'quick-actions', label: 'Quick Actions' },
  { id: 'system', label: 'System' },
  { id: 'workspace', label: 'Workspace' },
  { id: 'oracle-ai', label: 'ORACLE AI' },
  { id: 'settings', label: 'Settings' },
];

const TAB_OPTIONS: Array<{ id: WorkspaceTabId; label: string }> = [
  { id: 'notes', label: 'Notes' },
  { id: 'tasks', label: 'Tasks' },
  { id: 'conversations', label: 'Conversations' },
  { id: 'tools', label: 'Productivity Tools' },
  { id: 'presets', label: 'Workspace Presets' },
  { id: 'intelligence', label: 'Focus Intelligence' },
  { id: 'widgets', label: 'Widgets' },
];

function configFromSettings(
  settings: AppSettings,
  sidebarCollapsed: boolean,
  preferredWorkspaceTab: WorkspaceTabId
): WorkspacePresetConfig {
  return {
    theme: settings.appearance.theme,
    accent: settings.appearance.accent,
    density: settings.appearance.density,
    sidebarCollapsed,
    defaultRoute: settings.application.defaultRoute,
    dashboardWidgets: { ...settings.dashboardWidgets },
    preferredWorkspaceTab,
  };
}

interface WorkspacePresetsPanelProps {
  settings: AppSettings;
  sidebarCollapsed: boolean;
  activeTab: WorkspaceTabId;
  onApplyLiveSettings: (next: AppSettings, nextSidebarCollapsed: boolean, preferredTab: WorkspaceTabId) => Promise<void>;
  onRefreshActivity: () => Promise<void>;
  showToast: (message: string, level?: 'info' | 'success' | 'warning' | 'error') => void;
}

export function WorkspacePresetsPanel({
  settings,
  sidebarCollapsed,
  activeTab,
  onApplyLiveSettings,
  onRefreshActivity,
  showToast,
}: WorkspacePresetsPanelProps) {
  const [presets, setPresets] = useState<WorkspacePresetRecord[]>([]);
  const [loading, setLoading] = useState(true);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [showEditor, setShowEditor] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [isDefault, setIsDefault] = useState(false);
  const [draftConfig, setDraftConfig] = useState<WorkspacePresetConfig>(() =>
    configFromSettings(settings, sidebarCollapsed, activeTab)
  );

  const [presetToDelete, setPresetToDelete] = useState<WorkspacePresetRecord | null>(null);
  const [confirmRestoreDefaults, setConfirmRestoreDefaults] = useState(false);

  useEffect(() => {
    void (async () => {
      try {
        const loaded = await oracleClient.workspacePresets.list();
        setPresets(loaded);
      } catch (error) {
        showToast(error instanceof Error ? error.message : 'Unable to load presets.', 'error');
      } finally {
        setLoading(false);
      }
    })();
  }, [showToast]);

  const openCreateForm = () => {
    setEditingId(null);
    setName('');
    setDescription('');
    setIsDefault(false);
    setDraftConfig(configFromSettings(settings, sidebarCollapsed, 'notes'));
    setShowEditor(true);
  };

  const openEditForm = (preset: WorkspacePresetRecord) => {
    setEditingId(preset.id);
    setName(preset.name);
    setDescription(preset.description);
    setIsDefault(preset.isDefault);
    setDraftConfig({
      ...preset.config,
      dashboardWidgets: { ...preset.config.dashboardWidgets },
    });
    setShowEditor(true);
  };

  const handleSavePreset = async (event: React.FormEvent) => {
    event.preventDefault();
    const safeName = name.trim();
    if (!safeName) {
      showToast('Enter a preset name.', 'warning');
      return;
    }
    try {
      if (editingId) {
        const updated = await oracleClient.workspacePresets.update({
          id: editingId,
          name: safeName,
          description: description.trim(),
          config: draftConfig,
          isDefault,
        });
        setPresets((prev) =>
          prev
            .map((p) => {
              if (p.id === updated.id) return updated;
              return updated.isDefault ? { ...p, isDefault: false } : p;
            })
            .sort((a, b) => {
              if (a.isDefault !== b.isDefault) return a.isDefault ? -1 : 1;
              return b.updatedAt.localeCompare(a.updatedAt);
            })
        );
        showToast('Preset updated.', 'success');
      } else {
        const created = await oracleClient.workspacePresets.create({
          name: safeName,
          description: description.trim(),
          config: draftConfig,
          isDefault,
        });
        setPresets((prev) => {
          const base = created.isDefault ? prev.map((p) => ({ ...p, isDefault: false })) : prev;
          return [created, ...base].sort((a, b) => {
            if (a.isDefault !== b.isDefault) return a.isDefault ? -1 : 1;
            return b.updatedAt.localeCompare(a.updatedAt);
          });
        });
        showToast('Workspace preset saved.', 'success');
      }
      setShowEditor(false);
      setEditingId(null);
      await onRefreshActivity();
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Unable to save preset.', 'error');
    }
  };

  const handleApply = async (preset: WorkspacePresetRecord) => {
    try {
      const result = await oracleClient.workspacePresets.apply(preset.id);
      await onApplyLiveSettings(
        result.settings,
        preset.config.sidebarCollapsed,
        preset.config.preferredWorkspaceTab
      );
      await onRefreshActivity();
      showToast(`Applied preset "${preset.name}".`, 'success');
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Unable to apply preset.', 'error');
    }
  };

  const handleSetDefault = async (preset: WorkspacePresetRecord) => {
    try {
      const updatedList = await oracleClient.workspacePresets.setDefault(preset.id);
      setPresets(updatedList);
      showToast(`"${preset.name}" set as default.`, 'info');
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Unable to update default preset.', 'error');
    }
  };

  const handleDelete = async () => {
    if (!presetToDelete) return;
    try {
      await oracleClient.workspacePresets.remove(presetToDelete.id);
      setPresets((prev) => prev.filter((p) => p.id !== presetToDelete.id));
      if (editingId === presetToDelete.id) {
        setShowEditor(false);
        setEditingId(null);
      }
      showToast('Preset deleted.', 'info');
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Unable to delete preset.', 'error');
    } finally {
      setPresetToDelete(null);
    }
  };

  const handleRestoreDefaults = async () => {
    try {
      const next: AppSettings = {
        ...settings,
        appearance: { ...DEFAULT_APP_SETTINGS.appearance },
        application: {
          ...settings.application,
          defaultRoute: DEFAULT_APP_SETTINGS.application.defaultRoute,
        },
        dashboardWidgets: { ...DEFAULT_APP_SETTINGS.dashboardWidgets },
      };
      await onApplyLiveSettings(
        next,
        DEFAULT_APP_SETTINGS.appearance.sidebarDefaultCollapsed,
        'notes'
      );
      setConfirmRestoreDefaults(false);
      showToast('Workspace appearance defaults restored.', 'success');
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Unable to restore defaults.', 'error');
    }
  };

  const toggleWidget = (key: keyof DashboardWidgetConfig) => {
    setDraftConfig((prev) => ({
      ...prev,
      dashboardWidgets: {
        ...prev.dashboardWidgets,
        [key]: !prev.dashboardWidgets[key],
      },
    }));
  };

  return (
    <div className="mt-6 flex min-h-0 flex-1 flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">Workspace presets</h2>
          <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
            Save and switch safe appearance, layout, landing page, and dashboard widget combinations.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setConfirmRestoreDefaults(true)}
            className="inline-flex items-center gap-1.5 rounded border border-[var(--border-default)] bg-[var(--bg-card)] px-3 py-1.5 text-xs text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Restore defaults</span>
          </button>
          <button
            type="button"
            onClick={openCreateForm}
            className="inline-flex items-center gap-1.5 rounded bg-[var(--accent)] px-3.5 py-1.5 text-xs font-medium text-[var(--accent-contrast)] hover:bg-[var(--accent-secondary)]"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>New preset</span>
          </button>
        </div>
      </div>

      {/* Create / Edit form */}
      {showEditor && (
        <form
          onSubmit={(e) => void handleSavePreset(e)}
          className="space-y-4 rounded-md border border-[var(--accent)]/40 bg-[var(--bg-card)] p-5"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold text-[var(--text-primary)]">
              {editingId ? 'Edit workspace preset' : 'Create preset from current setup'}
            </h3>
            <button
              type="button"
              onClick={() => setShowEditor(false)}
              className="text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            >
              Cancel
            </button>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <label className="text-[11px] text-[var(--text-secondary)]">
              Name
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Deep Focus"
                maxLength={64}
                className="mt-1 w-full rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-3 py-1.5 text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
              />
            </label>
            <label className="text-[11px] text-[var(--text-secondary)]">
              Description
              <input
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Short note about when to use this preset"
                maxLength={240}
                className="mt-1 w-full rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-3 py-1.5 text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
              />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            <label className="text-[11px] text-[var(--text-secondary)]">
              Theme
              <select
                value={draftConfig.theme}
                onChange={(e) =>
                  setDraftConfig((prev) => ({ ...prev, theme: e.target.value as ThemeMode }))
                }
                className="mt-1 w-full rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
              >
                <option value="obsidian">Obsidian</option>
                <option value="slate">Slate</option>
                <option value="paper">Paper</option>
              </select>
            </label>
            <label className="text-[11px] text-[var(--text-secondary)]">
              Accent
              <select
                value={draftConfig.accent}
                onChange={(e) =>
                  setDraftConfig((prev) => ({ ...prev, accent: e.target.value as AccentPreset }))
                }
                className="mt-1 w-full rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
              >
                <option value="gold">Gold</option>
                <option value="bronze">Bronze</option>
                <option value="steel">Steel</option>
                <option value="sage">Sage</option>
              </select>
            </label>
            <label className="text-[11px] text-[var(--text-secondary)]">
              Density
              <select
                value={draftConfig.density}
                onChange={(e) =>
                  setDraftConfig((prev) => ({
                    ...prev,
                    density: e.target.value as InterfaceDensity,
                  }))
                }
                className="mt-1 w-full rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
              >
                <option value="comfortable">Comfortable</option>
                <option value="compact">Compact</option>
              </select>
            </label>
            <label className="text-[11px] text-[var(--text-secondary)]">
              Default route
              <select
                value={draftConfig.defaultRoute}
                onChange={(e) =>
                  setDraftConfig((prev) => ({
                    ...prev,
                    defaultRoute: e.target.value as NavRouteId,
                  }))
                }
                className="mt-1 w-full rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
              >
                {ROUTE_OPTIONS.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-[11px] text-[var(--text-secondary)]">
              Workspace tab
              <select
                value={draftConfig.preferredWorkspaceTab}
                onChange={(e) =>
                  setDraftConfig((prev) => ({
                    ...prev,
                    preferredWorkspaceTab: e.target.value as WorkspaceTabId,
                  }))
                }
                className="mt-1 w-full rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
              >
                {TAB_OPTIONS.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-[var(--border-subtle)] pt-3 text-xs text-[var(--text-secondary)]">
            <label className="inline-flex items-center gap-2">
              <input
                type="checkbox"
                checked={draftConfig.sidebarCollapsed}
                onChange={(e) =>
                  setDraftConfig((prev) => ({ ...prev, sidebarCollapsed: e.target.checked }))
                }
                className="accent-[var(--accent)]"
              />
              <span>Collapse sidebar</span>
            </label>
            <label className="inline-flex items-center gap-2">
              <input
                type="checkbox"
                checked={draftConfig.dashboardWidgets.showSystemSummary}
                onChange={() => toggleWidget('showSystemSummary')}
                className="accent-[var(--accent)]"
              />
              <span>System summary</span>
            </label>
            <label className="inline-flex items-center gap-2">
              <input
                type="checkbox"
                checked={draftConfig.dashboardWidgets.showPerformanceCharts}
                onChange={() => toggleWidget('showPerformanceCharts')}
                className="accent-[var(--accent)]"
              />
              <span>Charts</span>
            </label>
            <label className="inline-flex items-center gap-2">
              <input
                type="checkbox"
                checked={draftConfig.dashboardWidgets.showQuickActions}
                onChange={() => toggleWidget('showQuickActions')}
                className="accent-[var(--accent)]"
              />
              <span>Quick actions</span>
            </label>
            <label className="inline-flex items-center gap-2">
              <input
                type="checkbox"
                checked={draftConfig.dashboardWidgets.showRecentActivity}
                onChange={() => toggleWidget('showRecentActivity')}
                className="accent-[var(--accent)]"
              />
              <span>Recent activity</span>
            </label>
            <label className="inline-flex items-center gap-2">
              <input
                type="checkbox"
                checked={isDefault}
                onChange={(e) => setIsDefault(e.target.checked)}
                className="accent-[var(--accent)]"
              />
              <span>Set as default</span>
            </label>
          </div>

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowEditor(false)}
              className="rounded border border-[var(--border-default)] px-3.5 py-1.5 text-xs text-[var(--text-secondary)]"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded bg-[var(--accent)] px-4 py-1.5 text-xs font-medium text-[var(--accent-contrast)] hover:bg-[var(--accent-secondary)]"
            >
              <Check className="h-3.5 w-3.5" />
              <span>{editingId ? 'Save preset' : 'Create preset'}</span>
            </button>
          </div>
        </form>
      )}

      {/* Preset Grid */}
      {loading ? (
        <p className="py-12 text-center text-xs text-[var(--text-muted)]">Loading presets…</p>
      ) : presets.length === 0 ? (
        <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] px-6 py-12 text-center">
          <p className="text-sm font-medium text-[var(--text-primary)]">No saved presets yet</p>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            Create a preset to save your preferred theme, accent, density, sidebar state, and Overview widgets.
          </p>
          <button
            type="button"
            onClick={openCreateForm}
            className="mt-4 inline-flex items-center gap-1.5 rounded bg-[var(--accent)] px-4 py-2 text-xs font-medium text-[var(--accent-contrast)] hover:bg-[var(--accent-secondary)]"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Save current workspace as preset</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {presets.map((preset) => (
            <div
              key={preset.id}
              className={`flex flex-col justify-between rounded-md border bg-[var(--bg-card)] p-5 ${
                preset.isDefault
                  ? 'border-[var(--accent)]/60'
                  : 'border-[var(--border-subtle)]'
              }`}
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="truncate text-sm font-semibold text-[var(--text-primary)]">
                      {preset.name}
                    </h3>
                    {preset.isDefault && (
                      <span className="mt-0.5 inline-block text-[10px] font-medium uppercase tracking-wider text-[var(--accent)]">
                        Default preset
                      </span>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() => void handleSetDefault(preset)}
                      title={preset.isDefault ? 'Default preset' : 'Set as default'}
                      aria-label="Set as default preset"
                      className={`rounded p-1.5 transition-colors ${
                        preset.isDefault
                          ? 'text-[var(--accent)]'
                          : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      <Star className="h-3.5 w-3.5" fill={preset.isDefault ? 'currentColor' : 'none'} />
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditForm(preset)}
                      aria-label="Edit preset"
                      className="rounded p-1.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setPresetToDelete(preset)}
                      aria-label="Delete preset"
                      className="rounded p-1.5 text-[var(--text-secondary)] hover:text-[var(--status-error)]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {preset.description && (
                  <p className="mt-2 text-xs leading-relaxed text-[var(--text-secondary)]">
                    {preset.description}
                  </p>
                )}

                <dl className="mt-4 grid grid-cols-2 gap-x-3 gap-y-1.5 border-t border-[var(--border-subtle)] pt-3 text-[11px]">
                  <div>
                    <dt className="text-[var(--text-muted)]">Theme / Accent</dt>
                    <dd className="capitalize text-[var(--text-primary)]">
                      {preset.config.theme} · {preset.config.accent}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[var(--text-muted)]">Density</dt>
                    <dd className="capitalize text-[var(--text-primary)]">
                      {preset.config.density}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[var(--text-muted)]">Default route</dt>
                    <dd className="capitalize text-[var(--text-primary)]">
                      {preset.config.defaultRoute.replace('-', ' ')}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[var(--text-muted)]">Workspace tab</dt>
                    <dd className="capitalize text-[var(--text-primary)]">
                      {preset.config.preferredWorkspaceTab}
                    </dd>
                  </div>
                </dl>
              </div>

              <button
                type="button"
                onClick={() => void handleApply(preset)}
                className="mt-4 inline-flex w-full items-center justify-center gap-1.5 rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] py-2 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
              >
                <Play className="h-3 w-3" />
                <span>Apply preset</span>
              </button>
            </div>
          ))}
        </div>
      )}

      <p className="text-[11px] text-[var(--text-muted)]">
        Presets adjust only safe interface preferences and never modify AI credentials, privacy settings, notifications, or system actions.
      </p>

      <ConfirmDialog
        open={Boolean(presetToDelete)}
        title="Delete workspace preset?"
        description={`"${presetToDelete?.name ?? ''}" will be permanently removed.`}
        confirmLabel="Delete preset"
        destructive
        onCancel={() => setPresetToDelete(null)}
        onConfirm={() => void handleDelete()}
      />

      <ConfirmDialog
        open={confirmRestoreDefaults}
        title="Restore default appearance?"
        description="Theme, accent, density, sidebar state, default route, and Overview widget visibility will return to defaults. Your AI, privacy, and notification settings remain unchanged."
        confirmLabel="Restore defaults"
        onCancel={() => setConfirmRestoreDefaults(false)}
        onConfirm={() => void handleRestoreDefaults()}
      />
    </div>
  );
}
