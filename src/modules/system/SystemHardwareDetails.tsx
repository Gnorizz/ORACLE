import type { SystemHardwareProfile } from '../../types/oracle';
import { formatBytes, formatTimestamp } from '../../utils/format';
import { getStorageStatusBarClass, getStorageUsageStatus } from '../storage/storageUtils';

interface SystemHardwareDetailsProps {
  isElectron: boolean;
  loading: boolean;
  error: string | null;
  profile: SystemHardwareProfile | null;
  uptimeSeconds: number | null;
  storageWarningThreshold?: number;
}

export function formatUptime(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds) || seconds < 0) return 'Unavailable';
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  if (days > 0) return `${days}d ${hours}h ${mins}m`;
  if (hours > 0) return `${hours}h ${mins}m`;
  return `${mins}m`;
}

function formatClockSpeed(mhz: number | null): string {
  if (mhz === null || !Number.isFinite(mhz) || mhz <= 0) return 'Unavailable';
  if (mhz >= 1000) return `${(mhz / 1000).toFixed(2)} GHz (${mhz} MHz)`;
  return `${mhz} MHz`;
}

function joinAvailable(parts: Array<string | null | undefined>, separator = ' · '): string {
  const clean = parts
    .map((part) => (typeof part === 'string' ? part.trim() : ''))
    .filter((part) => part.length > 0);
  return clean.length > 0 ? clean.join(separator) : 'Unavailable';
}

export function SystemHardwareDetails({
  isElectron,
  loading,
  error,
  profile,
  uptimeSeconds,
  storageWarningThreshold = 90,
}: SystemHardwareDetailsProps) {
  const effectiveUptime = uptimeSeconds ?? profile?.os.uptimeSeconds ?? null;

  const specRows: Array<{ label: string; value: string; mono?: boolean }> = profile
    ? [
        {
          label: 'Operating system',
          value: joinAvailable([
            profile.os.caption,
            profile.os.displayVersion ? `Version ${profile.os.displayVersion}` : null,
          ]),
        },
        {
          label: 'OS version & build',
          value: joinAvailable(
            [
              profile.os.version,
              profile.os.buildNumber ? `Build ${profile.os.buildNumber}` : null,
              profile.os.architecture,
            ],
            ' · '
          ),
          mono: true,
        },
        {
          label: 'Hostname & uptime',
          value: `${profile.os.hostname} · Up ${formatUptime(effectiveUptime)}`,
          mono: true,
        },
        {
          label: 'System manufacturer & model',
          value: joinAvailable([profile.device.manufacturer, profile.device.model], ' '),
        },
        {
          label: 'Firmware / BIOS',
          value: joinAvailable([profile.device.biosVendor, profile.device.biosVersion], ' · '),
          mono: true,
        },
        {
          label: 'Processor',
          value: profile.cpu.model ?? 'Unavailable',
        },
        {
          label: 'CPU topology & clock',
          value: joinAvailable([
            profile.cpu.physicalCores !== null ? `${profile.cpu.physicalCores} physical` : null,
            profile.cpu.logicalCores !== null ? `${profile.cpu.logicalCores} logical` : null,
            formatClockSpeed(profile.cpu.maxClockMhz) !== 'Unavailable'
              ? formatClockSpeed(profile.cpu.maxClockMhz)
              : null,
          ]),
          mono: true,
        },
        {
          label: 'Installed memory',
          value: joinAvailable([
            profile.memory.totalBytes !== null ? formatBytes(profile.memory.totalBytes) : null,
            profile.memory.usableBytes !== null
              ? `${formatBytes(profile.memory.usableBytes)} usable`
              : null,
            profile.memory.slotCount !== null ? `${profile.memory.slotCount} DIMMs` : null,
            profile.memory.speedMhz !== null ? `${profile.memory.speedMhz} MHz` : null,
          ]),
          mono: true,
        },
      ]
    : [];

  return (
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
      {/* Platform, CPU, Memory & Firmware */}
      <section
        aria-label="System and platform specifications"
        className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] p-5 xl:col-span-6"
      >
        <div className="border-b border-[var(--border-subtle)] pb-3.5">
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">
            Platform &amp; hardware profile
          </h2>
          <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
            Read-only operating system, firmware, processor, and memory inventory
          </p>
        </div>

        {loading && !profile ? (
          <div className="space-y-3 pt-4" aria-busy="true">
            {Array.from({ length: 6 }).map((_, idx) => (
              <div key={idx} className="h-8 rounded bg-[var(--bg-secondary)]" />
            ))}
          </div>
        ) : error ? (
          <div className="mt-4 rounded border border-[var(--status-error)]/40 bg-[var(--status-error)]/10 p-4 text-xs text-[var(--status-error)]">
            Failed to read hardware profile: {error}
          </div>
        ) : !profile || !profile.available ? (
          <div className="mt-4 py-8 text-center">
            <p className="text-xs font-medium text-[var(--text-primary)]">
              Hardware profile unavailable
            </p>
            <p className="mt-1 text-[11px] text-[var(--text-secondary)]">
              {profile?.reason ??
                'Detailed WMI/CIM specifications require the Windows Electron desktop runtime.'}
            </p>
          </div>
        ) : (
          <>
            <dl className="mt-2 divide-y divide-[var(--border-subtle)] text-xs">
              {specRows.map((row) => (
                <div
                  key={row.label}
                  className="flex flex-col gap-1 py-2.5 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4"
                >
                  <dt className="shrink-0 text-[var(--text-secondary)]">{row.label}</dt>
                  <dd
                    className={`min-w-0 truncate text-right text-[var(--text-primary)] ${
                      row.mono ? 'font-mono-tabular' : ''
                    }`}
                    title={row.value}
                  >
                    {row.value}
                  </dd>
                </div>
              ))}
            </dl>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-3 text-[11px] text-[var(--text-muted)]">
              <span>
                {profile.powershellAvailable
                  ? 'Windows CIM / WMI profile attached'
                  : 'Basic OS fallback (Windows PowerShell profile unavailable)'}
              </span>
              {profile.collectedAt && (
                <span className="font-mono-tabular">
                  Collected {formatTimestamp(profile.collectedAt)}
                </span>
              )}
            </div>
          </>
        )}
      </section>

      {/* Graphics & Storage Devices / Volumes */}
      <section
        aria-label="Graphics and storage devices"
        className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] p-5 xl:col-span-6"
      >
        <div className="border-b border-[var(--border-subtle)] pb-3.5">
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">
            Graphics &amp; storage inventory
          </h2>
          <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
            Display adapters, mounted logical volumes, and physical drives
          </p>
        </div>

        {loading && !profile ? (
          <div className="space-y-3 pt-4" aria-busy="true">
            {Array.from({ length: 5 }).map((_, idx) => (
              <div key={idx} className="h-10 rounded bg-[var(--bg-secondary)]" />
            ))}
          </div>
        ) : !profile || !profile.available ? (
          <div className="mt-4 py-8 text-center">
            <p className="text-xs font-medium text-[var(--text-primary)]">
              Adapter &amp; volume inspection unavailable
            </p>
            <p className="mt-1 text-[11px] text-[var(--text-secondary)]">
              {isElectron
                ? 'Hardware data has not been collected yet.'
                : 'GPU drivers, disk models, and NTFS volume capacities are inspected on Windows desktop builds.'}
            </p>
          </div>
        ) : (
          <div className="mt-4 space-y-5">
            {/* GPUs */}
            <div>
              <h3 className="text-xs font-medium text-[var(--text-secondary)]">Graphics adapters</h3>
              {profile.gpus.length === 0 ? (
                <p className="mt-2 border-t border-[var(--border-subtle)] pt-2.5 text-xs text-[var(--text-muted)]">
                  No GPU adapter details reported on this host.
                </p>
              ) : (
                <ul className="mt-2 divide-y divide-[var(--border-subtle)] border-t border-[var(--border-subtle)]">
                  {profile.gpus.map((gpu, idx) => (
                    <li key={`${gpu.name}-${idx}`} className="py-2.5">
                      <div className="flex items-baseline justify-between gap-3">
                        <span className="truncate text-xs font-medium text-[var(--text-primary)]">
                          {gpu.name}
                        </span>
                        <span className="shrink-0 font-mono-tabular text-[11px] text-[var(--text-secondary)]">
                          {gpu.vramBytes !== null ? `${formatBytes(gpu.vramBytes)} VRAM` : 'VRAM n/a'}
                        </span>
                      </div>
                      <p className="mt-0.5 truncate text-[11px] text-[var(--text-muted)]">
                        {joinAvailable([
                          gpu.vendor,
                          gpu.driverVersion ? `Driver ${gpu.driverVersion}` : null,
                          gpu.status ? `Status ${gpu.status}` : null,
                        ])}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* Logical Volumes */}
            <div>
              <h3 className="text-xs font-medium text-[var(--text-secondary)]">Storage volumes</h3>
              {profile.storageVolumes.length === 0 ? (
                <p className="mt-2 border-t border-[var(--border-subtle)] pt-2.5 text-xs text-[var(--text-muted)]">
                  No mounted volume breakdown reported.
                </p>
              ) : (
                <ul className="mt-2 divide-y divide-[var(--border-subtle)] border-t border-[var(--border-subtle)]">
                  {profile.storageVolumes.map((vol) => {
                    const usedPct =
                      vol.totalBytes && vol.usedBytes !== null && vol.totalBytes > 0
                        ? Math.round((vol.usedBytes / vol.totalBytes) * 1000) / 10
                        : null;
                    return (
                      <li key={vol.mount} className="py-2.5">
                        <div className="flex items-baseline justify-between gap-3">
                          <span className="truncate text-xs font-medium text-[var(--text-primary)]">
                            {vol.mount}
                            {vol.label ? ` · ${vol.label}` : ''}
                            {vol.fileSystem ? ` (${vol.fileSystem})` : ''}
                          </span>
                          <span className="shrink-0 font-mono-tabular text-[11px] text-[var(--text-primary)]">
                            {usedPct !== null ? `${usedPct.toFixed(1)}%` : '—'}
                          </span>
                        </div>
                        <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-secondary)]">
                          {usedPct !== null && (
                            <div
                              className={`h-full rounded-full ${getStorageStatusBarClass(
                                getStorageUsageStatus(usedPct, storageWarningThreshold)
                              )}`}
                              style={{
                                width: `${Math.max(2, Math.min(100, usedPct))}%`,
                              }}
                            />
                          )}
                        </div>
                        <p className="mt-1 font-mono-tabular text-[11px] text-[var(--text-muted)]">
                          {vol.usedBytes !== null && vol.totalBytes !== null
                            ? `${formatBytes(vol.usedBytes)} used of ${formatBytes(vol.totalBytes)} · ${formatBytes(vol.freeBytes)} free`
                            : 'Capacity unavailable'}
                        </p>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            {/* Physical Disks */}
            <div>
              <h3 className="text-xs font-medium text-[var(--text-secondary)]">Physical drives</h3>
              {profile.storageDevices.length === 0 ? (
                <p className="mt-2 border-t border-[var(--border-subtle)] pt-2.5 text-xs text-[var(--text-muted)]">
                  No physical drive hardware metadata reported.
                </p>
              ) : (
                <ul className="mt-2 divide-y divide-[var(--border-subtle)] border-t border-[var(--border-subtle)]">
                  {profile.storageDevices.map((disk, idx) => (
                    <li
                      key={`${disk.name}-${idx}`}
                      className="flex items-baseline justify-between gap-3 py-2.5 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-medium text-[var(--text-primary)]">{disk.name}</p>
                        <p className="mt-0.5 truncate text-[11px] text-[var(--text-muted)]">
                          {joinAvailable([disk.interfaceType, disk.mediaType])}
                        </p>
                      </div>
                      <span className="shrink-0 font-mono-tabular text-[11px] text-[var(--text-secondary)]">
                        {disk.sizeBytes !== null ? formatBytes(disk.sizeBytes) : 'Size n/a'}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
