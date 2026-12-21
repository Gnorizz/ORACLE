import os from 'node:os';
import net from 'node:net';
import { performance } from 'node:perf_hooks';
import type {
  NetworkAdapterInfo,
  NetworkAdapterOption,
  NetworkInterfaceKind,
  NetworkIpAddress,
  NetworkOperationalStatus,
  NetworkSnapshot,
  NetworkThroughputHistory,
  NetworkThroughputSample,
  TelemetryWindow,
} from '../../../src/types/oracle';
import type { OracleLogger } from '../../main/logger';
import {
  runAllowlistedPowerShellQuery,
  type PowerShellQueryResult,
} from '../system/powershell.js';

export const NETWORK_POLL_INTERVAL_MS = 5000;
export const NETWORK_ADAPTER_REFRESH_INTERVAL_MS = 30_000;
export const NETWORK_FALLBACK_RETRY_INTERVAL_MS = 10_000;
export const NETWORK_MAX_BUFFER_SAMPLES = 1800;
export const NETWORK_MAX_AGE_MS = 60 * 60 * 1000;
export const NETWORK_MAX_VALID_ELAPSED_MS = 60_000;
/** 100 Gbps in bytes/second hard sanity ceiling for spike rejection. */
export const NETWORK_HARD_MAX_BYTES_PER_SEC = 12_500_000_000;
export const NETWORK_AGGREGATE_ADAPTER_ID = 'aggregate-physical';
const NETWORK_MAX_TRACKED_SERIES = 64;

const WINDOW_MS: Record<TelemetryWindow, number> = {
  '5m': 5 * 60 * 1000,
  '15m': 15 * 60 * 1000,
  '1h': 60 * 60 * 1000,
};

export interface RawPowerShellIpEntry {
  address?: unknown;
  prefixLength?: unknown;
}

export interface RawPowerShellAdapterEntry {
  name?: unknown;
  description?: unknown;
  interfaceIndex?: unknown;
  status?: unknown;
  macAddress?: unknown;
  linkSpeed?: unknown;
  mediaType?: unknown;
  physicalMediaType?: unknown;
  isVirtual?: unknown;
  isLoopback?: unknown;
  ipv4?: unknown;
  ipv6?: unknown;
  gateways?: unknown;
  dnsServers?: unknown;
}

export interface RawNetworkAdaptersPayload {
  capturedAt?: unknown;
  source?: unknown;
  statsSource?: unknown;
  adapters?: unknown;
  stats?: unknown;
  warnings?: unknown;
}

export interface RawPowerShellAdapterStatEntry {
  name?: unknown;
  interfaceIndex?: unknown;
  receivedBytes?: unknown;
  sentBytes?: unknown;
}

export interface RawNetworkStatsPayload {
  capturedAt?: unknown;
  source?: unknown;
  stats?: unknown;
  warnings?: unknown;
}

interface AdapterCounterBaseline {
  adapterId: string;
  interfaceIndex: number | null;
  identityKey: string;
  receivedBytes: number;
  sentBytes: number;
  monotonicMs: number;
}

export interface NetworkMonitorServiceOptions {
  logger?: OracleLogger;
  platform?: NodeJS.Platform;
  pollIntervalMs?: number;
  adapterRefreshIntervalMs?: number;
  maxBufferSamples?: number;
  maxAgeMs?: number;
  maxValidElapsedMs?: number;
  queryAdapters?: (
    signal?: AbortSignal
  ) => Promise<PowerShellQueryResult<RawNetworkAdaptersPayload>>;
  queryStats?: (
    signal?: AbortSignal
  ) => Promise<PowerShellQueryResult<RawNetworkStatsPayload>>;
  getOsInterfaces?: () => NodeJS.Dict<os.NetworkInterfaceInfo[]>;
  nowMs?: () => number;
  nowMonotonicMs?: () => number;
}

function cleanString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function stripIpv6Scope(value: string): string {
  const idx = value.indexOf('%');
  return (idx >= 0 ? value.slice(0, idx) : value).trim();
}

function cleanNonNegativeInt(value: unknown): number | null {
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value < 0) return null;
    return Math.floor(value);
  }
  if (typeof value === 'string' && /^\d+$/.test(value.trim())) {
    const parsed = Number(value.trim());
    if (Number.isFinite(parsed) && parsed >= 0) return Math.floor(parsed);
  }
  return null;
}

function cleanNonNegativeNumber(value: unknown): number | null {
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value < 0) return null;
    return value;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
      const parsed = Number(trimmed);
      if (Number.isFinite(parsed) && parsed >= 0) return parsed;
    }
  }
  return null;
}

const MEDIA_TYPE_LABELS: Record<string, string> = {
  wireless80211: 'Wi-Fi (802.11)',
  'native 802.11': 'Wi-Fi (802.11)',
  ethernet: 'Ethernet',
  ethernet3megabit: 'Ethernet (3 Mbps)',
  fastethernett: 'Fast Ethernet',
  fastethernetfx: 'Fast Ethernet (Fiber)',
  gigabitethernet: 'Gigabit Ethernet',
  '802.3': 'Ethernet (802.3)',
  loopback: 'Loopback',
  tunnel: 'Tunnel',
  ppp: 'PPP',
  slip: 'SLIP',
};

function formatMediaTypeLabel(raw: unknown): string | null {
  const cleaned = cleanString(raw);
  if (!cleaned) return null;
  const mapped = MEDIA_TYPE_LABELS[cleaned.toLowerCase()];
  if (mapped) return mapped;
  if (cleaned.toLowerCase() === 'unknown' || cleaned.toLowerCase() === 'unspecified') {
    return null;
  }
  return cleaned;
}

function toArray<T>(value: unknown): T[] {
  if (Array.isArray(value)) return value as T[];
  if (value !== null && value !== undefined && typeof value === 'object') {
    return [value as T];
  }
  return [];
}

function toStringArray(value: unknown): string[] {
  const items = Array.isArray(value) ? value : typeof value === 'string' ? [value] : [];
  const result: string[] = [];
  const seen = new Set<string>();
  for (const item of items) {
    const str = cleanString(item);
    if (!str || seen.has(str)) continue;
    seen.add(str);
    result.push(str);
  }
  return result;
}

export function normalizeMacAddress(raw: unknown): string | null {
  const value = cleanString(raw);
  if (!value) return null;
  const cleaned = value.replace(/[^a-fA-F0-9]/g, '').toUpperCase();
  if (cleaned.length !== 12 || cleaned === '000000000000') return null;
  return cleaned.match(/.{2}/g)?.join(':') ?? null;
}

export function parseLinkSpeedBps(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
    return Math.round(raw);
  }
  const str = cleanString(raw);
  if (!str) return null;
  const match = str.match(/^(\d+(?:\.\d+)?)\s*(bps|kbps|mbps|gbps|tbps)$/i);
  if (!match) return null;
  const num = Number(match[1]);
  if (!Number.isFinite(num) || num <= 0) return null;
  const unit = match[2].toLowerCase();
  switch (unit) {
    case 'bps':
      return Math.round(num);
    case 'kbps':
      return Math.round(num * 1_000);
    case 'mbps':
      return Math.round(num * 1_000_000);
    case 'gbps':
      return Math.round(num * 1_000_000_000);
    case 'tbps':
      return Math.round(num * 1_000_000_000_000);
    default:
      return null;
  }
}

export function prefixLengthToIpv4Netmask(prefixLength: number | null): string | null {
  if (prefixLength === null || !Number.isInteger(prefixLength) || prefixLength < 0 || prefixLength > 32) {
    return null;
  }
  const mask = prefixLength === 0 ? 0 : (0xffffffff << (32 - prefixLength)) >>> 0;
  return [
    (mask >>> 24) & 0xff,
    (mask >>> 16) & 0xff,
    (mask >>> 8) & 0xff,
    mask & 0xff,
  ].join('.');
}

export function normalizeOperationalStatus(raw: unknown): NetworkOperationalStatus {
  const value = cleanString(raw)?.toLowerCase();
  if (!value) return 'unknown';
  if (value === 'up' || value === 'connected' || value === 'enabled') return 'up';
  if (
    value === 'disconnected' ||
    value === 'down' ||
    value === 'disabled' ||
    value === 'not present' ||
    value === 'media disconnected'
  ) {
    return 'down';
  }
  if (value === 'dormant' || value === 'lowerlayerdown' || value === 'testing') return 'dormant';
  return 'unknown';
}

const VIRTUAL_KEYWORDS = [
  'hyper-v',
  'vethernet',
  'wsl',
  'docker',
  'vmware',
  'vmnet',
  'virtualbox',
  'vbox',
  'tap-',
  'tap ',
  'wireguard',
  'tailscale',
  'zerotier',
  'openvpn',
  'vpn',
  'virtual',
  'npcap',
  'teredo',
  'isatap',
  'miniport',
  'bluetooth',
  'microsoft wi-fi direct',
  'wi-fi direct virtual',
  'ras async',
  'pppoe',
  '6to4',
  'iphttps',
  'km-test',
  'ndis virtual',
  'pseudo-interface',
];

const VIRTUAL_REGEXES = [/\btun\d*\b/i, /\btunnel\b/i, /\bppp\b/i, /\bslip\b/i];

const WIFI_KEYWORDS = ['wi-fi', 'wifi', 'wireless', 'wireless80211', 'wlan', '802.11', 'native 802.11'];
const ETHERNET_KEYWORDS = [
  'ethernet',
  '802.3',
  'gigabit',
  'gigabitethernet',
  'fastethernett',
  'fastethernetfx',
  'ethernet3megabit',
  'realtek pcie',
  'intel(r) ethernet',
];
const ETHERNET_REGEXES = [/\blan\b/i];

export function classifyNetworkInterface(input: {
  name: string;
  description: string | null;
  mediaType: string | null;
  physicalMediaType: string | null;
  isVirtual: boolean | null;
  isLoopback?: boolean;
}): { kind: NetworkInterfaceKind; isVirtual: boolean | null } {
  const nameLower = input.name.toLowerCase();
  const descLower = (input.description ?? '').toLowerCase();
  const mediaLower = (input.mediaType ?? '').toLowerCase();
  const physLower = (input.physicalMediaType ?? '').toLowerCase();
  const combined = `${nameLower} ${descLower} ${mediaLower} ${physLower}`;

  if (
    input.isLoopback ||
    nameLower === 'lo' ||
    nameLower.includes('loopback') ||
    descLower.includes('loopback') ||
    mediaLower === 'loopback'
  ) {
    return { kind: 'loopback', isVirtual: true };
  }

  const matchesVirtual =
    VIRTUAL_KEYWORDS.some((kw) => combined.includes(kw)) ||
    VIRTUAL_REGEXES.some((re) => re.test(combined));

  if (input.isVirtual === true || matchesVirtual) {
    return { kind: 'virtual', isVirtual: true };
  }

  if (WIFI_KEYWORDS.some((kw) => combined.includes(kw))) {
    return { kind: 'wifi', isVirtual: input.isVirtual };
  }

  if (
    ETHERNET_KEYWORDS.some((kw) => combined.includes(kw)) ||
    ETHERNET_REGEXES.some((re) => re.test(combined))
  ) {
    return { kind: 'ethernet', isVirtual: input.isVirtual };
  }

  return { kind: 'other', isVirtual: input.isVirtual };
}

export function buildAdapterId(name: string, interfaceIndex: number | null): string {
  const safeName = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 96);
  const base = safeName || 'adapter';
  return interfaceIndex !== null ? `if-${interfaceIndex}-${base}` : `os-${base}`;
}

function adapterIdentityKey(adapter: NetworkAdapterInfo): string {
  return [
    adapter.name.toLowerCase(),
    (adapter.description ?? '').toLowerCase(),
    adapter.macAddress ?? '',
    adapter.interfaceIndex === null ? '' : String(adapter.interfaceIndex),
  ].join('|');
}

function normalizeIpEntries(raw: unknown, family: 'IPv4' | 'IPv6'): NetworkIpAddress[] {
  const entries = toArray<RawPowerShellIpEntry | string>(raw);
  const result: NetworkIpAddress[] = [];
  const seen = new Set<string>();

  for (const item of entries) {
    let address: string | null = null;
    let prefixLength: number | null = null;

    if (typeof item === 'string') {
      address = cleanString(item);
    } else if (item && typeof item === 'object') {
      address = cleanString((item as RawPowerShellIpEntry).address);
      const rawPrefix = (item as RawPowerShellIpEntry).prefixLength;
      if (typeof rawPrefix === 'number' && Number.isInteger(rawPrefix) && rawPrefix >= 0) {
        prefixLength = rawPrefix;
      }
    }

    if (!address) continue;
    const cleanAddr = family === 'IPv6' ? stripIpv6Scope(address) : address;
    const ipVersion = net.isIP(cleanAddr);
    if ((family === 'IPv4' && ipVersion !== 4) || (family === 'IPv6' && ipVersion !== 6)) {
      continue;
    }
    if (seen.has(cleanAddr)) continue;
    seen.add(cleanAddr);

    const netmask = family === 'IPv4' ? prefixLengthToIpv4Netmask(prefixLength) : null;
    const cidr = prefixLength !== null ? `${cleanAddr}/${prefixLength}` : null;
    const internal =
      family === 'IPv4'
        ? cleanAddr.startsWith('127.')
        : cleanAddr === '::1';

    result.push({
      address: cleanAddr,
      family,
      netmask,
      cidr,
      internal,
    });
  }

  return result;
}

function filterValidIps(raw: unknown): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const candidate of toStringArray(raw)) {
    const clean = stripIpv6Scope(candidate);
    if (!clean || net.isIP(clean) === 0 || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
  }
  return out;
}

export function normalizePowerShellAdapters(
  payload: RawNetworkAdaptersPayload | null
): { adapters: NetworkAdapterInfo[]; warnings: string[] } {
  const warnings: string[] = [];
  if (payload && Array.isArray(payload.warnings)) {
    for (const w of payload.warnings) {
      const msg = cleanString(w);
      if (msg && !warnings.includes(msg)) warnings.push(msg);
    }
  }

  const rawAdapters = toArray<RawPowerShellAdapterEntry>(payload?.adapters);
  const adapters: NetworkAdapterInfo[] = [];
  const seenIds = new Set<string>();

  for (const raw of rawAdapters) {
    if (!raw || typeof raw !== 'object') continue;
    const name = cleanString(raw.name) ?? cleanString(raw.description);
    if (!name) continue;

    const description = cleanString(raw.description);
    const interfaceIndex = cleanNonNegativeInt(raw.interfaceIndex);
    const rawIsVirtual = typeof raw.isVirtual === 'boolean' ? raw.isVirtual : null;
    const rawIsLoopback = raw.isLoopback === true;
    const status = normalizeOperationalStatus(raw.status);
    const rawMediaType = cleanString(raw.mediaType);
    const rawPhysicalMediaType = cleanString(raw.physicalMediaType);
    const { kind, isVirtual } = classifyNetworkInterface({
      name,
      description,
      mediaType: rawMediaType,
      physicalMediaType: rawPhysicalMediaType,
      isVirtual: rawIsVirtual,
      isLoopback: rawIsLoopback,
    });

    let id = buildAdapterId(name, interfaceIndex);
    if (seenIds.has(id)) {
      let suffix = 2;
      while (seenIds.has(`${id}-${suffix}`)) suffix += 1;
      id = `${id}-${suffix}`;
    }
    seenIds.add(id);

    const ipv4Addresses = normalizeIpEntries(raw.ipv4, 'IPv4');
    const ipv6Addresses = normalizeIpEntries(raw.ipv6, 'IPv6');
    const gateways = filterValidIps(raw.gateways);
    const dnsServers = filterValidIps(raw.dnsServers);
    const macAddress = normalizeMacAddress(raw.macAddress);
    const linkSpeedBps = parseLinkSpeedBps(raw.linkSpeed);
    const mediaType = formatMediaTypeLabel(rawMediaType) ?? formatMediaTypeLabel(rawPhysicalMediaType);
    const isPhysicalActive =
      status === 'up' && isVirtual !== true && kind !== 'loopback' && kind !== 'virtual';

    adapters.push({
      id,
      name,
      description,
      interfaceIndex,
      kind,
      status,
      isVirtual,
      isPhysicalActive,
      macAddress,
      linkSpeedBps,
      mediaType,
      ipv4Addresses,
      ipv6Addresses,
      gateways,
      dnsServers,
      receivedBytes: null,
      sentBytes: null,
      rxBytesPerSec: null,
      txBytesPerSec: null,
    });
  }

  adapters.sort((a, b) => {
    if (a.isPhysicalActive !== b.isPhysicalActive) return a.isPhysicalActive ? -1 : 1;
    if ((a.status === 'up') !== (b.status === 'up')) return a.status === 'up' ? -1 : 1;
    return a.name.localeCompare(b.name);
  });

  return { adapters, warnings };
}

export function normalizePowerShellStats(
  payload: RawNetworkStatsPayload | null
): {
  byIndex: Map<number, { receivedBytes: number; sentBytes: number }>;
  byName: Map<string, { receivedBytes: number; sentBytes: number }>;
  warnings: string[];
} {
  const byIndex = new Map<number, { receivedBytes: number; sentBytes: number }>();
  const byName = new Map<string, { receivedBytes: number; sentBytes: number }>();
  const warnings: string[] = [];

  if (payload && Array.isArray(payload.warnings)) {
    for (const w of payload.warnings) {
      const msg = cleanString(w);
      if (msg) warnings.push(msg);
    }
  }

  for (const row of toArray<RawPowerShellAdapterStatEntry>(payload?.stats)) {
    if (!row || typeof row !== 'object') continue;
    const receivedBytes = cleanNonNegativeNumber(row.receivedBytes);
    const sentBytes = cleanNonNegativeNumber(row.sentBytes);
    if (receivedBytes === null || sentBytes === null) continue;

    const idx = cleanNonNegativeInt(row.interfaceIndex);
    if (idx !== null) {
      byIndex.set(idx, { receivedBytes, sentBytes });
    }
    const name = cleanString(row.name)?.toLowerCase();
    if (name) {
      byName.set(name, { receivedBytes, sentBytes });
    }
  }

  return { byIndex, byName, warnings };
}

export function normalizeOsFallbackAdapters(
  interfaces: NodeJS.Dict<os.NetworkInterfaceInfo[]>
): NetworkAdapterInfo[] {
  const adapters: NetworkAdapterInfo[] = [];

  for (const [name, list] of Object.entries(interfaces)) {
    if (!list || list.length === 0) continue;

    const ipv4Addresses: NetworkIpAddress[] = [];
    const ipv6Addresses: NetworkIpAddress[] = [];
    let macAddress: string | null = null;
    let allInternal = true;

    for (const entry of list) {
      if (!entry || !entry.address) continue;
      if (!entry.internal) allInternal = false;
      if (!macAddress) {
        macAddress = normalizeMacAddress(entry.mac);
      }

      const ipObj: NetworkIpAddress = {
        address: entry.address,
        family: entry.family === 'IPv6' ? 'IPv6' : 'IPv4',
        netmask: cleanString(entry.netmask),
        cidr: cleanString(entry.cidr),
        internal: Boolean(entry.internal),
      };

      if (ipObj.family === 'IPv4') {
        ipv4Addresses.push(ipObj);
      } else {
        ipv6Addresses.push(ipObj);
      }
    }

    const classified = classifyNetworkInterface({
      name,
      description: null,
      mediaType: null,
      physicalMediaType: null,
      isVirtual: null,
      isLoopback: allInternal,
    });
    const kind: NetworkInterfaceKind = allInternal ? 'loopback' : classified.kind;
    const isVirtual: boolean | null =
      allInternal || kind === 'loopback' || kind === 'virtual' ? true : null;

    adapters.push({
      id: buildAdapterId(name, null),
      name,
      description: null,
      interfaceIndex: null,
      kind,
      status: 'unknown',
      isVirtual,
      isPhysicalActive: false,
      macAddress,
      linkSpeedBps: null,
      mediaType: null,
      ipv4Addresses,
      ipv6Addresses,
      gateways: [],
      dnsServers: [],
      receivedBytes: null,
      sentBytes: null,
      rxBytesPerSec: null,
      txBytesPerSec: null,
    });
  }

  adapters.sort((a, b) => {
    if ((a.kind === 'loopback') !== (b.kind === 'loopback')) {
      return a.kind === 'loopback' ? 1 : -1;
    }
    if ((a.kind === 'virtual') !== (b.kind === 'virtual')) {
      return a.kind === 'virtual' ? 1 : -1;
    }
    return a.name.localeCompare(b.name);
  });

  return adapters;
}

export class NetworkMonitorService {
  private readonly logger?: OracleLogger;
  private readonly platform: NodeJS.Platform;
  private readonly pollIntervalMs: number;
  private readonly adapterRefreshIntervalMs: number;
  private readonly fallbackRetryIntervalMs: number;
  private readonly maxBufferSamples: number;
  private readonly maxAgeMs: number;
  private readonly maxValidElapsedMs: number;
  private readonly queryAdapters: (
    signal?: AbortSignal
  ) => Promise<PowerShellQueryResult<RawNetworkAdaptersPayload>>;
  private readonly queryStats: (
    signal?: AbortSignal
  ) => Promise<PowerShellQueryResult<RawNetworkStatsPayload>>;
  private readonly getOsInterfaces: () => NodeJS.Dict<os.NetworkInterfaceInfo[]>;
  private readonly nowMs: () => number;
  private readonly nowMonotonicMs: () => number;

  private shuttingDown = false;
  private running = false;
  private pollTimer: NodeJS.Timeout | null = null;
  private inFlightOps = new Set<Promise<unknown>>();
  private activeControllers = new Set<AbortController>();
  private snapshotInFlight: Promise<NetworkSnapshot> | null = null;
  private statsInFlight: Promise<void> | null = null;

  private lastAdaptersRefreshMonoMs = -Infinity;
  private lastStatsSampleMonoMs = -Infinity;
  private lastSnapshot: NetworkSnapshot | null = null;
  private lastAdapterWarnings: string[] = [];
  private lastStatsWarning: string | null = null;
  private baselines = new Map<string, AdapterCounterBaseline>();
  private historyBuffers = new Map<string, NetworkThroughputSample[]>();
  private baselineEstablished = false;

  constructor(options: NetworkMonitorServiceOptions = {}) {
    this.logger = options.logger;
    this.platform = options.platform ?? process.platform;
    this.pollIntervalMs = Math.max(
      1000,
      Math.floor(options.pollIntervalMs ?? NETWORK_POLL_INTERVAL_MS)
    );
    this.adapterRefreshIntervalMs = Math.max(
      5000,
      Math.floor(options.adapterRefreshIntervalMs ?? NETWORK_ADAPTER_REFRESH_INTERVAL_MS)
    );
    this.fallbackRetryIntervalMs = Math.min(
      this.adapterRefreshIntervalMs,
      NETWORK_FALLBACK_RETRY_INTERVAL_MS
    );
    this.maxBufferSamples = Math.max(
      10,
      Math.floor(options.maxBufferSamples ?? NETWORK_MAX_BUFFER_SAMPLES)
    );
    this.maxAgeMs = Math.max(60_000, Math.floor(options.maxAgeMs ?? NETWORK_MAX_AGE_MS));
    this.maxValidElapsedMs = Math.max(
      5_000,
      Math.floor(options.maxValidElapsedMs ?? NETWORK_MAX_VALID_ELAPSED_MS)
    );
    this.queryAdapters =
      options.queryAdapters ??
      ((signal?: AbortSignal) =>
        runAllowlistedPowerShellQuery<RawNetworkAdaptersPayload>(
          'network-adapters',
          undefined,
          undefined,
          { signal }
        ));
    this.queryStats =
      options.queryStats ??
      ((signal?: AbortSignal) =>
        runAllowlistedPowerShellQuery<RawNetworkStatsPayload>(
          'network-stats',
          undefined,
          undefined,
          { signal }
        ));
    this.getOsInterfaces = options.getOsInterfaces ?? (() => os.networkInterfaces());
    this.nowMs = options.nowMs ?? (() => Date.now());
    this.nowMonotonicMs = options.nowMonotonicMs ?? (() => performance.now());
  }

  private async runWithAbortSignal<T>(fn: (signal: AbortSignal) => Promise<T>): Promise<T> {
    const controller = new AbortController();
    this.activeControllers.add(controller);
    if (this.shuttingDown) {
      controller.abort();
    }
    try {
      return await fn(controller.signal);
    } finally {
      this.activeControllers.delete(controller);
    }
  }

  start(): void {
    if (this.running || this.shuttingDown) return;
    this.running = true;
    void this.getSnapshot();
    this.pollTimer = setInterval(() => {
      if (this.shuttingDown || !this.running) return;
      if (this.lastSnapshot?.source === 'os-fallback') {
        void this.getSnapshot();
      } else {
        void this.sampleStatsIfDue();
      }
    }, this.pollIntervalMs);
    this.logger?.info(
      'network',
      `NetworkMonitorService polling started (interval=${this.pollIntervalMs}ms, maxSamples=${this.maxBufferSamples})`
    );
  }

  stop(): void {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    this.running = false;
  }

  beginShutdown(): void {
    this.shuttingDown = true;
    this.stop();
    for (const controller of this.activeControllers) {
      try {
        controller.abort();
      } catch {
        // Ignore abort errors during shutdown.
      }
    }
    this.activeControllers.clear();
  }

  isShuttingDown(): boolean {
    return this.shuttingDown;
  }

  isRunning(): boolean {
    return this.running;
  }

  async drainPendingOperations(): Promise<void> {
    if (this.inFlightOps.size === 0) return;
    await Promise.allSettled(Array.from(this.inFlightOps));
  }

  private trackInFlight<T>(promise: Promise<T>): Promise<T> {
    this.inFlightOps.add(promise);
    promise.finally(() => {
      this.inFlightOps.delete(promise);
    });
    return promise;
  }

  getCachedAdapters(): NetworkAdapterInfo[] {
    return this.lastSnapshot ? this.lastSnapshot.adapters.map((a) => ({ ...a })) : [];
  }

  getCachedSnapshot(): NetworkSnapshot | null {
    return this.lastSnapshot;
  }

  private pushSample(seriesId: string, sample: NetworkThroughputSample, nowWallMs: number): void {
    let list = this.historyBuffers.get(seriesId);
    if (!list) {
      list = [];
      this.historyBuffers.set(seriesId, list);
    }
    list.push(sample);

    const minTimestampMs = nowWallMs - this.maxAgeMs;
    while (list.length > 0 && list[0].timestampMs < minTimestampMs) {
      list.shift();
    }
    if (list.length > this.maxBufferSamples) {
      list.splice(0, list.length - this.maxBufferSamples);
    }

    if (this.historyBuffers.size > NETWORK_MAX_TRACKED_SERIES) {
      for (const [id, series] of this.historyBuffers.entries()) {
        if (id === NETWORK_AGGREGATE_ADAPTER_ID || id === seriesId) continue;
        const newest = series[series.length - 1];
        if (!newest || newest.timestampMs < minTimestampMs) {
          this.historyBuffers.delete(id);
        }
      }
    }
  }

  private maxReasonableRateBytesPerSec(adapter: NetworkAdapterInfo): number {
    if (adapter.linkSpeedBps !== null && adapter.linkSpeedBps > 0) {
      // Allow up to 4x nominal link speed (for driver burst/offload reporting) capped at hard ceiling
      const bytesFromLink = (adapter.linkSpeedBps / 8) * 4;
      return Math.min(NETWORK_HARD_MAX_BYTES_PER_SEC, Math.max(bytesFromLink, 25_000_000));
    }
    return NETWORK_HARD_MAX_BYTES_PER_SEC;
  }

  private applyStatsSample(
    adapters: NetworkAdapterInfo[],
    statsPayload: RawNetworkStatsPayload | null,
    sampleWallMs: number,
    sampleMonoMs: number
  ): {
    adapters: NetworkAdapterInfo[];
    totalRxBytesPerSec: number | null;
    totalTxBytesPerSec: number | null;
    warnings: string[];
    anyBaseline: boolean;
  } {
    const parsed = normalizePowerShellStats(statsPayload);
    const activeIds = new Set<string>();
    const updatedAdapters: NetworkAdapterInfo[] = [];

    let aggRx = 0;
    let aggTx = 0;
    let aggCount = 0;
    let anyBaseline = this.baselines.size > 0;

    for (const adapter of adapters) {
      const stat =
        (adapter.interfaceIndex !== null ? parsed.byIndex.get(adapter.interfaceIndex) : undefined) ??
        parsed.byName.get(adapter.name.toLowerCase());

      if (!stat || adapter.status !== 'up') {
        this.baselines.delete(adapter.id);
        updatedAdapters.push({
          ...adapter,
          receivedBytes: stat?.receivedBytes ?? null,
          sentBytes: stat?.sentBytes ?? null,
          rxBytesPerSec: null,
          txBytesPerSec: null,
        });
        continue;
      }

      activeIds.add(adapter.id);
      const idKey = adapterIdentityKey(adapter);
      const prev = this.baselines.get(adapter.id);

      const nextBaseline: AdapterCounterBaseline = {
        adapterId: adapter.id,
        interfaceIndex: adapter.interfaceIndex,
        identityKey: idKey,
        receivedBytes: stat.receivedBytes,
        sentBytes: stat.sentBytes,
        monotonicMs: sampleMonoMs,
      };

      let rxRate: number | null = null;
      let txRate: number | null = null;

      if (prev && prev.identityKey === idKey) {
        const elapsedMs = sampleMonoMs - prev.monotonicMs;
        const rxDelta = stat.receivedBytes - prev.receivedBytes;
        const txDelta = stat.sentBytes - prev.sentBytes;

        const validElapsed = elapsedMs > 0 && elapsedMs <= this.maxValidElapsedMs;
        const validCounters = rxDelta >= 0 && txDelta >= 0;

        if (validElapsed && validCounters) {
          const elapsedSec = elapsedMs / 1000;
          const rawRx = rxDelta / elapsedSec;
          const rawTx = txDelta / elapsedSec;
          const ceiling = this.maxReasonableRateBytesPerSec(adapter);

          if (
            Number.isFinite(rawRx) &&
            Number.isFinite(rawTx) &&
            rawRx >= 0 &&
            rawTx >= 0 &&
            rawRx <= ceiling &&
            rawTx <= ceiling
          ) {
            rxRate = Math.round(rawRx);
            txRate = Math.round(rawTx);
          } else {
            this.logger?.warn(
              'network',
              `Rejected anomalous throughput spike on adapter "${adapter.name}" and re-baselined counters`
            );
          }
        }
      }

      this.baselines.set(adapter.id, nextBaseline);
      anyBaseline = true;

      if (rxRate !== null || txRate !== null) {
        this.pushSample(
          adapter.id,
          {
            timestamp: new Date(sampleWallMs).toISOString(),
            timestampMs: sampleWallMs,
            rxBytesPerSec: rxRate,
            txBytesPerSec: txRate,
            adapterCount: 1,
          },
          sampleWallMs
        );
      }

      if (adapter.isPhysicalActive && rxRate !== null && txRate !== null) {
        aggRx += rxRate;
        aggTx += txRate;
        aggCount += 1;
      }

      updatedAdapters.push({
        ...adapter,
        receivedBytes: stat.receivedBytes,
        sentBytes: stat.sentBytes,
        rxBytesPerSec: rxRate,
        txBytesPerSec: txRate,
      });
    }

    // Prune baselines for disconnected/removed adapters
    for (const key of this.baselines.keys()) {
      if (!activeIds.has(key)) {
        this.baselines.delete(key);
      }
    }

    const totalRxBytesPerSec = aggCount > 0 ? Math.round(aggRx) : null;
    const totalTxBytesPerSec = aggCount > 0 ? Math.round(aggTx) : null;

    this.pushSample(
      NETWORK_AGGREGATE_ADAPTER_ID,
      {
        timestamp: new Date(sampleWallMs).toISOString(),
        timestampMs: sampleWallMs,
        rxBytesPerSec: totalRxBytesPerSec,
        txBytesPerSec: totalTxBytesPerSec,
        adapterCount: aggCount,
      },
      sampleWallMs
    );

    return {
      adapters: updatedAdapters,
      totalRxBytesPerSec,
      totalTxBytesPerSec,
      warnings: parsed.warnings,
      anyBaseline,
    };
  }

  private async sampleStatsIfDue(force = false): Promise<void> {
    if (this.shuttingDown || this.platform !== 'win32') return;
    if (!this.lastSnapshot || this.lastSnapshot.source !== 'powershell') return;

    const nowMono = this.nowMonotonicMs();
    if (!force && nowMono - this.lastStatsSampleMonoMs < this.pollIntervalMs - 500) {
      return;
    }

    if (this.statsInFlight) {
      return this.statsInFlight;
    }

    const work = this.trackInFlight(this.runStatsSample());
    this.statsInFlight = work;
    try {
      await work;
    } finally {
      if (this.statsInFlight === work) {
        this.statsInFlight = null;
      }
    }
  }

  private composeWarnings(extra: string[] = []): string[] {
    const merged: string[] = [];
    for (const w of [...this.lastAdapterWarnings, ...extra]) {
      const cleaned = cleanString(w);
      if (cleaned && !merged.includes(cleaned)) merged.push(cleaned);
    }
    if (this.lastStatsWarning && !merged.includes(this.lastStatsWarning)) {
      merged.push(this.lastStatsWarning);
    }
    return merged;
  }

  private async runStatsSample(): Promise<void> {
    if (this.shuttingDown || !this.lastSnapshot || this.platform !== 'win32') return;
    const statsResult = await this.runWithAbortSignal((signal) => this.queryStats(signal));
    if (this.shuttingDown || !this.lastSnapshot) return;

    const wallMs = this.nowMs();
    const monoMs = this.nowMonotonicMs();
    this.lastStatsSampleMonoMs = monoMs;

    if (!statsResult.ok || !statsResult.data) {
      const warning = statsResult.message ?? 'Network throughput statistics query failed.';
      if (this.lastStatsWarning !== warning) {
        this.lastStatsWarning = warning;
        this.logger?.warn('network', `Network stats query failed: ${warning}`);
      }
      // Clear live rates so stale throughput is not displayed as current; do not push fake zero samples.
      this.lastSnapshot = {
        ...this.lastSnapshot,
        collectedAt: new Date(wallMs).toISOString(),
        totalRxBytesPerSec: null,
        totalTxBytesPerSec: null,
        adapters: this.lastSnapshot.adapters.map((adapter) => ({
          ...adapter,
          rxBytesPerSec: null,
          txBytesPerSec: null,
        })),
        warnings: this.composeWarnings(),
      };
      return;
    }

    const applied = this.applyStatsSample(
      this.lastSnapshot.adapters,
      statsResult.data,
      wallMs,
      monoMs
    );
    this.baselineEstablished = applied.anyBaseline;
    this.lastStatsWarning = null;

    this.lastSnapshot = {
      ...this.lastSnapshot,
      collectedAt: new Date(wallMs).toISOString(),
      baselineEstablished: this.baselineEstablished,
      totalRxBytesPerSec: applied.totalRxBytesPerSec,
      totalTxBytesPerSec: applied.totalTxBytesPerSec,
      adapters: applied.adapters,
      warnings: this.composeWarnings(applied.warnings),
    };
  }

  async getSnapshot(options?: { forceRefresh?: boolean }): Promise<NetworkSnapshot> {
    if (this.shuttingDown) {
      return (
        this.lastSnapshot ?? {
          available: false,
          running: false,
          runtime: 'electron',
          collectedAt: null,
          reason: 'Network monitoring unavailable while application shutdown is in progress.',
          powershellAvailable: false,
          source: 'none',
          pollIntervalMs: this.pollIntervalMs,
          baselineEstablished: false,
          warnings: [],
          adapterCount: 0,
          activeAdapterCount: 0,
          activePhysicalCount: 0,
          totalRxBytesPerSec: null,
          totalTxBytesPerSec: null,
          adapters: [],
        }
      );
    }

    const force = Boolean(options?.forceRefresh);
    const monoNow = this.nowMonotonicMs();
    const effectiveRefreshIntervalMs =
      this.lastSnapshot?.source === 'os-fallback'
        ? this.fallbackRetryIntervalMs
        : this.adapterRefreshIntervalMs;
    const needsAdapterRefresh =
      force ||
      !this.lastSnapshot ||
      monoNow - this.lastAdaptersRefreshMonoMs >= effectiveRefreshIntervalMs;

    if (needsAdapterRefresh) {
      if (this.snapshotInFlight) {
        return this.snapshotInFlight;
      }
      const work = this.trackInFlight(this.collectAdapterSnapshot());
      this.snapshotInFlight = work;
      try {
        const snapshot = await work;
        if (!this.shuttingDown) {
          this.lastSnapshot = snapshot;
          this.lastAdaptersRefreshMonoMs = this.nowMonotonicMs();
        }
        return snapshot;
      } finally {
        if (this.snapshotInFlight === work) {
          this.snapshotInFlight = null;
        }
      }
    }

    await this.sampleStatsIfDue(force);
    return this.lastSnapshot!;
  }

  async getHistory(
    window: TelemetryWindow = '15m',
    adapterId: string = NETWORK_AGGREGATE_ADAPTER_ID
  ): Promise<NetworkThroughputHistory> {
    const requestedAdapter = adapterId || NETWORK_AGGREGATE_ADAPTER_ID;
    const windowMs = WINDOW_MS[window];

    if (!this.shuttingDown) {
      if (!this.lastSnapshot) {
        await this.getSnapshot();
      } else {
        await this.sampleStatsIfDue();
      }
    }

    const nowWallMs = this.nowMs();
    const cutoffMs = nowWallMs - windowMs;
    const rawSeries = this.historyBuffers.get(requestedAdapter) ?? [];
    const samples = rawSeries.filter((entry) => entry.timestampMs >= cutoffMs);

    const availableAdapters: NetworkAdapterOption[] = (this.lastSnapshot?.adapters ?? []).map(
      (adapter) => ({
        id: adapter.id,
        name: adapter.name,
        kind: adapter.kind,
        isPhysicalActive: adapter.isPhysicalActive,
      })
    );

    const isAvailable =
      this.lastSnapshot !== null &&
      this.lastSnapshot.available &&
      this.lastSnapshot.source === 'powershell';

    return {
      available: isAvailable,
      running: !this.shuttingDown && isAvailable,
      runtime: 'electron',
      reason: isAvailable
        ? undefined
        : this.lastSnapshot?.source === 'os-fallback'
        ? 'Real-time receive/send rate counters require Windows network interface statistics.'
        : this.lastSnapshot?.reason,
      window,
      windowMs,
      retrievedAt: new Date(nowWallMs).toISOString(),
      pollIntervalMs: this.pollIntervalMs,
      maxBufferSamples: this.maxBufferSamples,
      adapterId: requestedAdapter,
      sampleCount: samples.length,
      samples,
      availableAdapters,
    };
  }

  private async collectAdapterSnapshot(): Promise<NetworkSnapshot> {
    const wallMs = this.nowMs();
    const collectedAt = new Date(wallMs).toISOString();
    const warnings: string[] = [];

    if (this.platform === 'win32') {
      const psResult = await this.runWithAbortSignal((signal) => this.queryAdapters(signal));
      if (this.shuttingDown) {
        return {
          available: false,
          running: false,
          runtime: 'electron',
          collectedAt,
          reason: 'Application shutdown in progress.',
          powershellAvailable: false,
          source: 'none',
          pollIntervalMs: this.pollIntervalMs,
          baselineEstablished: this.baselineEstablished,
          warnings,
          adapterCount: 0,
          activeAdapterCount: 0,
          activePhysicalCount: 0,
          totalRxBytesPerSec: null,
          totalTxBytesPerSec: null,
          adapters: [],
        };
      }

      if (psResult.ok && psResult.data) {
        const normalized = normalizePowerShellAdapters(psResult.data);
        this.lastAdapterWarnings = [...normalized.warnings];
        warnings.push(...normalized.warnings);

        let finalAdapters = normalized.adapters;
        let totalRxBytesPerSec: number | null = null;
        let totalTxBytesPerSec: number | null = null;

        // Consume inline stats returned in the single-pass PowerShell payload when present;
        // fall back to a separate queryStats() call only if inline stats were not provided.
        const hasInlineStats = Array.isArray(psResult.data.stats);
        let statsResult: PowerShellQueryResult<RawNetworkStatsPayload>;
        if (hasInlineStats) {
          statsResult = {
            ok: true,
            data: {
              capturedAt: psResult.data.capturedAt,
              source: psResult.data.statsSource,
              stats: psResult.data.stats,
              warnings: [],
            },
          };
        } else {
          statsResult = await this.runWithAbortSignal((signal) => this.queryStats(signal));
        }

        if (!this.shuttingDown && statsResult.ok && statsResult.data) {
          const sampleWallMs = this.nowMs();
          const sampleMonoMs = this.nowMonotonicMs();
          this.lastStatsSampleMonoMs = sampleMonoMs;
          const applied = this.applyStatsSample(
            normalized.adapters,
            statsResult.data,
            sampleWallMs,
            sampleMonoMs
          );
          finalAdapters = applied.adapters;
          totalRxBytesPerSec = applied.totalRxBytesPerSec;
          totalTxBytesPerSec = applied.totalTxBytesPerSec;
          this.baselineEstablished = applied.anyBaseline;
          this.lastStatsWarning = null;
          for (const w of applied.warnings) {
            if (!warnings.includes(w)) warnings.push(w);
          }
        } else if (!statsResult.ok && statsResult.message) {
          this.lastStatsWarning = statsResult.message;
          if (!warnings.includes(statsResult.message)) {
            warnings.push(statsResult.message);
          }
        }

        const activeAdapterCount = finalAdapters.filter((a) => a.status === 'up').length;
        const activePhysicalCount = finalAdapters.filter((a) => a.isPhysicalActive).length;

        return {
          available: true,
          running: !this.shuttingDown,
          runtime: 'electron',
          collectedAt,
          powershellAvailable: true,
          source: 'powershell',
          pollIntervalMs: this.pollIntervalMs,
          baselineEstablished: this.baselineEstablished,
          warnings,
          adapterCount: finalAdapters.length,
          activeAdapterCount,
          activePhysicalCount,
          totalRxBytesPerSec,
          totalTxBytesPerSec,
          adapters: finalAdapters,
        };
      }

      if (psResult.message) {
        this.lastAdapterWarnings = [psResult.message];
        warnings.push(psResult.message);
        this.logger?.warn('network', `Network adapter PowerShell fallback: ${psResult.message}`);
      }
    } else {
      warnings.push(
        'Detailed Windows adapter metadata (media type, link speed, gateway, DNS, throughput) requires Windows.'
      );
    }

    try {
      const fallbackAdapters = normalizeOsFallbackAdapters(this.getOsInterfaces());
      return {
        available: true,
        running: !this.shuttingDown,
        runtime: 'electron',
        collectedAt,
        powershellAvailable: false,
        source: 'os-fallback',
        pollIntervalMs: this.pollIntervalMs,
        baselineEstablished: false,
        warnings,
        adapterCount: fallbackAdapters.length,
        activeAdapterCount: 0,
        activePhysicalCount: 0,
        totalRxBytesPerSec: null,
        totalTxBytesPerSec: null,
        adapters: fallbackAdapters,
      };
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Unable to enumerate network interfaces.';
      warnings.push(message);
      return {
        available: false,
        running: false,
        runtime: 'electron',
        collectedAt,
        reason: message,
        powershellAvailable: false,
        source: 'none',
        pollIntervalMs: this.pollIntervalMs,
        baselineEstablished: false,
        warnings,
        adapterCount: 0,
        activeAdapterCount: 0,
        activePhysicalCount: 0,
        totalRxBytesPerSec: null,
        totalTxBytesPerSec: null,
        adapters: [],
      };
    }
  }
}
