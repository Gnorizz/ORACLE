import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Power,
  RefreshCw,
  Search,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  X,
} from 'lucide-react';
import { useOracle } from '../../app/providers/OracleProvider';
import { ConfirmDialog } from '../../components/common/ConfirmDialog';
import { oracleClient } from '../../services/oracleClient';
import type {
  StartupCategory,
  StartupDiscoverySnapshot,
  StartupEntryInfo,
  StartupScope,
} from '../../types/oracle';
import { formatTimeOnly } from '../../utils/format';

const CATEGORY_OPTIONS: Array<StartupCategory | 'All'> = [
  'All',
  'Productivity',
  'Communication',
  'Development',
  'Hardware & Drivers',
  'Security',
  'System Utilities',
  'Media & Gaming',
  'Other',
];

export function StartupModule() {
  const { isElectron, setAssistantOpen, showToast, openSimulationWithContext } = useOracle();
  const [snapshot, setSnapshot] = useState<StartupDiscoverySnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [search, setSearch] = useState('');
  const [scopeFilter, setScopeFilter] = useState<StartupScope | 'All'>('All');
  const [statusFilter, setStatusFilter] = useState<'all' | 'enabled' | 'disabled' | 'missing'>('all');
  const [categoryFilter, setCategoryFilter] = useState<StartupCategory | 'All'>('All');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmTarget, setConfirmTarget] = useState<{ entry: StartupEntryInfo; nextEnabled: boolean } | null>(null);

  const loadSnapshot = useCallback(
    async (forceRefresh = false) => {
      if (!isElectron) {
        setLoading(false);
        return;
      }
      setRefreshing(true);
      try {
        const res = await oracleClient.startup.getSnapshot(forceRefresh);
        setSnapshot(res);
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Could not inspect startup entries.', 'error');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [isElectron, showToast]
  );

  useEffect(() => {
    void loadSnapshot(false);
  }, [loadSnapshot]);

  const executeToggle = useCallback(
    async (entry: StartupEntryInfo, nextEnabled: boolean, confirmed: boolean) => {
      setBusyId(entry.id);
      try {
        const res = await oracleClient.startup.toggle({
          entryId: entry.id,
          enabled: nextEnabled,
          confirmed,
        });
        if (res.ok) {
          showToast(res.message, 'success');
          setSnapshot((prev) => {
            if (!prev) return prev;
            const entries = prev.entries.map((item) =>
              item.id === entry.id
                ? { ...item, enabled: nextEnabled, hasBackup: !nextEnabled }
                : item
            );
            const enabledCount = entries.filter((e) => e.enabled).length;
            return {
              ...prev,
              entries,
              enabledCount,
              disabledCount: entries.length - enabledCount,
            };
          });
        } else {
          showToast(res.message, res.code === 'ACCESS_DENIED' ? 'warning' : 'error');
        }
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Failed to update startup entry.', 'error');
      } finally {
        setBusyId(null);
      }
    },
    [showToast]
  );

  const requestToggle = (entry: StartupEntryInfo) => {
    const nextEnabled = !entry.enabled;
    if (entry.scope === 'system') {
      setConfirmTarget({ entry, nextEnabled });
      return;
    }
    void executeToggle(entry, nextEnabled, true);
  };

  const filteredEntries = useMemo(() => {
    const list = snapshot?.entries ?? [];
    const q = search.trim().toLowerCase();
    return list.filter((entry) => {
      if (scopeFilter !== 'All' && entry.scope !== scopeFilter) return false;
      if (categoryFilter !== 'All' && entry.category !== categoryFilter) return false;
      if (statusFilter === 'enabled' && !entry.enabled) return false;
      if (statusFilter === 'disabled' && entry.enabled) return false;
      if (statusFilter === 'missing' && entry.executableExists !== false) return false;
      if (q) {
        const hit =
          entry.name.toLowerCase().includes(q) ||
          entry.command.toLowerCase().includes(q) ||
          (entry.publisher ?? '').toLowerCase().includes(q) ||
          entry.location.toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });
  }, [snapshot?.entries, search, scopeFilter, categoryFilter, statusFilter]);

  const selectedEntry = useMemo(
    () => (selectedId ? snapshot?.entries.find((e) => e.id === selectedId) ?? null : null),
    [selectedId, snapshot?.entries]
  );

  return (
    <div className="mx-auto w-full max-w-[1440px] space-y-6 p-6 lg:p-8">
      <div className="flex flex-col gap-4 border-b border-[var(--border-subtle)] pb-5 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
            Startup Manager
          </h1>
          <p className="mt-1.5 text-xs text-[var(--text-secondary)]">
            {isElectron
              ? snapshot?.collectedAt
                ? `Updated ${formatTimeOnly(snapshot.collectedAt)} · Disabling preserves original entries via Windows StartupApproved`
                : loading
                  ? 'Inspecting Windows sign-in entries...'
                  : 'Ready to inspect startup items'
              : 'Browser preview mode — requires Windows Electron runtime'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            disabled={!isElectron || refreshing}
            onClick={() => void loadSnapshot(true)}
            className="inline-flex shrink-0 items-center gap-2 rounded border border-[var(--border-default)] bg-[var(--bg-card)] px-3.5 py-2 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 text-[var(--accent)] ${refreshing ? 'animate-spin' : ''}`} />
            <span>{refreshing ? 'Scanning...' : 'Refresh entries'}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              const highImpact = snapshot?.entries.filter((e) => e.enabled && /high/i.test(e.impactNote)).map((e) => e.id) ?? [];
              openSimulationWithContext({
                sourceRoute: 'startup',
                scenarioType: 'startup',
                startup: {
                  disableEntryIds: highImpact,
                },
                presetScenarioName: 'Startup Clean Boot Simulation',
              });
            }}
            className="inline-flex whitespace-nowrap shrink-0 items-center gap-1.5 rounded border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs font-semibold text-amber-300 transition-colors hover:bg-amber-500/20"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            <span>Simulate in Chamber</span>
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
          Windows Startup Manager inspects HKCU/HKLM Run registry hives and Startup folders inside the Windows Electron desktop app.
        </div>
      )}

      {isElectron && snapshot && !snapshot.available && snapshot.reason && (
        <div className="rounded-md border border-[var(--status-warning)]/40 bg-[var(--status-warning)]/10 px-4 py-3 text-xs text-[var(--text-primary)]">
          {snapshot.reason}
        </div>
      )}

      {isElectron && snapshot && snapshot.warnings.length > 0 && (
        <div className="rounded-md border border-[var(--border-default)] bg-[var(--bg-elevated)] px-4 py-3 text-xs text-[var(--text-secondary)]">
          <p className="font-medium text-[var(--status-warning)]">Discovery notes</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[11px]">
            {snapshot.warnings.map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Summary Tiles */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4">
          <p className="text-xs text-[var(--text-secondary)]">Total startup entries</p>
          <p className="mt-2 font-mono-tabular text-2xl font-semibold text-[var(--text-primary)]">
            {isElectron && snapshot?.available ? snapshot.totalCount : '—'}
          </p>
          <p className="mt-1.5 text-[11px] text-[var(--text-muted)]">Registry Run & Startup folders</p>
        </div>
        <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4">
          <p className="text-xs text-[var(--text-secondary)]">Enabled</p>
          <p className="mt-2 font-mono-tabular text-2xl font-semibold text-[var(--status-success)]">
            {isElectron && snapshot?.available ? snapshot.enabledCount : '—'}
          </p>
          <p className="mt-1.5 text-[11px] text-[var(--text-muted)]">Run automatically at sign-in</p>
        </div>
        <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4">
          <p className="text-xs text-[var(--text-secondary)]">Disabled (preserved)</p>
          <p className="mt-2 font-mono-tabular text-2xl font-semibold text-[var(--text-primary)]">
            {isElectron && snapshot?.available ? snapshot.disabledCount : '—'}
          </p>
          <p className="mt-1.5 text-[11px] text-[var(--text-muted)]">Kept safely for re-enabling</p>
        </div>
        <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4">
          <p className="text-xs text-[var(--text-secondary)]">Missing targets</p>
          <p className="mt-2 font-mono-tabular text-2xl font-semibold text-[var(--status-warning)]">
            {isElectron && snapshot?.available ? snapshot.missingTargetCount : '—'}
          </p>
          <p className="mt-1.5 text-[11px] text-[var(--text-muted)]">Executable path not found</p>
        </div>
      </section>

      {!isElectron ? (
        <section className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] px-6 py-12 text-center">
          <Power className="mx-auto h-9 w-9 text-[var(--accent)] opacity-85" />
          <h2 className="mt-4 text-base font-semibold text-[var(--text-primary)]">
            Windows Desktop Runtime Required
          </h2>
          <p className="mx-auto mt-2 max-w-xl text-xs leading-relaxed text-[var(--text-secondary)]">
            Launch ORACLE on Windows to inspect registry and startup-folder sign-in entries, verify missing targets, and safely toggle entries without deleting them.
          </p>
        </section>
      ) : (
        <div className={`grid grid-cols-1 gap-6 ${selectedEntry ? 'xl:grid-cols-[minmax(0,1fr)_360px]' : ''}`}>
          <div className="min-w-0 space-y-4">
            <div className="flex flex-col gap-3 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 lg:flex-row lg:items-center lg:justify-between">
              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Filter by scope"
                  value={scopeFilter}
                  onChange={(e) => setScopeFilter(e.target.value as StartupScope | 'All')}
                  className="rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-3 py-1.5 text-xs text-[var(--text-primary)]"
                >
                  <option value="All">All Scopes</option>
                  <option value="user">User Profile</option>
                  <option value="system">System-Wide</option>
                </select>
                <select
                  aria-label="Filter by status"
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
                  className="rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-3 py-1.5 text-xs text-[var(--text-primary)]"
                >
                  <option value="all">All Statuses</option>
                  <option value="enabled">Enabled</option>
                  <option value="disabled">Disabled</option>
                  <option value="missing">Missing Target</option>
                </select>
                <select
                  aria-label="Filter by category"
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value as StartupCategory | 'All')}
                  className="rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-3 py-1.5 text-xs text-[var(--text-primary)]"
                >
                  {CATEGORY_OPTIONS.map((c) => (
                    <option key={c} value={c}>
                      {c === 'All' ? 'All Categories' : c}
                    </option>
                  ))}
                </select>
              </div>
              <div className="relative min-w-[220px]">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search name, publisher, path..."
                  className="w-full rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] py-1.5 pl-8 pr-7 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
                />
                {search && (
                  <button
                    type="button"
                    aria-label="Clear search"
                    onClick={() => setSearch('')}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>
            </div>

            <div className="overflow-hidden rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)]">
              <div className="oracle-scroll max-h-[600px] overflow-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead className="sticky top-0 z-10 border-b border-[var(--border-default)] bg-[var(--bg-elevated)] text-[11px] uppercase tracking-wider text-[var(--text-secondary)]">
                    <tr>
                      <th className="px-4 py-3 font-medium">Entry</th>
                      <th className="hidden px-4 py-3 font-medium md:table-cell">Category</th>
                      <th className="px-4 py-3 font-medium">Scope</th>
                      <th className="hidden px-4 py-3 font-medium sm:table-cell">Target</th>
                      <th className="px-4 py-3 font-medium">State</th>
                      <th className="px-4 py-3 text-right font-medium">Control</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)]">
                    {filteredEntries.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="px-4 py-10 text-center text-[var(--text-muted)]">
                          {loading ? 'Loading startup entries...' : 'No startup entries match your filters.'}
                        </td>
                      </tr>
                    ) : (
                      filteredEntries.map((entry) => (
                        <tr
                          key={entry.id}
                          onClick={() => setSelectedId(entry.id)}
                          className={`cursor-pointer transition-colors ${
                            selectedId === entry.id
                              ? 'bg-[var(--accent-soft)]'
                              : 'hover:bg-[var(--bg-elevated)]/60'
                          }`}
                        >
                          <td className="max-w-[260px] px-4 py-3">
                            <p className="truncate font-medium text-[var(--text-primary)]">{entry.name}</p>
                            <p className="truncate text-[11px] text-[var(--text-muted)]">
                              {entry.publisher ?? entry.location}
                            </p>
                          </td>
                          <td className="hidden whitespace-nowrap px-4 py-3 text-[var(--text-secondary)] md:table-cell">
                            {entry.category}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3">
                            <span
                              className={
                                entry.scope === 'system'
                                  ? 'text-[var(--accent)]'
                                  : 'text-[var(--text-secondary)]'
                              }
                            >
                              {entry.scope === 'system' ? 'System' : 'User'}
                            </span>
                          </td>
                          <td className="hidden whitespace-nowrap px-4 py-3 sm:table-cell">
                            {entry.executableExists === false ? (
                              <span className="inline-flex items-center gap-1 text-[var(--status-warning)]">
                                <AlertTriangle className="h-3.5 w-3.5" />
                                Missing
                              </span>
                            ) : entry.executableExists === true ? (
                              <span className="inline-flex items-center gap-1 text-[var(--status-success)]">
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                Verified
                              </span>
                            ) : (
                              <span className="text-[var(--text-muted)]">Unknown</span>
                            )}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3">
                            <span
                              className={
                                entry.enabled
                                  ? 'font-medium text-[var(--status-success)]'
                                  : 'text-[var(--text-muted)]'
                              }
                            >
                              {entry.enabled ? 'Enabled' : 'Disabled'}
                            </span>
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-right">
                            <button
                              type="button"
                              disabled={busyId === entry.id}
                              onClick={(e) => {
                                e.stopPropagation();
                                requestToggle(entry);
                              }}
                              className="rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-3 py-1 text-[11px] font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--accent)] disabled:opacity-50"
                            >
                              {busyId === entry.id
                                ? 'Updating...'
                                : entry.enabled
                                  ? 'Disable'
                                  : 'Enable'}
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {selectedEntry && (
            <aside className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] p-5">
              <div className="flex items-start justify-between gap-2 border-b border-[var(--border-subtle)] pb-4">
                <div className="min-w-0">
                  <p className="text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                    Startup Entry Details
                  </p>
                  <h2 className="mt-1 truncate text-base font-semibold text-[var(--text-primary)]">
                    {selectedEntry.name}
                  </h2>
                </div>
                <button
                  type="button"
                  aria-label="Close details"
                  onClick={() => setSelectedId(null)}
                  className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-secondary)] hover:text-[var(--text-primary)]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="mt-4 space-y-4 text-xs">
                <div>
                  <p className="text-[11px] text-[var(--text-muted)]">Location</p>
                  <p className="mt-0.5 font-mono-tabular text-[var(--text-primary)]">{selectedEntry.location}</p>
                </div>
                <div>
                  <p className="text-[11px] text-[var(--text-muted)]">Publisher & Category</p>
                  <p className="mt-0.5 text-[var(--text-primary)]">
                    {selectedEntry.publisher ?? 'Unknown publisher'} · {selectedEntry.category}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-[var(--text-muted)]">Startup Command</p>
                  <p className="mt-1 break-all rounded bg-[var(--bg-secondary)] p-2 font-mono-tabular text-[11px] text-[var(--text-secondary)]">
                    {selectedEntry.command}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-[var(--text-muted)]">Boot Impact</p>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-[var(--text-secondary)]">
                    {selectedEntry.impactNote}
                  </p>
                </div>
                {selectedEntry.warning && (
                  <div className="flex gap-2 rounded border border-[var(--status-warning)]/35 bg-[var(--status-warning)]/10 p-3 text-[11px] text-[var(--text-primary)]">
                    <ShieldAlert className="h-4 w-4 shrink-0 text-[var(--status-warning)]" />
                    <p>{selectedEntry.warning}</p>
                  </div>
                )}
                <div className="border-t border-[var(--border-subtle)] pt-4">
                  <button
                    type="button"
                    disabled={busyId === selectedEntry.id}
                    onClick={() => requestToggle(selectedEntry)}
                    className="w-full rounded bg-[var(--accent)] px-4 py-2 text-xs font-medium text-[var(--accent-contrast)] transition-colors hover:bg-[var(--accent-secondary)] disabled:opacity-50"
                  >
                    {selectedEntry.enabled ? 'Disable at sign-in (keep backup)' : 'Re-enable at sign-in'}
                  </button>
                  {selectedEntry.enabled && (
                    <button
                      type="button"
                      onClick={() => {
                        openSimulationWithContext({
                          sourceRoute: 'startup',
                          scenarioType: 'startup',
                          startup: {
                            disableEntryIds: [selectedEntry.id],
                          },
                          presetScenarioName: `Simulate Disabling ${selectedEntry.name}`,
                        });
                      }}
                      className="mt-2 w-full rounded border border-amber-500/30 bg-amber-500/10 px-4 py-1.5 text-xs font-semibold text-amber-300 transition-colors hover:bg-amber-500/20"
                    >
                      Simulate Disabling in Chamber
                    </button>
                  )}
                </div>
              </div>
            </aside>
          )}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(confirmTarget)}
        title={
          confirmTarget?.nextEnabled
            ? `Enable "${confirmTarget.entry.name}"?`
            : `Disable "${confirmTarget?.entry.name}"?`
        }
        description={
          confirmTarget
            ? `This is a system-wide startup entry (${confirmTarget.entry.location}). Changing it affects all user accounts and may require administrator permissions. ORACLE uses Windows StartupApproved so the original entry is never deleted.`
            : ''
        }
        confirmLabel={confirmTarget?.nextEnabled ? 'Enable Entry' : 'Disable Entry'}
        destructive={Boolean(confirmTarget && !confirmTarget.nextEnabled)}
        onCancel={() => setConfirmTarget(null)}
        onConfirm={() => {
          const target = confirmTarget;
          setConfirmTarget(null);
          if (target) void executeToggle(target.entry, target.nextEnabled, true);
        }}
      />
    </div>
  );
}
