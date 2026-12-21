import { useCallback } from 'react';
import { RefreshCw, ShieldCheck, Sparkles } from 'lucide-react';
import { useOracle } from '../../app/providers/OracleProvider';
import { formatBytesPerSecond } from '../../utils/format';
import { NetworkAdaptersPanel } from './NetworkAdaptersPanel';
import { NetworkDiagnosticsPanel } from './NetworkDiagnosticsPanel';
import { NetworkThroughputChart } from './NetworkThroughputChart';

export function NetworkModule() {
  const {
    isElectron,
    settings,
    networkSnapshot,
    networkHistory,
    networkWindow,
    networkAdapterId,
    networkLoading,
    networkError,
    setNetworkWindow,
    setNetworkAdapterId,
    refreshNetworkLive,
    navigate,
    setAssistantOpen,
    showToast,
  } = useOracle();

  const handleRefresh = useCallback(() => {
    void refreshNetworkLive({ includeHistory: true, force: true });
  }, [refreshNetworkLive]);

  const densityPadding = settings.appearance.density === 'compact' ? 'p-4 lg:p-5' : 'p-6 lg:p-8';

  const summaryTiles = [
    {
      id: 'active',
      label: 'Active physical adapters',
      value:
        isElectron && networkSnapshot?.source === 'powershell'
          ? String(networkSnapshot.activePhysicalCount)
          : '—',
      unit:
        networkSnapshot && networkSnapshot.adapterCount > 0
          ? `of ${networkSnapshot.adapterCount} total`
          : isElectron
          ? 'Pending'
          : 'Unavailable',
      secondary:
        networkSnapshot?.source === 'os-fallback'
          ? 'OS fallback cannot verify operational status or hardware type'
          : 'Non-virtual, non-loopback interfaces currently up',
      toneClass: 'text-[var(--text-primary)]',
    },
    {
      id: 'rx',
      label: 'Receive rate (RX)',
      value: formatBytesPerSecond(networkSnapshot?.totalRxBytesPerSec ?? null),
      unit: networkSnapshot?.baselineEstablished ? 'aggregate' : isElectron ? 'baseline' : 'Unavailable',
      secondary: 'Combined receive throughput across active physical adapters',
      toneClass: 'text-[var(--text-primary)]',
    },
    {
      id: 'tx',
      label: 'Send rate (TX)',
      value: formatBytesPerSecond(networkSnapshot?.totalTxBytesPerSec ?? null),
      unit: networkSnapshot?.baselineEstablished ? 'aggregate' : isElectron ? 'baseline' : 'Unavailable',
      secondary: 'Combined send throughput across active physical adapters',
      toneClass: 'text-[var(--text-primary)]',
    },
    {
      id: 'posture',
      label: 'Security posture',
      value: 'Read-only',
      unit: settings.privacy.localOnlyMode ? 'local-only' : 'on-demand',
      secondary: 'No packet capture, payload inspection, or firewall changes',
      toneClass: 'text-[var(--accent)]',
    },
  ];

  return (
    <div className={`mx-auto w-full max-w-[1360px] space-y-6 ${densityPadding}`}>
      {/* Header */}
      <div className="flex flex-col gap-4 border-b border-[var(--border-subtle)] pb-5 md:flex-row md:items-end md:justify-between">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
            Network
          </h1>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--text-secondary)]">
            <span>Active adapters, throughput history, and read-only connectivity checks</span>
            <span aria-hidden="true">·</span>
            <span className={isElectron ? 'text-[var(--status-success)]' : 'text-[var(--status-warning)]'}>
              {isElectron
                ? networkSnapshot?.source === 'powershell'
                  ? 'Windows adapter polling (5s)'
                  : 'Limited OS interface fallback'
                : 'Browser preview mode'}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={handleRefresh}
            disabled={networkLoading}
            className="inline-flex shrink-0 items-center gap-2 rounded border border-[var(--border-default)] bg-[var(--bg-card)] px-3.5 py-2 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 text-[var(--accent)] ${networkLoading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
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

      {/* Security boundary notice */}
      <div className="flex items-start gap-2.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-secondary)]/50 px-4 py-3 text-xs text-[var(--text-secondary)]">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent)]" />
        <p className="leading-relaxed">
          Network diagnostics are strictly read-only and on-demand. ORACLE never captures packet payloads, alters firewall rules, enables or disables adapters, or runs unsolicited external lookups.
        </p>
      </div>

      {/* Warnings */}
      {networkSnapshot && networkSnapshot.warnings.length > 0 && (
        <div
          role="status"
          className="space-y-1 rounded border border-[var(--status-warning)]/40 bg-[var(--status-warning)]/10 px-4 py-2.5 text-xs text-[var(--status-warning)]"
        >
          {Array.from(new Set(networkSnapshot.warnings)).map((warning) => (
            <p key={warning} className="leading-snug">
              {warning}
            </p>
          ))}
        </div>
      )}

      {/* Summary Tiles */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {summaryTiles.map((tile) => (
          <div
            key={tile.id}
            className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4"
          >
            <p className="text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
              {tile.label}
            </p>
            <div className="mt-2 flex flex-wrap items-baseline gap-2">
              <span className={`font-mono-tabular text-2xl font-semibold ${tile.toneClass}`}>
                {tile.value}
              </span>
              <span className="text-[11px] text-[var(--text-secondary)]">{tile.unit}</span>
            </div>
            <p className="mt-1.5 text-[11px] leading-snug text-[var(--text-muted)]">
              {tile.secondary}
            </p>
          </div>
        ))}
      </div>

      {/* Throughput History */}
      <NetworkThroughputChart
        isElectron={isElectron}
        history={networkHistory}
        loading={networkLoading}
        error={networkError}
        windowKey={networkWindow}
        onChangeWindow={(next) => void setNetworkWindow(next)}
        adapterId={networkAdapterId}
        onChangeAdapterId={(next) => void setNetworkAdapterId(next)}
        availableAdapters={networkHistory?.availableAdapters ?? []}
      />

      {/* Adapters Inventory */}
      <NetworkAdaptersPanel
        adapters={networkSnapshot?.adapters ?? []}
        selectedAdapterId={networkAdapterId}
        onSelectAdapter={(id) => void setNetworkAdapterId(id)}
        available={Boolean(isElectron && networkSnapshot?.available)}
        source={networkSnapshot?.source ?? 'none'}
        reason={networkSnapshot?.reason}
      />

      {/* Diagnostics & Export */}
      <NetworkDiagnosticsPanel
        isElectron={isElectron}
        localOnlyMode={settings.privacy.localOnlyMode}
        windowKey={networkWindow}
        adapterId={networkAdapterId}
        onShowToast={showToast}
        onOpenPrivacySettings={() => navigate('settings')}
      />
    </div>
  );
}
