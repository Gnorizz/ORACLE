import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckSquare,
  EyeOff,
  Loader2,
  RotateCcw,
  ScanSearch,
  Search,
  Square,
  Trash2,
} from 'lucide-react';
import { oracleClient } from '../../services/oracleClient';
import type {
  StorageTempQueueState,
  StorageTempReviewAction,
  StorageTempScanResult,
} from '../../types/oracle';
import { formatBytes, formatTimestamp } from '../../utils/format';
import {
  filterTempCandidates,
  formatAgeDays,
  STORAGE_CLASSIFICATION_LABELS,
  STORAGE_REVIEW_STATUS_LABELS,
  type StorageTempFilter,
} from './storageUtils';

interface StorageCleanupQueuePanelProps {
  isElectron: boolean;
  onNotify: (message: string, level?: 'info' | 'success' | 'warning' | 'error') => void;
}

const FILTER_OPTIONS: Array<{ id: StorageTempFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'pending', label: 'Pending' },
  { id: 'marked', label: 'Marked' },
  { id: 'ignored', label: 'Ignored' },
];

export function StorageCleanupQueuePanel({
  isElectron,
  onNotify,
}: StorageCleanupQueuePanelProps) {
  const [queueState, setQueueState] = useState<StorageTempQueueState | null>(null);
  const [lastScan, setLastScan] = useState<StorageTempScanResult | null>(null);
  const [scanning, setScanning] = useState<boolean>(false);
  const [updating, setUpdating] = useState<boolean>(false);
  const [filter, setFilter] = useState<StorageTempFilter>('all');
  const [query, setQuery] = useState<string>('');
  const [error, setError] = useState<string | null>(null);

  const loadQueue = useCallback(async () => {
    if (!isElectron) return;
    try {
      const state = await oracleClient.storage.getTempQueue();
      setQueueState(state);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load temporary-file review queue.');
    }
  }, [isElectron]);

  useEffect(() => {
    void loadQueue();
  }, [loadQueue]);

  const handleScan = async () => {
    setScanning(true);
    setError(null);
    try {
      const result = await oracleClient.storage.scanTempCandidates();
      if (result.code === 'BUSY') {
        onNotify(result.reason ?? 'A temporary-file scan is already running.', 'warning');
        return;
      }
      setLastScan(result);
      if (result.cancelled) {
        onNotify('Temporary-file scan cancelled.', 'info');
      } else if (!result.ok) {
        setError(result.reason ?? 'Temporary-file scan failed.');
        onNotify(result.reason ?? 'Temporary-file scan failed.', 'warning');
      } else {
        await loadQueue();
        onNotify(
          `Found ${result.candidateCount} temporary-file candidate${
            result.candidateCount === 1 ? '' : 's'
          } for manual review (no files modified).`,
          result.truncated ? 'warning' : 'success'
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Temporary-file scan failed unexpectedly.';
      setError(msg);
      onNotify(msg, 'error');
    } finally {
      setScanning(false);
    }
  };

  const handleCancel = async () => {
    await oracleClient.storage.cancelScanByKind('temp');
  };

  const handleQueueAction = async (action: StorageTempReviewAction, candidateId?: string) => {
    setUpdating(true);
    setError(null);
    try {
      const next = await oracleClient.storage.updateTempQueue({ action, candidateId });
      setQueueState(next);
      if (action === 'clear') {
        onNotify('Review queue cleared. No files on disk were deleted or modified.', 'info');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to update review queue.';
      setError(msg);
      onNotify(msg, 'error');
    } finally {
      setUpdating(false);
    }
  };

  const visibleCandidates = useMemo(
    () => filterTempCandidates(queueState?.candidates ?? [], filter, query),
    [queueState, filter, query]
  );

  return (
    <section
      aria-label="Temporary-file candidate review queue"
      className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] p-5"
    >
      <div className="flex flex-col gap-3 border-b border-[var(--border-subtle)] pb-4 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">
            Temporary-file candidates &amp; review queue
          </h2>
          <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
            Read-only discovery inside approved temporary roots only. Candidates are{' '}
            <strong className="font-medium text-[var(--text-primary)]">
              not verified safe to delete
            </strong>{' '}
            and remain untouched on disk.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {queueState && queueState.totalCount > 0 && (
            <button
              type="button"
              disabled={scanning || updating}
              onClick={() => void handleQueueAction('clear')}
              className="inline-flex whitespace-nowrap shrink-0 items-center gap-1.5 rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-50"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Clear queue</span>
            </button>
          )}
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
              disabled={!isElectron || updating}
              onClick={() => void handleScan()}
              className="inline-flex whitespace-nowrap shrink-0 items-center gap-1.5 rounded bg-[var(--accent)] px-3.5 py-1.5 text-xs font-medium text-[var(--accent-contrast)] transition-colors hover:bg-[var(--accent-secondary)] disabled:opacity-50"
            >
              <ScanSearch className="h-3.5 w-3.5" />
              <span>Scan temp candidates</span>
            </button>
          )}
        </div>
      </div>

      {!isElectron ? (
        <div className="mt-4 py-8 text-center">
          <p className="text-xs font-medium text-[var(--text-primary)]">
            Temporary-file discovery unavailable in browser preview
          </p>
          <p className="mt-1 text-[11px] text-[var(--text-secondary)]">
            Approved temp-folder discovery requires the Windows Electron desktop runtime.
          </p>
        </div>
      ) : (
        <div className="mt-4 space-y-4">
          {/* Summary & Filter Controls */}
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--text-secondary)]">
              <span className="font-mono-tabular">
                Queue: <strong className="text-[var(--text-primary)]">{queueState?.totalCount ?? 0}</strong> /{' '}
                {queueState?.maxQueueSize ?? 250}
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono-tabular">
                Marked: <strong className="text-[var(--accent)]">{queueState?.markedCount ?? 0}</strong> (
                {formatBytes(queueState?.totalMarkedBytes ?? 0)})
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono-tabular">
                Ignored: {queueState?.ignoredCount ?? 0}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Filter candidates…"
                  aria-label="Filter temporary-file candidates"
                  className="w-48 rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] py-1.5 pl-8 pr-2.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
                />
              </div>

              <div
                role="tablist"
                aria-label="Filter review queue by status"
                className="flex items-center rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)] p-0.5"
              >
                {FILTER_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    role="tab"
                    aria-selected={filter === opt.id}
                    onClick={() => setFilter(opt.id)}
                    className={`rounded-sm px-2.5 py-1 text-[11px] font-medium transition-colors ${
                      filter === opt.id
                        ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)]'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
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
              <span>Scanning approved temporary directories (read-only)…</span>
            </div>
          )}

          {lastScan && (lastScan.truncated || lastScan.cancelled || lastScan.warnings.length > 0) && (
            <div className="flex items-start gap-2.5 rounded border border-[var(--status-warning)]/40 bg-[var(--status-warning)]/10 px-3.5 py-2.5 text-[11px] text-[var(--text-primary)]">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--status-warning)]" />
              <div className="space-y-0.5">
                {lastScan.cancelled && <p className="font-medium">Temporary scan cancelled.</p>}
                {lastScan.truncated && (
                  <p className="font-medium">
                    Partial results: {lastScan.truncationReasons.join(' ')}
                  </p>
                )}
                {lastScan.warnings.map((w, idx) => (
                  <p key={idx} className="text-[var(--text-secondary)]">
                    {w}
                  </p>
                ))}
              </div>
            </div>
          )}

          {scanning && (!queueState || queueState.totalCount === 0) ? null : !queueState ||
            queueState.totalCount === 0 ? (
            <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)]/30 px-4 py-8 text-center">
              <p className="text-xs font-medium text-[var(--text-primary)]">
                Review queue is empty
              </p>
              <p className="mt-1 text-[11px] text-[var(--text-secondary)]">
                Click <strong>Scan temp candidates</strong> to discover stale temp files, old
                installers, logs, and crash dumps inside approved temporary directories. No files
                will be changed.
              </p>
            </div>
          ) : visibleCandidates.length === 0 ? (
            <p className="py-6 text-center text-xs text-[var(--text-muted)]">
              No candidates match the current filter.
            </p>
          ) : (
            <ul className="oracle-scroll max-h-[380px] divide-y divide-[var(--border-subtle)] overflow-y-auto border-t border-[var(--border-subtle)]">
              {visibleCandidates.map((item) => (
                <li
                  key={item.id}
                  className={`flex flex-col gap-3 py-3 text-xs sm:flex-row sm:items-start sm:justify-between ${
                    item.reviewStatus === 'ignored' ? 'opacity-60' : ''
                  }`}
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className="truncate font-medium text-[var(--text-primary)]" title={item.fullPath}>
                        {item.name}
                      </span>
                      <span className="text-[11px] text-[var(--accent)]">
                        {STORAGE_CLASSIFICATION_LABELS[item.classification]}
                      </span>
                      <span aria-hidden="true" className="text-[var(--text-muted)]">
                        ·
                      </span>
                      <span
                        className={`text-[11px] font-medium ${
                          item.reviewStatus === 'marked'
                            ? 'text-[var(--status-warning)]'
                            : item.reviewStatus === 'ignored'
                            ? 'text-[var(--text-muted)]'
                            : 'text-[var(--text-secondary)]'
                        }`}
                      >
                        {STORAGE_REVIEW_STATUS_LABELS[item.reviewStatus]}
                      </span>
                    </div>

                    <p className="text-[11px] text-[var(--text-secondary)]">{item.reason}</p>

                    <p
                      className="truncate font-mono-tabular text-[11px] text-[var(--text-muted)]"
                      title={item.fullPath}
                    >
                      {formatBytes(item.sizeBytes)} · {formatAgeDays(item.ageDays)}
                      {item.modifiedAt ? ` (modified ${formatTimestamp(item.modifiedAt)})` : ''} ·{' '}
                      {item.relativePath}
                    </p>

                    <p className="text-[10px] text-[var(--text-muted)]">
                      Candidate only — deletion safety not verified (Phase 3 cleanup required).
                    </p>
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                    {item.reviewStatus !== 'marked' && (
                      <button
                        type="button"
                        disabled={updating}
                        onClick={() => void handleQueueAction('mark', item.id)}
                        className="inline-flex whitespace-nowrap items-center gap-1 rounded border border-[var(--accent)]/45 bg-[var(--accent-soft)] px-2.5 py-1 text-[11px] font-medium text-[var(--accent)] transition-colors hover:border-[var(--accent)] disabled:opacity-50"
                      >
                        <CheckSquare className="h-3 w-3" />
                        <span>Mark</span>
                      </button>
                    )}
                    {item.reviewStatus !== 'ignored' && (
                      <button
                        type="button"
                        disabled={updating}
                        onClick={() => void handleQueueAction('ignore', item.id)}
                        className="inline-flex whitespace-nowrap items-center gap-1 rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)] disabled:opacity-50"
                      >
                        <EyeOff className="h-3 w-3" />
                        <span>Ignore</span>
                      </button>
                    )}
                    {item.reviewStatus !== 'pending' && (
                      <button
                        type="button"
                        disabled={updating}
                        onClick={() => void handleQueueAction('reset', item.id)}
                        className="inline-flex whitespace-nowrap items-center gap-1 rounded border border-[var(--border-subtle)] px-2 py-1 text-[11px] font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-default)] hover:text-[var(--text-primary)] disabled:opacity-50"
                      >
                        <RotateCcw className="h-3 w-3" />
                        <span>Reset</span>
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}

          {queueState?.updatedAt && (
            <p className="font-mono-tabular text-[11px] text-[var(--text-muted)]">
              Queue updated {formatTimestamp(queueState.updatedAt)} · Session-scoped review state
              only (zero files deleted or modified)
            </p>
          )}
        </div>
      )}
    </section>
  );
}
