import type { SystemMetricSnapshot } from '../../types/oracle';
import { formatBytes } from '../../utils/format';

interface SummaryTile {
  id: string;
  label: string;
  value: string;
  unit: string;
  secondary: string;
  percent: number | null;
}

export function SystemSummaryGrid({ snapshot }: { snapshot: SystemMetricSnapshot }) {
  const tiles: SummaryTile[] = [
    {
      id: 'cpu',
      label: 'CPU utilisation',
      value: snapshot.cpu.usagePercent !== null ? snapshot.cpu.usagePercent.toFixed(1) : '—',
      unit: snapshot.cpu.usagePercent !== null ? '%' : 'Unavailable',
      secondary: snapshot.cpu.model
        ? `${snapshot.cpu.model}${snapshot.cpu.cores ? ` · ${snapshot.cpu.cores} cores` : ''}`
        : 'Desktop monitoring service not connected',
      percent: snapshot.cpu.usagePercent,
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
    },
    {
      id: 'storage',
      label: 'Storage utilisation',
      value: snapshot.storage.usagePercent !== null ? snapshot.storage.usagePercent.toFixed(1) : '—',
      unit: snapshot.storage.usagePercent !== null ? '%' : 'Unavailable',
      secondary:
        snapshot.storage.usedBytes !== null && snapshot.storage.totalBytes !== null
          ? `${formatBytes(snapshot.storage.usedBytes)} of ${formatBytes(snapshot.storage.totalBytes)}`
          : 'Volume scanning scheduled for Phase 2',
      percent: snapshot.storage.usagePercent,
    },
    {
      id: 'gpu',
      label: 'Graphics (GPU)',
      value: snapshot.gpu.available && snapshot.gpu.name ? snapshot.gpu.name : '—',
      unit: snapshot.gpu.available ? '' : 'Unavailable',
      secondary: snapshot.gpu.driverVersion
        ? `Driver ${snapshot.gpu.driverVersion}`
        : 'Adapter telemetry scheduled for Phase 2',
      percent: null,
    },
  ];

  return (
    <section
      aria-label="System summary"
      className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4"
    >
      {tiles.map((tile) => (
        <div
          key={tile.id}
          className="flex flex-col justify-between rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] p-5"
        >
          <p className="text-xs font-medium text-[var(--text-secondary)]">{tile.label}</p>

          <div className="mt-3 flex items-baseline gap-2">
            <span className="truncate font-mono-tabular text-2xl font-semibold text-[var(--text-primary)]">
              {tile.value}
            </span>
            {tile.unit && (
              <span className="text-xs text-[var(--text-muted)]">{tile.unit}</span>
            )}
          </div>

          <div className="mt-4">
            <div className="h-1 w-full overflow-hidden rounded-full bg-[var(--bg-secondary)]">
              {tile.percent !== null ? (
                <div
                  className="h-full rounded-full bg-[var(--accent)] transition-transform duration-200"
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
      ))}
    </section>
  );
}
