import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Check,
  CheckCircle2,
  History,
  Info,
  ShieldAlert,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import type {
  SystemAlert,
  SystemAlertSummary,
  SystemAlertThresholds,
} from '../../types/oracle';
import { formatTimestamp } from '../../utils/format';

type AlertFilterTab = 'active' | 'recovered' | 'all';

interface SystemAlertsPanelProps {
  isElectron: boolean;
  loading: boolean;
  error: string | null;
  alertsState: SystemAlertSummary | null;
  pendingAlertId: string | null;
  savingThresholds: boolean;
  onAcknowledge: (alertId: string) => Promise<void>;
  onDismiss: (alertId: string) => Promise<void>;
  onSaveThresholds: (patch: Partial<SystemAlertThresholds>) => Promise<void>;
  onInspectProcesses?: (alert: SystemAlert) => void;
  onInspectStorage?: (alert: SystemAlert) => void;
  onInspectBlackBox?: (alert: SystemAlert) => void;
}

const COOLDOWN_OPTIONS = [
  { value: 30_000, label: '30 seconds' },
  { value: 60_000, label: '1 minute' },
  { value: 300_000, label: '5 minutes (Default)' },
  { value: 900_000, label: '15 minutes' },
  { value: 1_800_000, label: '30 minutes' },
  { value: 3_600_000, label: '60 minutes' },
];

function SeverityLabel({ alert }: { alert: SystemAlert }) {
  if (alert.status === 'resolved') {
    return (
      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--status-success)]">
        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
        <span>Recovered</span>
      </span>
    );
  }

  if (alert.severity === 'critical') {
    return (
      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--status-error)]">
        <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
        <span>Critical</span>
      </span>
    );
  }

  if (alert.severity === 'warning') {
    return (
      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--status-warning)]">
        <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
        <span>Warning</span>
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--text-secondary)]">
      <Info className="h-3.5 w-3.5 shrink-0" />
      <span>Notice</span>
    </span>
  );
}

function formatMetricReadout(alert: SystemAlert): string {
  if (alert.currentValue === null && alert.thresholdValue === null) return '—';
  const unit = alert.unit ?? '';
  const current =
    alert.currentValue !== null
      ? `${Number.isInteger(alert.currentValue) ? alert.currentValue : alert.currentValue.toFixed(1)}${unit}`
      : '—';
  const threshold =
    alert.thresholdValue !== null
      ? `${Number.isInteger(alert.thresholdValue) ? alert.thresholdValue : alert.thresholdValue.toFixed(1)}${unit}`
      : '—';
  return `${current} / ${threshold} limit`;
}

export function SystemAlertsPanel({
  isElectron,
  loading,
  error,
  alertsState,
  pendingAlertId,
  savingThresholds,
  onAcknowledge,
  onDismiss,
  onSaveThresholds,
  onInspectProcesses,
  onInspectStorage,
  onInspectBlackBox,
}: SystemAlertsPanelProps) {
  const [filterTab, setFilterTab] = useState<AlertFilterTab>('active');
  const [showThresholds, setShowThresholds] = useState(false);

  const serverThresholds = alertsState?.thresholds ?? null;
  const [draft, setDraft] = useState<SystemAlertThresholds>({
    enabled: true,
    cpuWarningThreshold: 85,
    memoryWarningThreshold: 85,
    storageWarningThreshold: 90,
    cpuConsecutiveSamples: 3,
    memoryConsecutiveSamples: 2,
    cooldownMs: 300_000,
  });
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    if (serverThresholds && !dirty) {
      setDraft(serverThresholds);
    }
  }, [serverThresholds, dirty]);

  const activeAlerts = alertsState?.activeAlerts ?? [];
  const history = alertsState?.history ?? [];

  const recoveredAlerts = useMemo(
    () => history.filter((item) => item.status === 'resolved'),
    [history]
  );

  const visibleAlerts = useMemo(() => {
    if (filterTab === 'active') return activeAlerts;
    if (filterTab === 'recovered') return recoveredAlerts;
    return history;
  }, [filterTab, activeAlerts, recoveredAlerts, history]);

  const updateDraftField = <K extends keyof SystemAlertThresholds>(
    key: K,
    value: SystemAlertThresholds[K]
  ) => {
    setDirty(true);
    setDraft((prev) => ({ ...prev, [key]: value }));
  };

  const handleSaveThresholds = async () => {
    await onSaveThresholds(draft);
    setDirty(false);
  };

  const handleResetDraft = () => {
    if (serverThresholds) {
      setDraft(serverThresholds);
    }
    setDirty(false);
  };

  const isUnavailable = !isElectron || (alertsState !== null && !alertsState.available);

  return (
    <section
      aria-label="System alerts and thresholds"
      className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] p-5"
    >
      {/* Header */}
      <div className="flex flex-col gap-4 border-b border-[var(--border-subtle)] pb-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <div className="flex flex-wrap items-baseline gap-2.5">
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              System alerts &amp; thresholds
            </h2>
            <span className="font-mono-tabular text-[11px] text-[var(--text-secondary)]">
              {isUnavailable
                ? 'Desktop runtime required'
                : `${alertsState?.activeCount ?? 0} active · ${alertsState?.unacknowledgedCount ?? 0} unacknowledged · ${recoveredAlerts.length} recovered`}
            </span>
          </div>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            Sustained-breach detection with cooldown protection and automatic recovery tracking.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div
            role="tablist"
            aria-label="Filter system alerts"
            className="flex items-center rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)] p-0.5"
          >
            {(
              [
                { id: 'active', label: `Active (${activeAlerts.length})` },
                { id: 'recovered', label: `Recovered (${recoveredAlerts.length})` },
                { id: 'all', label: `History (${history.length})` },
              ] as Array<{ id: AlertFilterTab; label: string }>
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={filterTab === tab.id}
                onClick={() => setFilterTab(tab.id)}
                className={`whitespace-nowrap shrink-0 rounded-sm px-2.5 py-1.5 text-xs font-medium transition-colors ${
                  filterTab === tab.id
                    ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setShowThresholds((prev) => !prev)}
            aria-expanded={showThresholds}
            className={`inline-flex whitespace-nowrap shrink-0 items-center gap-1.5 rounded border px-3 py-1.5 text-xs font-medium transition-colors ${
              showThresholds
                ? 'border-[var(--accent)]/60 bg-[var(--accent-soft)] text-[var(--accent)]'
                : 'border-[var(--border-default)] bg-[var(--bg-secondary)] text-[var(--text-primary)] hover:border-[var(--border-strong)]'
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            <span>{showThresholds ? 'Hide thresholds' : 'Thresholds'}</span>
          </button>
        </div>
      </div>

      {/* Summary strip */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[var(--text-secondary)]">
          <span>
            Detection:{' '}
            <strong
              className={`font-medium ${
                draft.enabled ? 'text-[var(--status-success)]' : 'text-[var(--status-warning)]'
              }`}
            >
              {draft.enabled ? 'Enabled' : 'Paused'}
            </strong>
          </span>
          <span aria-hidden="true">·</span>
          <span className="font-mono-tabular">
            Limits: CPU {draft.cpuWarningThreshold}% · RAM {draft.memoryWarningThreshold}% · Disk{' '}
            {draft.storageWarningThreshold}%
          </span>
        </div>

        {alertsState?.lastEvaluatedAt && (
          <span className="font-mono-tabular text-[11px] text-[var(--text-muted)]">
            Last evaluated {formatTimestamp(alertsState.lastEvaluatedAt)}
          </span>
        )}
      </div>

      {error && (
        <div
          role="alert"
          className="mt-4 rounded border border-[var(--status-error)]/40 bg-[var(--status-error)]/10 px-3.5 py-2.5 text-xs text-[var(--status-error)]"
        >
          Unable to read alert state: {error}
        </div>
      )}

      <div className="mt-4 grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Alerts list */}
        <div className={showThresholds ? 'lg:col-span-7' : 'lg:col-span-12'}>
          {loading && !alertsState ? (
            <div className="space-y-2.5" aria-busy="true">
              <div className="h-14 rounded bg-[var(--bg-secondary)]" />
              <div className="h-14 rounded bg-[var(--bg-secondary)]" />
            </div>
          ) : isUnavailable ? (
            <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)]/40 px-5 py-8 text-center">
              <p className="text-xs font-medium text-[var(--text-primary)]">
                Live alert detection requires the Windows desktop runtime
              </p>
              <p className="mt-1.5 text-[11px] text-[var(--text-secondary)]">
                {alertsState?.reason ??
                  'Threshold settings shown above mirror your saved notification preferences.'}
              </p>
            </div>
          ) : visibleAlerts.length === 0 ? (
            <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)]/30 px-5 py-8 text-center">
              <p className="text-xs font-medium text-[var(--text-primary)]">
                {filterTab === 'active'
                  ? 'All monitored conditions are within thresholds'
                  : filterTab === 'recovered'
                  ? 'No recovered alerts recorded in this session'
                  : 'No alert events recorded in this session'}
              </p>
              <p className="mt-1 text-[11px] text-[var(--text-secondary)]">
                Sustained spikes above configured thresholds will appear here with acknowledge and
                dismiss controls.
              </p>
            </div>
          ) : (
            <ul className="oracle-scroll max-h-[360px] divide-y divide-[var(--border-subtle)] overflow-y-auto border-t border-[var(--border-subtle)]">
              {visibleAlerts.map((alert) => {
                const isBusy = pendingAlertId === alert.id;
                const canAcknowledge = alert.status === 'active' && !alert.dismissed;
                const canDismiss = !alert.dismissed && alert.status !== 'resolved';
                const supportsProcessInspection =
                  Boolean(onInspectProcesses) &&
                  !alert.dismissed &&
                  (alert.condition === 'cpu-high' || alert.condition === 'memory-high');
                const supportsStorageInspection =
                  Boolean(onInspectStorage) &&
                  !alert.dismissed &&
                  alert.condition === 'storage-high';

                return (
                  <li key={alert.id} className="py-3.5">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                          <SeverityLabel alert={alert} />
                          <span aria-hidden="true" className="text-[var(--text-muted)]">
                            ·
                          </span>
                          <span className="text-xs font-semibold text-[var(--text-primary)]">
                            {alert.title}
                          </span>
                          {alert.status === 'acknowledged' && (
                            <span className="text-[11px] text-[var(--text-secondary)]">
                              · Acknowledged
                            </span>
                          )}
                          {alert.dismissed && (
                            <span className="text-[11px] text-[var(--text-muted)]">
                              · Dismissed
                            </span>
                          )}
                        </div>

                        <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
                          {alert.description}
                        </p>

                        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 font-mono-tabular text-[11px] text-[var(--text-muted)]">
                          <span>{alert.metricName}: {formatMetricReadout(alert)}</span>
                          <span aria-hidden="true">·</span>
                          <span>Triggered {formatTimestamp(alert.triggeredAt)}</span>
                          {alert.status === 'resolved' && alert.resolvedAt ? (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-[var(--status-success)]">
                                Recovered {formatTimestamp(alert.resolvedAt)}
                              </span>
                            </>
                          ) : (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>Last observed {formatTimestamp(alert.lastObservedAt)}</span>
                            </>
                          )}
                        </div>
                      </div>

                      {(supportsProcessInspection ||
                        supportsStorageInspection ||
                        (Boolean(onInspectBlackBox) && !alert.dismissed) ||
                        canAcknowledge ||
                        canDismiss) && (
                        <div className="flex shrink-0 flex-wrap items-center gap-2">
                          {supportsProcessInspection && (
                            <button
                              type="button"
                              onClick={() => onInspectProcesses?.(alert)}
                              className="inline-flex whitespace-nowrap shrink-0 items-center gap-1 rounded border border-[var(--accent)]/45 bg-[var(--accent-soft)] px-2.5 py-1.5 text-[11px] font-medium text-[var(--accent)] transition-colors hover:border-[var(--accent)] hover:bg-[var(--accent)]/20"
                            >
                              <span>Inspect Processes</span>
                              <ArrowUpRight className="h-3 w-3" />
                            </button>
                          )}
                          {supportsStorageInspection && (
                            <button
                              type="button"
                              onClick={() => onInspectStorage?.(alert)}
                              className="inline-flex whitespace-nowrap shrink-0 items-center gap-1 rounded border border-[var(--accent)]/45 bg-[var(--accent-soft)] px-2.5 py-1.5 text-[11px] font-medium text-[var(--accent)] transition-colors hover:border-[var(--accent)] hover:bg-[var(--accent)]/20"
                            >
                              <span>Inspect Storage</span>
                              <ArrowUpRight className="h-3 w-3" />
                            </button>
                          )}
                          {Boolean(onInspectBlackBox) && !alert.dismissed && (
                            <button
                              type="button"
                              onClick={() => onInspectBlackBox?.(alert)}
                              className="inline-flex whitespace-nowrap shrink-0 items-center gap-1 rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-2.5 py-1.5 text-[11px] font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--accent)]/60"
                            >
                              <History className="h-3 w-3 text-[var(--accent)]" />
                              <span>Black Box</span>
                            </button>
                          )}
                          {canAcknowledge && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void onAcknowledge(alert.id)}
                              className="inline-flex whitespace-nowrap shrink-0 items-center gap-1 rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-2.5 py-1.5 text-[11px] font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)] disabled:opacity-50"
                            >
                              <Check className="h-3 w-3 text-[var(--accent)]" />
                              <span>Acknowledge</span>
                            </button>
                          )}
                          {canDismiss && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void onDismiss(alert.id)}
                              className="inline-flex whitespace-nowrap shrink-0 items-center gap-1 rounded border border-[var(--border-subtle)] px-2.5 py-1.5 text-[11px] font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-default)] hover:text-[var(--text-primary)] disabled:opacity-50"
                            >
                              <X className="h-3 w-3" />
                              <span>Dismiss</span>
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {/* Threshold configuration drawer/column */}
        {showThresholds && (
          <div className="border-t border-[var(--border-subtle)] pt-4 lg:col-span-5 lg:border-l lg:border-t-0 lg:pl-6 lg:pt-0">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-[var(--text-primary)]">
                Alert threshold rules
              </h3>
              {dirty && (
                <span className="text-[11px] text-[var(--status-warning)]">Unsaved changes</span>
              )}
            </div>
            <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
              Changes apply to live alert evaluation and sync with notification preferences.
            </p>

            <div className="mt-4 space-y-4">
              <label className="flex items-center justify-between gap-3 text-xs text-[var(--text-primary)]">
                <span>Enable system alert evaluation</span>
                <input
                  type="checkbox"
                  checked={draft.enabled}
                  onChange={(e) => updateDraftField('enabled', e.target.checked)}
                  className="h-4 w-4 accent-[var(--accent)]"
                />
              </label>

              {(
                [
                  {
                    key: 'cpuWarningThreshold',
                    label: 'CPU warning threshold',
                    value: draft.cpuWarningThreshold,
                  },
                  {
                    key: 'memoryWarningThreshold',
                    label: 'Memory warning threshold',
                    value: draft.memoryWarningThreshold,
                  },
                  {
                    key: 'storageWarningThreshold',
                    label: 'Storage warning threshold',
                    value: draft.storageWarningThreshold,
                  },
                ] as const
              ).map((item) => (
                <div key={item.key} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-[var(--text-secondary)]">{item.label}</span>
                    <span className="font-mono-tabular font-medium text-[var(--text-primary)]">
                      {item.value}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={50}
                    max={98}
                    value={item.value}
                    onChange={(e) => updateDraftField(item.key, Number(e.target.value))}
                    aria-label={item.label}
                    className="w-full accent-[var(--accent)]"
                  />
                </div>
              ))}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="cpu-sustained-samples"
                    className="block text-[11px] text-[var(--text-secondary)]"
                  >
                    CPU sustained samples
                  </label>
                  <input
                    id="cpu-sustained-samples"
                    type="number"
                    min={1}
                    max={30}
                    value={draft.cpuConsecutiveSamples}
                    onChange={(e) =>
                      updateDraftField(
                        'cpuConsecutiveSamples',
                        Math.max(1, Math.min(30, Number(e.target.value) || 1))
                      )
                    }
                    className="mt-1 w-full rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-2.5 py-1.5 font-mono-tabular text-xs text-[var(--text-primary)]"
                  />
                </div>

                <div>
                  <label
                    htmlFor="mem-sustained-samples"
                    className="block text-[11px] text-[var(--text-secondary)]"
                  >
                    Memory sustained samples
                  </label>
                  <input
                    id="mem-sustained-samples"
                    type="number"
                    min={1}
                    max={30}
                    value={draft.memoryConsecutiveSamples}
                    onChange={(e) =>
                      updateDraftField(
                        'memoryConsecutiveSamples',
                        Math.max(1, Math.min(30, Number(e.target.value) || 1))
                      )
                    }
                    className="mt-1 w-full rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-2.5 py-1.5 font-mono-tabular text-xs text-[var(--text-primary)]"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="alert-cooldown-select"
                  className="block text-[11px] text-[var(--text-secondary)]"
                >
                  Alert re-trigger cooldown
                </label>
                <select
                  id="alert-cooldown-select"
                  value={draft.cooldownMs}
                  onChange={(e) => updateDraftField('cooldownMs', Number(e.target.value))}
                  className="mt-1 w-full rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-2.5 py-1.5 font-mono-tabular text-xs text-[var(--text-primary)]"
                >
                  {COOLDOWN_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                  {!COOLDOWN_OPTIONS.some((opt) => opt.value === draft.cooldownMs) && (
                    <option value={draft.cooldownMs}>
                      {Math.round(draft.cooldownMs / 1000)} seconds
                    </option>
                  )}
                </select>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 pt-2">
                <button
                  type="button"
                  disabled={savingThresholds || !dirty}
                  onClick={() => void handleSaveThresholds()}
                  className="whitespace-nowrap shrink-0 rounded bg-[var(--accent)] px-4 py-2 text-xs font-medium text-[var(--accent-contrast)] transition-colors hover:bg-[var(--accent-secondary)] disabled:opacity-50"
                >
                  {savingThresholds ? 'Saving...' : 'Save thresholds'}
                </button>
                {dirty && (
                  <button
                    type="button"
                    disabled={savingThresholds}
                    onClick={handleResetDraft}
                    className="whitespace-nowrap shrink-0 rounded border border-[var(--border-default)] px-3 py-2 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)]"
                  >
                    Discard
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
