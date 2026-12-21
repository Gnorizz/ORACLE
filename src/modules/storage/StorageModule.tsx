import { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshCw, ShieldCheck, Sparkles, X } from 'lucide-react';
import { useOracle } from '../../app/providers/OracleProvider';
import { oracleClient } from '../../services/oracleClient';
import type {
  StorageVolumesSnapshot,
  TelemetryWindow,
} from '../../types/oracle';
import { formatBytes } from '../../utils/format';
import { StorageCleanupQueuePanel } from './StorageCleanupQueuePanel';
import { StorageConsumersPanel } from './StorageConsumersPanel';
import { StorageUsageChart } from './StorageUsageChart';
import {
  clampStorageThreshold,
  getStorageCriticalThreshold,
  matchesVolumeMount,
  summarizeVolumeTotals,
} from './storageUtils';
import { StorageVolumesPanel } from './StorageVolumesPanel';

export function StorageModule() {
  const {
    isElectron,
    settings,
    telemetryWindow,
    setTelemetryWindow,
    telemetryState,
    telemetryHistory,
    telemetryLoading,
    telemetryError,
    alertsState,
    storageNavContext,
    clearStorageNavContext,
    setAssistantOpen,
    showToast,
  } = useOracle();

  const [volumesSnapshot, setVolumesSnapshot] = useState<StorageVolumesSnapshot | null>(null);
  const [volumesLoading, setVolumesLoading] = useState<boolean>(true);
  const [volumesError, setVolumesError] = useState<string | null>(null);
  const [selectedMount, setSelectedMount] = useState<string | null>(null);

  const warningThreshold = clampStorageThreshold(
    alertsState?.thresholds.storageWarningThreshold ??
      settings.notifications.storageWarningThreshold
  );
  const criticalThreshold = getStorageCriticalThreshold(warningThreshold);

  const loadVolumes = useCallback(async () => {
    setVolumesLoading(true);
    setVolumesError(null);
    try {
      const snap = await oracleClient.storage.getVolumes();
      setVolumesSnapshot(snap);
      setSelectedMount((prev) => {
        if (prev && snap.volumes.some((vol) => matchesVolumeMount(vol, prev))) {
          return prev;
        }
        return snap.primaryMount ?? snap.volumes[0]?.mount ?? null;
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to read storage volume snapshot.';
      setVolumesError(msg);
      showToast(msg, 'error');
    } finally {
      setVolumesLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    void loadVolumes();
  }, [loadVolumes]);

  useEffect(() => {
    if (storageNavContext?.targetMount) {
      setSelectedMount(storageNavContext.targetMount);
    }
  }, [storageNavContext]);

  const handleWindowChange = useCallback(
    async (nextWindow: TelemetryWindow) => {
      await setTelemetryWindow(nextWindow);
    },
    [setTelemetryWindow]
  );

  const totals = useMemo(
    () => summarizeVolumeTotals(volumesSnapshot?.volumes ?? []),
    [volumesSnapshot]
  );

  const densityPadding = settings.appearance.density === 'compact' ? 'p-4 lg:p-5' : 'p-6 lg:p-8';

  const summaryTiles = [
    {
      id: 'capacity',
      label: 'Measured local capacity',
      value: totals.measuredCount > 0 ? formatBytes(totals.totalBytes) : '—',
      unit: totals.measuredCount > 0 ? `${totals.measuredCount} vol` : isElectron ? 'Pending' : 'Unavailable',
      secondary:
        totals.measuredCount > 0
          ? `${formatBytes(totals.usedBytes)} used · ${formatBytes(totals.freeBytes)} free`
          : 'Fixed and removable local drives (network shares excluded)',
      toneClass: 'text-[var(--text-primary)]',
    },
    {
      id: 'threshold',
      label: 'Warning threshold',
      value: `${warningThreshold}%`,
      unit: `crit ${criticalThreshold}%`,
      secondary: 'Configured in Settings → Notifications & System alerts',
      toneClass:
        totals.criticalCount > 0
          ? 'text-[var(--status-error)]'
          : totals.warningCount > 0
          ? 'text-[var(--status-warning)]'
          : 'text-[var(--text-primary)]',
    },
    {
      id: 'alerts',
      label: 'Volumes above threshold',
      value: isElectron && volumesSnapshot?.available ? String(totals.warningCount + totals.criticalCount) : '—',
      unit:
        totals.criticalCount > 0
          ? `${totals.criticalCount} critical`
          : isElectron && volumesSnapshot?.available
          ? 'active'
          : 'Unavailable',
      secondary:
        totals.removableCount > 0
          ? `${totals.removableCount} removable volume${totals.removableCount === 1 ? '' : 's'} detected`
          : 'No removable drives detected',
      toneClass:
        totals.criticalCount > 0
          ? 'text-[var(--status-error)]'
          : totals.warningCount > 0
          ? 'text-[var(--status-warning)]'
          : 'text-[var(--text-primary)]',
    },
    {
      id: 'mode',
      label: 'Safety mode',
      value: 'Read-only',
      unit: 'Phase 2',
      secondary: 'No files are deleted, moved, or modified by Storage',
      toneClass: 'text-[var(--accent)]',
    },
  ];

  return (
    <div className={`mx-auto w-full max-w-[1360px] space-y-6 ${densityPadding}`}>
      {/* Header */}
      <div className="flex flex-col gap-4 border-b border-[var(--border-subtle)] pb-5 md:flex-row md:items-end md:justify-between">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
            Storage
          </h1>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--text-secondary)]">
            <span>Volume capacity analysis, session usage trends, and manual review</span>
            <span aria-hidden="true">·</span>
            <span className={isElectron ? 'text-[var(--status-success)]' : 'text-[var(--status-warning)]'}>
              {isElectron ? 'Main-process read-only service connected' : 'Browser preview mode'}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            disabled={volumesLoading}
            onClick={() => void loadVolumes()}
            className="inline-flex whitespace-nowrap shrink-0 items-center gap-2 rounded border border-[var(--border-default)] bg-[var(--bg-card)] px-3.5 py-2 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 text-[var(--accent)] ${volumesLoading ? 'animate-spin' : ''}`} />
            <span>{volumesLoading ? 'Refreshing…' : 'Refresh volumes'}</span>
          </button>
          <button
            type="button"
            onClick={() => setAssistantOpen(true)}
            className="inline-flex whitespace-nowrap shrink-0 items-center gap-1.5 rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-3 py-2 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--accent)]/60"
          >
            <Sparkles className="h-3.5 w-3.5 text-[var(--accent)]" />
            <span>Ask ORACLE</span>
          </button>
        </div>
      </div>

      {/* Read-only boundary notice */}
      <div className="flex items-start gap-3 rounded-md border border-[var(--border-default)] bg-[var(--bg-card)] px-4 py-3 text-xs text-[var(--text-secondary)]">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent)]" />
        <p className="leading-relaxed">
          <strong className="font-medium text-[var(--text-primary)]">
            Read-only discovery (Phase 2):
          </strong>{' '}
          ORACLE never deletes, moves, or modifies files in this module. Temporary-file candidates
          are queued for explicit manual review only; any future cleanup execution belongs to Phase 3
          with itemised preview and secondary confirmation.
        </p>
      </div>

      {/* Contextual navigation banner */}
      {storageNavContext && (
        <div
          role="status"
          className="flex items-center justify-between gap-4 rounded-md border border-[var(--accent)]/45 bg-[var(--accent-soft)] px-4 py-2.5 text-xs text-[var(--text-primary)]"
        >
          <div className="min-w-0">
            <span className="font-medium">Opened from {storageNavContext.source.replace('-', ' ')}</span>
            {storageNavContext.alertTitle && (
              <span className="text-[var(--text-secondary)]"> · {storageNavContext.alertTitle}</span>
            )}
            {storageNavContext.targetMount && (
              <span className="font-mono-tabular text-[var(--accent)]">
                {' '}
                · Focus: {storageNavContext.targetMount}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={clearStorageNavContext}
            className="shrink-0 rounded p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
            aria-label="Dismiss navigation notice"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Browser preview or partial-data warnings */}
      {!isElectron && (
        <div className="rounded-md border border-[var(--status-warning)]/40 bg-[var(--status-warning)]/10 px-4 py-3 text-xs text-[var(--text-primary)]">
          Running in browser preview. Live local drive enumeration, approved-directory scanning, and
          temporary-file candidate discovery require the Windows Electron desktop runtime. No mock
          disk data is displayed.
        </div>
      )}

      {isElectron && volumesSnapshot && volumesSnapshot.warnings.length > 0 && (
        <div className="rounded-md border border-[var(--border-default)] bg-[var(--bg-elevated)] px-4 py-3 text-xs text-[var(--text-secondary)]">
          <p className="font-medium text-[var(--status-warning)]">Volume inspection notes</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[11px]">
            {volumesSnapshot.warnings.map((warning, idx) => (
              <li key={idx}>{warning}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Summary tiles */}
      <section
        aria-label="Storage summary"
        className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4"
      >
        {summaryTiles.map((tile) => (
          <div
            key={tile.id}
            className="flex flex-col justify-between rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] p-5"
          >
            <p className="text-xs font-medium text-[var(--text-secondary)]">{tile.label}</p>
            <div className="mt-3 flex items-baseline gap-2">
              <span className={`truncate font-mono-tabular text-2xl font-semibold ${tile.toneClass}`}>
                {tile.value}
              </span>
              <span className="shrink-0 text-xs text-[var(--text-muted)]">{tile.unit}</span>
            </div>
            <p className="mt-3 truncate text-[11px] text-[var(--text-muted)]" title={tile.secondary}>
              {tile.secondary}
            </p>
          </div>
        ))}
      </section>

      {/* Volumes & Physical Drives */}
      <StorageVolumesPanel
        isElectron={isElectron}
        loading={volumesLoading}
        error={volumesError}
        snapshot={volumesSnapshot}
        warningThreshold={warningThreshold}
        highlightedMount={selectedMount}
        onSelectVolume={setSelectedMount}
      />

      {/* Usage Trends (reuses existing in-memory telemetry history) */}
      <StorageUsageChart
        isElectron={isElectron}
        loading={telemetryLoading}
        error={telemetryError}
        telemetryState={telemetryState}
        history={telemetryHistory}
        selectedWindow={telemetryWindow}
        warningThreshold={warningThreshold}
        onWindowChange={(win) => void handleWindowChange(win)}
      />

      {/* Stage 3: Top Storage Consumers (approved & custom native-picker directories) */}
      <StorageConsumersPanel isElectron={isElectron} onNotify={showToast} />

      {/* Stage 4: Read-only Temporary-File Candidates & Manual-Review Queue */}
      <StorageCleanupQueuePanel isElectron={isElectron} onNotify={showToast} />
    </div>
  );
}
