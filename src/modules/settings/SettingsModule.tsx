import { useState } from 'react';
import { useOracle } from '../../app/providers/OracleProvider';
import { NAV_ITEMS } from '../../app/router';
import { ConfirmDialog } from '../../components/common/ConfirmDialog';
import { oracleClient } from '../../services/oracleClient';
import type {
  AccentPreset,
  AiConnectionTestResult,
  AIProviderId,
  CloseBehaviour,
  InterfaceDensity,
  NavRouteId,
  ThemeMode,
} from '../../types/oracle';

type SettingsSection =
  | 'appearance'
  | 'application'
  | 'notifications'
  | 'ai'
  | 'privacy'
  | 'about';

const SECTIONS: Array<{ id: SettingsSection; label: string }> = [
  { id: 'appearance', label: 'Appearance' },
  { id: 'application', label: 'Application' },
  { id: 'notifications', label: 'Notifications' },
  { id: 'ai', label: 'AI' },
  { id: 'privacy', label: 'Privacy' },
  { id: 'about', label: 'About' },
];

export function SettingsModule() {
  const {
    settings,
    updateSettings,
    resetAllLocalData,
    identity,
    isElectron,
    showToast,
    setSidebarCollapsed,
    pushNotification,
  } = useOracle();

  const [section, setSection] = useState<SettingsSection>('appearance');
  const [aiProvider, setAiProvider] = useState<AIProviderId>(settings.ai.provider);
  const [aiModel, setAiModel] = useState(settings.ai.model);
  const [aiEndpoint, setAiEndpoint] = useState(settings.ai.localEndpoint);
  const [apiKeyDraft, setApiKeyDraft] = useState('');
  const [confirmReset, setConfirmReset] = useState(false);
  const [testingConnection, setTestingConnection] = useState(false);
  const [fetchingModels, setFetchingModels] = useState(false);
  const [testResult, setTestResult] = useState<AiConnectionTestResult | null>(null);
  const [discoveredModels, setDiscoveredModels] = useState<string[]>([]);

  const densityPadding = settings.appearance.density === 'compact' ? 'p-4 lg:p-5' : 'p-6 lg:p-8';

  const handleToggleStartup = async (enabled: boolean) => {
    const res = await oracleClient.system.setStartWithWindows(enabled);
    await updateSettings((prev) => ({
      ...prev,
      application: { ...prev.application, startWithWindows: enabled },
    }));
    showToast(res.message, res.ok ? 'success' : 'warning');
  };

  const handleSaveAI = async () => {
    const updatedAI = await oracleClient.ai.updateConfig({
      provider: aiProvider,
      model: aiModel,
      localEndpoint: aiEndpoint,
      apiKey: isElectron && apiKeyDraft.trim() ? apiKeyDraft.trim() : undefined,
    });
    await updateSettings((prev) => ({ ...prev, ai: updatedAI }));
    setApiKeyDraft('');
    showToast(
      isElectron
        ? 'AI settings saved. API key encrypted in OS vault.'
        : 'AI preferences saved locally (API keys are never stored in browser storage).',
      'success'
    );
  };

  const handleClearKey = async () => {
    const updatedAI = await oracleClient.ai.updateConfig({
      provider: aiProvider,
      model: aiModel,
      localEndpoint: aiEndpoint,
      clearApiKey: true,
    });
    await updateSettings((prev) => ({ ...prev, ai: updatedAI }));
    setTestResult(null);
    showToast('Stored API key removed from desktop vault.', 'info');
  };

  const handleTestConnection = async () => {
    setTestingConnection(true);
    setTestResult(null);
    try {
      const res = await oracleClient.ai.testConnection({
        provider: aiProvider,
        model: aiModel,
        localEndpoint: aiEndpoint,
        apiKey: isElectron && apiKeyDraft.trim() ? apiKeyDraft.trim() : undefined,
      });
      setTestResult(res);
      if (res.availableModels.length > 0) {
        setDiscoveredModels(res.availableModels);
      }
      showToast(res.message, res.ok ? 'success' : 'warning');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Connection check failed.', 'error');
    } finally {
      setTestingConnection(false);
    }
  };

  const handleListModels = async () => {
    setFetchingModels(true);
    try {
      const res = await oracleClient.ai.listModels({
        provider: aiProvider,
        localEndpoint: aiEndpoint,
        apiKey: isElectron && apiKeyDraft.trim() ? apiKeyDraft.trim() : undefined,
      });
      setDiscoveredModels(res.models);
      showToast(
        res.ok
          ? `Discovered ${res.models.length} available model(s).`
          : res.message,
        res.ok ? 'success' : 'warning'
      );
    } finally {
      setFetchingModels(false);
    }
  };

  return (
    <div className={`mx-auto w-full max-w-[1160px] ${densityPadding}`}>
      <div className="border-b border-[var(--border-subtle)] pb-5">
        <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
          Settings
        </h1>
        <p className="mt-1 text-xs text-[var(--text-secondary)]">
          Preferences are persisted locally across launches
          {isElectron ? ' in SQLite.' : ' in browser preview storage.'}
        </p>
      </div>

      <div className="mt-6 grid grid-cols-1 gap-6 md:grid-cols-12">
        <nav aria-label="Settings categories" className="md:col-span-3">
          <ul className="flex gap-1 overflow-x-auto md:flex-col">
            {SECTIONS.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  onClick={() => setSection(item.id)}
                  className={`w-full whitespace-nowrap rounded px-3 py-2 text-left text-xs transition-colors ${
                    section === item.id
                      ? 'bg-[var(--accent-soft)] font-medium text-[var(--accent)]'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {item.label}
                </button>
              </li>
            ))}
          </ul>
        </nav>

        <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] p-6 md:col-span-9">
          {/* APPEARANCE */}
          {section === 'appearance' && (
            <div className="space-y-6">
              <div>
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">Appearance</h2>
                <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                  Restrained visual styling, accent emphasis, and interface density.
                </p>
              </div>

              <div className="space-y-5 divide-y divide-[var(--border-subtle)]">
                <div className="flex flex-col gap-2 pt-2 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="text-xs font-medium text-[var(--text-primary)]">Theme</p>
                    <p className="text-[11px] text-[var(--text-muted)]">Select primary surface palette.</p>
                  </div>
                  <select
                    value={settings.appearance.theme}
                    onChange={(e) =>
                      void updateSettings((prev) => ({
                        ...prev,
                        appearance: { ...prev.appearance, theme: e.target.value as ThemeMode },
                      }))
                    }
                    className="rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-3 py-1.5 text-xs text-[var(--text-primary)]"
                  >
                    <option value="obsidian">Obsidian (Default dark)</option>
                    <option value="slate">Slate (Cool dark)</option>
                    <option value="paper">Paper (Light)</option>
                  </select>
                </div>

                <div className="flex flex-col gap-2 pt-5 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="text-xs font-medium text-[var(--text-primary)]">Accent colour</p>
                    <p className="text-[11px] text-[var(--text-muted)]">Used sparingly for active states and emphasis.</p>
                  </div>
                  <select
                    value={settings.appearance.accent}
                    onChange={(e) =>
                      void updateSettings((prev) => ({
                        ...prev,
                        appearance: { ...prev.appearance, accent: e.target.value as AccentPreset },
                      }))
                    }
                    className="rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-3 py-1.5 text-xs text-[var(--text-primary)]"
                  >
                    <option value="gold">Champagne Gold (#C5A66A)</option>
                    <option value="bronze">Warm Bronze</option>
                    <option value="steel">Muted Steel</option>
                    <option value="sage">Restrained Sage</option>
                  </select>
                </div>

                <div className="flex flex-col gap-2 pt-5 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="text-xs font-medium text-[var(--text-primary)]">Interface density</p>
                    <p className="text-[11px] text-[var(--text-muted)]">Adjust outer workspace spacing.</p>
                  </div>
                  <select
                    value={settings.appearance.density}
                    onChange={(e) =>
                      void updateSettings((prev) => ({
                        ...prev,
                        appearance: { ...prev.appearance, density: e.target.value as InterfaceDensity },
                      }))
                    }
                    className="rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-3 py-1.5 text-xs text-[var(--text-primary)]"
                  >
                    <option value="comfortable">Comfortable</option>
                    <option value="compact">Compact</option>
                  </select>
                </div>

                <div className="flex items-center justify-between gap-4 pt-5">
                  <div>
                    <p className="text-xs font-medium text-[var(--text-primary)]">Start with sidebar collapsed</p>
                    <p className="text-[11px] text-[var(--text-muted)]">Maximises horizontal workspace width on launch.</p>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.appearance.sidebarDefaultCollapsed}
                    onChange={(e) => {
                      const next = e.target.checked;
                      setSidebarCollapsed(next);
                      void updateSettings((prev) => ({
                        ...prev,
                        appearance: { ...prev.appearance, sidebarDefaultCollapsed: next },
                      }));
                    }}
                    className="h-4 w-4 accent-[var(--accent)]"
                  />
                </div>
              </div>
            </div>
          )}

          {/* APPLICATION */}
          {section === 'application' && (
            <div className="space-y-6">
              <div>
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">Application</h2>
                <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                  Desktop lifecycle, startup registration, and system tray behaviour.
                </p>
              </div>

              <div className="divide-y divide-[var(--border-subtle)]">
                <div className="flex items-center justify-between gap-4 py-4">
                  <div>
                    <p className="text-xs font-medium text-[var(--text-primary)]">Start with Windows</p>
                    <p className="text-[11px] text-[var(--text-muted)]">
                      Disabled by default. Uses Electron login-item integration on Windows builds.
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.application.startWithWindows}
                    onChange={(e) => void handleToggleStartup(e.target.checked)}
                    className="h-4 w-4 accent-[var(--accent)]"
                  />
                </div>

                <div className="flex items-center justify-between gap-4 py-4">
                  <div>
                    <p className="text-xs font-medium text-[var(--text-primary)]">Start minimised</p>
                    <p className="text-[11px] text-[var(--text-muted)]">Launch directly into the background without stealing focus.</p>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.application.startMinimised}
                    onChange={(e) =>
                      void updateSettings((prev) => ({
                        ...prev,
                        application: { ...prev.application, startMinimised: e.target.checked },
                      }))
                    }
                    className="h-4 w-4 accent-[var(--accent)]"
                  />
                </div>

                <div className="flex items-center justify-between gap-4 py-4">
                  <div>
                    <p className="text-xs font-medium text-[var(--text-primary)]">Minimise to system tray</p>
                    <p className="text-[11px] text-[var(--text-muted)]">Keep ORACLE accessible from the Windows notification area.</p>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.application.minimiseToTray}
                    onChange={(e) =>
                      void updateSettings((prev) => ({
                        ...prev,
                        application: { ...prev.application, minimiseToTray: e.target.checked },
                      }))
                    }
                    className="h-4 w-4 accent-[var(--accent)]"
                  />
                </div>

                <div className="flex flex-col gap-2 py-4 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="text-xs font-medium text-[var(--text-primary)]">Close button behaviour</p>
                    <p className="text-[11px] text-[var(--text-muted)]">Use Exit ORACLE in the tray menu to terminate fully.</p>
                  </div>
                  <select
                    value={settings.application.closeBehaviour}
                    onChange={(e) =>
                      void updateSettings((prev) => ({
                        ...prev,
                        application: { ...prev.application, closeBehaviour: e.target.value as CloseBehaviour },
                      }))
                    }
                    className="rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-3 py-1.5 text-xs text-[var(--text-primary)]"
                  >
                    <option value="tray">Minimise to tray</option>
                    <option value="exit">Exit application</option>
                  </select>
                </div>

                <div className="flex flex-col gap-2 py-4 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="text-xs font-medium text-[var(--text-primary)]">Default launch view</p>
                    <p className="text-[11px] text-[var(--text-muted)]">Initial screen shown when ORACLE opens.</p>
                  </div>
                  <select
                    value={settings.application.defaultRoute}
                    onChange={(e) =>
                      void updateSettings((prev) => ({
                        ...prev,
                        application: { ...prev.application, defaultRoute: e.target.value as NavRouteId },
                      }))
                    }
                    className="rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-3 py-1.5 text-xs text-[var(--text-primary)]"
                  >
                    {NAV_ITEMS.filter((i) => i.phase === 'phase-1').map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-col gap-2 py-4 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="text-xs font-medium text-[var(--text-primary)]">Monitoring polling interval</p>
                    <p className="text-[11px] text-[var(--text-muted)]">Higher intervals reduce CPU overhead on older laptops.</p>
                  </div>
                  <select
                    value={settings.application.monitoringIntervalMs}
                    onChange={(e) =>
                      void updateSettings((prev) => ({
                        ...prev,
                        application: {
                          ...prev.application,
                          monitoringIntervalMs: Number(e.target.value),
                        },
                      }))
                    }
                    className="rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-3 py-1.5 font-mono-tabular text-xs text-[var(--text-primary)]"
                  >
                    <option value={2000}>2 seconds</option>
                    <option value={3000}>3 seconds (Recommended)</option>
                    <option value={5000}>5 seconds</option>
                    <option value={10000}>10 seconds (Battery saver)</option>
                  </select>
                </div>
              </div>
            </div>
          )}

          {/* NOTIFICATIONS */}
          {section === 'notifications' && (
            <div className="space-y-6">
              <div>
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">Notifications</h2>
                <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                  Desktop alert delivery and resource warning thresholds (used by Phase 2 telemetry).
                </p>
              </div>

              <div className="divide-y divide-[var(--border-subtle)]">
                <div className="flex items-center justify-between gap-4 py-4">
                  <div>
                    <p className="text-xs font-medium text-[var(--text-primary)]">Enable notifications</p>
                    <p className="text-[11px] text-[var(--text-muted)]">Deliver Windows notifications for critical events.</p>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.notifications.enabled}
                    onChange={(e) =>
                      void updateSettings((prev) => ({
                        ...prev,
                        notifications: { ...prev.notifications, enabled: e.target.checked },
                      }))
                    }
                    className="h-4 w-4 accent-[var(--accent)]"
                  />
                </div>

                {(
                  [
                    { key: 'cpuWarningThreshold', label: 'CPU warning threshold' },
                    { key: 'memoryWarningThreshold', label: 'Memory warning threshold' },
                    { key: 'storageWarningThreshold', label: 'Storage warning threshold' },
                  ] as const
                ).map((field) => (
                  <div key={field.key} className="flex items-center justify-between gap-4 py-4">
                    <p className="text-xs font-medium text-[var(--text-primary)]">{field.label}</p>
                    <div className="flex items-center gap-3">
                      <input
                        type="range"
                        min={50}
                        max={98}
                        value={settings.notifications[field.key]}
                        onChange={(e) =>
                          void updateSettings((prev) => ({
                            ...prev,
                            notifications: {
                              ...prev.notifications,
                              [field.key]: Number(e.target.value),
                            },
                          }))
                        }
                        className="w-32 accent-[var(--accent)]"
                      />
                      <span className="w-10 text-right font-mono-tabular text-xs text-[var(--text-primary)]">
                        {settings.notifications[field.key]}%
                      </span>
                    </div>
                  </div>
                ))}

                <div className="pt-4">
                  <button
                    type="button"
                    onClick={() => {
                      void pushNotification({
                        level: 'info',
                        title: 'Notification centre verified',
                        message: 'Local notification history is active and stored persistently.',
                      });
                      showToast('Added a test entry to the notification centre.', 'success');
                    }}
                    className="rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-3.5 py-2 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--border-strong)]"
                  >
                    Send test notification
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* AI */}
          {section === 'ai' && (
            <div className="space-y-6">
              <div>
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">AI configuration</h2>
                <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                  API credentials are handled strictly by the Electron main process vault and never stored in renderer code.
                </p>
              </div>

              <div className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-[var(--text-primary)]">Provider</label>
                  <select
                    value={aiProvider}
                    onChange={(e) => setAiProvider(e.target.value as AIProviderId)}
                    className="mt-1.5 w-full rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-3 py-2 text-xs text-[var(--text-primary)]"
                  >
                    <option value="none">None (Offline safe mode)</option>
                    <option value="gemini">Google Gemini (Main-process vault)</option>
                    <option value="local">Local model endpoint (e.g. Ollama)</option>
                  </select>
                </div>

                {settings.privacy.localOnlyMode && aiProvider === 'gemini' && (
                  <div className="rounded border border-[var(--status-warning)]/40 bg-[var(--status-warning)]/10 px-3.5 py-2.5 text-xs text-[var(--status-warning)]">
                    Local-only privacy mode is active under Privacy settings. Cloud Gemini dispatches and connection checks are strictly blocked until Local-only mode is disabled or you switch to a loopback local model (127.0.0.1 / localhost).
                  </div>
                )}

                {aiProvider !== 'none' && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <label className="block text-xs font-medium text-[var(--text-primary)]">Model identifier</label>
                      <button
                        type="button"
                        disabled={fetchingModels}
                        onClick={() => void handleListModels()}
                        className="text-[11px] font-medium text-[var(--accent)] hover:underline disabled:opacity-50"
                      >
                        {fetchingModels ? 'Fetching models...' : 'Fetch available models'}
                      </button>
                    </div>
                    <input
                      value={aiModel}
                      onChange={(e) => setAiModel(e.target.value)}
                      placeholder={aiProvider === 'gemini' ? 'gemini-2.5-flash' : 'llama3.2'}
                      className="w-full rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-3 py-2 font-mono-tabular text-xs text-[var(--text-primary)]"
                    />
                    {discoveredModels.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {discoveredModels.slice(0, 12).map((modelName) => (
                          <button
                            key={modelName}
                            type="button"
                            onClick={() => setAiModel(modelName)}
                            className={`rounded border px-2 py-1 font-mono-tabular text-[11px] transition-colors ${
                              aiModel.trim() === modelName
                                ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                                : 'border-[var(--border-subtle)] bg-[var(--bg-secondary)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
                            }`}
                          >
                            {modelName}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {aiProvider === 'local' && (
                  <div>
                    <label className="block text-xs font-medium text-[var(--text-primary)]">Local endpoint URL</label>
                    <input
                      value={aiEndpoint}
                      onChange={(e) => setAiEndpoint(e.target.value)}
                      placeholder="http://127.0.0.1:11434"
                      className="mt-1.5 w-full rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-3 py-2 font-mono-tabular text-xs text-[var(--text-primary)]"
                    />
                    <p className="mt-1 text-[11px] text-[var(--text-muted)]">
                      Loopback addresses (127.0.0.1 / localhost) remain allowed even when Local-only privacy mode is active.
                    </p>
                  </div>
                )}

                {aiProvider === 'gemini' && (
                  <div>
                    <label className="block text-xs font-medium text-[var(--text-primary)]">
                      API key {settings.ai.hasStoredApiKey ? '(Stored in OS vault)' : ''}
                    </label>
                    <input
                      type="password"
                      value={apiKeyDraft}
                      onChange={(e) => setApiKeyDraft(e.target.value)}
                      disabled={!isElectron}
                      placeholder={
                        isElectron
                          ? 'Enter key to encrypt in Windows Credential Vault...'
                          : 'Unavailable in browser preview — configure on Windows desktop'
                      }
                      className="mt-1.5 w-full rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-3 py-2 text-xs text-[var(--text-primary)] disabled:opacity-60"
                    />
                    {!isElectron && (
                      <p className="mt-1.5 text-[11px] text-[var(--text-muted)]">
                        For security, browser preview refuses to persist API keys in localStorage.
                      </p>
                    )}
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => void handleSaveAI()}
                    className="rounded bg-[var(--accent)] px-4 py-2 text-xs font-medium text-[var(--accent-contrast)] hover:bg-[var(--accent-secondary)]"
                  >
                    Save AI settings
                  </button>
                  {aiProvider !== 'none' && (
                    <button
                      type="button"
                      disabled={testingConnection}
                      onClick={() => void handleTestConnection()}
                      className="rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-3.5 py-2 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--border-strong)] disabled:opacity-50"
                    >
                      {testingConnection ? 'Testing connection...' : 'Test connection'}
                    </button>
                  )}
                  {isElectron && settings.ai.hasStoredApiKey && (
                    <button
                      type="button"
                      onClick={() => void handleClearKey()}
                      className="rounded border border-[var(--border-default)] px-3.5 py-2 text-xs font-medium text-[var(--status-error)] hover:border-[var(--status-error)]"
                    >
                      Remove stored key
                    </button>
                  )}
                </div>

                {testResult && (
                  <div
                    className={`rounded border px-3.5 py-2.5 text-xs ${
                      testResult.ok
                        ? 'border-[var(--status-success)]/40 bg-[var(--status-success)]/10 text-[var(--status-success)]'
                        : 'border-[var(--status-warning)]/40 bg-[var(--status-warning)]/10 text-[var(--status-warning)]'
                    }`}
                  >
                    <p className="font-medium">{testResult.message}</p>
                    <p className="mt-1 font-mono-tabular text-[11px] opacity-85">
                      Code: {testResult.code}
                      {testResult.latencyMs !== null ? ` · Latency: ${testResult.latencyMs}ms` : ''}
                    </p>
                  </div>
                )}

                <div className="mt-6 space-y-3 border-t border-[var(--border-subtle)] pt-5">
                  <p className="text-xs font-semibold text-[var(--text-primary)]">Safety controls</p>
                  <label className="flex items-center justify-between gap-4 text-xs text-[var(--text-secondary)]">
                    <span>Require explicit approval before system-modifying actions</span>
                    <input
                      type="checkbox"
                      checked={settings.ai.requireApprovalForActions}
                      onChange={(e) =>
                        void updateSettings((prev) => ({
                          ...prev,
                          ai: { ...prev.ai, requireApprovalForActions: e.target.checked },
                        }))
                      }
                      className="h-4 w-4 accent-[var(--accent)]"
                    />
                  </label>
                  <label className="flex items-center justify-between gap-4 text-xs text-[var(--text-secondary)]">
                    <span>Require secondary confirmation before destructive actions</span>
                    <input
                      type="checkbox"
                      checked={settings.ai.requireConfirmationForDestructive}
                      onChange={(e) =>
                        void updateSettings((prev) => ({
                          ...prev,
                          ai: {
                            ...prev.ai,
                            requireConfirmationForDestructive: e.target.checked,
                          },
                        }))
                      }
                      className="h-4 w-4 accent-[var(--accent)]"
                    />
                  </label>
                </div>
              </div>
            </div>
          )}

          {/* PRIVACY */}
          {section === 'privacy' && (
            <div className="space-y-6">
              <div>
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">Privacy</h2>
                <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                  Local-first storage controls and data retention settings.
                </p>
              </div>

              <div className="divide-y divide-[var(--border-subtle)]">
                <div className="flex items-center justify-between gap-4 py-4">
                  <div>
                    <p className="text-xs font-medium text-[var(--text-primary)]">Local-only mode</p>
                    <p className="text-[11px] text-[var(--text-muted)]">Keep all notes, tasks, and logs strictly on this device.</p>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.privacy.localOnlyMode}
                    onChange={(e) =>
                      void updateSettings((prev) => ({
                        ...prev,
                        privacy: { ...prev.privacy, localOnlyMode: e.target.checked },
                      }))
                    }
                    className="h-4 w-4 accent-[var(--accent)]"
                  />
                </div>

                <div className="flex items-center justify-between gap-4 py-4">
                  <div>
                    <p className="text-xs font-medium text-[var(--text-primary)]">Diagnostic telemetry</p>
                    <p className="text-[11px] text-[var(--text-muted)]">Disabled by default. ORACLE does not transmit analytics.</p>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.privacy.telemetryEnabled}
                    onChange={(e) =>
                      void updateSettings((prev) => ({
                        ...prev,
                        privacy: { ...prev.privacy, telemetryEnabled: e.target.checked },
                      }))
                    }
                    className="h-4 w-4 accent-[var(--accent)]"
                  />
                </div>

                <div className="flex flex-col gap-2 py-4 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="text-xs font-medium text-[var(--text-primary)]">Activity retention</p>
                    <p className="text-[11px] text-[var(--text-muted)]">How long local activity records are kept.</p>
                  </div>
                  <select
                    value={settings.privacy.activityRetentionDays}
                    onChange={(e) =>
                      void updateSettings((prev) => ({
                        ...prev,
                        privacy: {
                          ...prev.privacy,
                          activityRetentionDays: Number(e.target.value),
                        },
                      }))
                    }
                    className="rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-3 py-1.5 text-xs text-[var(--text-primary)]"
                  >
                    <option value={7}>7 days</option>
                    <option value={30}>30 days</option>
                    <option value={90}>90 days</option>
                    <option value={365}>1 year</option>
                  </select>
                </div>

                <div className="pt-5">
                  <p className="text-xs font-medium text-[var(--text-primary)]">Reset local data</p>
                  <p className="mt-1 text-[11px] text-[var(--text-secondary)]">
                    Clears settings, notes, tasks, conversations, Time Machine history, Command Architect logs, automation workflows, activity history, and notifications.
                  </p>
                  <button
                    type="button"
                    onClick={() => setConfirmReset(true)}
                    className="mt-3 rounded border border-[var(--status-error)]/60 px-4 py-2 text-xs font-medium text-[var(--status-error)] transition-colors hover:bg-[var(--status-error)]/10"
                  >
                    Reset all local data
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* ABOUT */}
          {section === 'about' && (
            <div className="space-y-6">
              <div>
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">About ORACLE</h2>
                <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                  Personal Windows desktop command centre — System Monitoring, PC Management, Workspace, and Controlled AI &amp; Automation.
                </p>
                <p className="mt-2 text-xs font-medium tracking-wide text-[var(--accent)]">
                  By M. Gnorizz
                </p>
              </div>

              <dl className="divide-y divide-[var(--border-subtle)] text-xs">
                {[
                  { label: 'Version', value: identity.appVersion },
                  { label: 'Runtime', value: isElectron ? 'Electron desktop process' : 'Browser preview session' },
                  { label: 'Operating system', value: identity.osVersion },
                  { label: 'Database schema', value: `SQLite v${identity.schemaVersion}` },
                  { label: 'Security posture', value: 'Context isolation · Sandboxed renderer · Strict CSP' },
                  { label: 'Update channel', value: 'Local NSIS release builds (electron-builder)' },
                ].map((row) => (
                  <div key={row.label} className="flex flex-col gap-1 py-3 sm:flex-row sm:justify-between">
                    <dt className="text-[var(--text-secondary)]">{row.label}</dt>
                    <dd className="font-mono-tabular text-[var(--text-primary)]">{row.value}</dd>
                  </div>
                ))}
              </dl>

              <div className="flex flex-col gap-2 border-t border-[var(--border-subtle)] pt-4 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-[11px] leading-relaxed text-[var(--text-muted)]">
                  Built with Electron, React, TypeScript, Vite, Tailwind CSS, Lucide Icons, Recharts, and SQLite. No fabricated live hardware metrics are emitted.
                </p>
                <span className="shrink-0 text-[11px] text-[var(--text-muted)]">
                  Source archive not bundled in desktop or preview builds.
                </span>
              </div>
            </div>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={confirmReset}
        title="Reset all local ORACLE data?"
        description="This permanently erases all local notes, tasks, conversations, activity records, notifications, and saved settings."
        confirmLabel="Reset everything"
        destructive
        onCancel={() => setConfirmReset(false)}
        onConfirm={() => {
          setConfirmReset(false);
          void resetAllLocalData();
        }}
      />
    </div>
  );
}