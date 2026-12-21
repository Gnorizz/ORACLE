import { useMemo, useState } from 'react';
import { Cable, Eye, EyeOff, Network, Server, Wifi } from 'lucide-react';
import type { NetworkAdapterInfo, NetworkInterfaceKind } from '../../types/oracle';
import { formatBytesPerSecond, formatLinkSpeed } from '../../utils/format';
import {
  maskMacAddress,
  NETWORK_KIND_LABELS,
  NETWORK_STATUS_LABELS,
} from './networkUtils';

interface NetworkAdaptersPanelProps {
  adapters: NetworkAdapterInfo[];
  selectedAdapterId: string;
  onSelectAdapter: (adapterId: string) => void;
  available: boolean;
  source: 'powershell' | 'os-fallback' | 'none';
  reason?: string;
}

function getKindIcon(kind: NetworkInterfaceKind) {
  switch (kind) {
    case 'wifi':
      return Wifi;
    case 'ethernet':
      return Cable;
    case 'virtual':
      return Server;
    default:
      return Network;
  }
}

export function NetworkAdaptersPanel({
  adapters,
  selectedAdapterId,
  onSelectAdapter,
  available,
  source,
  reason,
}: NetworkAdaptersPanelProps) {
  const [showDisconnected, setShowDisconnected] = useState(true);
  const [showFullMac, setShowFullMac] = useState(false);

  const visibleAdapters = useMemo(() => {
    if (showDisconnected) return adapters;
    return adapters.filter((a) => a.status !== 'down' && a.kind !== 'loopback');
  }, [adapters, showDisconnected]);

  return (
    <section
      aria-label="Network adapters"
      className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] p-5"
    >
      <div className="flex flex-col gap-3 border-b border-[var(--border-subtle)] pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">Network adapters</h2>
          <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
            {source === 'powershell'
              ? 'Ethernet, Wi-Fi, virtual, and loopback interfaces reported by Windows.'
              : source === 'os-fallback'
              ? 'Limited OS interface fallback — operational status, media type, link speed, gateway, DNS, and live rates require Windows network queries.'
              : 'Local network adapter inventory and IP configuration.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowFullMac((prev) => !prev)}
            className="inline-flex whitespace-nowrap items-center gap-1.5 rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-2.5 py-1.5 text-[11px] font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
          >
            {showFullMac ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
            <span>{showFullMac ? 'Mask MACs' : 'Reveal MACs'}</span>
          </button>

          <label className="inline-flex cursor-pointer items-center gap-2 rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)] px-2.5 py-1.5 text-[11px] text-[var(--text-secondary)]">
            <input
              type="checkbox"
              checked={showDisconnected}
              onChange={(e) => setShowDisconnected(e.target.checked)}
              className="h-3.5 w-3.5 accent-[var(--accent)]"
            />
            <span>Show disconnected</span>
          </label>
        </div>
      </div>

      {!available ? (
        <div className="mt-4 rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)]/40 px-5 py-8 text-center">
          <p className="text-xs font-medium text-[var(--text-primary)]">
            Network adapter inventory unavailable
          </p>
          <p className="mx-auto mt-1 max-w-md text-[11px] leading-relaxed text-[var(--text-secondary)]">
            {reason ?? 'Launch the Windows Electron desktop build to inspect local network adapters.'}
          </p>
        </div>
      ) : visibleAdapters.length === 0 ? (
        <div className="mt-4 rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)]/40 px-5 py-8 text-center">
          <p className="text-xs font-medium text-[var(--text-primary)]">No adapters match this filter</p>
          <p className="mt-1 text-[11px] text-[var(--text-secondary)]">
            Enable "Show disconnected" to inspect inactive or loopback interfaces.
          </p>
        </div>
      ) : (
        <div className="mt-4 divide-y divide-[var(--border-subtle)]">
          {visibleAdapters.map((adapter) => {
            const Icon = getKindIcon(adapter.kind);
            const isSelected = selectedAdapterId === adapter.id;
            const statusTone =
              adapter.status === 'up'
                ? 'text-[var(--status-success)]'
                : adapter.status === 'dormant'
                ? 'text-[var(--status-warning)]'
                : 'text-[var(--text-muted)]';

            return (
              <div
                key={adapter.id}
                role="button"
                tabIndex={0}
                onClick={() => onSelectAdapter(adapter.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectAdapter(adapter.id);
                  }
                }}
                aria-pressed={isSelected}
                className={`cursor-pointer py-4 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--accent)] ${
                  isSelected
                    ? 'rounded bg-[var(--bg-elevated)]/60 px-3'
                    : 'px-1 hover:bg-[var(--bg-secondary)]/40'
                }`}
              >
                <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                  <div className="flex min-w-0 items-start gap-3">
                    <div className="mt-0.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)] p-2">
                      <Icon
                        className={`h-4 w-4 ${
                          adapter.isPhysicalActive ? 'text-[var(--accent)]' : 'text-[var(--text-secondary)]'
                        }`}
                      />
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span className="text-xs font-semibold text-[var(--text-primary)]">
                          {adapter.name}
                        </span>
                        <span className="text-[11px] text-[var(--text-secondary)]">
                          {NETWORK_KIND_LABELS[adapter.kind]}
                        </span>
                        {adapter.mediaType && (
                          <>
                            <span aria-hidden="true" className="text-[var(--text-muted)]">
                              ·
                            </span>
                            <span className="text-[11px] text-[var(--text-muted)]">
                              {adapter.mediaType}
                            </span>
                          </>
                        )}
                        <span aria-hidden="true" className="text-[var(--text-muted)]">
                          ·
                        </span>
                        <span className={`text-[11px] font-medium ${statusTone}`}>
                          {NETWORK_STATUS_LABELS[adapter.status]}
                        </span>
                        {isSelected && (
                          <span className="text-[11px] font-medium text-[var(--accent)]">
                            · Selected for chart
                          </span>
                        )}
                      </div>
                      {adapter.description && (
                        <p className="mt-0.5 truncate text-[11px] text-[var(--text-muted)]">
                          {adapter.description}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1 font-mono-tabular text-[11px] text-[var(--text-secondary)]">
                    <span>RX {formatBytesPerSecond(adapter.rxBytesPerSec)}</span>
                    <span>TX {formatBytesPerSecond(adapter.txBytesPerSec)}</span>
                    <span>{formatLinkSpeed(adapter.linkSpeedBps)}</span>
                  </div>
                </div>

                <dl className="mt-3 grid grid-cols-1 gap-x-6 gap-y-2 pl-11 text-[11px] sm:grid-cols-2 lg:grid-cols-4">
                  <div>
                    <dt className="text-[var(--text-muted)]">IPv4</dt>
                    <dd className="mt-0.5 break-all font-mono-tabular text-[var(--text-primary)]">
                      {adapter.ipv4Addresses.length > 0
                        ? adapter.ipv4Addresses.map((ip) => ip.cidr ?? ip.address).join(', ')
                        : '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[var(--text-muted)]">IPv6</dt>
                    <dd className="mt-0.5 break-all font-mono-tabular text-[var(--text-primary)]">
                      {adapter.ipv6Addresses.length > 0
                        ? adapter.ipv6Addresses.map((ip) => ip.address).join(', ')
                        : '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[var(--text-muted)]">Gateway / DNS</dt>
                    <dd className="mt-0.5 break-all font-mono-tabular text-[var(--text-primary)]">
                      {adapter.gateways.length > 0 ? adapter.gateways.join(', ') : '—'}
                      {adapter.dnsServers.length > 0 && (
                        <span className="block text-[var(--text-secondary)]">
                          DNS: {adapter.dnsServers.join(', ')}
                        </span>
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[var(--text-muted)]">MAC address</dt>
                    <dd className="mt-0.5 font-mono-tabular text-[var(--text-primary)]">
                      {showFullMac
                        ? adapter.macAddress ?? 'Unavailable'
                        : maskMacAddress(adapter.macAddress)}
                    </dd>
                  </div>
                </dl>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
