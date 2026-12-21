import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ExternalLink,
  FolderOpen,
  Monitor,
  RefreshCw,
  Search,
  Settings2,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { useOracle } from '../../app/providers/OracleProvider';
import { ConfirmDialog } from '../../components/common/ConfirmDialog';
import { oracleClient } from '../../services/oracleClient';
import type {
  ApplicationActionKind,
  ApplicationCategory,
  ApplicationScope,
  ApplicationsDiscoverySnapshot,
  InstalledApplicationInfo,
} from '../../types/oracle';
import { formatBytes, formatTimeOnly } from '../../utils/format';

const CATEGORY_OPTIONS: Array<{ value: ApplicationCategory | 'All'; label: string }> = [
  { value: 'All', label: 'All Categories' },
  { value: 'Desktop Applications', label: 'Desktop Apps' },
  { value: 'System Utilities', label: 'System Utilities' },
  { value: 'Development Tools', label: 'Development Tools' },
  { value: 'Games', label: 'Games' },
  { value: 'Other', label: 'Other' },
];

const SCOPE_OPTIONS: Array<{ value: ApplicationScope | 'All'; label: string }> = [
  { value: 'All', label: 'All Scopes' },
  { value: 'system', label: 'System (Machine)' },
  { value: 'user', label: 'User Profile' },
];

const RUNNING_OPTIONS: Array<{ value: 'all' | 'running' | 'installed'; label: string }> = [
  { value: 'all', label: 'All Software' },
  { value: 'running', label: 'Running Now' },
  { value: 'installed', label: 'Installed Only' },
];

export function ApplicationsModule() {
  const { isElectron, setAssistantOpen, showToast } = useOracle();

  const [snapshot, setSnapshot] = useState<ApplicationsDiscoverySnapshot | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [fetchError, setFetchError] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedCategory, setSelectedCategory] = useState<ApplicationCategory | 'All'>('All');
  const [selectedScope, setSelectedScope] = useState<ApplicationScope | 'All'>('All');
  const [selectedRunningMode, setSelectedRunningMode] = useState<'all' | 'running' | 'installed'>('all');
  const [sortField, setSortField] = useState<'name' | 'publisher' | 'category' | 'status'>('name');
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('asc');

  const [selectedAppId, setSelectedAppId] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState<boolean>(false);
  const [pendingAction, setPendingAction] = useState<{
    app: InstalledApplicationInfo;
    action: ApplicationActionKind;
  } | null>(null);

  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const fetchApplications = useCallback(async (forceRefresh = false) => {
    if (!isElectron) {
      setLoading(false);
      return;
    }
    setRefreshing(true);
    setFetchError(null);
    try {
      const result = await oracleClient.applications.getSnapshot(
        forceRefresh ? { forceRefresh: true } : undefined
      );
      if (!mountedRef.current) return;
      setSnapshot(result);
      if (result.reason) {
        setFetchError(result.reason);
      }
    } catch (err) {
      if (!mountedRef.current) return;
      const msg = err instanceof Error ? err.message : 'Failed to query installed applications.';
      setFetchError(msg);
      showToast(msg, 'error');
    } finally {
      if (mountedRef.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [isElectron, showToast]);

  useEffect(() => {
    void fetchApplications(false);
  }, [fetchApplications]);

  const filteredApplications = useMemo(() => {
    const apps = snapshot?.applications ?? [];
    const query = searchQuery.trim().toLowerCase();

    return apps
      .filter((app) => {
        if (selectedCategory !== 'All' && app.category !== selectedCategory) {
          return false;
        }
        if (selectedScope !== 'All' && app.scope !== selectedScope) {
          return false;
        }
        if (selectedRunningMode === 'running' && !app.running) {
          return false;
        }
        if (selectedRunningMode === 'installed' && app.running) {
          return false;
        }
        if (query) {
          const matchName = app.name.toLowerCase().includes(query);
          const matchPub = (app.publisher ?? '').toLowerCase().includes(query);
          const matchLoc = (app.installLocation ?? '').toLowerCase().includes(query);
          const matchVer = (app.version ?? '').toLowerCase().includes(query);
          if (!matchName && !matchPub && !matchLoc && !matchVer) {
            return false;
          }
        }
        return true;
      })
      .sort((a, b) => {
        let cmp = 0;
        if (sortField === 'name') {
          cmp = a.name.localeCompare(b.name);
        } else if (sortField === 'publisher') {
          cmp = (a.publisher ?? '').localeCompare(b.publisher ?? '');
        } else if (sortField === 'category') {
          cmp = a.category.localeCompare(b.category);
        } else if (sortField === 'status') {
          const aRun = a.running ? 1 : 0;
          const bRun = b.running ? 1 : 0;
          cmp = bRun - aRun || a.name.localeCompare(b.name);
        }
        return sortDirection === 'asc' ? cmp : -cmp;
      });
  }, [snapshot?.applications, searchQuery, selectedCategory, selectedScope, selectedRunningMode, sortField, sortDirection]);

  const selectedApp = useMemo(() => {
    if (!selectedAppId || !snapshot) return null;
    return snapshot.applications.find((a) => a.id === selectedAppId) ?? null;
  }, [selectedAppId, snapshot]);

  const runningCount = useMemo(() => {
    return snapshot?.applications.filter((a) => a.running).length ?? 0;
  }, [snapshot?.applications]);

  const systemCount = useMemo(() => {
    return snapshot?.applications.filter((a) => a.scope === 'system').length ?? 0;
  }, [snapshot?.applications]);

  const userCount = useMemo(() => {
    return snapshot?.applications.filter((a) => a.scope === 'user').length ?? 0;
  }, [snapshot?.applications]);

  return (
    <div className="mx-auto w-full max-w-[1440px] space-y-6 p-6 lg:p-8">
      {/* Header */}
      <div className="flex flex-col gap-4 border-b border-[var(--border-subtle)] pb-5 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
            Applications
          </h1>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--text-secondary)]">
            <span className={isElectron ? 'text-[var(--status-success)]' : 'text-[var(--status-warning)]'}>
              {isElectron
                ? snapshot?.collectedAt
                  ? `Updated ${formatTimeOnly(snapshot.collectedAt)} · Read-only Windows registry inventory`
                  : loading
                  ? 'Inspecting installed software...'
                  : 'Awaiting software scan'
                : 'Browser preview mode'}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            disabled={refreshing || !isElectron}
            onClick={() => void fetchApplications(true)}
            className="inline-flex whitespace-nowrap shrink-0 items-center gap-2 rounded border border-[var(--border-default)] bg-[var(--bg-card)] px-3.5 py-1.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 text-[var(--accent)] ${refreshing ? 'animate-spin' : ''}`}
            />
            <span>{refreshing ? 'Scanning...' : 'Scan software'}</span>
          </button>
          <button
            type="button"
            onClick={() => setAssistantOpen(true)}
            className="inline-flex whitespace-nowrap shrink-0 items-center gap-1.5 rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--accent)]/60"
          >
            <Sparkles className="h-3.5 w-3.5 text-[var(--accent)]" />
            <span>Ask ORACLE</span>
          </button>
        </div>
      </div>

      {!isElectron && (
        <div className="rounded-md border border-[var(--status-warning)]/40 bg-[var(--status-warning)]/10 px-4 py-3 text-xs leading-relaxed text-[var(--text-primary)]">
          Running in browser preview. Installed software enumeration from Windows registry hives and
          running process attribution require the Windows Electron desktop runtime.
        </div>
      )}

      {fetchError && isElectron && (
        <div className="rounded-md border border-[var(--status-error)]/45 bg-[var(--status-error)]/10 px-4 py-3 text-xs text-[var(--text-primary)]">
          {fetchError}
        </div>
      )}

      {isElectron && snapshot?.available && snapshot.warnings.length > 0 && (
        <div
          role="status"
          className="rounded-md border border-[var(--status-warning)]/40 bg-[var(--status-warning)]/10 px-4 py-3 text-xs text-[var(--text-primary)] space-y-1"
        >
          <p className="font-medium">Partial discovery warnings</p>
          <ul className="list-disc pl-4 space-y-0.5 text-[11px] text-[var(--text-secondary)]">
            {snapshot.warnings.map((warning, idx) => (
              <li key={`${idx}-${warning}`}>{warning}</li>
            ))}
          </ul>
        </div>
      )}

      {isElectron && snapshot?.available && snapshot.truncated && (
        <div
          role="status"
          className="rounded-md border border-[var(--border-default)] bg-[var(--bg-secondary)] px-4 py-2.5 text-xs text-[var(--text-secondary)]"
        >
          Showing the first {snapshot.applications.length} of {snapshot.totalCount} discovered
          applications (display cap applied for responsiveness).
        </div>
      )}

      {/* Summary Tiles */}
      <section aria-label="Applications summary" className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="flex flex-col justify-between rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4">
          <p className="text-xs font-medium text-[var(--text-secondary)]">Installed software</p>
          <p className="mt-2.5 font-mono-tabular text-2xl font-semibold text-[var(--text-primary)]">
            {isElectron && snapshot?.available ? snapshot.totalCount : '—'}
          </p>
          <p className="mt-2 text-[11px] text-[var(--text-muted)]">HKLM & HKCU uninstall registries</p>
        </div>
        <div className="flex flex-col justify-between rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4">
          <p className="text-xs font-medium text-[var(--text-secondary)]">Running now</p>
          <p className="mt-2.5 font-mono-tabular text-2xl font-semibold text-[var(--status-success)]">
            {isElectron && snapshot?.available ? runningCount : '—'}
          </p>
          <p className="mt-2 text-[11px] text-[var(--text-muted)]">Correlated active PIDs</p>
        </div>
        <div className="flex flex-col justify-between rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4">
          <p className="text-xs font-medium text-[var(--text-secondary)]">System scope</p>
          <p className="mt-2.5 font-mono-tabular text-2xl font-semibold text-[var(--text-primary)]">
            {isElectron && snapshot?.available ? systemCount : '—'}
          </p>
          <p className="mt-2 text-[11px] text-[var(--text-muted)]">Machine-wide installations</p>
        </div>
        <div className="flex flex-col justify-between rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4">
          <p className="text-xs font-medium text-[var(--text-secondary)]">User scope</p>
          <p className="mt-2.5 font-mono-tabular text-2xl font-semibold text-[var(--text-primary)]">
            {isElectron && snapshot?.available ? userCount : '—'}
          </p>
          <p className="mt-2 text-[11px] text-[var(--text-muted)]">Profile-local installations</p>
        </div>
      </section>

      {!isElectron ? (
        <section className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] px-6 py-12 text-center">
          <Monitor className="mx-auto h-9 w-9 text-[var(--accent)] opacity-85" />
          <h2 className="mt-4 text-base font-semibold text-[var(--text-primary)]">
            Windows Desktop Runtime Required
          </h2>
          <p className="mx-auto mt-2 max-w-xl text-xs leading-relaxed text-[var(--text-secondary)]">
            ORACLE reads real installed software keys from the Windows registry. Export and launch the
            Electron desktop build on Windows to view your installed applications inventory.
          </p>
        </section>
      ) : (
        <div className={`grid grid-cols-1 gap-6 ${selectedApp ? 'xl:grid-cols-[minmax(0,1fr)_380px]' : ''}`}>
          <div className="min-w-0 space-y-4">
            {/* Toolbar */}
            <div className="flex flex-col gap-3 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 xl:flex-row xl:items-center xl:justify-between">
              <div className="flex flex-wrap items-center gap-2.5">
                {/* Category Filter */}
                <select
                  aria-label="Filter by category"
                  value={selectedCategory}
                  onChange={(e) => setSelectedCategory(e.target.value as ApplicationCategory | 'All')}
                  className="rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-3 py-1.5 text-xs text-[var(--text-primary)]"
                >
                  {CATEGORY_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>

                {/* Scope Filter */}
                <select
                  aria-label="Filter by scope"
                  value={selectedScope}
                  onChange={(e) => setSelectedScope(e.target.value as ApplicationScope | 'All')}
                  className="rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-3 py-1.5 text-xs text-[var(--text-primary)]"
                >
                  {SCOPE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>

                {/* Running Status Filter */}
                <select
                  aria-label="Filter by running status"
                  value={selectedRunningMode}
                  onChange={(e) => setSelectedRunningMode(e.target.value as 'all' | 'running' | 'installed')}
                  className="rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-3 py-1.5 text-xs text-[var(--text-primary)]"
                >
                  {RUNNING_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              {/* Search & Sort */}
              <div className="flex flex-wrap items-center gap-2.5">
                <div className="relative min-w-[220px] flex-1 sm:flex-initial">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search name, publisher..."
                    aria-label="Search installed applications"
                    className="w-full rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] py-1.5 pl-8 pr-7 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      aria-label="Clear search"
                      onClick={() => setSearchQuery('')}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </div>

                <div className="inline-flex items-center gap-1.5">
                  <label htmlFor="oracle-app-sort" className="text-[11px] text-[var(--text-muted)]">
                    Sort
                  </label>
                  <select
                    id="oracle-app-sort"
                    value={sortField}
                    onChange={(e) =>
                      setSortField(e.target.value as 'name' | 'publisher' | 'category' | 'status')
                    }
                    className="rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
                  >
                    <option value="name">Name</option>
                    <option value="publisher">Publisher</option>
                    <option value="category">Category</option>
                    <option value="status">Status</option>
                  </select>
                  <button
                    type="button"
                    aria-label={`Sort ${sortDirection === 'asc' ? 'descending' : 'ascending'}`}
                    title={`Sort ${sortDirection === 'asc' ? 'descending' : 'ascending'}`}
                    onClick={() => setSortDirection((prev) => (prev === 'asc' ? 'desc' : 'asc'))}
                    className="inline-flex h-[30px] w-[30px] items-center justify-center rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                  >
                    {sortDirection === 'asc' ? (
                      <ArrowUp className="h-3.5 w-3.5" />
                    ) : (
                      <ArrowDown className="h-3.5 w-3.5" />
                    )}
                  </button>
                </div>
              </div>
            </div>

            {/* Applications Table */}
            <div className="overflow-hidden rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)]">
              <div className="oracle-scroll max-h-[640px] overflow-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead className="sticky top-0 z-10 border-b border-[var(--border-default)] bg-[var(--bg-elevated)] text-[11px] uppercase tracking-wider text-[var(--text-secondary)]">
                    <tr>
                      <th className="px-4 py-3 font-medium">Application</th>
                      <th className="px-4 py-3 font-medium">Category</th>
                      <th className="hidden px-4 py-3 font-medium md:table-cell">Publisher</th>
                      <th className="hidden px-4 py-3 font-medium sm:table-cell">Version</th>
                      <th className="px-4 py-3 font-medium">Scope</th>
                      <th className="px-4 py-3 font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)]">
                    {filteredApplications.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="px-4 py-10 text-center text-xs text-[var(--text-muted)]">
                          {loading
                            ? 'Loading installed applications...'
                            : 'No applications match the current filter or search criteria.'}
                        </td>
                      </tr>
                    ) : (
                      filteredApplications.map((app) => {
                        const isSelected = selectedAppId === app.id;
                        return (
                          <tr
                            key={app.id}
                            tabIndex={0}
                            aria-selected={isSelected}
                            onClick={() => setSelectedAppId(app.id)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                setSelectedAppId(app.id);
                              }
                            }}
                            className={`cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-[var(--accent)] ${
                              isSelected
                                ? 'bg-[var(--accent-soft)]'
                                : 'hover:bg-[var(--bg-elevated)]/70'
                            }`}
                          >
                            <td className="max-w-[280px] px-4 py-3">
                              <p className="truncate font-medium text-[var(--text-primary)]" title={app.name}>
                                {app.name}
                              </p>
                              {app.installLocation && (
                                <p
                                  className="truncate font-mono-tabular text-[11px] text-[var(--text-muted)]"
                                  title={app.installLocation}
                                >
                                  {app.installLocation}
                                </p>
                              )}
                            </td>
                            <td className="whitespace-nowrap px-4 py-3">
                              <span className="inline-flex items-center rounded bg-[var(--bg-secondary)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)]">
                                {app.category}
                              </span>
                            </td>
                            <td className="hidden max-w-[200px] px-4 py-3 md:table-cell">
                              <span className="truncate text-[var(--text-secondary)]" title={app.publisher ?? 'Unknown'}>
                                {app.publisher ?? '—'}
                              </span>
                            </td>
                            <td className="hidden whitespace-nowrap px-4 py-3 font-mono-tabular text-[var(--text-secondary)] sm:table-cell">
                              {app.version ?? '—'}
                            </td>
                            <td className="whitespace-nowrap px-4 py-3">
                              <span
                                className={`inline-flex items-center gap-1 text-[11px] font-medium ${
                                  app.scope === 'system' ? 'text-[var(--accent)]' : 'text-[var(--text-secondary)]'
                                }`}
                              >
                                {app.scope === 'system' ? 'System' : 'User'}
                              </span>
                            </td>
                            <td className="whitespace-nowrap px-4 py-3">
                              {app.running ? (
                                <span className="inline-flex items-center gap-1.5 rounded bg-[var(--status-success)]/15 px-2 py-0.5 text-[11px] font-medium text-[var(--status-success)]">
                                  <span className="h-1.5 w-1.5 rounded-full bg-[var(--status-success)] animate-pulse" />
                                  Running ({app.activePids.length})
                                </span>
                              ) : (
                                <span className="text-[11px] text-[var(--text-muted)]">Installed</span>
                              )}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {/* Application Detail Drawer */}
          {selectedApp && (
            <aside
              aria-label="Application details"
              className="flex flex-col rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] p-5"
            >
              <div className="flex items-start justify-between gap-3 border-b border-[var(--border-subtle)] pb-4">
                <div className="min-w-0">
                  <p className="text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                    Installed Software Details
                  </p>
                  <h2 className="mt-1 truncate text-base font-semibold text-[var(--text-primary)]" title={selectedApp.name}>
                    {selectedApp.name}
                  </h2>
                </div>
                <button
                  type="button"
                  aria-label="Close details"
                  onClick={() => setSelectedAppId(null)}
                  className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-secondary)] hover:text-[var(--text-primary)]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="oracle-scroll mt-4 max-h-[560px] space-y-4 overflow-y-auto pr-1 text-xs">
                <div>
                  <p className="text-[11px] text-[var(--text-muted)]">Publisher</p>
                  <p className="mt-0.5 font-medium text-[var(--text-primary)]">{selectedApp.publisher ?? 'Unknown'}</p>
                </div>

                <div>
                  <p className="text-[11px] text-[var(--text-muted)]">Version</p>
                  <p className="mt-0.5 font-mono-tabular text-[var(--text-primary)]">{selectedApp.version ?? 'Unknown'}</p>
                </div>

                <div>
                  <p className="text-[11px] text-[var(--text-muted)]">Category</p>
                  <p className="mt-0.5 font-medium text-[var(--text-primary)]">{selectedApp.category}</p>
                </div>

                <div>
                  <p className="text-[11px] text-[var(--text-muted)]">Scope & Source</p>
                  <p className="mt-0.5 font-medium text-[var(--text-primary)]">
                    {selectedApp.scope === 'system' ? 'System (Machine-wide)' : 'User Profile'} ({selectedApp.source.toUpperCase()})
                  </p>
                </div>

                {(selectedApp.installDate || selectedApp.estimatedSizeBytes !== null) && (
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <p className="text-[11px] text-[var(--text-muted)]">Install Date</p>
                      <p className="mt-0.5 font-mono-tabular text-[var(--text-primary)]">
                        {selectedApp.installDate ?? '—'}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-[var(--text-muted)]">Estimated Size</p>
                      <p className="mt-0.5 font-mono-tabular text-[var(--text-primary)]">
                        {selectedApp.estimatedSizeBytes !== null
                          ? formatBytes(selectedApp.estimatedSizeBytes)
                          : '—'}
                      </p>
                    </div>
                  </div>
                )}

                <div>
                  <p className="text-[11px] text-[var(--text-muted)]">Install Location / Path</p>
                  <p className="mt-0.5 font-mono-tabular text-[11px] text-[var(--text-secondary)] break-all bg-[var(--bg-secondary)] p-2 rounded">
                    {selectedApp.installLocation ?? 'Not specified in registry'}
                  </p>
                </div>

                {/* Phase 3 Application Management Actions */}
                <div className="space-y-2 border-t border-[var(--border-subtle)] pt-4">
                  <p className="text-[11px] font-medium text-[var(--text-primary)]">Management Actions</p>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={actionBusy || !selectedApp.canLaunch}
                      onClick={async () => {
                        setActionBusy(true);
                        try {
                          const res = await oracleClient.applicationActions.perform({
                            appId: selectedApp.id,
                            action: 'open',
                          });
                          showToast(res.message, res.ok ? 'success' : 'warning');
                        } finally {
                          setActionBusy(false);
                        }
                      }}
                      className="inline-flex items-center justify-center gap-1.5 rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-3 py-2 text-[11px] font-medium text-[var(--text-primary)] hover:border-[var(--accent)] disabled:opacity-45"
                    >
                      <ExternalLink className="h-3.5 w-3.5 text-[var(--accent)]" />
                      <span>Open</span>
                    </button>
                    <button
                      type="button"
                      disabled={actionBusy || !selectedApp.installLocation}
                      onClick={async () => {
                        setActionBusy(true);
                        try {
                          const res = await oracleClient.applicationActions.perform({
                            appId: selectedApp.id,
                            action: 'open-location',
                          });
                          showToast(res.message, res.ok ? 'success' : 'warning');
                        } finally {
                          setActionBusy(false);
                        }
                      }}
                      className="inline-flex items-center justify-center gap-1.5 rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-3 py-2 text-[11px] font-medium text-[var(--text-primary)] hover:border-[var(--accent)] disabled:opacity-45"
                    >
                      <FolderOpen className="h-3.5 w-3.5" />
                      <span>Folder</span>
                    </button>
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={() => setPendingAction({ app: selectedApp, action: 'modify' })}
                      className="inline-flex items-center justify-center gap-1.5 rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-3 py-2 text-[11px] font-medium text-[var(--text-primary)] hover:border-[var(--accent)] disabled:opacity-45"
                    >
                      <Settings2 className="h-3.5 w-3.5" />
                      <span>Modify</span>
                    </button>
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={() => setPendingAction({ app: selectedApp, action: 'uninstall' })}
                      className="inline-flex items-center justify-center gap-1.5 rounded border border-[var(--status-error)]/40 bg-[var(--status-error)]/10 px-3 py-2 text-[11px] font-medium text-[var(--status-error)] hover:bg-[var(--status-error)]/20 disabled:opacity-45"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Uninstall</span>
                    </button>
                  </div>
                </div>

                <div className="border-t border-[var(--border-subtle)] pt-4">
                  <p className="text-[11px] font-medium text-[var(--text-primary)]">Running Status & Resource Attribution</p>
                  {selectedApp.running ? (
                    <div className="mt-2 space-y-2 rounded border border-[var(--status-success)]/30 bg-[var(--status-success)]/10 p-3">
                      <div className="flex items-center justify-between">
                        <span className="font-medium text-[var(--status-success)]">Active Now</span>
                        <span className="font-mono-tabular text-[11px]">
                          PIDs: {selectedApp.activePids.join(', ')}
                        </span>
                      </div>
                      {selectedApp.cpuUsagePercent !== null && (
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="text-[var(--text-secondary)]">CPU Usage</span>
                          <span className="font-mono-tabular font-medium text-[var(--text-primary)]">
                            {selectedApp.cpuUsagePercent.toFixed(1)}%
                          </span>
                        </div>
                      )}
                      {selectedApp.memoryUsageBytes !== null && (
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="text-[var(--text-secondary)]">Memory Working Set</span>
                          <span className="font-mono-tabular font-medium text-[var(--text-primary)]">
                            {formatBytes(selectedApp.memoryUsageBytes)}
                          </span>
                        </div>
                      )}
                    </div>
                  ) : (
                    <p className="mt-1 text-[11px] text-[var(--text-muted)]">
                      No active processes currently matched to this installed application.
                    </p>
                  )}
                </div>

                <div className="rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] p-3 text-[11px] text-[var(--text-secondary)] space-y-1.5">
                  <p className="font-medium text-[var(--text-primary)]">Safety & Permissions Notice</p>
                  <p>
                    Win32 modify and uninstall actions safely open Windows Installed Apps so official vendor installers manage elevation without silently removing user data. Microsoft Store packages use validated Appx removal with automatic fallback.
                  </p>
                </div>
              </div>
            </aside>
          )}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(pendingAction)}
        title={
          pendingAction?.action === 'uninstall'
            ? `Uninstall "${pendingAction.app.name}"?`
            : `Modify "${pendingAction?.app.name ?? 'Application'}"?`
        }
        description={
          pendingAction?.action === 'uninstall'
            ? pendingAction.app.source === 'msix'
              ? 'ORACLE will request removal of this Microsoft Store package via Windows. If elevation is required, Windows Installed Apps will open automatically.'
              : 'ORACLE will open Windows Installed Apps so you can safely uninstall this software using its official Windows mechanism. Personal app data is not silently removed.'
            : 'ORACLE will open Windows Installed Apps so you can modify or repair this application using its official Windows mechanism.'
        }
        confirmLabel={pendingAction?.action === 'uninstall' ? 'Proceed to Uninstall' : 'Open Installed Apps'}
        destructive={pendingAction?.action === 'uninstall'}
        onCancel={() => setPendingAction(null)}
        onConfirm={async () => {
          const target = pendingAction;
          setPendingAction(null);
          if (!target) return;
          setActionBusy(true);
          try {
            const res = await oracleClient.applicationActions.perform({
              appId: target.app.id,
              action: target.action,
              confirmed: true,
            });
            showToast(res.message, res.ok ? 'success' : 'warning');
          } finally {
            setActionBusy(false);
          }
        }}
      />
    </div>
  );
}
