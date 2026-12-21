import { useEffect, useRef, useState } from 'react';
import {
  Download,
  FileText,
  Globe,
  Info,
  Loader2,
  Router,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { oracleClient } from '../../services/oracleClient';
import type {
  NetworkDnsDiagnosticResult,
  NetworkExportFormat,
  NetworkExportPreview,
  NetworkGatewayDiagnosticResult,
  TelemetryWindow,
} from '../../types/oracle';
import { formatLatencyMs, formatTimestamp } from '../../utils/format';

interface NetworkDiagnosticsPanelProps {
  isElectron: boolean;
  localOnlyMode: boolean;
  windowKey: TelemetryWindow;
  adapterId: string;
  onShowToast: (message: string, level?: 'info' | 'success' | 'warning' | 'error') => void;
  onOpenPrivacySettings: () => void;
}

export function NetworkDiagnosticsPanel({
  isElectron,
  localOnlyMode,
  windowKey,
  adapterId,
  onShowToast,
  onOpenPrivacySettings,
}: NetworkDiagnosticsPanelProps) {
  const mountedRef = useRef(true);
  const [hostname, setHostname] = useState('');
  const [runningKind, setRunningKind] = useState<'dns' | 'gateway' | null>(null);
  const [dnsResult, setDnsResult] = useState<NetworkDnsDiagnosticResult | null>(null);
  const [gatewayResult, setGatewayResult] = useState<NetworkGatewayDiagnosticResult | null>(null);

  const [exportFormat, setExportFormat] = useState<NetworkExportFormat>('json');
  const [redactIdentifiers, setRedactIdentifiers] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [preview, setPreview] = useState<NetworkExportPreview | null>(null);

  const safeToast = (message: string, level?: 'info' | 'success' | 'warning' | 'error') => {
    if (mountedRef.current) {
      onShowToast(message, level);
    }
  };

  useEffect(() => {
    mountedRef.current = true;
    let cancelled = false;

    async function hydrate() {
      try {
        const state = await oracleClient.network.getDiagnosticsState();
        if (cancelled || !mountedRef.current) return;
        if (state.lastDnsResult) {
          setDnsResult(state.lastDnsResult);
          if (
            state.lastDnsResult.hostname &&
            state.lastDnsResult.hostname !== '[REDACTED_HOST]'
          ) {
            setHostname(state.lastDnsResult.hostname);
          }
        }
        if (state.lastGatewayResult) {
          setGatewayResult(state.lastGatewayResult);
        }
        if (state.running && state.activeKind) {
          setRunningKind(state.activeKind);

          // Poll state until active diagnostic finishes
          const pollInterval = window.setInterval(async () => {
            if (cancelled || !mountedRef.current) {
              window.clearInterval(pollInterval);
              return;
            }
            try {
              const liveState = await oracleClient.network.getDiagnosticsState();
              if (cancelled || !mountedRef.current) return;
              if (liveState.lastDnsResult) setDnsResult(liveState.lastDnsResult);
              if (liveState.lastGatewayResult) setGatewayResult(liveState.lastGatewayResult);
              if (!liveState.running) {
                setRunningKind(null);
                window.clearInterval(pollInterval);
              }
            } catch {
              window.clearInterval(pollInterval);
            }
          }, 600);
        }
      } catch {
        // Fallback cleanly if diagnostic state is unavailable
      }
    }

    void hydrate();

    return () => {
      cancelled = true;
      mountedRef.current = false;
    };
  }, []);

  const handleRunDns = async (event?: React.FormEvent) => {
    event?.preventDefault();
    if (runningKind !== null) return;
    setRunningKind('dns');
    try {
      const result = await oracleClient.network.runDnsDiagnostic({ hostname });
      if (mountedRef.current) {
        setDnsResult(result);
      }
      if (result.ok) {
        safeToast('DNS lookup completed.', 'success');
      } else if (result.code === 'LOCAL_ONLY_BLOCKED') {
        safeToast('Public DNS probe blocked by Local-only mode.', 'warning');
      } else if (result.code !== 'CANCELLED') {
        safeToast(result.message, 'info');
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'DNS diagnostic failed.';
      safeToast(msg, 'error');
    } finally {
      if (mountedRef.current) {
        setRunningKind(null);
      }
    }
  };

  const handleRunGateway = async () => {
    if (runningKind !== null) return;
    setRunningKind('gateway');
    try {
      const result = await oracleClient.network.runGatewayDiagnostic();
      if (mountedRef.current) {
        setGatewayResult(result);
      }
      if (result.ok) {
        safeToast('Gateway responded to ICMP echo.', 'success');
      } else if (result.code !== 'CANCELLED') {
        safeToast(result.message, 'info');
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Gateway diagnostic failed.';
      safeToast(msg, 'error');
    } finally {
      if (mountedRef.current) {
        setRunningKind(null);
      }
    }
  };

  const handleCancel = async () => {
    const res = await oracleClient.network.cancelDiagnostic();
    if (mountedRef.current) {
      setRunningKind(null);
    }
    if (res.ok) {
      safeToast(res.message, 'info');
    }
  };

  const handlePreviewExport = async () => {
    setPreviewLoading(true);
    try {
      const next = await oracleClient.network.previewExport({
        format: exportFormat,
        redactIdentifiers,
        window: windowKey,
        adapterId,
      });
      if (mountedRef.current) {
        setPreview(next);
      }
    } catch (error) {
      safeToast(error instanceof Error ? error.message : 'Preview failed.', 'error');
    } finally {
      if (mountedRef.current) {
        setPreviewLoading(false);
      }
    }
  };

  const handleExport = async () => {
    setExporting(true);
    try {
      const res = await oracleClient.network.exportSummary({
        format: exportFormat,
        redactIdentifiers,
        window: windowKey,
        adapterId,
      });
      if (res.ok) {
        safeToast(res.message, 'success');
      } else if (!res.cancelled) {
        safeToast(res.message, 'warning');
      }
    } catch (error) {
      safeToast(error instanceof Error ? error.message : 'Export failed.', 'error');
    } finally {
      if (mountedRef.current) {
        setExporting(false);
      }
    }
  };

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      {/* On-demand Read-Only Diagnostics */}
      <section
        aria-label="Connectivity diagnostics"
        className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] p-5 lg:col-span-7"
      >
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--border-subtle)] pb-4">
          <div>
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              On-demand connectivity diagnostics
            </h2>
            <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
              Checks never run automatically on startup or during background polling.
            </p>
          </div>
          {runningKind && (
            <button
              type="button"
              onClick={() => void handleCancel()}
              className="inline-flex items-center gap-1.5 rounded border border-[var(--status-error)]/50 px-2.5 py-1 text-[11px] font-medium text-[var(--status-error)] hover:bg-[var(--status-error)]/10"
            >
              <XCircle className="h-3.5 w-3.5" />
              <span>Cancel check</span>
            </button>
          )}
        </div>

        {/* DNS Check */}
        <form onSubmit={(e) => void handleRunDns(e)} className="mt-4 space-y-3">
          <div className="flex items-center gap-2 text-xs font-medium text-[var(--text-primary)]">
            <Globe className="h-4 w-4 text-[var(--accent)]" />
            <label htmlFor="oracle-dns-hostname">DNS resolution check</label>
          </div>

          <p className="flex items-start gap-2 text-[11px] leading-relaxed text-[var(--text-secondary)]">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
            <span>
              Uses your system DNS resolver and may send a query outside this device. Enter a plain hostname (no URL, port, or raw IP).
            </span>
          </p>

          {localOnlyMode && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-[var(--status-warning)]/40 bg-[var(--status-warning)]/10 px-3 py-2 text-[11px] text-[var(--status-warning)]">
              <div className="flex items-center gap-2">
                <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
                <span>
                  Local-only mode is enabled: public-domain DNS probes are disabled. Local hostnames (e.g., <span className="font-mono-tabular">localhost</span>, <span className="font-mono-tabular">.local</span>) remain allowed.
                </span>
              </div>
              <button
                type="button"
                onClick={onOpenPrivacySettings}
                className="underline underline-offset-2 hover:text-[var(--text-primary)]"
              >
                Privacy settings
              </button>
            </div>
          )}

          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              id="oracle-dns-hostname"
              type="text"
              value={hostname}
              onChange={(e) => setHostname(e.target.value)}
              placeholder={localOnlyMode ? 'localhost or device.local' : 'example.com'}
              autoComplete="off"
              spellCheck={false}
              className="min-w-0 flex-1 rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-3 py-2 font-mono-tabular text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
            />
            <button
              type="submit"
              disabled={runningKind !== null || hostname.trim().length === 0}
              className="inline-flex shrink-0 items-center justify-center gap-2 rounded bg-[var(--accent)] px-4 py-2 text-xs font-medium text-[var(--accent-contrast)] transition-colors hover:bg-[var(--accent-secondary)] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {runningKind === 'dns' && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>Check DNS</span>
            </button>
          </div>

          {dnsResult && (
            <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)]/60 p-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span
                  className={
                    dnsResult.ok
                      ? 'font-medium text-[var(--status-success)]'
                      : dnsResult.status === 'blocked' || dnsResult.status === 'timeout'
                      ? 'font-medium text-[var(--status-warning)]'
                      : 'font-medium text-[var(--text-secondary)]'
                  }
                >
                  {dnsResult.status.toUpperCase()} · {dnsResult.code}
                </span>
                <span className="font-mono-tabular text-[11px] text-[var(--text-muted)]">
                  {dnsResult.latencyMs !== null ? `${formatLatencyMs(dnsResult.latencyMs)} · ` : ''}
                  {formatTimestamp(dnsResult.testedAt)}
                </span>
              </div>
              <p className="mt-1 text-[11px] leading-relaxed text-[var(--text-secondary)]">
                {dnsResult.message}
              </p>
              {dnsResult.resolvedAddresses.length > 0 && (
                <p className="mt-1.5 break-all font-mono-tabular text-[11px] text-[var(--text-primary)]">
                  {dnsResult.resolvedAddresses.join(', ')}
                </p>
              )}
            </div>
          )}
        </form>

        {/* Gateway Check */}
        <div className="mt-6 border-t border-[var(--border-subtle)] pt-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs font-medium text-[var(--text-primary)]">
              <Router className="h-4 w-4 text-[var(--accent)]" />
              <span>Default gateway reachability</span>
            </div>
            <button
              type="button"
              onClick={() => void handleRunGateway()}
              disabled={runningKind !== null}
              className="inline-flex items-center gap-2 rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-3.5 py-1.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {runningKind === 'gateway' && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>Check gateway</span>
            </button>
          </div>
          <p className="text-[11px] leading-relaxed text-[var(--text-secondary)]">
            Tests default gateway IP addresses derived strictly from your active network adapters using a single ICMP echo request. Because routers and firewalls often drop ping packets, a timeout does not prove you are offline.
          </p>

          {gatewayResult && (
            <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)]/60 p-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span
                  className={
                    gatewayResult.ok
                      ? 'font-medium text-[var(--status-success)]'
                      : gatewayResult.status === 'timeout'
                      ? 'font-medium text-[var(--status-warning)]'
                      : 'font-medium text-[var(--text-secondary)]'
                  }
                >
                  {gatewayResult.status.toUpperCase()} · {gatewayResult.code}
                </span>
                <span className="font-mono-tabular text-[11px] text-[var(--text-muted)]">
                  {formatTimestamp(gatewayResult.testedAt)}
                </span>
              </div>
              <p className="mt-1 text-[11px] leading-relaxed text-[var(--text-secondary)]">
                {gatewayResult.message}
              </p>
              {gatewayResult.targets.length > 0 && (
                <ul className="mt-2 divide-y divide-[var(--border-subtle)] border-t border-[var(--border-subtle)]">
                  {gatewayResult.targets.map((target) => (
                    <li
                      key={`${target.adapterName}-${target.gatewayIp}`}
                      className="flex flex-wrap items-center justify-between gap-2 py-1.5 text-[11px]"
                    >
                      <span className="font-mono-tabular text-[var(--text-primary)]">
                        {target.adapterName} · {target.gatewayIp} ({target.family})
                      </span>
                      <span className="font-mono-tabular text-[var(--text-secondary)]">
                        {target.status}
                        {target.latencyMs !== null ? ` · ${formatLatencyMs(target.latencyMs)}` : ''}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      </section>

      {/* Diagnostic Summary Export */}
      <section
        aria-label="Export diagnostic summary"
        className="flex flex-col rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] p-5 lg:col-span-5"
      >
        <div className="border-b border-[var(--border-subtle)] pb-4">
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">
            Export diagnostic summary
          </h2>
          <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
            Saves adapters, throughput summary, and executed diagnostics via a native save dialog.
          </p>
        </div>

        <div className="mt-4 space-y-4">
          <div>
            <p className="text-xs font-medium text-[var(--text-primary)]">Format</p>
            <div
              role="radiogroup"
              aria-label="Export format"
              className="mt-2 flex items-center gap-2"
            >
              {(['json', 'txt'] as NetworkExportFormat[]).map((fmt) => (
                <button
                  key={fmt}
                  type="button"
                  role="radio"
                  aria-checked={exportFormat === fmt}
                  onClick={() => {
                    setExportFormat(fmt);
                    setPreview(null);
                  }}
                  className={`rounded border px-3 py-1.5 font-mono-tabular text-xs font-medium uppercase transition-colors ${
                    exportFormat === fmt
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                      : 'border-[var(--border-default)] bg-[var(--bg-secondary)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {fmt}
                </button>
              ))}
            </div>
          </div>

          <label className="flex cursor-pointer items-start gap-2.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)]/60 p-3">
            <input
              type="checkbox"
              checked={redactIdentifiers}
              onChange={(e) => {
                setRedactIdentifiers(e.target.checked);
                setPreview(null);
              }}
              className="mt-0.5 h-4 w-4 accent-[var(--accent)]"
            />
            <div className="text-xs">
              <p className="flex items-center gap-1.5 font-medium text-[var(--text-primary)]">
                <ShieldCheck className="h-3.5 w-3.5 text-[var(--accent)]" />
                <span>Redact sensitive identifiers (recommended)</span>
              </p>
              <p className="mt-0.5 text-[11px] leading-relaxed text-[var(--text-secondary)]">
                Masks MAC addresses, full local IPv4/IPv6 addresses, hostname, DNS server IPs, and gateway targets in both preview and exported file.
              </p>
            </div>
          </label>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => void handlePreviewExport()}
              disabled={previewLoading}
              className="inline-flex items-center gap-1.5 rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-3.5 py-2 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] disabled:opacity-50"
            >
              {previewLoading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <FileText className="h-3.5 w-3.5 text-[var(--accent)]" />
              )}
              <span>Preview summary</span>
            </button>

            <button
              type="button"
              onClick={() => void handleExport()}
              disabled={exporting}
              className="inline-flex items-center gap-1.5 rounded bg-[var(--accent)] px-4 py-2 text-xs font-medium text-[var(--accent-contrast)] transition-colors hover:bg-[var(--accent-secondary)] disabled:opacity-50"
            >
              {exporting ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Download className="h-3.5 w-3.5" />
              )}
              <span>Export {exportFormat.toUpperCase()}</span>
            </button>
          </div>

          {!isElectron && (
            <p className="text-[11px] text-[var(--text-muted)]">
              Native save dialog export is available only inside the Windows Electron desktop build.
            </p>
          )}

          {preview && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px] text-[var(--text-secondary)]">
                <span>
                  Preview ({preview.format.toUpperCase()} ·{' '}
                  {preview.redactIdentifiers ? 'redacted' : 'unredacted'})
                </span>
                <span
                  className={`font-mono-tabular ${
                    preview.truncated || !preview.ok ? 'font-semibold text-[var(--status-error)]' : ''
                  }`}
                >
                  {preview.byteLength} / {preview.maxBytes} bytes
                </span>
              </div>
              {(preview.truncated || !preview.ok) && (
                <p className="text-[11px] font-medium text-[var(--status-error)]">
                  Diagnostic summary exceeds the maximum export size limit ({preview.maxBytes} bytes). Export will be rejected.
                </p>
              )}
              <pre className="oracle-scroll max-h-[220px] overflow-auto rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)] p-3 font-mono-tabular text-[11px] leading-relaxed text-[var(--text-primary)]">
                {preview.content}
              </pre>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
