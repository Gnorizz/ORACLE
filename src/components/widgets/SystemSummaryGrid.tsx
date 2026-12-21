import { ArrowUpRight } from 'lucide-react';
import type { SystemMetricSnapshot } from '../../types/oracle';
import { formatBytes } from '../../utils/format';

interface SummaryTile {
  id: string;
  label: string;
  value: string;
  unit: string;
  secondary: string;
  percent: number | null;
  elevated: boolean;
  critical: boolean;
  onInspect?: () => void;
  inspectLabel?: string;
  inspectText?: string;
}

interface SystemSummaryGridProps {
  snapshot: SystemMetricSnapshot;
  cpuThreshold?: number;
  memoryThreshold?: number;
  storageThreshold?: number;
  onInspectCpu?: () => void;
  onInspectMemory?: () => void;
  onInspectStorage?: () => void;
}

function isUsageElevated(percent: number | null, threshold: number | undefined): boolean {
  return percent !== null && threshold !== undefined && percent >= threshold;
}

function isUsageCritical(percent: number | null, threshold: number | undefined): boolean {
  return (
    percent !== null &&
    threshold !== undefined &&
    percent >= Math.max(95, threshold + 8)
  );
}

function isStorageCritical(percent: number | null, threshold: number | undefined): boolean {
  return (
    percent !== null &&
    threshold !== undefined &&
    percent >= Math.max(97, Math.min(99, threshold + 5))
  );
}

export function SystemSummaryGrid({
  snapshot,
  cpuThreshold,
  memoryThreshold,
  storageThreshold,
  onInspectCpu,
  onInspectMemory,
  onInspectStorage,
}: SystemSummaryGridProps) {
  const tiles: SummaryTile[] = [
    {
      id: 'cpu',
      label: 'CPU utilisation',
      value: snapshot.cpu.usagePercent !== null ? snapshot.cpu.usagePercent.toFixed(1) : '—',
      unit: snapshot.cpu.usagePercent !== null ? '%' : snapshot.available ? 'Sampling' : 'Unavailable',
      secondary: snapshot.cpu.model
        ? `${snapshot.cpu.model}${snapshot.cpu.cores ? ` · ${snapshot.cpu.cores} cores` : ''}`
        : snapshot.available
        ? 'Processor metadata loading'
        : 'Desktop monitoring service not connected',
      percent: snapshot.cpu.usagePercent,
      elevated: isUsageElevated(snapshot.cpu.usagePercent, cpuThreshold),
      critical: isUsageCritical(snapshot.cpu.usagePercent, cpuThreshold),
      onInspect: onInspectCpu,
      inspectLabel: 'Inspect CPU processes',
    },
    {
      id: 'memory',
      label: 'Memory utilisation',
      value: snapshot.memory.usagePercent !== null ? snapshot.memory.usagePercent.toFixed(1) : '—',
      unit: snapshot.memory.usagePercent !== null ? '%' : 'Unavailable',
      secondary:
        snapshot.memory.usedBytes !== null && snapshot.memory.totalBytes !== null
          ? `${formatBytes(snapshot.memory.usedBytes)} of ${formatBytes(snapshot.memory.totalBytes)}`
          : 'RAM telemetry requires Electron desktop runtime',
      percent: snapshot.memory.usagePercent,
      elevated: isUsageElevated(snapshot.memory.usagePercent, memoryThreshold),
      critical: isUsageCritical(snapshot.memory.usagePercent, memoryThreshold),
      onInspect: onInspectMemory,
      inspectLabel: 'Inspect memory processes',
    },
    {
      id: 'storage',
      label: 'Primary volume',
      value: snapshot.storage.usagePercent !== null ? snapshot.storage.usagePercent.toFixed(1) : '—',
      unit: snapshot.storage.usagePercent !== null ? '%' : 'Unavailable',
      secondary:
        snapshot.storage.usedBytes !== null && snapshot.storage.totalBytes !== null
          ? `${snapshot.storage.volume ? `${snapshot.storage.volume} · ` : ''}${formatBytes(snapshot.storage.usedBytes)} of ${formatBytes(snapshot.storage.totalBytes)}`
          : snapshot.available
          ? 'Waiting for primary volume sample'
          : 'Volume telemetry requires Electron desktop runtime',
      percent: snapshot.storage.usagePercent,
      elevated: isUsageElevated(snapshot.storage.usagePercent, storageThreshold),
      critical: isStorageCritical(snapshot.storage.usagePercent, storageThreshold),
      onInspect: onInspectStorage,
      inspectLabel: 'Inspect storage volumes',
      inspectText: 'Storage',
    },
    {
      id: 'gpu',
      label: gpuCountLabel(snapshot),
      value: snapshot.gpu.available && snapshot.gpu.name ? snapshot.gpu.name : '—',
      unit: snapshot.gpu.available ? '' : 'Unavailable',
      secondary: snapshot.gpu.driverVersion
        ? `Driver ${snapshot.gpu.driverVersion}`
        : snapshot.available
        ? 'No GPU adapter details reported'
        : 'Adapter inspection requires Electron desktop runtime',
      percent: null,
      elevated: false,
      critical: false,
    },
  ];

  return (
    <section
      aria-label="System summary"
      className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4"
    >
      {tiles.map((tile) => {
        const barColorClass = tile.critical
          ? 'bg-[var(--status-error)]'
          : tile.elevated
          ? 'bg-[var(--status-warning)]'
          : 'bg-[var(--accent)]';

        const cardBorderClass = tile.critical
          ? 'border-[var(--status-error)]/45'
          : tile.elevated
          ? 'border-[var(--status-warning)]/45'
          : 'border-[var(--border-subtle)]';

        return (
          <div
            key={tile.id}
            className={`flex flex-col justify-between rounded-md border bg-[var(--bg-card)] p-5 ${cardBorderClass}`}
          >
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-medium text-[var(--text-secondary)]">{tile.label}</p>
              {tile.onInspect && (
                <button
                  type="button"
                  onClick={tile.onInspect}
                  aria-label={tile.inspectLabel ?? `Inspect ${tile.label}`}
                  className={`inline-flex shrink-0 items-center gap-0.5 rounded px-1.5 py-0.5 text-[11px] font-medium transition-colors ${
                    tile.critical
                      ? 'bg-[var(--status-error)]/15 text-[var(--status-error)] hover:bg-[var(--status-error)]/25'
                      : tile.elevated
                      ? 'bg-[var(--status-warning)]/15 text-[var(--status-warning)] hover:bg-[var(--status-warning)]/25'
                      : 'text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--accent)]'
                  }`}
                >
                  <span>{tile.inspectText ?? 'Processes'}</span>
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
                    className={`h-full rounded-full transition-transform duration-200 ${barColorClass}`}
                    style={{ width: `${Math.max(2, Math.min(100, tile.percent))}%` }}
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
        );
      })}
    </section>
  );
}

function gpuCountLabel(_snapshot: SystemMetricSnapshot): string {
  return 'Graphics (GPU)';
}
