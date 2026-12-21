import dns from 'node:dns/promises';
import net from 'node:net';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { performance } from 'node:perf_hooks';
import type {
  ActionResult,
  NetworkAdapterInfo,
  NetworkDiagnosticKind,
  NetworkDiagnosticsState,
  NetworkDnsDiagnosticResult,
  NetworkGatewayDiagnosticResult,
  NetworkGatewayTargetResult,
} from '../../../src/types/oracle';
import {
  assertNetworkDnsHostname,
  isLocalOnlyHostname,
} from '../../security/validators.js';
import type { OracleLogger } from '../../main/logger';

export const NETWORK_DIAGNOSTIC_TIMEOUT_MS = 4000;
export const NETWORK_GATEWAY_PING_TIMEOUT_MS = 2000;
export const NETWORK_DIAGNOSTIC_COOLDOWN_MS = 2000;
export const NETWORK_MAX_GATEWAY_TARGETS = 4;
export const NETWORK_MAX_CONCURRENT_OS_RESOLVERS = 3;

const DNS_DISCLOSURE =
  'Querying a DNS hostname uses your system DNS resolver and may send a lookup outside this device. Note: canceling an in-flight check aborts the operation in ORACLE, but the underlying OS resolver syscall (getaddrinfo) runs to completion in libuv.';

const GATEWAY_NOTE =
  'Gateway checks use a single ICMP echo request derived from active adapter inventory. Routers and firewalls frequently block ICMP ping, so a timeout does not prove the network is offline.';

export interface DnsProbeResult {
  addresses: string[];
  latencyMs: number;
}

export interface GatewayProbeResult {
  status: 'ok' | 'timeout' | 'unreachable' | 'error' | 'cancelled';
  latencyMs: number | null;
  message: string;
}

export interface NetworkDiagnosticsServiceOptions {
  logger?: OracleLogger;
  platform?: NodeJS.Platform;
  timeoutMs?: number;
  cooldownMs?: number;
  maxConcurrentOsResolvers?: number;
  getAdapters: () => Promise<NetworkAdapterInfo[]> | NetworkAdapterInfo[];
  getLocalOnlyMode: () => boolean;
  pingPath?: string;
  dnsProbe?: (hostname: string, signal: AbortSignal) => Promise<DnsProbeResult>;
  gatewayProbe?: (
    gatewayIp: string,
    family: 'IPv4' | 'IPv6',
    signal: AbortSignal
  ) => Promise<GatewayProbeResult>;
  auditLog?: (entry: { kind: NetworkDiagnosticKind; status: string; code: string }) => void;
  nowMs?: () => number;
  nowMonotonicMs?: () => number;
}

export function resolveWindowsPingPath(systemRoot = process.env.SystemRoot): string {
  const root = (systemRoot && systemRoot.trim()) || 'C:\\Windows';
  const safeRoot = /^[a-zA-Z]:\\(?:[a-zA-Z0-9._() -]+\\?)*$/.test(root)
    ? root
    : 'C:\\Windows';
  return path.win32.join(safeRoot, 'System32', 'ping.exe');
}

export function parseWindowsPingLatencyMs(stdout: string): number | null {
  if (!stdout) return null;
  if (/[<]\s*1\s*ms/i.test(stdout)) {
    return 0.5;
  }
  const match = stdout.match(/=\s*(\d+(?:\.\d+)?)\s*ms/i);
  if (!match) return null;
  const val = Number(match[1]);
  return Number.isFinite(val) && val >= 0 ? Math.round(val * 10) / 10 : null;
}

export function defaultDnsProbe(
  hostname: string,
  signal: AbortSignal,
  timeoutMs: number,
  onUnderlyingSettled?: () => void
): Promise<DnsProbeResult> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      onUnderlyingSettled?.();
      const err = new Error('DNS diagnostic cancelled.');
      err.name = 'AbortError';
      reject(err);
      return;
    }

    const startMono = performance.now();
    let settled = false;

    const onAbort = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      const err = new Error('DNS diagnostic cancelled.');
      err.name = 'AbortError';
      reject(err);
    };

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      signal.removeEventListener('abort', onAbort);
      const err = new Error(`DNS lookup timed out after ${timeoutMs}ms.`);
      err.name = 'TimeoutError';
      reject(err);
    }, timeoutMs);

    signal.addEventListener('abort', onAbort, { once: true });

    dns
      .lookup(hostname, { all: true, verbatim: true })
      .then((records) => {
        onUnderlyingSettled?.();
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        signal.removeEventListener('abort', onAbort);
        const latencyMs = Math.max(0, Math.round((performance.now() - startMono) * 10) / 10);
        const unique = Array.from(
          new Set(records.map((r) => r.address).filter((addr) => net.isIP(addr) !== 0))
        );
        resolve({ addresses: unique, latencyMs });
      })
      .catch((error: unknown) => {
        onUnderlyingSettled?.();
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        signal.removeEventListener('abort', onAbort);
        reject(error);
      });
  });
}

export function defaultGatewayProbe(
  gatewayIp: string,
  family: 'IPv4' | 'IPv6',
  signal: AbortSignal,
  timeoutMs: number,
  pingPath = resolveWindowsPingPath()
): Promise<GatewayProbeResult> {
  const ipVersion = net.isIP(gatewayIp);
  if (ipVersion === 0) {
    return Promise.resolve({
      status: 'error',
      latencyMs: null,
      message: 'Gateway address failed IP validation.',
    });
  }

  if (signal.aborted) {
    return Promise.resolve({
      status: 'cancelled',
      latencyMs: null,
      message: 'Gateway check cancelled.',
    });
  }

  const waitMs = Math.max(500, Math.min(3000, Math.floor(timeoutMs)));
  const args =
    family === 'IPv6'
      ? ['-6', '-n', '1', '-w', String(waitMs), gatewayIp]
      : ['-n', '1', '-w', String(waitMs), gatewayIp];

  return new Promise((resolve) => {
    const startMono = performance.now();
    execFile(
      pingPath,
      args,
      {
        windowsHide: true,
        timeout: waitMs + 1000,
        maxBuffer: 128 * 1024,
        encoding: 'utf8',
        signal,
      },
      (error, stdout) => {
        if (signal.aborted) {
          resolve({
            status: 'cancelled',
            latencyMs: null,
            message: 'Gateway check cancelled.',
          });
          return;
        }

        const errCode = (error as NodeJS.ErrnoException | null)?.code;
        if (errCode === 'ENOENT' || (error as any)?.syscall === 'spawn') {
          resolve({
            status: 'error',
            latencyMs: null,
            message: 'Windows ping utility could not be located or spawned in System32.',
          });
          return;
        }

        const isKilled = Boolean((error as NodeJS.ErrnoException & { killed?: boolean })?.killed);
        const out = typeof stdout === 'string' ? stdout : '';

        // Check for unreachable across multiple Windows localization patterns
        const hasUnreachable =
          /unreachable|inaccessible|nicht erreichbar|non joignable|inaccesible|destination.*host.*unreachable/i.test(
            out
          );

        // Even with exit code 0, Destination Host Unreachable might be returned
        if (hasUnreachable) {
          resolve({
            status: 'unreachable',
            latencyMs: null,
            message: 'Default gateway reported unreachable.',
          });
          return;
        }

        // Check for valid ICMP Echo Reply (TTL= is present in all Windows language editions on valid reply)
        const hasTtl = /TTL=\d+/i.test(out);
        if (!error && hasTtl) {
          const parsedLatency = parseWindowsPingLatencyMs(out);
          const fallbackLatency = Math.round((performance.now() - startMono) * 10) / 10;
          resolve({
            status: 'ok',
            latencyMs: parsedLatency ?? fallbackLatency,
            message: 'Gateway responded to ICMP echo request.',
          });
          return;
        }

        // Process was killed due to timeout or timed out in output
        if (
          isKilled ||
          /timed out|zeitüberschreitung|délai.*dépassé|tiempo de espera agotado|100% (loss|verlust|perte|perdidos)/i.test(
            out
          )
        ) {
          resolve({
            status: 'timeout',
            latencyMs: null,
            message:
              'No ICMP response (timeout). Firewalls or routers may block ping; this does not prove the network is offline.',
          });
          return;
        }

        // Conservative fallback: if exit code 0 but no TTL found (malformed or unknown language output)
        if (!error) {
          resolve({
            status: 'unreachable',
            latencyMs: null,
            message: 'Gateway response did not contain a valid ICMP Echo Reply with TTL.',
          });
          return;
        }

        // General non-zero exit code fallback without specific unreachable string
        resolve({
          status: 'timeout',
          latencyMs: null,
          message:
            'No ICMP response received. Routers or firewalls commonly block ping requests.',
        });
      }
    );
  });
}

export class NetworkDiagnosticsService {
  private readonly logger?: OracleLogger;
  private readonly platform: NodeJS.Platform;
  private readonly timeoutMs: number;
  private readonly cooldownMs: number;
  private readonly maxConcurrentOsResolvers: number;
  private readonly getAdapters: () => Promise<NetworkAdapterInfo[]> | NetworkAdapterInfo[];
  private readonly getLocalOnlyMode: () => boolean;
  private readonly dnsProbe: (
    hostname: string,
    signal: AbortSignal,
    releaseSlot: () => void
  ) => Promise<DnsProbeResult>;
  private readonly gatewayProbe: (
    gatewayIp: string,
    family: 'IPv4' | 'IPv6',
    signal: AbortSignal
  ) => Promise<GatewayProbeResult>;
  private readonly auditLog?: (entry: {
    kind: NetworkDiagnosticKind;
    status: string;
    code: string;
  }) => void;
  private readonly nowMs: () => number;
  private readonly nowMonotonicMs: () => number;

  private shuttingDown = false;
  private activeKind: NetworkDiagnosticKind | null = null;
  private activeController: AbortController | null = null;
  private activePromise: Promise<unknown> | null = null;
  private lastCompletedMonoByKind: Partial<Record<NetworkDiagnosticKind, number>> = {};
  private activeOsResolvers = 0;

  private lastDnsResult: NetworkDnsDiagnosticResult | null = null;
  private lastGatewayResult: NetworkGatewayDiagnosticResult | null = null;

  constructor(options: NetworkDiagnosticsServiceOptions) {
    this.logger = options.logger;
    this.platform = options.platform ?? process.platform;
    this.timeoutMs = Math.max(
      500,
      Math.min(10_000, Math.floor(options.timeoutMs ?? NETWORK_DIAGNOSTIC_TIMEOUT_MS))
    );
    this.cooldownMs = Math.max(0, Math.floor(options.cooldownMs ?? NETWORK_DIAGNOSTIC_COOLDOWN_MS));
    this.maxConcurrentOsResolvers = Math.max(
      1,
      Math.min(8, Math.floor(options.maxConcurrentOsResolvers ?? NETWORK_MAX_CONCURRENT_OS_RESOLVERS))
    );
    this.getAdapters = options.getAdapters;
    this.getLocalOnlyMode = options.getLocalOnlyMode;

    const customDns = options.dnsProbe;
    this.dnsProbe = customDns
      ? async (hostname, signal, releaseSlot) => {
          try {
            return await customDns(hostname, signal);
          } finally {
            releaseSlot();
          }
        }
      : (hostname, signal, releaseSlot) =>
          defaultDnsProbe(hostname, signal, this.timeoutMs, releaseSlot);

    const pingExec = options.pingPath ?? resolveWindowsPingPath();
    this.gatewayProbe =
      options.gatewayProbe ??
      ((ip, family, signal) =>
        defaultGatewayProbe(
          ip,
          family,
          signal,
          Math.min(this.timeoutMs, NETWORK_GATEWAY_PING_TIMEOUT_MS),
          pingExec
        ));
    this.auditLog = options.auditLog;
    this.nowMs = options.nowMs ?? (() => Date.now());
    this.nowMonotonicMs = options.nowMonotonicMs ?? (() => performance.now());
  }

  beginShutdown(): void {
    this.shuttingDown = true;
    this.cancelActive();
  }

  async drainPendingOperations(): Promise<void> {
    if (this.activePromise) {
      await Promise.allSettled([this.activePromise]);
    }
  }

  getState(): NetworkDiagnosticsState {
    return {
      running: this.activeKind !== null,
      activeKind: this.activeKind,
      lastDnsResult: this.lastDnsResult,
      lastGatewayResult: this.lastGatewayResult,
    };
  }

  getLastResults(): {
    dns: NetworkDnsDiagnosticResult | null;
    gateway: NetworkGatewayDiagnosticResult | null;
  } {
    return {
      dns: this.lastDnsResult,
      gateway: this.lastGatewayResult,
    };
  }

  cancelActive(): ActionResult {
    if (!this.activeController || !this.activeKind) {
      return { ok: false, code: 'NO_ACTIVE_DIAGNOSTIC', message: 'No diagnostic is currently running.' };
    }
    const kind = this.activeKind;
    this.activeController.abort();
    return { ok: true, code: 'CANCELLED', message: `Cancelled active ${kind} diagnostic.` };
  }

  private safeAudit(kind: NetworkDiagnosticKind, status: string, code: string): void {
    this.logger?.info('network', `Diagnostic ${kind}: status=${status} code=${code}`);
    try {
      this.auditLog?.({ kind, status, code });
    } catch {
      // Never fail diagnostic operation if audit logging fails
    }
  }

  private isOnCooldown(kind: NetworkDiagnosticKind): number {
    const last = this.lastCompletedMonoByKind[kind];
    if (last === undefined || this.cooldownMs === 0) return 0;
    const elapsed = this.nowMonotonicMs() - last;
    if (elapsed < this.cooldownMs) {
      return Math.ceil(this.cooldownMs - elapsed);
    }
    return 0;
  }

  async runDnsDiagnostic(rawHostname: unknown): Promise<NetworkDnsDiagnosticResult> {
    const testedAt = new Date(this.nowMs()).toISOString();
    const startMono = this.nowMonotonicMs();

    if (this.shuttingDown) {
      return {
        ok: false,
        available: false,
        runtime: 'electron',
        code: 'SHUTDOWN_IN_PROGRESS',
        status: 'unavailable',
        hostname: '',
        resolvedAddresses: [],
        latencyMs: null,
        testedAt,
        durationMs: 0,
        message: 'DNS diagnostic rejected because application shutdown is in progress.',
        disclosure: DNS_DISCLOSURE,
      };
    }

    let hostname: string;
    try {
      hostname = assertNetworkDnsHostname(rawHostname);
    } catch (error) {
      return {
        ok: false,
        available: true,
        runtime: 'electron',
        code: 'INVALID_INPUT',
        status: 'error',
        hostname: '',
        resolvedAddresses: [],
        latencyMs: null,
        testedAt,
        durationMs: 0,
        message: error instanceof Error ? error.message : 'Invalid DNS hostname.',
        disclosure: DNS_DISCLOSURE,
      };
    }

    if (this.getLocalOnlyMode() && !isLocalOnlyHostname(hostname)) {
      const blocked: NetworkDnsDiagnosticResult = {
        ok: false,
        available: true,
        runtime: 'electron',
        code: 'LOCAL_ONLY_BLOCKED',
        status: 'blocked',
        hostname,
        resolvedAddresses: [],
        latencyMs: null,
        testedAt,
        durationMs: 0,
        message:
          'Public-domain DNS probes are disabled while Local-only mode is enabled in Settings → Privacy. Use a local hostname (.local / localhost) or disable Local-only mode to run public DNS checks.',
        disclosure: DNS_DISCLOSURE,
        localOnlyBlocked: true,
      };
      this.lastDnsResult = blocked;
      this.safeAudit('dns', blocked.status, blocked.code);
      return blocked;
    }

    if (this.activeKind !== null) {
      return {
        ok: false,
        available: true,
        runtime: 'electron',
        code: 'BUSY',
        status: 'busy',
        hostname,
        resolvedAddresses: [],
        latencyMs: null,
        testedAt,
        durationMs: 0,
        message: `Another diagnostic (${this.activeKind}) is already running. Wait or cancel it first.`,
        disclosure: DNS_DISCLOSURE,
      };
    }

    const remainingCooldown = this.isOnCooldown('dns');
    if (remainingCooldown > 0) {
      return {
        ok: false,
        available: true,
        runtime: 'electron',
        code: 'COOLDOWN',
        status: 'busy',
        hostname,
        resolvedAddresses: [],
        latencyMs: null,
        testedAt,
        durationMs: 0,
        message: `Please wait ${Math.max(1, Math.ceil(remainingCooldown / 1000))}s before repeating a DNS check.`,
        disclosure: DNS_DISCLOSURE,
      };
    }

    // Synchronous single-flight reservation before any async work
    const controller = new AbortController();
    this.activeKind = 'dns';
    this.activeController = controller;

    const work = (async (): Promise<NetworkDnsDiagnosticResult> => {
      try {
        // Immediate shutdown/abort check right before external DNS call
        if (this.shuttingDown || controller.signal.aborted) {
          const cancelled: NetworkDnsDiagnosticResult = {
            ok: false,
            available: !this.shuttingDown,
            runtime: 'electron',
            code: this.shuttingDown ? 'SHUTDOWN_IN_PROGRESS' : 'CANCELLED',
            status: 'cancelled',
            hostname,
            resolvedAddresses: [],
            latencyMs: null,
            testedAt,
            durationMs: Math.round(this.nowMonotonicMs() - startMono),
            message: this.shuttingDown
              ? 'DNS diagnostic aborted due to application shutdown.'
              : 'DNS diagnostic cancelled.',
            disclosure: DNS_DISCLOSURE,
          };
          this.lastDnsResult = cancelled;
          return cancelled;
        }

        if (this.activeOsResolvers >= this.maxConcurrentOsResolvers) {
          return {
            ok: false,
            available: true,
            runtime: 'electron',
            code: 'BUSY',
            status: 'busy',
            hostname,
            resolvedAddresses: [],
            latencyMs: null,
            testedAt,
            durationMs: Math.max(0, Math.round(this.nowMonotonicMs() - startMono)),
            message:
              'Too many DNS lookups are still settling in the operating system resolver. Please wait a moment and try again.',
            disclosure: DNS_DISCLOSURE,
          };
        }

        // Reserve OS resolver slot atomically before invoking libuv getaddrinfo
        this.activeOsResolvers += 1;
        let slotReleased = false;
        const releaseSlot = () => {
          if (slotReleased) return;
          slotReleased = true;
          this.activeOsResolvers = Math.max(0, this.activeOsResolvers - 1);
        };

        const res = await this.dnsProbe(hostname, controller.signal, releaseSlot);
        const durationMs = Math.max(0, Math.round(this.nowMonotonicMs() - startMono));

        const result: NetworkDnsDiagnosticResult = {
          ok: res.addresses.length > 0,
          available: true,
          runtime: 'electron',
          code: res.addresses.length > 0 ? 'OK' : 'DNS_FAILED',
          status: res.addresses.length > 0 ? 'ok' : 'error',
          hostname,
          resolvedAddresses: res.addresses,
          latencyMs: res.latencyMs,
          testedAt,
          durationMs,
          message:
            res.addresses.length > 0
              ? `Resolved ${hostname} to ${res.addresses.length} address${res.addresses.length === 1 ? '' : 'es'}.`
              : `No addresses returned for ${hostname}.`,
          disclosure: DNS_DISCLOSURE,
        };
        this.lastDnsResult = result;
        this.safeAudit('dns', result.status, result.code);
        return result;
      } catch (error) {
        const durationMs = Math.max(0, Math.round(this.nowMonotonicMs() - startMono));
        const errName = error instanceof Error ? error.name : '';
        const errMsg = error instanceof Error ? error.message : 'DNS resolution failed.';

        let code: NetworkDnsDiagnosticResult['code'] = 'DNS_FAILED';
        let status: NetworkDnsDiagnosticResult['status'] = 'error';
        let message = `DNS lookup failed: ${errMsg}`;

        if (this.shuttingDown) {
          code = 'SHUTDOWN_IN_PROGRESS';
          status = 'cancelled';
          message = 'DNS diagnostic aborted due to application shutdown.';
        } else if (controller.signal.aborted || errName === 'AbortError') {
          code = 'CANCELLED';
          status = 'cancelled';
          message = 'DNS diagnostic was cancelled.';
        } else if (errName === 'TimeoutError' || /timed out/i.test(errMsg)) {
          code = 'TIMEOUT';
          status = 'timeout';
          message = `DNS lookup timed out after ${this.timeoutMs}ms.`;
        }

        const result: NetworkDnsDiagnosticResult = {
          ok: false,
          available: !this.shuttingDown,
          runtime: 'electron',
          code,
          status,
          hostname,
          resolvedAddresses: [],
          latencyMs: null,
          testedAt,
          durationMs,
          message,
          disclosure: DNS_DISCLOSURE,
        };
        this.lastDnsResult = result;
        this.safeAudit('dns', result.status, result.code);
        return result;
      } finally {
        this.lastCompletedMonoByKind.dns = this.nowMonotonicMs();
        if (this.activeController === controller) {
          this.activeController = null;
          this.activeKind = null;
          this.activePromise = null;
        }
      }
    })();

    this.activePromise = work;
    return work;
  }

  async runGatewayDiagnostic(): Promise<NetworkGatewayDiagnosticResult> {
    const testedAt = new Date(this.nowMs()).toISOString();
    const startMono = this.nowMonotonicMs();

    if (this.shuttingDown) {
      return {
        ok: false,
        available: false,
        runtime: 'electron',
        code: 'SHUTDOWN_IN_PROGRESS',
        status: 'unavailable',
        targets: [],
        testedAt,
        durationMs: 0,
        message: 'Gateway diagnostic rejected because application shutdown is in progress.',
        note: GATEWAY_NOTE,
      };
    }

    if (this.platform !== 'win32') {
      return {
        ok: false,
        available: false,
        runtime: 'electron',
        code: 'WINDOWS_ONLY',
        status: 'unavailable',
        targets: [],
        testedAt,
        durationMs: 0,
        message: 'Gateway ICMP reachability checks require the Windows desktop runtime.',
        note: GATEWAY_NOTE,
      };
    }

    if (this.activeKind !== null) {
      return {
        ok: false,
        available: true,
        runtime: 'electron',
        code: 'BUSY',
        status: 'busy',
        targets: [],
        testedAt,
        durationMs: 0,
        message: `Another diagnostic (${this.activeKind}) is already running. Wait or cancel it first.`,
        note: GATEWAY_NOTE,
      };
    }

    const remainingCooldown = this.isOnCooldown('gateway');
    if (remainingCooldown > 0) {
      return {
        ok: false,
        available: true,
        runtime: 'electron',
        code: 'COOLDOWN',
        status: 'busy',
        targets: [],
        testedAt,
        durationMs: 0,
        message: `Please wait ${Math.max(1, Math.ceil(remainingCooldown / 1000))}s before repeating a gateway check.`,
        note: GATEWAY_NOTE,
      };
    }

    // Synchronous single-flight reservation before awaiting adapter inventory
    const controller = new AbortController();
    this.activeKind = 'gateway';
    this.activeController = controller;

    const work = (async (): Promise<NetworkGatewayDiagnosticResult> => {
      try {
        const adapters = await this.getAdapters();

        // Final shutdown/cancel check immediately before probing gateways
        if (this.shuttingDown || controller.signal.aborted) {
          const cancelled: NetworkGatewayDiagnosticResult = {
            ok: false,
            available: !this.shuttingDown,
            runtime: 'electron',
            code: this.shuttingDown ? 'SHUTDOWN_IN_PROGRESS' : 'CANCELLED',
            status: 'cancelled',
            targets: [],
            testedAt,
            durationMs: Math.round(this.nowMonotonicMs() - startMono),
            message: this.shuttingDown
              ? 'Gateway diagnostic aborted due to application shutdown.'
              : 'Gateway diagnostic cancelled.',
            note: GATEWAY_NOTE,
          };
          this.lastGatewayResult = cancelled;
          return cancelled;
        }

        // Derive gateway candidates strictly from main-process adapter inventory
        const candidates: Array<{ gatewayIp: string; family: 'IPv4' | 'IPv6'; adapterName: string }> = [];
        const seen = new Set<string>();

        for (const adapter of adapters) {
          if (adapter.status !== 'up' || adapter.kind === 'loopback') continue;
          for (const rawGw of adapter.gateways) {
            const trimmed = rawGw.trim();
            const familyVersion = net.isIP(trimmed);
            if (familyVersion !== 4 && familyVersion !== 6) continue;
            if (seen.has(trimmed)) continue;
            seen.add(trimmed);
            candidates.push({
              gatewayIp: trimmed,
              family: familyVersion === 4 ? 'IPv4' : 'IPv6',
              adapterName: adapter.name,
            });
            if (candidates.length >= NETWORK_MAX_GATEWAY_TARGETS) break;
          }
          if (candidates.length >= NETWORK_MAX_GATEWAY_TARGETS) break;
        }

        if (candidates.length === 0) {
          const noGw: NetworkGatewayDiagnosticResult = {
            ok: false,
            available: true,
            runtime: 'electron',
            code: 'NO_GATEWAY',
            status: 'unavailable',
            targets: [],
            testedAt,
            durationMs: Math.max(0, Math.round(this.nowMonotonicMs() - startMono)),
            message: 'No default gateway addresses were reported by active network adapters.',
            note: GATEWAY_NOTE,
          };
          this.lastGatewayResult = noGw;
          this.safeAudit('gateway', noGw.status, noGw.code);
          return noGw;
        }

        const targets: NetworkGatewayTargetResult[] = [];
        let wasCancelled = false;

        for (const candidate of candidates) {
          if (this.shuttingDown || controller.signal.aborted) {
            wasCancelled = true;
            break;
          }
          const probe = await this.gatewayProbe(
            candidate.gatewayIp,
            candidate.family,
            controller.signal
          );
          if (probe.status === 'cancelled' || controller.signal.aborted || this.shuttingDown) {
            wasCancelled = true;
            break;
          }
          targets.push({
            gatewayIp: candidate.gatewayIp,
            family: candidate.family,
            adapterName: candidate.adapterName,
            status: probe.status,
            latencyMs: probe.latencyMs,
            message: probe.message,
          });
        }

        const durationMs = Math.max(0, Math.round(this.nowMonotonicMs() - startMono));

        if (wasCancelled) {
          const cancelled: NetworkGatewayDiagnosticResult = {
            ok: false,
            available: !this.shuttingDown,
            runtime: 'electron',
            code: this.shuttingDown ? 'SHUTDOWN_IN_PROGRESS' : 'CANCELLED',
            status: 'cancelled',
            targets,
            testedAt,
            durationMs,
            message: this.shuttingDown
              ? 'Gateway diagnostic aborted due to application shutdown.'
              : 'Gateway diagnostic cancelled.',
            note: GATEWAY_NOTE,
          };
          this.lastGatewayResult = cancelled;
          this.safeAudit('gateway', cancelled.status, cancelled.code);
          return cancelled;
        }

        const respondedCount = targets.filter((t) => t.status === 'ok').length;
        const anyTimeout = targets.some((t) => t.status === 'timeout');
        const overallStatus: NetworkGatewayDiagnosticResult['status'] =
          respondedCount > 0 ? 'ok' : anyTimeout ? 'timeout' : 'unreachable';
        const overallCode: NetworkGatewayDiagnosticResult['code'] =
          respondedCount > 0 ? 'OK' : anyTimeout ? 'TIMEOUT' : 'EXEC_FAILED';
        const message =
          respondedCount > 0
            ? `${respondedCount} of ${targets.length} default gateway${targets.length === 1 ? '' : 's'} responded to ICMP echo.`
            : anyTimeout
            ? 'No ICMP echo response received from the default gateway. Firewalls or routers commonly block ping; this does not prove the network is offline.'
            : 'Default gateway reported unreachable.';

        const result: NetworkGatewayDiagnosticResult = {
          ok: respondedCount > 0,
          available: true,
          runtime: 'electron',
          code: overallCode,
          status: overallStatus,
          targets,
          testedAt,
          durationMs,
          message,
          note: GATEWAY_NOTE,
        };
        this.lastGatewayResult = result;
        this.safeAudit('gateway', result.status, result.code);
        return result;
      } finally {
        this.lastCompletedMonoByKind.gateway = this.nowMonotonicMs();
        if (this.activeController === controller) {
          this.activeController = null;
          this.activeKind = null;
          this.activePromise = null;
        }
      }
    })();

    this.activePromise = work;
    return work;
  }
}
