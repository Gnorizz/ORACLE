import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckSquare,
  ExternalLink,
  HardDrive,
  History,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
  Wrench,
} from 'lucide-react';
import { useOracle } from '../../app/providers/OracleProvider';
import { ConfirmDialog } from '../../components/common/ConfirmDialog';
import { oracleClient } from '../../services/oracleClient';
import type {
  MaintenanceCategoryId,
  MaintenanceCleanupResult,
  MaintenanceHistoryEntry,
  MaintenanceInspectionSnapshot,
  MaintenanceToolId,
} from '../../types/oracle';
import { formatBytes, formatTimeOnly } from '../../utils/format';

const WINDOWS_TOOLS: Array<{ id: MaintenanceToolId; label: string; description: string }> = [
  { id: 'open-disk-cleanup', label: 'Disk Cleanup', description: 'Windows built-in system file cleanup wizard.' },
  { id: 'open-storage-sense', label: 'Storage Sense', description: 'Automatic temporary file cleanup settings.' },
  { id: 'open-defrag-optimize', label: 'Optimize Drives', description: 'TRIM SSDs and optimize attached drives.' },
  { id: 'open-windows-security', label: 'Windows Security', description: 'Review threat protection and quick scans.' },
  { id: 'open-resource-monitor', label: 'Resource Monitor', description: 'Inspect live disk, CPU, and network handles.' },
];

export function MaintenanceModule() {
  const { isElectron, setAssistantOpen, showToast } = useOracle();
  const [snapshot, setSnapshot] = useState<MaintenanceInspectionSnapshot | null>(null);
  const [history, setHistory] = useState<MaintenanceHistoryEntry[]>([]);
  const [selected, setSelected] = useState<Set<MaintenanceCategoryId>>(new Set());
  const [loading, setLoading] = useState(true);
  const [cleaning, setCleaning] = useState(false);
  const [lastResult, setLastResult] = useState<MaintenanceCleanupResult | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmClearHistory, setConfirmClearHistory] = useState(false);

  const loadData = useCallback(async () => {
    if (!isElectron) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [insp, hist] = await Promise.all([
        oracleClient.maintenance.inspect(),
        oracleClient.maintenance.getHistory(30),
      ]);
      setSnapshot(insp);
      setHistory(hist);
      setSelected(
        new Set(
          insp.categories
            .filter((c) => c.cleanable && c.id !== 'recycle-bin')
            .map((c) => c.id)
        )
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Maintenance inspection failed.', 'error');
    } finally {
      setLoading(false);
    }
  }, [isElectron, showToast]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const toggleCategory = (id: MaintenanceCategoryId) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectedSummary = useMemo(() => {
    const cats = snapshot?.categories.filter((c) => selected.has(c.id)) ?? [];
    return {
      count: cats.length,
      items: cats.reduce((s, c) => s + c.itemCount, 0),
      bytes: cats.reduce((s, c) => s + c.estimatedBytes, 0),
      names: cats.map((c) => c.label),
    };
  }, [snapshot?.categories, selected]);

  const handleCleanup = async () => {
    setConfirmOpen(false);
    if (selected.size === 0) return;
    setCleaning(true);
    try {
      const res = await oracleClient.maintenance.cleanup({
        categoryIds: Array.from(selected),
        confirmed: true,
      });
      setLastResult(res);
      showToast(res.message, res.ok ? 'success' : 'warning');
      await loadData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Cleanup failed.', 'error');
    } finally {
      setCleaning(false);
    }
  };

  const handleOpenTool = async (toolId: MaintenanceToolId) => {
    const res = await oracleClient.maintenance.openTool(toolId);
    showToast(res.message, res.ok ? 'success' : 'warning');
  };

  const handleClearHistory = async () => {
    setConfirmClearHistory(false);
    await oracleClient.maintenance.clearHistory();
    setHistory([]);
    showToast('Maintenance history cleared.', 'info');
  };

  return (
    <div className="mx-auto w-full max-w-[1440px] space-y-6 p-6 lg:p-8">
      <div className="flex flex-col gap-4 border-b border-[var(--border-subtle)] pb-5 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
            PC Maintenance
          </h1>
          <p className="mt-1.5 text-xs text-[var(--text-secondary)]">
            {isElectron
              ? snapshot?.collectedAt
                ? `Inspected ${formatTimeOnly(snapshot.collectedAt)} · Explicit approval required before any deletion`
                : 'Ready to inspect safe cleanup targets and disk health'
              : 'Browser preview mode — requires Windows Electron desktop app'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={!isElectron || loading || cleaning}
            onClick={() => void loadData()}
            className="inline-flex items-center gap-2 rounded border border-[var(--border-default)] bg-[var(--bg-card)] px-3.5 py-2 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--border-strong)] disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 text-[var(--accent)] ${loading ? 'animate-spin' : ''}`} />
            <span>{loading ? 'Inspecting...' : 'Re-inspect'}</span>
          </button>
          <button
            type="button"
            disabled={!isElectron || cleaning || selected.size === 0}
            onClick={() => setConfirmOpen(true)}
            className="inline-flex items-center gap-2 rounded bg-[var(--accent)] px-4 py-2 text-xs font-medium text-[var(--accent-contrast)] hover:bg-[var(--accent-secondary)] disabled:opacity-45"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>{cleaning ? 'Cleaning...' : `Clean selected (${formatBytes(selectedSummary.bytes)})`}</span>
          </button>
          <button
            type="button"
            onClick={() => setAssistantOpen(true)}
            className="inline-flex whitespace-nowrap shrink-0 items-center gap-1.5 rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-3 py-2 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--accent)]/60"
          >
            <Sparkles className="h-3.5 w-3.5 text-[var(--accent)]" />
            <span>Ask ORACLE</span>
          </button>
        </div>
      </div>

      {!isElectron && (
        <div className="rounded-md border border-[var(--status-warning)]/40 bg-[var(--status-warning)]/10 px-4 py-3 text-xs text-[var(--text-primary)]">
          Maintenance inspection, safe cache cleanup, Recycle Bin management, disk health checks, and persistent cleanup history run inside the Windows Electron desktop app.
        </div>
      )}

      {lastResult && (
        <section className="rounded-md border border-[var(--status-success)]/40 bg-[var(--status-success)]/10 p-4 text-xs">
          <p className="font-semibold text-[var(--text-primary)]">Last Cleanup Summary</p>
          <p className="mt-1 text-[var(--text-secondary)]">
            Before: <span className="font-mono-tabular text-[var(--text-primary)]">{formatBytes(lastResult.bytesBefore)}</span>
            {' · '}After: <span className="font-mono-tabular text-[var(--text-primary)]">{formatBytes(lastResult.bytesAfter)}</span>
            {' · '}Reclaimed: <span className="font-mono-tabular font-semibold text-[var(--status-success)]">{formatBytes(lastResult.bytesReclaimed)}</span>
            {' · '}{lastResult.itemsRemoved} removed, {lastResult.itemsSkipped} skipped
          </p>
        </section>
      )}

      {!isElectron ? (
        <section className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] px-6 py-12 text-center">
          <Wrench className="mx-auto h-9 w-9 text-[var(--accent)] opacity-85" />
          <h2 className="mt-4 text-base font-semibold text-[var(--text-primary)]">
            Windows Desktop Runtime Required
          </h2>
          <p className="mx-auto mt-2 max-w-xl text-xs leading-relaxed text-[var(--text-secondary)]">
            ORACLE only targets disposable temp files, Recycle Bin items, and isolated HTTP/code/GPU browser caches — never cookies, saved passwords, browsing history, or user profiles.
          </p>
        </section>
      ) : (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
          <div className="space-y-6">
            {/* Cleanup Targets */}
            <section className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)]">
              <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-5 py-4">
                <div>
                  <h2 className="text-sm font-semibold text-[var(--text-primary)]">Cleanup Targets</h2>
                  <p className="text-[11px] text-[var(--text-muted)]">
                    Select approved categories to clean. Browser profiles, cookies, and passwords are never touched.
                  </p>
                </div>
                <span className="font-mono-tabular text-xs text-[var(--accent)]">
                  {formatBytes(snapshot?.totalEstimatedBytes ?? 0)} found
                </span>
              </div>
              <div className="divide-y divide-[var(--border-subtle)]">
                {(snapshot?.categories ?? []).map((cat) => {
                  const isChecked = selected.has(cat.id);
                  return (
                    <div
                      key={cat.id}
                      onClick={() => cat.cleanable && toggleCategory(cat.id)}
                      className={`flex items-start justify-between gap-4 px-5 py-4 transition-colors ${
                        cat.cleanable ? 'cursor-pointer hover:bg-[var(--bg-elevated)]/60' : 'opacity-65'
                      }`}
                    >
                      <div className="flex items-start gap-3">
                        <span className="mt-0.5 text-[var(--accent)]">
                          {isChecked ? <CheckSquare className="h-4 w-4" /> : <Square className="h-4 w-4 text-[var(--text-muted)]" />}
                        </span>
                        <div>
                          <p className="text-sm font-medium text-[var(--text-primary)]">{cat.label}</p>
                          <p className="mt-0.5 text-xs text-[var(--text-secondary)]">{cat.description}</p>
                          <p className="mt-1 text-[11px] text-[var(--text-muted)]">{cat.safeNote}</p>
                          {cat.reason && (
                            <p className="mt-1 text-[11px] text-[var(--status-warning)]">{cat.reason}</p>
                          )}
                        </div>
                      </div>
                      <div className="shrink-0 text-right">
                        <p className="font-mono-tabular text-sm font-semibold text-[var(--text-primary)]">
                          {cat.available ? formatBytes(cat.estimatedBytes) : '—'}
                        </p>
                        <p className="text-[11px] text-[var(--text-muted)]">
                          {cat.available ? `${cat.itemCount} item(s)` : 'Unavailable'}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Disk Health */}
            <section className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] p-5">
              <div className="mb-3 flex items-center gap-2">
                <HardDrive className="h-4 w-4 text-[var(--accent)]" />
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">Physical Disk Health</h2>
              </div>
              {(snapshot?.diskHealth.length ?? 0) === 0 ? (
                <p className="text-xs text-[var(--text-muted)]">
                  Physical disk health telemetry is unavailable without Windows storage provider access or elevation.
                </p>
              ) : (
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  {snapshot?.diskHealth.map((disk, i) => (
                    <div
                      key={`${disk.deviceId ?? i}-${disk.friendlyName}`}
                      className="rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)] p-3 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <p className="truncate font-medium text-[var(--text-primary)]">{disk.friendlyName}</p>
                        <span
                          className={
                            disk.healthStatus?.toLowerCase() === 'healthy'
                              ? 'text-[var(--status-success)]'
                              : 'text-[var(--status-warning)]'
                          }
                        >
                          {disk.healthStatus ?? 'Unknown'}
                        </span>
                      </div>
                      <p className="mt-1 text-[11px] text-[var(--text-muted)]">
                        {disk.mediaType ?? 'Disk'} · {disk.busType ?? 'Bus unknown'}
                        {disk.sizeBytes ? ` · ${formatBytes(disk.sizeBytes)}` : ''}
                      </p>
                      {(disk.temperatureC !== null || disk.wearPercent !== null) && (
                        <p className="mt-1 font-mono-tabular text-[11px] text-[var(--text-secondary)]">
                          {disk.temperatureC !== null ? `Temp: ${disk.temperatureC}°C` : ''}
                          {disk.temperatureC !== null && disk.wearPercent !== null ? ' · ' : ''}
                          {disk.wearPercent !== null ? `Wear: ${disk.wearPercent}%` : ''}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Maintenance History */}
            <section className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] p-5">
              <div className="mb-3 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <History className="h-4 w-4 text-[var(--accent)]" />
                  <h2 className="text-sm font-semibold text-[var(--text-primary)]">Maintenance History</h2>
                </div>
                {history.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setConfirmClearHistory(true)}
                    className="text-[11px] text-[var(--text-muted)] hover:text-[var(--status-error)]"
                  >
                    Clear history
                  </button>
                )}
              </div>
              {history.length === 0 ? (
                <p className="text-xs text-[var(--text-muted)]">No maintenance cleanup runs recorded yet.</p>
              ) : (
                <div className="divide-y divide-[var(--border-subtle)] text-xs">
                  {history.map((entry) => (
                    <div key={entry.id} className="flex items-center justify-between gap-3 py-2.5">
                      <div className="min-w-0">
                        <p className="truncate font-medium text-[var(--text-primary)]">{entry.summary}</p>
                        <p className="text-[11px] text-[var(--text-muted)]">
                          {new Date(entry.createdAt).toLocaleString()} · Status: {entry.status}
                        </p>
                      </div>
                      <span className="shrink-0 font-mono-tabular font-medium text-[var(--status-success)]">
                        {formatBytes(entry.bytesReclaimed)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>

          <div className="space-y-6">
            {/* Recommendations */}
            <section className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] p-5">
              <div className="mb-3 flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-[var(--accent)]" />
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">Recommendations</h2>
              </div>
              <div className="space-y-2.5">
                {(snapshot?.recommendations ?? []).map((rec) => (
                  <div
                    key={rec.id}
                    className="rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)] p-3 text-xs"
                  >
                    <p
                      className={`font-medium ${
                        rec.severity === 'warning' ? 'text-[var(--status-warning)]' : 'text-[var(--text-primary)]'
                      }`}
                    >
                      {rec.title}
                    </p>
                    <p className="mt-1 text-[11px] leading-relaxed text-[var(--text-secondary)]">
                      {rec.detail}
                    </p>
                  </div>
                ))}
              </div>
            </section>

            {/* Controlled Windows Utilities */}
            <section className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] p-5">
              <h2 className="mb-3 text-sm font-semibold text-[var(--text-primary)]">
                Windows Maintenance Utilities
              </h2>
              <div className="space-y-2">
                {WINDOWS_TOOLS.map((tool) => (
                  <button
                    key={tool.id}
                    type="button"
                    onClick={() => void handleOpenTool(tool.id)}
                    className="flex w-full items-center justify-between gap-2 rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-3 py-2.5 text-left text-xs transition-colors hover:border-[var(--accent)]"
                  >
                    <div>
                      <p className="font-medium text-[var(--text-primary)]">{tool.label}</p>
                      <p className="text-[11px] text-[var(--text-muted)]">{tool.description}</p>
                    </div>
                    <ExternalLink className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                  </button>
                ))}
              </div>
            </section>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={confirmOpen}
        title="Confirm Safe Cleanup"
        description={`Clean ${selectedSummary.count} selected category(s) (${selectedSummary.names.join(', ')}) — approximately ${selectedSummary.items} item(s), ${formatBytes(selectedSummary.bytes)}. Locked files are skipped automatically.`}
        confirmLabel="Run Cleanup"
        destructive
        onCancel={() => setConfirmOpen(false)}
        onConfirm={() => void handleCleanup()}
      />

      <ConfirmDialog
        open={confirmClearHistory}
        title="Clear Maintenance History?"
        description="This removes locally stored maintenance summary records. It does not affect any files on disk."
        confirmLabel="Clear History"
        onCancel={() => setConfirmClearHistory(false)}
        onConfirm={() => void handleClearHistory()}
      />
    </div>
  );
}
