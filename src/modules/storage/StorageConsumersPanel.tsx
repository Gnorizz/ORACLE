import { useCallback, useEffect, useState } from 'react';
import {
  File,
  Folder,
  FolderPlus,
  Loader2,
  ScanSearch,
  Square,
  Trash2,
  AlertTriangle,
} from 'lucide-react';
import { oracleClient } from '../../services/oracleClient';
import type {
  StorageApprovedRoot,
  StorageConsumerItem,
  StorageConsumerScanResult,
} from '../../types/oracle';
import { formatBytes, formatTimestamp } from '../../utils/format';

interface StorageConsumersPanelProps {
  isElectron: boolean;
  onNotify: (message: string, level?: 'info' | 'success' | 'warning' | 'error') => void;
}

function ConsumerList({
  items,
  emptyMessage,
}: {
  items: StorageConsumerItem[];
  emptyMessage: string;
}) {
  if (items.length === 0) {
    return (
      <p className="py-6 text-center text-xs text-[var(--text-muted)]">{emptyMessage}</p>
    );
  }

  const maxSize = items[0]?.sizeBytes ?? 1;

  return (
    <ul className="divide-y divide-[var(--border-subtle)] border-t border-[var(--border-subtle)]">
      {items.map((item) => {
        const Icon = item.type === 'directory' ? Folder : File;
        const barPct = maxSize > 0 ? Math.max(2, Math.min(100, (item.sizeBytes / maxSize) * 100)) : 2;
        return (
          <li key={`${item.type}-${item.fullPath}`} className="py-2.5 text-xs">
            <div className="flex items-start justify-between gap-3">
              <div className="flex min-w-0 items-start gap-2">
                <Icon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                <div className="min-w-0">
                  <p className="truncate font-medium text-[var(--text-primary)]" title={item.fullPath}>
                    {item.name}
                  </p>
                  <p
                    className="mt-0.5 truncate font-mono-tabular text-[11px] text-[var(--text-muted)]"
                    title={item.relativePath}
                  >
                    {item.relativePath || item.name}
                    {item.itemCount !== null ? ` · ${item.itemCount.toLocaleString()} items` : ''}
                    {item.modifiedAt ? ` · ${formatTimestamp(item.modifiedAt)}` : ''}
                  </p>
                </div>
              </div>
              <div className="shrink-0 text-right font-mono-tabular">
                <p className="font-medium text-[var(--text-primary)]">{formatBytes(item.sizeBytes)}</p>
                <p className="text-[11px] text-[var(--text-muted)]">
                  {item.shareOfRootPercent !== null ? `${item.shareOfRootPercent.toFixed(1)}%` : '—'}
                </p>
              </div>
            </div>
            <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-[var(--bg-primary)]">
              <div className="h-full rounded-full bg-[var(--accent)]/80" style={{ width: `${barPct}%` }} />
            </div>
          </li>
        );
      })}
    </ul>
  );
}

export function StorageConsumersPanel({ isElectron, onNotify }: StorageConsumersPanelProps) {
  const [roots, setRoots] = useState<StorageApprovedRoot[]>([]);
  const [rootsLoading, setRootsLoading] = useState<boolean>(false);
  const [selectedRootPath, setSelectedRootPath] = useState<string>('');
  const [maxDepth, setMaxDepth] = useState<number>(5);
  const [maxResults, setMaxResults] = useState<number>(15);
  const [scanning, setScanning] = useState<boolean>(false);
  const [result, setResult] = useState<StorageConsumerScanResult | null>(null);
  const [activeTab, setActiveTab] = useState<'folders' | 'files'>('folders');
  const [error, setError] = useState<string | null>(null);

  const loadRoots = useCallback(async () => {
    if (!isElectron) return;
    setRootsLoading(true);
    try {
      const list = await oracleClient.storage.getApprovedRoots();
      setRoots(list);
      setSelectedRootPath((prev) => {
        if (prev && list.some((r) => r.path === prev)) return prev;
        const firstAvailable = list.find((r) => r.available);
        return firstAvailable?.path ?? list[0]?.path ?? '';
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load approved scan roots.');
    } finally {
      setRootsLoading(false);
    }
  }, [isElectron]);

  useEffect(() => {
    void loadRoots();
  }, [loadRoots]);

  const handleAddCustomRoot = async () => {
    setError(null);
    const res = await oracleClient.storage.addCustomRoot();
    if (res.cancelled) return;
    if (!res.ok) {
      setError(res.message);
      onNotify(res.message, 'warning');
      return;
    }
    onNotify(res.message, 'success');
    await loadRoots();
    if (res.root?.path) {
      setSelectedRootPath(res.root.path);
    }
  };

  const handleRemoveCustomRoot = async (rootPath: string) => {
    const res = await oracleClient.storage.removeCustomRoot(rootPath);
    onNotify(res.message, res.ok ? 'info' : 'warning');
    if (res.ok) {
      await loadRoots();
      if (result?.rootPath === rootPath) {
        setResult(null);
      }
    }
  };

  const handleScan = async () => {
    if (!selectedRootPath) return;
    setScanning(true);
    setError(null);
    try {
      const scanResult = await oracleClient.storage.scanTopConsumers({
        rootPath: selectedRootPath,
        maxDepth,
        maxEntries: 20_000,
        maxDurationMs: 10_000,
        maxResults,
      });
      if (scanResult.code === 'BUSY') {
        onNotify(scanResult.reason ?? 'A top-consumer scan is already running.', 'warning');
        return;
      }
      setResult(scanResult);
      if (scanResult.cancelled) {
        onNotify('Storage scan cancelled. Showing partial results.', 'info');
      } else if (!scanResult.ok) {
        setError(scanResult.reason ?? 'Scan could not complete.');
        onNotify(scanResult.reason ?? 'Storage scan failed.', 'warning');
      } else if (scanResult.truncated) {
        onNotify('Scan completed with safety limits applied (partial results).', 'warning');
      } else {
        onNotify(`Scanned ${scanResult.rootLabel} (read-only).`, 'success');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to complete directory scan.';
      setError(msg);
      onNotify(msg, 'error');
    } finally {
      setScanning(false);
    }
  };

  const handleCancel = async () => {
    await oracleClient.storage.cancelScanByKind('consumers');
  };

  const selectedRoot = roots.find((r) => r.path === selectedRootPath) ?? null;

  return (
    <section
      aria-label="Top storage consumers"
      className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] p-5"
    >
      <div className="flex flex-col gap-3 border-b border-[var(--border-subtle)] pb-4 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">
            Top storage consumers
          </h2>
          <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
            Demand-driven, bounded read-only analysis inside approved folders (Documents, Downloads,
            Desktop, Temp, or native-picker custom folders). Symlinks and junctions are skipped.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={!isElectron || scanning}
            onClick={() => void handleAddCustomRoot()}
            className="inline-flex whitespace-nowrap shrink-0 items-center gap-1.5 rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] disabled:opacity-50"
          >
            <FolderPlus className="h-3.5 w-3.5 text-[var(--accent)]" />
            <span>Approve custom folder</span>
          </button>
          {scanning ? (
            <button
              type="button"
              onClick={() => void handleCancel()}
              className="inline-flex whitespace-nowrap shrink-0 items-center gap-1.5 rounded border border-[var(--status-warning)]/60 bg-[var(--status-warning)]/15 px-3 py-1.5 text-xs font-medium text-[var(--status-warning)] transition-colors hover:bg-[var(--status-warning)]/25"
            >
              <Square className="h-3 w-3" />
              <span>Cancel scan</span>
            </button>
          ) : (
            <button
              type="button"
              disabled={!isElectron || !selectedRoot?.available}
              onClick={() => void handleScan()}
              className="inline-flex whitespace-nowrap shrink-0 items-center gap-1.5 rounded bg-[var(--accent)] px-3.5 py-1.5 text-xs font-medium text-[var(--accent-contrast)] transition-colors hover:bg-[var(--accent-secondary)] disabled:opacity-50"
            >
              <ScanSearch className="h-3.5 w-3.5" />
              <span>Scan selected folder</span>
            </button>
          )}
        </div>
      </div>

      {!isElectron ? (
        <div className="mt-4 py-8 text-center">
          <p className="text-xs font-medium text-[var(--text-primary)]">
            Directory analysis unavailable in browser preview
          </p>
          <p className="mt-1 text-[11px] text-[var(--text-secondary)]">
            Top-consumer scanning executes safely in the Electron main process on desktop builds.
          </p>
        </div>
      ) : (
        <div className="mt-4 space-y-4">
          {/* Approved roots & scan bounds */}
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
            <div className="lg:col-span-6">
              <label
                htmlFor="storage-approved-root-select"
                className="block text-[11px] font-medium text-[var(--text-secondary)]"
              >
                Approved directory
              </label>
              <div className="mt-1 flex items-center gap-2">
                <select
                  id="storage-approved-root-select"
                  disabled={scanning || rootsLoading || roots.length === 0}
                  value={selectedRootPath}
                  onChange={(e) => setSelectedRootPath(e.target.value)}
                  className="min-w-0 flex-1 rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
                >
                  {roots.length === 0 ? (
                    <option value="">No approved folders loaded</option>
                  ) : (
                    roots.map((root) => (
                      <option key={root.path} value={root.path} disabled={!root.available}>
                        {root.label} ({root.kind === 'custom' ? 'Custom' : root.kind === 'temporary' ? 'Temp' : 'User'})
                        {!root.available ? ' — Unavailable' : ''}
                      </option>
                    ))
                  )}
                </select>
                {selectedRoot?.kind === 'custom' && (
                  <button
                    type="button"
                    disabled={scanning}
                    onClick={() => void handleRemoveCustomRoot(selectedRoot.path)}
                    title="Remove custom approved folder"
                    aria-label={`Remove ${selectedRoot.label}`}
                    className="shrink-0 rounded border border-[var(--border-subtle)] p-1.5 text-[var(--text-secondary)] hover:border-[var(--status-error)]/40 hover:text-[var(--status-error)] disabled:opacity-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
              {selectedRoot && (
                <p
                  className="mt-1 truncate font-mono-tabular text-[11px] text-[var(--text-muted)]"
                  title={selectedRoot.path}
                >
                  {selectedRoot.path}
                </p>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3 lg:col-span-6">
              <div>
                <label
                  htmlFor="storage-max-depth"
                  className="block text-[11px] font-medium text-[var(--text-secondary)]"
                >
                  Max scan depth
                </label>
                <select
                  id="storage-max-depth"
                  disabled={scanning}
                  value={maxDepth}
                  onChange={(e) => setMaxDepth(Number(e.target.value))}
                  className="mt-1 w-full rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-2.5 py-1.5 font-mono-tabular text-xs text-[var(--text-primary)]"
                >
                  {[2, 3, 4, 5, 6, 8].map((d) => (
                    <option key={d} value={d}>
                      {d} levels
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label
                  htmlFor="storage-max-results"
                  className="block text-[11px] font-medium text-[var(--text-secondary)]"
                >
                  Result limit
                </label>
                <select
                  id="storage-max-results"
                  disabled={scanning}
                  value={maxResults}
                  onChange={(e) => setMaxResults(Number(e.target.value))}
                  className="mt-1 w-full rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-2.5 py-1.5 font-mono-tabular text-xs text-[var(--text-primary)]"
                >
                  {[10, 15, 25, 40].map((n) => (
                    <option key={n} value={n}>
                      Top {n}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="rounded border border-[var(--status-error)]/40 bg-[var(--status-error)]/10 px-3.5 py-2.5 text-xs text-[var(--status-error)]"
            >
              {error}
            </div>
          )}

          {scanning && (
            <div className="flex items-center gap-2.5 rounded border border-[var(--border-default)] bg-[var(--bg-secondary)]/60 px-4 py-3 text-xs text-[var(--text-secondary)]">
              <Loader2 className="h-4 w-4 animate-spin text-[var(--accent)]" />
              <span>
                Scanning approved directory (read-only, bounded to 20,000 entries and 10 seconds)…
              </span>
            </div>
          )}

          {!scanning && !result && (
            <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)]/30 px-4 py-8 text-center">
              <p className="text-xs font-medium text-[var(--text-primary)]">
                No scan executed in this session
              </p>
              <p className="mt-1 text-[11px] text-[var(--text-secondary)]">
                Select an approved folder and click <strong>Scan selected folder</strong> to inspect
                its largest subdirectories and files. ORACLE never scans entire drives indiscriminately.
              </p>
            </div>
          )}

          {result && (
            <div className="space-y-3">
              {/* Scan metadata & partial-result warning */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)]/40 px-3.5 py-2.5 text-[11px] text-[var(--text-secondary)]">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono-tabular">
                  <span>
                    Measured:{' '}
                    <strong className="text-[var(--text-primary)]">
                      {formatBytes(result.totalMeasuredBytes)}
                    </strong>
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>Visited {result.entriesVisited.toLocaleString()} entries</span>
                  <span aria-hidden="true">·</span>
                  <span>{result.durationMs} ms</span>
                  {result.skippedSymlinks > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{result.skippedSymlinks} links skipped</span>
                    </>
                  )}
                  {result.skippedProtected > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{result.skippedProtected} protected skipped</span>
                    </>
                  )}
                  {result.skippedEntries > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{result.skippedEntries} inaccessible</span>
                    </>
                  )}
                </div>

                <div
                  role="tablist"
                  aria-label="Consumer item type"
                  className="flex items-center rounded border border-[var(--border-subtle)] bg-[var(--bg-primary)] p-0.5"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeTab === 'folders'}
                    onClick={() => setActiveTab('folders')}
                    className={`rounded-sm px-2.5 py-1 text-[11px] font-medium transition-colors ${
                      activeTab === 'folders'
                        ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)]'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    Folders ({result.topFolders.length})
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeTab === 'files'}
                    onClick={() => setActiveTab('files')}
                    className={`rounded-sm px-2.5 py-1 text-[11px] font-medium transition-colors ${
                      activeTab === 'files'
                        ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)]'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    Files ({result.topFiles.length})
                  </button>
                </div>
              </div>

              {(result.truncated || result.cancelled || result.warnings.length > 0) && (
                <div className="flex items-start gap-2.5 rounded border border-[var(--status-warning)]/40 bg-[var(--status-warning)]/10 px-3.5 py-2.5 text-[11px] text-[var(--text-primary)]">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--status-warning)]" />
                  <div className="space-y-0.5">
                    {result.cancelled && <p className="font-medium">Scan cancelled — partial results shown.</p>}
                    {result.truncated && (
                      <p className="font-medium">
                        Partial scan: {result.truncationReasons.join(' ')}
                      </p>
                    )}
                    {result.warnings.map((w, idx) => (
                      <p key={idx} className="text-[var(--text-secondary)]">
                        {w}
                      </p>
                    ))}
                  </div>
                </div>
              )}

              {activeTab === 'folders' ? (
                <ConsumerList
                  items={result.topFolders}
                  emptyMessage="No measurable subdirectories found inside the scan bounds."
                />
              ) : (
                <ConsumerList
                  items={result.topFiles}
                  emptyMessage="No accessible files found inside the scan bounds."
                />
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
