import { useCallback, useState } from 'react';
import { ArrowUpRight, RefreshCw, Sparkles } from 'lucide-react';
import { useOracle } from '../../app/providers/OracleProvider';
import type { SystemAlert, SystemAlertThresholds, TelemetryWindow } from '../../types/oracle';
import { formatBytes } from '../../utils/format';
import { extractProcessTargetFromAlert } from '../processes/processUtils';
import { getStorageStatusBarClass, getStorageUsageStatus } from '../storage/storageUtils';
import { SystemAlertsPanel } from './SystemAlertsPanel';
import { SystemControlsPanel } from './SystemControlsPanel';
import { formatUptime, SystemHardwareDetails } from './SystemHardwareDetails';
import { SystemTelemetryChart } from './SystemTelemetryChart';

function usageBarColorClass(percent: number | null, warningThreshold: number): string {
  if (percent === null) return 'bg-[var(--accent)]';
  if (percent >= Math.max(95, warningThreshold + 8)) return 'bg-[var(--status-error)]';
  if (percent >= warningThreshold) return 'bg-[var(--status-warning)]';
  return 'bg-[var(--accent)]';
}

export function SystemModule() {
  const {
    isElectron,
    identity,
    settings,
    hardwareProfile,
    hardwareLoading,
    hardwareError,
    refreshHardwareProfile,
    telemetryWindow,
    setTelemetryWindow,
    telemetryState,
    telemetryHistory,
    telemetryLoading,
    telemetryError,
    alertsState,
    alertsLoading,
    alertsError,
    acknowledgeSystemAlert,
    dismissSystemAlert,
    updateSystemAlertThresholds,
    openProcessesWithContext,
    openStorageWithContext,
    openBlackBoxWithContext,
    setAssistantOpen,
    showToast,
  } = useOracle();

  const [activeTab, setActiveTab] = useState<'overview' | 'controls'>('overview');
  const [pendingAlertId, setPendingAlertId] = useState<string | null>(null);
  const [savingThresholds, setSavingThresholds] = useState<boolean>(false);

  const handleWindowChange = useCallback(
    async (nextWindow: TelemetryWindow) => {
      await setTelemetryWindow(nextWindow);
    },
    [setTelemetryWindow]
  );

  const handleAcknowledgeAlert = useCallback(
    async (alertId: string) => {
      setPendingAlertId(alertId);
      try {
        const result = await acknowledgeSystemAlert(alertId);
        showToast(result.message, result.ok ? 'success' : 'warning');
      } finally {
        setPendingAlertId(null);
      }
    },
    [acknowledgeSystemAlert, showToast]
  );

  const handleDismissAlert = useCallback(
    async (alertId: string) => {
      setPendingAlertId(alertId);
      try {
        const result = await dismissSystemAlert(alertId);
        showToast(result.message, result.ok ? 'info' : 'warning');
      } finally {
        setPendingAlertId(null);
      }
    },
    [dismissSystemAlert, showToast]
  );

  const handleSaveThresholds = useCallback(
    async (patch: Partial<SystemAlertThresholds>) => {
      setSavingThresholds(true);
      try {
        await updateSystemAlertThresholds(patch);
        showToast('System alert thresholds updated.', 'success');
      } catch (error) {
        showToast(
          error instanceof Error ? error.message : 'Failed to update alert thresholds.',
          'error'
        );
      } finally {
        setSavingThresholds(false);
      }
    },
    [showToast, updateSystemAlertThresholds]
  );

  const handleInspectAlertProcesses = useCallback(
    (alert: SystemAlert) => {
      const target = extractProcessTargetFromAlert(alert);
      openProcessesWithContext({
        source: 'system-alert',
        alertId: alert.id,
        alertTitle: alert.title,
        condition: alert.condition,
        viewMode: 'processes',
        sortField: alert.condition === 'memory-high' ? 'memory' : 'cpu',
        targetPid: target?.pid ?? null,
        expectedStartTime: target?.expectedStartTime ?? null,
        expectedName: target?.expectedName ?? null,
      });
    },
    [openProcessesWithContext]
  );

  const handleInspectAlertStorage = useCallback(
    (alert: SystemAlert) => {
      openStorageWithContext({
        source: 'system-alert',
        alertId: alert.id,
        alertTitle: alert.title,
        condition: alert.condition,
        targetMount: alert.volume ?? null,
      });
    },
    [openStorageWithContext]
  );

  const handleInspectAlertBlackBox = useCallback(
    (alert: SystemAlert) => {
      const triggeredMs = new Date(alert.triggeredAt).getTime();
      const halfWindowMs = 30 * 60_000;
      openBlackBoxWithContext({
        startAt: Number.isFinite(triggeredMs)
          ? new Date(triggeredMs - halfWindowMs).toISOString()
          : undefined,
        endAt: Number.isFinite(triggeredMs)
          ? new Date(triggeredMs + halfWindowMs).toISOString()
          : undefined,
        categories: ['alert'],
        search: alert.title,
        sourceRoute: 'system',
      });
    },
    [openBlackBoxWithContext]
  );

  const densityPadding = settings.appearance.density === 'compact' ? 'p-4 lg:p-5' : 'p-6 lg:p-8';
  const latest = telemetryState?.latest ?? null;
  const thresholds = alertsState?.thresholds;
  const storageWarningThreshold =
    thresholds?.storageWarningThreshold ?? settings.notifications.storageWarningThreshold;

  const cpuPct = latest?.cpuUsagePercent ?? null;
  const memPct = latest?.memoryUsagePercent ?? null;
  const diskPct = latest?.storageUsagePercent ?? null;

  const primaryGpu = hardwareProfile?.gpus[0] ?? null;
  const gpuCount = hardwareProfile?.gpus.length ?? 0;

  const memTotal = latest?.memoryTotalBytes ?? hardwareProfile?.memory.totalBytes ?? null;
  const memUsed = latest?.memoryUsedBytes ?? null;

  const osLabel = hardwareProfile?.os.caption
    ? `${hardwareProfile.os.caption}${hardwareProfile.os.displayVersion ? ` (${hardwareProfile.os.displayVersion})` : ''}`
    : identity.osVersion;

  const uptimeSeconds = latest?.uptimeSeconds ?? hardwareProfile?.os.uptimeSeconds ?? null;

  const summaryTiles: Array<{
    id: string;
    label: string;
    value: string;
    unit: string;
    percent: number | null;
    barColorClass: string;
    secondary: string;
    onInspect?: () => void;
    inspectLabel?: string;
    inspectText?: string;
  }> = [
    {
      id: 'cpu',
      label: 'CPU utilisation',
      value: cpuPct !== null ? cpuPct.toFixed(1) : '—',
      unit: cpuPct !== null ? '%' : isElectron ? 'Sampling' : 'Unavailable',
      percent: cpuPct,
      barColorClass: usageBarColorClass(cpuPct, thresholds?.cpuWarningThreshold ?? 85),
      secondary: hardwareProfile?.cpu.model
        ? `${hardwareProfile.cpu.model}${
            hardwareProfile.cpu.logicalCores ? ` · ${hardwareProfile.cpu.logicalCores} threads` : ''
          }`
        : isElectron
        ? 'Collecting processor metadata...'
        : 'Requires Windows desktop runtime',
    },
    {
      id: 'memory',
      label: 'Memory utilisation',
      value: memPct !== null ? memPct.toFixed(1) : '—',
      unit: memPct !== null ? '%' : 'Unavailable',
      percent: memPct,
      barColorClass: usageBarColorClass(memPct, thresholds?.memoryWarningThreshold ?? 85),
      secondary:
        memUsed !== null && memTotal !== null
          ? `${formatBytes(memUsed)} of ${formatBytes(memTotal)}`
          : memTotal !== null
          ? `${formatBytes(memTotal)} installed`
          : 'Requires Windows desktop runtime',
    },
    {
      id: 'storage',
      label: 'Primary volume',
      value: diskPct !== null ? diskPct.toFixed(1) : '—',
      unit: diskPct !== null ? '%' : 'Unavailable',
      percent: diskPct,
      barColorClass: getStorageStatusBarClass(
        getStorageUsageStatus(diskPct, storageWarningThreshold)
      ),
      secondary:
        latest?.storageUsedBytes !== null &&
        latest?.storageUsedBytes !== undefined &&
        latest?.storageTotalBytes !== null &&
        latest?.storageTotalBytes !== undefined
          ? `${latest.storageVolume ?? 'Volume'} · ${formatBytes(latest.storageUsedBytes)} of ${formatBytes(latest.storageTotalBytes)}`
          : 'Volume metrics unavailable',
      onInspect: () =>
        openStorageWithContext({
          source: 'system-summary',
          condition: 'storage-summary',
          alertTitle: 'System Primary volume summary',
          targetMount: latest?.storageVolume ?? null,
        }),
      inspectLabel: 'Inspect storage volumes',
      inspectText: 'Storage',
    },
    {
      id: 'gpu',
      label: gpuCount > 1 ? `Graphics (${gpuCount} GPUs)` : 'Graphics (GPU)',
      value: primaryGpu ? primaryGpu.name : '—',
      unit: primaryGpu ? '' : 'Unavailable',
      percent: null,
      barColorClass: 'bg-[var(--accent)]',
      secondary: primaryGpu
        ? `${primaryGpu.driverVersion ? `Driver ${primaryGpu.driverVersion}` : 'Driver unknown'}${
            primaryGpu.vramBytes !== null ? ` · ${formatBytes(primaryGpu.vramBytes)}` : ''
          }`
        : isElectron
        ? 'No GPU adapter reported'
        : 'Adapter inspection requires Windows',
    },
  ];

  return (
    <div className={`mx-auto w-full max-w-[1360px] space-y-6 ${densityPadding}`}>
      {/* Header */}
      <div className="flex flex-col gap-4 border-b border-[var(--border-subtle)] pb-5 md:flex-row md:items-end md:justify-between">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
            System
          </h1>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--text-secondary)]">
            <span className="truncate">{osLabel}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono-tabular">{hardwareProfile?.os.hostname ?? identity.hostname}</span>
            {uptimeSeconds !== null && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono-tabular">Uptime {formatUptime(uptimeSeconds)}</span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span className={isElectron ? 'text-[var(--status-success)]' : 'text-[var(--status-warning)]'}>
              {isElectron ? 'Live main-process telemetry' : 'Browser preview mode'}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <div className="inline-flex rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setActiveTab('overview')}
              className={`rounded px-3 py-1.5 font-medium transition-colors ${
                activeTab === 'overview'
                  ? 'bg-[var(--bg-card)] text-[var(--accent)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              Hardware & Telemetry
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('controls')}
              className={`rounded px-3 py-1.5 font-medium transition-colors ${
                activeTab === 'controls'
                  ? 'bg-[var(--bg-card)] text-[var(--accent)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              System Controls
            </button>
          </div>
          {activeTab === 'overview' && (
            <button
              type="button"
              disabled={hardwareLoading}
              onClick={() => void refreshHardwareProfile()}
              className="inline-flex whitespace-nowrap shrink-0 items-center gap-2 rounded border border-[var(--border-default)] bg-[var(--bg-card)] px-3.5 py-2 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] disabled:opacity-60"
            >
              <RefreshCw className={`h-3.5 w-3.5 text-[var(--accent)] ${hardwareLoading ? 'animate-spin' : ''}`} />
              <span>{hardwareLoading ? 'Profiling...' : 'Refresh hardware'}</span>
            </button>
          )}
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

      {activeTab === 'controls' ? (
        <SystemControlsPanel />
      ) : (
        <>
      {/* Browser preview or hardware warning notices */}
      {!isElectron && (
        <div className="rounded-md border border-[var(--status-warning)]/40 bg-[var(--status-warning)]/10 px-4 py-3 text-xs text-[var(--text-primary)]">
          Running in browser preview. Live CPU, memory, storage telemetry, WMI/PowerShell hardware
          profiling, and active system alerts operate inside the Windows Electron desktop build.
        </div>
      )}

      {isElectron && hardwareProfile && hardwareProfile.warnings.length > 0 && (
        <div className="rounded-md border border-[var(--border-default)] bg-[var(--bg-elevated)] px-4 py-3 text-xs text-[var(--text-secondary)]">
          <p className="font-medium text-[var(--status-warning)]">Hardware profiling notes</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[11px]">
            {hardwareProfile.warnings.map((warning, idx) => (
              <li key={idx}>{warning}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Live summary strip */}
      <section
        aria-label="Live hardware summary"
        className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4"
      >
        {summaryTiles.map((tile) => (
          <div
            key={tile.id}
            className="flex flex-col justify-between rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] p-5"
          >
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-medium text-[var(--text-secondary)]">{tile.label}</p>
              {tile.onInspect && (
                <button
                  type="button"
                  onClick={tile.onInspect}
                  aria-label={tile.inspectLabel ?? `Inspect ${tile.label}`}
                  className="inline-flex shrink-0 items-center gap-0.5 rounded px-1.5 py-0.5 text-[11px] font-medium text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--accent)]"
                >
                  <span>{tile.inspectText ?? 'Inspect'}</span>
                  <ArrowUpRight className="h-3 w-3" />
                </button>
              )}
            </div>

            <div className="mt-3 flex items-baseline gap-2">
              <span
                className="truncate font-mono-tabular text-2xl font-semibold text-[var(--text-primary)]"
                title={tile.value}
              >
                {tile.value}
              </span>
              {tile.unit && (
                <span className="shrink-0 text-xs text-[var(--text-muted)]">{tile.unit}</span>
              )}
            </div>

            <div className="mt-4">
              <div className="h-1 w-full overflow-hidden rounded-full bg-[var(--bg-secondary)]">
                {tile.percent !== null ? (
                  <div
                    className={`h-full rounded-full ${tile.barColorClass}`}
                    style={{
                      width: `${Math.max(2, Math.min(100, tile.percent))}%`,
                    }}
                  />
                ) : (
                  <div className="h-full w-0" />
                )}
              </div>
              <p className="mt-2 truncate text-[11px] text-[var(--text-muted)]" title={tile.secondary}>
                {tile.secondary}
              </p>
            </div>
          </div>
        ))}
      </section>

      {/* Live Telemetry Charts */}
      <SystemTelemetryChart
        isElectron={isElectron}
        loading={telemetryLoading}
        error={telemetryError}
        telemetryState={telemetryState}
        history={telemetryHistory}
        selectedWindow={telemetryWindow}
        onWindowChange={(win) => void handleWindowChange(win)}
      />

      {/* Alerts & Thresholds */}
      <SystemAlertsPanel
        isElectron={isElectron}
        loading={alertsLoading}
        error={alertsError}
        alertsState={alertsState}
        pendingAlertId={pendingAlertId}
        savingThresholds={savingThresholds}
        onAcknowledge={handleAcknowledgeAlert}
        onDismiss={handleDismissAlert}
        onSaveThresholds={handleSaveThresholds}
        onInspectProcesses={handleInspectAlertProcesses}
        onInspectStorage={handleInspectAlertStorage}
        onInspectBlackBox={handleInspectAlertBlackBox}
      />

      {/* Detailed Hardware Inventory */}
      <SystemHardwareDetails
        isElectron={isElectron}
        loading={hardwareLoading}
        error={hardwareError}
        profile={hardwareProfile}
        uptimeSeconds={uptimeSeconds}
        storageWarningThreshold={storageWarningThreshold}
      />
        </>
      )}
    </div>
  );
}
