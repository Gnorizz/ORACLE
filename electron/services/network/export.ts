import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type {
  NetworkDnsDiagnosticResult,
  NetworkExportFormat,
  NetworkExportOptions,
  NetworkExportPreview,
  NetworkExportResult,
  NetworkGatewayDiagnosticResult,
  NetworkSnapshot,
  NetworkThroughputHistory,
} from '../../../src/types/oracle';
import { assertNetworkExportOptions } from '../../security/validators.js';

export const NETWORK_EXPORT_MAX_BYTES = 512 * 1024; // 512 KiB safety ceiling

export function sanitizeTxtField(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.replace(/[\r\n\x00-\x1f\x7f]/g, ' ').replace(/\s+/g, ' ').trim();
}

export function redactMacAddress(mac: string | null): string | null {
  if (!mac) return null;
  const parts = mac.split(/[:-]/);
  if (parts.length !== 6) return '[REDACTED_MAC]';
  return `${parts[0].toUpperCase()}:${parts[1].toUpperCase()}:${parts[2].toUpperCase()}:**:**:**`;
}

export function redactIpAddress(ip: string): string {
  const trimmed = ip.trim();
  if (!trimmed) return '[REDACTED_IP]';
  if (trimmed === '::1') return '::1';
  if (trimmed.includes(':')) {
    const firstSegment = trimmed.split(':').filter(Boolean)[0] ?? 'ip6';
    return `${firstSegment}::****`;
  }
  const parts = trimmed.split('.');
  if (parts.length === 4) {
    return `${parts[0]}.${parts[1]}.x.x`;
  }
  return '[REDACTED_IP]';
}

export function redactHostname(hostname: string | null | undefined): string | null {
  if (!hostname || hostname.trim().length === 0) return null;
  return '[REDACTED_HOST]';
}

function summarizeThroughput(history: NetworkThroughputHistory | null) {
  if (!history || history.samples.length === 0) {
    return {
      window: history?.window ?? null,
      adapterId: history?.adapterId ?? null,
      sampleCount: 0,
      latestRxBytesPerSec: null,
      latestTxBytesPerSec: null,
      avgRxBytesPerSec: null,
      avgTxBytesPerSec: null,
      peakRxBytesPerSec: null,
      peakTxBytesPerSec: null,
    };
  }

  let latestRx: number | null = null;
  let latestTx: number | null = null;
  let rxSum = 0;
  let rxCount = 0;
  let txSum = 0;
  let txCount = 0;
  let peakRx: number | null = null;
  let peakTx: number | null = null;

  for (const s of history.samples) {
    if (s.rxBytesPerSec !== null && Number.isFinite(s.rxBytesPerSec)) {
      latestRx = s.rxBytesPerSec;
      rxSum += s.rxBytesPerSec;
      rxCount += 1;
      if (peakRx === null || s.rxBytesPerSec > peakRx) peakRx = s.rxBytesPerSec;
    }
    if (s.txBytesPerSec !== null && Number.isFinite(s.txBytesPerSec)) {
      latestTx = s.txBytesPerSec;
      txSum += s.txBytesPerSec;
      txCount += 1;
      if (peakTx === null || s.txBytesPerSec > peakTx) peakTx = s.txBytesPerSec;
    }
  }

  return {
    window: history.window,
    adapterId: history.adapterId,
    sampleCount: history.sampleCount,
    latestRxBytesPerSec: latestRx,
    latestTxBytesPerSec: latestTx,
    avgRxBytesPerSec: rxCount > 0 ? Math.round(rxSum / rxCount) : null,
    avgTxBytesPerSec: txCount > 0 ? Math.round(txSum / txCount) : null,
    peakRxBytesPerSec: peakRx,
    peakTxBytesPerSec: peakTx,
  };
}

function buildRedactedDnsMessage(dnsResult: NetworkDnsDiagnosticResult): string {
  if (dnsResult.ok) {
    const count = dnsResult.resolvedAddresses.length;
    return `Resolved [REDACTED_HOST] to ${count} address${count === 1 ? '' : 'es'}.`;
  }
  if (dnsResult.code === 'LOCAL_ONLY_BLOCKED') {
    return 'Public-domain DNS probe blocked by Local-only mode in Settings → Privacy.';
  }
  if (dnsResult.code === 'TIMEOUT') {
    return 'DNS lookup timed out.';
  }
  if (dnsResult.code === 'CANCELLED') {
    return 'DNS diagnostic was cancelled.';
  }
  if (dnsResult.code === 'SHUTDOWN_IN_PROGRESS') {
    return 'DNS diagnostic aborted due to application shutdown.';
  }
  if (dnsResult.code === 'INVALID_INPUT') {
    return 'DNS lookup rejected due to invalid hostname input.';
  }
  return 'DNS resolution failed.';
}

function buildRedactedGatewayMessage(gwResult: NetworkGatewayDiagnosticResult): string {
  if (gwResult.ok) {
    const count = gwResult.targets.filter((t) => t.status === 'ok').length;
    return `${count} of ${gwResult.targets.length} default gateway${
      gwResult.targets.length === 1 ? '' : 's'
    } responded to ICMP echo.`;
  }
  if (gwResult.status === 'timeout') {
    return 'No ICMP echo response received from the default gateway. Routers or firewalls commonly block ping.';
  }
  if (gwResult.status === 'unreachable') {
    return 'Default gateway reported unreachable.';
  }
  if (gwResult.status === 'cancelled') {
    return 'Gateway check was cancelled.';
  }
  if (gwResult.code === 'SHUTDOWN_IN_PROGRESS') {
    return 'Gateway diagnostic aborted due to application shutdown.';
  }
  return 'Default gateway reachability check completed.';
}

function buildSanitizedModel(input: {
  hostname: string;
  generatedAt: string;
  snapshot: NetworkSnapshot;
  history: NetworkThroughputHistory | null;
  lastDnsResult: NetworkDnsDiagnosticResult | null;
  lastGatewayResult: NetworkGatewayDiagnosticResult | null;
  redactIdentifiers: boolean;
}) {
  const { redactIdentifiers, snapshot, history, lastDnsResult, lastGatewayResult } = input;

  const adapters = snapshot.adapters.map((adapter, idx) => ({
    name: redactIdentifiers
      ? `${adapter.kind.toUpperCase()} Adapter ${idx + 1}`
      : adapter.name,
    description: redactIdentifiers
      ? adapter.kind !== 'other'
        ? `${adapter.kind} adapter`
        : null
      : adapter.description,
    kind: adapter.kind,
    status: adapter.status,
    isVirtual: adapter.isVirtual,
    isPhysicalActive: adapter.isPhysicalActive,
    linkSpeedBps: adapter.linkSpeedBps,
    macAddress: redactIdentifiers ? redactMacAddress(adapter.macAddress) : adapter.macAddress,
    ipv4Addresses: adapter.ipv4Addresses.map((ip) =>
      redactIdentifiers ? redactIpAddress(ip.address) : ip.cidr ?? ip.address
    ),
    ipv6Addresses: adapter.ipv6Addresses.map((ip) =>
      redactIdentifiers ? redactIpAddress(ip.address) : ip.cidr ?? ip.address
    ),
    gateways: adapter.gateways.map((gw) => (redactIdentifiers ? redactIpAddress(gw) : gw)),
    dnsServers: adapter.dnsServers.map((dns) => (redactIdentifiers ? redactIpAddress(dns) : dns)),
    rxBytesPerSec: adapter.rxBytesPerSec,
    txBytesPerSec: adapter.txBytesPerSec,
  }));

  const dnsResult = lastDnsResult
    ? {
        testedAt: lastDnsResult.testedAt,
        status: lastDnsResult.status,
        code: lastDnsResult.code,
        hostname: redactIdentifiers
          ? redactHostname(lastDnsResult.hostname)
          : lastDnsResult.hostname,
        resolvedAddresses: lastDnsResult.resolvedAddresses.map((addr) =>
          redactIdentifiers ? redactIpAddress(addr) : addr
        ),
        latencyMs: lastDnsResult.latencyMs,
        message: redactIdentifiers
          ? buildRedactedDnsMessage(lastDnsResult)
          : lastDnsResult.message,
      }
    : null;

  const gatewayResult = lastGatewayResult
    ? {
        testedAt: lastGatewayResult.testedAt,
        status: lastGatewayResult.status,
        code: lastGatewayResult.code,
        message: redactIdentifiers
          ? buildRedactedGatewayMessage(lastGatewayResult)
          : lastGatewayResult.message,
        targets: lastGatewayResult.targets.map((t, idx) => ({
          adapterName: redactIdentifiers ? `Interface ${idx + 1}` : t.adapterName,
          family: t.family,
          gatewayIp: redactIdentifiers ? redactIpAddress(t.gatewayIp) : t.gatewayIp,
          status: t.status,
          latencyMs: t.latencyMs,
        })),
      }
    : null;

  const warnings = redactIdentifiers
    ? snapshot.warnings.length > 0
      ? ['Diagnostic warnings were reported during collection (specific hardware details omitted for privacy).']
      : []
    : snapshot.warnings;

  return {
    schema: 'oracle.network.diagnostic-summary.v1',
    generatedAt: input.generatedAt,
    redactIdentifiers,
    host: {
      hostname: redactIdentifiers ? redactHostname(input.hostname) : input.hostname,
      source: snapshot.source,
      powershellAvailable: snapshot.powershellAvailable,
    },
    throughputSummary: summarizeThroughput(history),
    currentTotals: {
      adapterCount: snapshot.adapterCount,
      activeAdapterCount: snapshot.activeAdapterCount,
      activePhysicalCount: snapshot.activePhysicalCount,
      totalRxBytesPerSec: snapshot.totalRxBytesPerSec,
      totalTxBytesPerSec: snapshot.totalTxBytesPerSec,
    },
    adapters,
    diagnostics: {
      dns: dnsResult,
      gateway: gatewayResult,
    },
    warnings,
    securityNotice:
      'Read-only diagnostic summary exported by ORACLE. No packet payloads or traffic contents are captured.',
  };
}

function formatRate(val: number | null): string {
  if (val === null || !Number.isFinite(val)) return 'Unavailable';
  if (val < 1024) return `${Math.round(val)} B/s`;
  const kb = val / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB/s`;
  return `${(kb / 1024).toFixed(2)} MB/s`;
}

function renderTxtSummary(model: ReturnType<typeof buildSanitizedModel>): string {
  const lines: string[] = [];
  lines.push('ORACLE Network Diagnostic Summary');
  lines.push('================================');
  lines.push(`Generated: ${sanitizeTxtField(model.generatedAt)}`);
  lines.push(`Hostname: ${sanitizeTxtField(model.host.hostname) || 'Unavailable'}`);
  lines.push(`Identifier redaction: ${model.redactIdentifiers ? 'Enabled' : 'Disabled'}`);
  lines.push(`Source: ${sanitizeTxtField(model.host.source)}`);
  lines.push('');

  lines.push('Throughput Summary');
  lines.push('------------------');
  lines.push(`Current RX: ${formatRate(model.currentTotals.totalRxBytesPerSec)}`);
  lines.push(`Current TX: ${formatRate(model.currentTotals.totalTxBytesPerSec)}`);
  lines.push(
    `Window (${sanitizeTxtField(model.throughputSummary.window) || 'n/a'}): ${
      model.throughputSummary.sampleCount
    } samples`
  );
  lines.push(
    `Avg RX / TX: ${formatRate(model.throughputSummary.avgRxBytesPerSec)} / ${formatRate(
      model.throughputSummary.avgTxBytesPerSec
    )}`
  );
  lines.push(
    `Peak RX / TX: ${formatRate(model.throughputSummary.peakRxBytesPerSec)} / ${formatRate(
      model.throughputSummary.peakTxBytesPerSec
    )}`
  );
  lines.push('');

  lines.push(`Adapters (${model.adapters.length})`);
  lines.push('--------');
  if (model.adapters.length === 0) {
    lines.push('No adapters reported.');
  } else {
    for (const adapter of model.adapters) {
      lines.push(
        `- ${sanitizeTxtField(adapter.name)} [${sanitizeTxtField(adapter.kind)}, status=${sanitizeTxtField(
          adapter.status
        )}]`
      );
      if (adapter.description) {
        lines.push(`  Description: ${sanitizeTxtField(adapter.description)}`);
      }
      lines.push(`  MAC: ${sanitizeTxtField(adapter.macAddress) || 'Unavailable'}`);
      lines.push(
        `  IPv4: ${
          adapter.ipv4Addresses.length > 0
            ? adapter.ipv4Addresses.map(sanitizeTxtField).join(', ')
            : 'None'
        }`
      );
      lines.push(
        `  IPv6: ${
          adapter.ipv6Addresses.length > 0
            ? adapter.ipv6Addresses.map(sanitizeTxtField).join(', ')
            : 'None'
        }`
      );
      lines.push(
        `  Gateways: ${
          adapter.gateways.length > 0 ? adapter.gateways.map(sanitizeTxtField).join(', ') : 'Unavailable'
        }`
      );
      lines.push(
        `  DNS: ${
          adapter.dnsServers.length > 0 ? adapter.dnsServers.map(sanitizeTxtField).join(', ') : 'Unavailable'
        }`
      );
      lines.push(
        `  Rate RX / TX: ${formatRate(adapter.rxBytesPerSec)} / ${formatRate(adapter.txBytesPerSec)}`
      );
    }
  }
  lines.push('');

  lines.push('Diagnostics');
  lines.push('-----------');
  if (model.diagnostics.dns) {
    const d = model.diagnostics.dns;
    lines.push(
      `DNS Check (${sanitizeTxtField(d.testedAt)}): status=${sanitizeTxtField(d.status)} code=${sanitizeTxtField(
        d.code
      )} target=${sanitizeTxtField(d.hostname) || 'n/a'} latency=${
        d.latencyMs !== null ? `${d.latencyMs} ms` : 'Unavailable'
      }`
    );
    lines.push(`  Message: ${sanitizeTxtField(d.message)}`);
    if (d.resolvedAddresses.length > 0) {
      lines.push(`  Addresses: ${d.resolvedAddresses.map(sanitizeTxtField).join(', ')}`);
    }
  } else {
    lines.push('DNS Check: Not performed in this session.');
  }

  if (model.diagnostics.gateway) {
    const g = model.diagnostics.gateway;
    lines.push(
      `Gateway Check (${sanitizeTxtField(g.testedAt)}): status=${sanitizeTxtField(
        g.status
      )} code=${sanitizeTxtField(g.code)}`
    );
    lines.push(`  Message: ${sanitizeTxtField(g.message)}`);
    for (const t of g.targets) {
      lines.push(
        `  - ${sanitizeTxtField(t.adapterName)} (${sanitizeTxtField(t.family)} ${sanitizeTxtField(
          t.gatewayIp
        )}): ${sanitizeTxtField(t.status)}${
          t.latencyMs !== null ? ` (${t.latencyMs} ms)` : ''
        }`
      );
    }
  } else {
    lines.push('Gateway Check: Not performed in this session.');
  }

  if (model.warnings.length > 0) {
    lines.push('');
    lines.push('Warnings');
    lines.push('--------');
    for (const w of model.warnings) {
      lines.push(`- ${sanitizeTxtField(w)}`);
    }
  }

  lines.push('');
  lines.push(sanitizeTxtField(model.securityNotice));
  return lines.join('\n');
}

export function buildNetworkExportContent(input: {
  format: NetworkExportFormat;
  redactIdentifiers: boolean;
  hostname?: string;
  generatedAt?: string;
  snapshot: NetworkSnapshot;
  history: NetworkThroughputHistory | null;
  lastDnsResult: NetworkDnsDiagnosticResult | null;
  lastGatewayResult: NetworkGatewayDiagnosticResult | null;
  maxBytes?: number;
}): NetworkExportPreview {
  const maxBytes = input.maxBytes ?? NETWORK_EXPORT_MAX_BYTES;
  const model = buildSanitizedModel({
    hostname: input.hostname ?? os.hostname(),
    generatedAt: input.generatedAt ?? new Date().toISOString(),
    snapshot: input.snapshot,
    history: input.history,
    lastDnsResult: input.lastDnsResult,
    lastGatewayResult: input.lastGatewayResult,
    redactIdentifiers: input.redactIdentifiers,
  });

  const content =
    input.format === 'json' ? JSON.stringify(model, null, 2) : renderTxtSummary(model);
  const byteLength = Buffer.byteLength(content, 'utf8');

  return {
    ok: byteLength <= maxBytes,
    format: input.format,
    redactIdentifiers: input.redactIdentifiers,
    content,
    byteLength,
    maxBytes,
    truncated: byteLength > maxBytes,
  };
}

export function sanitizeDefaultExportFilename(format: NetworkExportFormat, date = new Date()): string {
  const stamp = date.toISOString().slice(0, 10).replace(/[^0-9-]/g, '');
  const ext = format === 'json' ? 'json' : 'txt';
  return `oracle-network-summary-${stamp}.${ext}`;
}

export interface NetworkExportServiceOptions {
  getSnapshot: () => Promise<NetworkSnapshot>;
  getHistory: (
    window: '5m' | '15m' | '1h',
    adapterId: string
  ) => Promise<NetworkThroughputHistory>;
  getLastDiagnosticResults: () => {
    dns: NetworkDnsDiagnosticResult | null;
    gateway: NetworkGatewayDiagnosticResult | null;
  };
  pickSavePath: (params: {
    defaultFilename: string;
    format: NetworkExportFormat;
  }) => Promise<string | null>;
  writeFile?: (filePath: string, content: string) => Promise<void>;
  isShuttingDown?: () => boolean;
  auditLog?: (entry: { format: NetworkExportFormat; redactIdentifiers: boolean; bytesWritten: number }) => void;
  hostname?: () => string;
  maxBytes?: number;
}

export class NetworkExportService {
  private readonly options: NetworkExportServiceOptions;
  private readonly writeFile: (filePath: string, content: string) => Promise<void>;
  private readonly maxBytes: number;

  private shuttingDown = false;
  private exportInProgress = false;
  private inFlightOps = new Set<Promise<unknown>>();

  constructor(options: NetworkExportServiceOptions) {
    this.options = options;
    this.writeFile =
      options.writeFile ?? (async (filePath, content) => fs.writeFile(filePath, content, 'utf8'));
    this.maxBytes = options.maxBytes ?? NETWORK_EXPORT_MAX_BYTES;
  }

  beginShutdown(): void {
    this.shuttingDown = true;
  }

  isShuttingDown(): boolean {
    return this.shuttingDown || Boolean(this.options.isShuttingDown?.());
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

  async preview(rawOptions: unknown): Promise<NetworkExportPreview> {
    const opts = assertNetworkExportOptions(rawOptions);

    if (this.isShuttingDown()) {
      return {
        ok: false,
        format: opts.format,
        redactIdentifiers: opts.redactIdentifiers,
        content: 'Diagnostic export preview rejected because application shutdown is in progress.',
        byteLength: 0,
        maxBytes: this.maxBytes,
        truncated: false,
      };
    }

    try {
      const snapshot = await this.options.getSnapshot();
      const history = await this.options.getHistory(opts.window, opts.adapterId);
      const diags = this.options.getLastDiagnosticResults();

      return buildNetworkExportContent({
        format: opts.format,
        redactIdentifiers: opts.redactIdentifiers,
        hostname: this.options.hostname?.() ?? os.hostname(),
        snapshot,
        history,
        lastDnsResult: diags.dns,
        lastGatewayResult: diags.gateway,
        maxBytes: this.maxBytes,
      });
    } catch (error) {
      return {
        ok: false,
        format: opts.format,
        redactIdentifiers: opts.redactIdentifiers,
        content: error instanceof Error ? error.message : 'Failed to generate diagnostic preview.',
        byteLength: 0,
        maxBytes: this.maxBytes,
        truncated: false,
      };
    }
  }

  async exportSummary(rawOptions: unknown): Promise<NetworkExportResult> {
    let opts: {
      format: NetworkExportFormat;
      redactIdentifiers: boolean;
      window: '5m' | '15m' | '1h';
      adapterId: string;
    };

    try {
      opts = assertNetworkExportOptions(rawOptions as NetworkExportOptions);
    } catch (error) {
      return {
        ok: false,
        cancelled: false,
        code: 'INVALID_INPUT',
        message: error instanceof Error ? error.message : 'Invalid export options.',
        format: 'json',
        redactIdentifiers: true,
      };
    }

    if (this.isShuttingDown()) {
      return {
        ok: false,
        cancelled: false,
        code: 'SHUTDOWN_IN_PROGRESS',
        message: 'Diagnostic export rejected because application shutdown is in progress.',
        format: opts.format,
        redactIdentifiers: opts.redactIdentifiers,
      };
    }

    // Synchronous single-flight lock
    if (this.exportInProgress) {
      return {
        ok: false,
        cancelled: false,
        code: 'BUSY',
        message: 'Another diagnostic export operation is already in progress.',
        format: opts.format,
        redactIdentifiers: opts.redactIdentifiers,
      };
    }

    this.exportInProgress = true;

    const work = (async (): Promise<NetworkExportResult> => {
      try {
        if (this.isShuttingDown()) {
          return {
            ok: false,
            cancelled: false,
            code: 'SHUTDOWN_IN_PROGRESS',
            message: 'Diagnostic export rejected because application shutdown is in progress.',
            format: opts.format,
            redactIdentifiers: opts.redactIdentifiers,
          };
        }

        let preview: NetworkExportPreview;
        try {
          preview = await this.preview(opts);
        } catch (error) {
          return {
            ok: false,
            cancelled: false,
            code: 'EXEC_FAILED',
            message: error instanceof Error ? error.message : 'Failed to generate diagnostic preview.',
            format: opts.format,
            redactIdentifiers: opts.redactIdentifiers,
          };
        }

        if (!preview.ok) {
          const code = this.isShuttingDown()
            ? 'SHUTDOWN_IN_PROGRESS'
            : preview.truncated
            ? 'SIZE_LIMIT'
            : 'EXEC_FAILED';
          const message = this.isShuttingDown()
            ? 'Diagnostic export rejected because application shutdown is in progress.'
            : preview.truncated
            ? `Diagnostic summary exceeds maximum export size (${this.maxBytes} bytes).`
            : preview.content;
          return {
            ok: false,
            cancelled: false,
            code,
            message,
            format: opts.format,
            redactIdentifiers: opts.redactIdentifiers,
          };
        }

        if (this.isShuttingDown()) {
          return {
            ok: false,
            cancelled: false,
            code: 'SHUTDOWN_IN_PROGRESS',
            message: 'Diagnostic export cancelled because application shutdown is in progress.',
            format: opts.format,
            redactIdentifiers: opts.redactIdentifiers,
          };
        }

        const defaultFilename = sanitizeDefaultExportFilename(opts.format);
        const selectedPath = await this.options.pickSavePath({
          defaultFilename,
          format: opts.format,
        });

        if (this.isShuttingDown()) {
          return {
            ok: false,
            cancelled: true,
            code: 'SHUTDOWN_IN_PROGRESS',
            message: 'Diagnostic export cancelled because application shutdown is in progress.',
            format: opts.format,
            redactIdentifiers: opts.redactIdentifiers,
          };
        }

        if (!selectedPath) {
          return {
            ok: false,
            cancelled: true,
            code: 'CANCELLED',
            message: 'Export cancelled. No file was written.',
            format: opts.format,
            redactIdentifiers: opts.redactIdentifiers,
          };
        }

        if (
          typeof selectedPath !== 'string' ||
          selectedPath.includes('\0') ||
          !path.isAbsolute(selectedPath)
        ) {
          return {
            ok: false,
            cancelled: false,
            code: 'INVALID_INPUT',
            message: 'Save dialog did not return a valid absolute file path.',
            format: opts.format,
            redactIdentifiers: opts.redactIdentifiers,
          };
        }

        if (this.isShuttingDown()) {
          return {
            ok: false,
            cancelled: true,
            code: 'SHUTDOWN_IN_PROGRESS',
            message: 'Diagnostic export cancelled because application shutdown is in progress.',
            format: opts.format,
            redactIdentifiers: opts.redactIdentifiers,
          };
        }

        try {
          await this.writeFile(selectedPath, preview.content);
          try {
            this.options.auditLog?.({
              format: opts.format,
              redactIdentifiers: opts.redactIdentifiers,
              bytesWritten: preview.byteLength,
            });
          } catch {
            // Never fail completed export because audit log write threw
          }
          return {
            ok: true,
            cancelled: false,
            code: 'OK',
            message: `Exported ${opts.format.toUpperCase()} diagnostic summary (${
              opts.redactIdentifiers ? 'identifiers redacted' : 'identifiers included'
            }).`,
            format: opts.format,
            redactIdentifiers: opts.redactIdentifiers,
            bytesWritten: preview.byteLength,
          };
        } catch {
          return {
            ok: false,
            cancelled: false,
            code: 'WRITE_FAILED',
            message: 'Failed to write diagnostic summary file to the selected location.',
            format: opts.format,
            redactIdentifiers: opts.redactIdentifiers,
          };
        }
      } finally {
        this.exportInProgress = false;
      }
    })();

    return this.trackInFlight(work);
  }
}
