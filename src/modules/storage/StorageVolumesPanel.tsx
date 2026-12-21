import { HardDrive, Usb } from 'lucide-react';
import type { StorageVolumesSnapshot } from '../../types/oracle';
import { formatBytes, formatTimestamp } from '../../utils/format';
import {
  getStorageStatusBarClass,
  getStorageStatusLabel,
  getStorageStatusTextClass,
  getStorageUsageStatus,
  matchesVolumeMount,
} from './storageUtils';

interface StorageVolumesPanelProps {
  isElectron: boolean;
  loading: boolean;
  error: string | null;
  snapshot: StorageVolumesSnapshot | null;
  warningThreshold: number;
  highlightedMount?: string | null;
  onSelectVolume?: (mount: string) => void;
}

function joinParts(parts: Array<string | null | undefined>): string {
  const clean = parts
    .map((p) => (typeof p === 'string' ? p.trim() : ''))
    .filter((p) => p.length > 0);
  return clean.length > 0 ? clean.join(' · ') : 'Unavailable';
}

export function StorageVolumesPanel({
  isElectron,
  loading,
  error,
  snapshot,
  warningThreshold,
  highlightedMount,
  onSelectVolume,
}: StorageVolumesPanelProps) {
  const volumes = snapshot?.volumes ?? [];
  const devices = snapshot?.devices ?? [];
  const isUnavailable = !isElectron || (snapshot !== null && !snapshot.available);

  return (
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
      {/* Mounted Local Volumes */}
      <section
        aria-label="Mounted local volumes"
        className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] p-5 xl:col-span-7"
      >
        <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[var(--border-subtle)] pb-3.5">
          <div>
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              Mounted local volumes
            </h2>
            <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
              Fixed and removable local drives (network shares excluded). Warning limit:{' '}
              <span className="font-mono-tabular text-[var(--text-primary)]">
                {warningThreshold}%
              </span>
            </p>
          </div>
          {snapshot?.collectedAt && (
            <span className="font-mono-tabular text-[11px] text-[var(--text-muted)]">
              Updated {formatTimestamp(snapshot.collectedAt)}
            </span>
          )}
        </div>

        {loading && !snapshot ? (
          <div className="mt-4 space-y-3" aria-busy="true">
            <div className="h-20 rounded bg-[var(--bg-secondary)]" />
            <div className="h-20 rounded bg-[var(--bg-secondary)]" />
          </div>
        ) : error ? (
          <div
            role="alert"
            className="mt-4 rounded border border-[var(--status-error)]/40 bg-[var(--status-error)]/10 p-4 text-xs text-[var(--status-error)]"
          >
            Unable to inspect mounted volumes: {error}
          </div>
        ) : isUnavailable ? (
          <div className="mt-4 py-10 text-center">
            <p className="text-xs font-medium text-[var(--text-primary)]">
              Volume inspection unavailable in browser preview
            </p>
            <p className="mx-auto mt-1 max-w-md text-[11px] text-[var(--text-secondary)]">
              {snapshot?.reason ??
                'Launch the Windows Electron desktop build to inspect NTFS/exFAT fixed and removable drives.'}
            </p>
          </div>
        ) : volumes.length === 0 ? (
          <div className="mt-4 py-10 text-center text-xs text-[var(--text-secondary)]">
            No mounted fixed or removable local volumes were reported.
          </div>
        ) : (
          <ul className="mt-4 space-y-3">
            {volumes.map((vol) => {
              const status = getStorageUsageStatus(vol.usagePercent, warningThreshold);
              const isHighlighted = matchesVolumeMount(vol, highlightedMount);
              const DriveIcon = vol.driveType === 'removable' ? Usb : HardDrive;

              return (
                <li
                  key={vol.mount}
                  role={onSelectVolume ? 'button' : undefined}
                  tabIndex={onSelectVolume ? 0 : undefined}
                  aria-pressed={onSelectVolume ? isHighlighted : undefined}
                  onClick={onSelectVolume ? () => onSelectVolume(vol.mount) : undefined}
                  onKeyDown={
                    onSelectVolume
                      ? (event) => {
                          if (event.key === 'Enter' || event.key === ' ') {
                            event.preventDefault();
                            onSelectVolume(vol.mount);
                          }
                        }
                      : undefined
                  }
                  className={`rounded-md border p-4 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                    isHighlighted
                      ? 'border-[var(--accent)]/60 bg-[var(--accent-soft)]'
                      : status === 'critical'
                      ? 'border-[var(--status-error)]/45 bg-[var(--bg-secondary)]/50'
                      : status === 'warning'
                      ? 'border-[var(--status-warning)]/45 bg-[var(--bg-secondary)]/50'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-secondary)]/40'
                  } ${onSelectVolume ? 'cursor-pointer hover:border-[var(--border-strong)]' : ''}`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex min-w-0 items-start gap-2.5">
                      <DriveIcon className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent)]" />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span className="font-mono-tabular text-xs font-semibold text-[var(--text-primary)]">
                            {vol.mount}
                          </span>
                          {vol.label && (
                            <span className="truncate text-xs font-medium text-[var(--text-primary)]">
                              {vol.label}
                            </span>
                          )}
                          {vol.isPrimary && (
                            <span className="text-[10px] uppercase tracking-wider text-[var(--accent)]">
                              Primary
                            </span>
                          )}
                          {isHighlighted && (
                            <span className="text-[10px] uppercase tracking-wider text-[var(--accent)]">
                              · Selected
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                          {joinParts([
                            vol.driveType === 'removable'
                              ? 'Removable drive'
                              : vol.driveType === 'fixed'
                              ? 'Fixed local disk'
                              : 'Local drive',
                            vol.fileSystem ?? 'Filesystem unknown',
                          ])}
                        </p>
                      </div>
                    </div>

                    <div className="shrink-0 text-right">
                      <p className="font-mono-tabular text-sm font-semibold text-[var(--text-primary)]">
                        {vol.usagePercent !== null ? `${vol.usagePercent.toFixed(1)}%` : '—'}
                      </p>
                      <p className={`text-[11px] font-medium ${getStorageStatusTextClass(status)}`}>
                        {getStorageStatusLabel(status)}
                      </p>
                    </div>
                  </div>

                  <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-primary)]">
                    {vol.usagePercent !== null && (
                      <div
                        className={`h-full rounded-full transition-all duration-200 ${getStorageStatusBarClass(
                          status
                        )}`}
                        style={{ width: `${Math.max(2, Math.min(100, vol.usagePercent))}%` }}
                      />
                    )}
                  </div>

                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2 font-mono-tabular text-[11px] text-[var(--text-secondary)]">
                    <span>
                      {vol.usedBytes !== null && vol.totalBytes !== null
                        ? `${formatBytes(vol.usedBytes)} used of ${formatBytes(vol.totalBytes)}`
                        : 'Capacity unavailable'}
                    </span>
                    <span className="text-[var(--text-muted)]">
                      {vol.freeBytes !== null ? `${formatBytes(vol.freeBytes)} free` : '— free'}
                    </span>
                  </div>

                  {vol.error && (
                    <p className="mt-2 text-[11px] text-[var(--status-warning)]">{vol.error}</p>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* Physical Disks */}
      <section
        aria-label="Physical drives"
        className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] p-5 xl:col-span-5"
      >
        <div className="border-b border-[var(--border-subtle)] pb-3.5">
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">Physical drives</h2>
          <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
            Read-only Win32_DiskDrive inventory (model, interface, media type, and capacity)
          </p>
        </div>

        {loading && !snapshot ? (
          <div className="mt-4 space-y-2.5" aria-busy="true">
            <div className="h-14 rounded bg-[var(--bg-secondary)]" />
            <div className="h-14 rounded bg-[var(--bg-secondary)]" />
          </div>
        ) : isUnavailable ? (
          <div className="mt-4 py-10 text-center">
            <p className="text-xs font-medium text-[var(--text-primary)]">
              Physical drive metadata unavailable
            </p>
            <p className="mt-1 text-[11px] text-[var(--text-secondary)]">
              Disk model and bus interface discovery require the Windows Electron desktop build.
            </p>
          </div>
        ) : devices.length === 0 ? (
          <div className="mt-4 py-10 text-center">
            <p className="text-xs font-medium text-[var(--text-primary)]">
              No physical disk metadata reported
            </p>
            <p className="mx-auto mt-1 max-w-xs text-[11px] text-[var(--text-secondary)]">
              {snapshot?.powershellAvailable
                ? 'Windows WMI did not return disk device entries.'
                : 'Physical drive enumeration is available on Windows via allowlisted PowerShell CIM queries.'}
            </p>
          </div>
        ) : (
          <ul className="mt-3 divide-y divide-[var(--border-subtle)]">
            {devices.map((disk, idx) => (
              <li
                key={`${disk.name}-${idx}`}
                className="flex items-start justify-between gap-3 py-3 text-xs"
              >
                <div className="min-w-0">
                  <p className="truncate font-medium text-[var(--text-primary)]" title={disk.name}>
                    {disk.name}
                  </p>
                  {disk.model && disk.model !== disk.name && (
                    <p className="mt-0.5 truncate text-[11px] text-[var(--text-secondary)]">
                      {disk.model}
                    </p>
                  )}
                  <p className="mt-0.5 truncate text-[11px] text-[var(--text-muted)]">
                    {joinParts([disk.interfaceType, disk.mediaType])}
                  </p>
                </div>
                <span className="shrink-0 font-mono-tabular text-[11px] font-medium text-[var(--text-secondary)]">
                  {disk.sizeBytes !== null ? formatBytes(disk.sizeBytes) : 'Size n/a'}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
