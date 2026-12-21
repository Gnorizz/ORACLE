import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ChevronRight,
  Copy,
  File as FileIcon,
  Folder,
  FolderPlus,
  Info,
  MoveRight,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useOracle } from '../../app/providers/OracleProvider';
import { ConfirmDialog } from '../../components/common/ConfirmDialog';
import { oracleClient } from '../../services/oracleClient';
import type {
  FileBrowseResult,
  FileConflictStrategy,
  FileEntryInfo,
  FilePropertiesResult,
  FileRootDescriptor,
  FileSortField,
} from '../../types/oracle';
import { formatBytes } from '../../utils/format';

export function FilesModule() {
  const { isElectron, showToast } = useOracle();
  const [roots, setRoots] = useState<FileRootDescriptor[]>([]);
  const [activeRoot, setActiveRoot] = useState<FileRootDescriptor | null>(null);
  const [browseData, setBrowseData] = useState<FileBrowseResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<FileEntryInfo[] | null>(null);
  const [sortBy, setSortBy] = useState<FileSortField>('name');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [filterType, setFilterType] = useState<'all' | 'files' | 'directories'>('all');
  const [selectedPaths, setSelectedPaths] = useState<Set<string>>(new Set());
  const [properties, setProperties] = useState<FilePropertiesResult | null>(null);

  // Dialogs
  const [mkdirOpen, setMkdirOpen] = useState(false);
  const [mkdirName, setMkdirName] = useState('');
  const [renameTarget, setRenameTarget] = useState<FileEntryInfo | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [transferModal, setTransferModal] = useState<{ mode: 'copy' | 'move'; destDir: string; strategy: FileConflictStrategy } | null>(null);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);

  const loadDirectory = useCallback(
    async (rootPath: string, directoryPath?: string) => {
      setLoading(true);
      setSearchResults(null);
      try {
        const res = await oracleClient.files.browse({
          rootPath,
          directoryPath,
          sortBy,
          sortDir,
          filterType,
        });
        setBrowseData(res);
        setSelectedPaths(new Set());
        if (!res.ok && res.message) showToast(res.message, 'warning');
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Unable to browse folder.', 'error');
      } finally {
        setLoading(false);
      }
    },
    [sortBy, sortDir, filterType, showToast]
  );

  const loadRoots = useCallback(async () => {
    if (!isElectron) return;
    const list = await oracleClient.files.getRoots();
    setRoots(list);
    if (list.length > 0 && !activeRoot) {
      const firstAvail = list.find((r) => r.available && r.path);
      if (firstAvail) {
        setActiveRoot(firstAvail);
        await loadDirectory(firstAvail.path);
      }
    }
  }, [isElectron, activeRoot, loadDirectory]);

  useEffect(() => {
    void loadRoots();
  }, [loadRoots]);

  const handleAddCustomRoot = async () => {
    const res = await oracleClient.files.addCustomRoot();
    if (res.cancelled) return;
    if (res.ok && res.root) {
      showToast(res.message, 'success');
      const list = await oracleClient.files.getRoots();
      setRoots(list);
      const next = list.find((r) => r.path === res.root?.path);
      if (next) {
        setActiveRoot(next);
        await loadDirectory(next.path);
      }
    } else {
      showToast(res.message, 'warning');
    }
  };

  const handleSearch = async () => {
    if (!activeRoot || !searchQuery.trim()) {
      setSearchResults(null);
      return;
    }
    setLoading(true);
    try {
      const res = await oracleClient.files.search({
        rootPath: activeRoot.path,
        directoryPath: browseData?.currentPath ?? activeRoot.path,
        query: searchQuery.trim(),
      });
      if (res.ok) {
        setSearchResults(res.entries);
      } else {
        showToast(res.message ?? 'Search failed.', 'warning');
      }
    } finally {
      setLoading(false);
    }
  };

  const displayedEntries = searchResults ?? browseData?.entries ?? [];

  const toggleSelection = (targetPath: string) => {
    setSelectedPaths((prev) => {
      const next = new Set(prev);
      if (next.has(targetPath)) next.delete(targetPath);
      else next.add(targetPath);
      return next;
    });
  };

  const selectedEntries = useMemo(
    () => displayedEntries.filter((e) => selectedPaths.has(e.path)),
    [displayedEntries, selectedPaths]
  );

  const handleInspectProperties = async (entry: FileEntryInfo) => {
    const res = await oracleClient.files.getProperties(entry.path);
    setProperties(res);
  };

  const handleMkdir = async () => {
    if (!browseData || !mkdirName.trim()) return;
    const res = await oracleClient.files.mkdir({
      parentPath: browseData.currentPath,
      name: mkdirName.trim(),
    });
    showToast(res.message, res.ok ? 'success' : 'error');
    setMkdirOpen(false);
    setMkdirName('');
    if (res.ok && activeRoot) await loadDirectory(activeRoot.path, browseData.currentPath);
  };

  const handleRename = async () => {
    if (!renameTarget || !renameValue.trim() || !activeRoot || !browseData) return;
    const res = await oracleClient.files.rename({
      targetPath: renameTarget.path,
      newName: renameValue.trim(),
    });
    showToast(res.message, res.ok ? 'success' : 'error');
    setRenameTarget(null);
    if (res.ok) await loadDirectory(activeRoot.path, browseData.currentPath);
  };

  const handleTransfer = async () => {
    if (!transferModal || selectedPaths.size === 0 || !activeRoot || !browseData) return;
    const fn = transferModal.mode === 'copy' ? oracleClient.files.copy : oracleClient.files.move;
    const res = await fn({
      sourcePaths: Array.from(selectedPaths),
      destinationDir: transferModal.destDir,
      conflictStrategy: transferModal.strategy,
    });
    showToast(res.message, res.ok ? 'success' : 'warning');
    setTransferModal(null);
    await loadDirectory(activeRoot.path, browseData.currentPath);
  };

  const handleDelete = async () => {
    setDeleteConfirmOpen(false);
    if (!activeRoot || !browseData || selectedPaths.size === 0) return;
    const res = await oracleClient.files.deleteEntries({
      targetPaths: Array.from(selectedPaths),
      confirmed: true,
    });
    showToast(res.message, res.ok ? 'success' : 'warning');
    await loadDirectory(activeRoot.path, browseData.currentPath);
  };

  return (
    <div className="mx-auto w-full max-w-[1440px] space-y-5 p-6 lg:p-8">
      <div className="flex flex-col gap-3 border-b border-[var(--border-subtle)] pb-5 md:flex-row md:items-end md:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
            File Manager
          </h1>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            Manage files safely inside approved user directories with symlink and traversal protection.
          </p>
        </div>
        {isElectron && (
          <button
            type="button"
            onClick={() => void handleAddCustomRoot()}
            className="inline-flex shrink-0 items-center gap-1.5 rounded border border-[var(--border-default)] bg-[var(--bg-card)] px-3.5 py-2 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--accent)]"
          >
            <Plus className="h-3.5 w-3.5 text-[var(--accent)]" />
            <span>Approve folder</span>
          </button>
        )}
      </div>

      {!isElectron ? (
        <section className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] px-6 py-12 text-center">
          <Folder className="mx-auto h-9 w-9 text-[var(--accent)] opacity-85" />
          <h2 className="mt-4 text-base font-semibold text-[var(--text-primary)]">
            Windows Desktop Runtime Required
          </h2>
          <p className="mx-auto mt-2 max-w-xl text-xs leading-relaxed text-[var(--text-secondary)]">
            Browse, search, create, rename, copy, move, and delete files inside approved folders using the Electron desktop app.
          </p>
        </section>
      ) : (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-[230px_minmax(0,1fr)]">
          {/* Approved Roots Sidebar */}
          <aside className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] p-3">
            <p className="px-2 pb-2 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              Approved Folders
            </p>
            <div className="space-y-1">
              {roots.map((root) => (
                <button
                  key={root.id}
                  type="button"
                  disabled={!root.available}
                  onClick={() => {
                    setActiveRoot(root);
                    void loadDirectory(root.path);
                  }}
                  className={`flex w-full items-center gap-2 rounded px-2.5 py-2 text-left text-xs transition-colors ${
                    activeRoot?.path === root.path
                      ? 'bg-[var(--accent-soft)] font-medium text-[var(--accent)]'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <Folder className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{root.label}</span>
                </button>
              ))}
            </div>
          </aside>

          {/* Explorer Workspace */}
          <div className="min-w-0 space-y-4">
            {/* Breadcrumbs & Toolbar */}
            <div className="space-y-3 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex min-w-0 flex-wrap items-center gap-1 text-xs">
                  {browseData?.parentPath && activeRoot && (
                    <button
                      type="button"
                      aria-label="Go up"
                      onClick={() => void loadDirectory(activeRoot.path, browseData.parentPath!)}
                      className="mr-1 rounded border border-[var(--border-default)] p-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    >
                      <ArrowLeft className="h-3.5 w-3.5" />
                    </button>
                  )}
                  {(browseData?.breadcrumbs ?? []).map((crumb, idx) => (
                    <span key={crumb.path} className="inline-flex items-center gap-1">
                      {idx > 0 && <ChevronRight className="h-3 w-3 text-[var(--text-muted)]" />}
                      <button
                        type="button"
                        onClick={() => activeRoot && void loadDirectory(activeRoot.path, crumb.path)}
                        className="rounded px-1.5 py-0.5 text-[var(--text-primary)] hover:bg-[var(--bg-secondary)] hover:text-[var(--accent)]"
                      >
                        {crumb.label}
                      </button>
                    </span>
                  ))}
                </div>
                <button
                  type="button"
                  disabled={!activeRoot || !browseData || loading}
                  onClick={() => activeRoot && browseData && void loadDirectory(activeRoot.path, browseData.currentPath)}
                  className="rounded border border-[var(--border-default)] p-1.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-40"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
                </button>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    disabled={!browseData}
                    onClick={() => {
                      setMkdirName('');
                      setMkdirOpen(true);
                    }}
                    className="inline-flex items-center gap-1 rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] hover:border-[var(--accent)] disabled:opacity-40"
                  >
                    <FolderPlus className="h-3.5 w-3.5 text-[var(--accent)]" />
                    <span>New Folder</span>
                  </button>
                  <button
                    type="button"
                    disabled={selectedEntries.length !== 1}
                    onClick={() => {
                      const target = selectedEntries[0];
                      setRenameTarget(target);
                      setRenameValue(target.name);
                    }}
                    className="inline-flex items-center gap-1 rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] hover:border-[var(--accent)] disabled:opacity-40"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    <span>Rename</span>
                  </button>
                  <button
                    type="button"
                    disabled={selectedPaths.size === 0 || !activeRoot}
                    onClick={() =>
                      activeRoot && setTransferModal({ mode: 'copy', destDir: activeRoot.path, strategy: 'rename' })
                    }
                    className="inline-flex items-center gap-1 rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] hover:border-[var(--accent)] disabled:opacity-40"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    <span>Copy</span>
                  </button>
                  <button
                    type="button"
                    disabled={selectedPaths.size === 0 || !activeRoot}
                    onClick={() =>
                      activeRoot && setTransferModal({ mode: 'move', destDir: activeRoot.path, strategy: 'rename' })
                    }
                    className="inline-flex items-center gap-1 rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] hover:border-[var(--accent)] disabled:opacity-40"
                  >
                    <MoveRight className="h-3.5 w-3.5" />
                    <span>Move</span>
                  </button>
                  <button
                    type="button"
                    disabled={selectedPaths.size === 0}
                    onClick={() => setDeleteConfirmOpen(true)}
                    className="inline-flex items-center gap-1 rounded border border-[var(--status-error)]/40 bg-[var(--status-error)]/10 px-2.5 py-1.5 text-xs text-[var(--status-error)] hover:bg-[var(--status-error)]/20 disabled:opacity-40"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Delete ({selectedPaths.size})</span>
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label="Filter entry type"
                    value={filterType}
                    onChange={(e) => setFilterType(e.target.value as typeof filterType)}
                    className="rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-2 py-1.5 text-xs text-[var(--text-primary)]"
                  >
                    <option value="all">All</option>
                    <option value="directories">Folders</option>
                    <option value="files">Files</option>
                  </select>
                  <select
                    aria-label="Sort files"
                    value={`${sortBy}:${sortDir}`}
                    onChange={(e) => {
                      const [f, d] = e.target.value.split(':');
                      setSortBy(f as FileSortField);
                      setSortDir(d as 'asc' | 'desc');
                    }}
                    className="rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-2 py-1.5 text-xs text-[var(--text-primary)]"
                  >
                    <option value="name:asc">Name (A–Z)</option>
                    <option value="name:desc">Name (Z–A)</option>
                    <option value="size:desc">Size (Largest)</option>
                    <option value="modified:desc">Modified (Newest)</option>
                  </select>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void handleSearch();
                    }}
                    className="relative flex items-center"
                  >
                    <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-[var(--text-muted)]" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search..."
                      className="w-40 rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] py-1.5 pl-8 pr-6 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
                    />
                    {searchResults && (
                      <button
                        type="button"
                        aria-label="Clear search"
                        onClick={() => {
                          setSearchQuery('');
                          setSearchResults(null);
                        }}
                        className="absolute right-1.5 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    )}
                  </form>
                </div>
              </div>
            </div>

            {/* File List Table */}
            <div className="overflow-hidden rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)]">
              <div className="oracle-scroll max-h-[540px] overflow-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead className="sticky top-0 border-b border-[var(--border-default)] bg-[var(--bg-elevated)] text-[11px] uppercase tracking-wider text-[var(--text-secondary)]">
                    <tr>
                      <th className="w-9 px-3 py-2.5" />
                      <th className="px-3 py-2.5 font-medium">Name</th>
                      <th className="hidden px-3 py-2.5 font-medium sm:table-cell">Size</th>
                      <th className="hidden px-3 py-2.5 font-medium md:table-cell">Modified</th>
                      <th className="w-12 px-3 py-2.5 text-right font-medium">Info</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)]">
                    {displayedEntries.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-4 py-10 text-center text-[var(--text-muted)]">
                          {loading ? 'Loading directory...' : 'This folder is empty or no items match.'}
                        </td>
                      </tr>
                    ) : (
                      displayedEntries.map((entry) => {
                        const checked = selectedPaths.has(entry.path);
                        return (
                          <tr
                            key={entry.path}
                            className={`transition-colors ${
                              checked ? 'bg-[var(--accent-soft)]' : 'hover:bg-[var(--bg-elevated)]/60'
                            }`}
                          >
                            <td className="px-3 py-2.5">
                              <input
                                type="checkbox"
                                aria-label={`Select ${entry.name}`}
                                checked={checked}
                                onChange={() => toggleSelection(entry.path)}
                                className="accent-[var(--accent)]"
                              />
                            </td>
                            <td className="max-w-[340px] px-3 py-2.5">
                              <button
                                type="button"
                                onClick={() => {
                                  if (entry.type === 'directory' && activeRoot) {
                                    void loadDirectory(activeRoot.path, entry.path);
                                  } else {
                                    void handleInspectProperties(entry);
                                  }
                                }}
                                className="flex max-w-full items-center gap-2 text-left text-[var(--text-primary)] hover:text-[var(--accent)]"
                              >
                                {entry.type === 'directory' ? (
                                  <Folder className="h-4 w-4 shrink-0 text-[var(--accent)]" />
                                ) : (
                                  <FileIcon className="h-4 w-4 shrink-0 text-[var(--text-muted)]" />
                                )}
                                <span className="truncate">{entry.name}</span>
                                {entry.type === 'symlink' && (
                                  <span className="text-[10px] text-[var(--status-warning)]">(link)</span>
                                )}
                              </button>
                            </td>
                            <td className="hidden whitespace-nowrap px-3 py-2.5 font-mono-tabular text-[var(--text-secondary)] sm:table-cell">
                              {entry.type === 'file' ? formatBytes(entry.sizeBytes) : '—'}
                            </td>
                            <td className="hidden whitespace-nowrap px-3 py-2.5 text-[var(--text-muted)] md:table-cell">
                              {entry.modifiedAt ? new Date(entry.modifiedAt).toLocaleDateString() : '—'}
                            </td>
                            <td className="px-3 py-2.5 text-right">
                              <button
                                type="button"
                                aria-label={`Properties for ${entry.name}`}
                                onClick={() => void handleInspectProperties(entry)}
                                className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-secondary)] hover:text-[var(--text-primary)]"
                              >
                                <Info className="h-3.5 w-3.5" />
                              </button>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {properties?.ok && properties.entry && (
              <section className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 text-xs">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">Properties</p>
                    <p className="mt-0.5 text-sm font-semibold text-[var(--text-primary)]">{properties.entry.name}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setProperties(null)}
                    className="rounded p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
                <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <div>
                    <p className="text-[11px] text-[var(--text-muted)]">Type</p>
                    <p className="text-[var(--text-primary)]">{properties.entry.type}</p>
                  </div>
                  <div>
                    <p className="text-[11px] text-[var(--text-muted)]">Size</p>
                    <p className="font-mono-tabular text-[var(--text-primary)]">
                      {properties.containsBytes !== null
                        ? `${formatBytes(properties.containsBytes)} (${properties.containsCount ?? 0} items)`
                        : formatBytes(properties.entry.sizeBytes)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] text-[var(--text-muted)]">Read-Only</p>
                    <p className="text-[var(--text-primary)]">{properties.entry.isReadOnly ? 'Yes' : 'No'}</p>
                  </div>
                </div>
                <p className="mt-2 break-all rounded bg-[var(--bg-secondary)] p-2 font-mono-tabular text-[11px] text-[var(--text-secondary)]">
                  {properties.entry.path}
                </p>
              </section>
            )}
          </div>
        </div>
      )}

      {/* New Folder Dialog */}
      {mkdirOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4" onClick={() => setMkdirOpen(false)}>
          <div className="w-full max-w-sm rounded-md border border-[var(--border-default)] bg-[var(--bg-elevated)] p-5" onClick={(e) => e.stopPropagation()}>
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">Create New Folder</h2>
            <input
              type="text"
              autoFocus
              value={mkdirName}
              onChange={(e) => setMkdirName(e.target.value)}
              placeholder="Folder name"
              className="mt-3 w-full rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-3 py-2 text-xs text-[var(--text-primary)]"
            />
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" onClick={() => setMkdirOpen(false)} className="rounded border border-[var(--border-default)] px-3 py-1.5 text-xs text-[var(--text-primary)]">Cancel</button>
              <button type="button" onClick={() => void handleMkdir()} className="rounded bg-[var(--accent)] px-3 py-1.5 text-xs font-medium text-[var(--accent-contrast)]">Create</button>
            </div>
          </div>
        </div>
      )}

      {/* Rename Dialog */}
      {renameTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4" onClick={() => setRenameTarget(null)}>
          <div className="w-full max-w-sm rounded-md border border-[var(--border-default)] bg-[var(--bg-elevated)] p-5" onClick={(e) => e.stopPropagation()}>
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">Rename Item</h2>
            <input
              type="text"
              autoFocus
              value={renameValue}
              onChange={(e) => setRenameValue(e.target.value)}
              className="mt-3 w-full rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-3 py-2 text-xs text-[var(--text-primary)]"
            />
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" onClick={() => setRenameTarget(null)} className="rounded border border-[var(--border-default)] px-3 py-1.5 text-xs text-[var(--text-primary)]">Cancel</button>
              <button type="button" onClick={() => void handleRename()} className="rounded bg-[var(--accent)] px-3 py-1.5 text-xs font-medium text-[var(--accent-contrast)]">Rename</button>
            </div>
          </div>
        </div>
      )}

      {/* Copy / Move Dialog */}
      {transferModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4" onClick={() => setTransferModal(null)}>
          <div className="w-full max-w-md rounded-md border border-[var(--border-default)] bg-[var(--bg-elevated)] p-5" onClick={(e) => e.stopPropagation()}>
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              {transferModal.mode === 'copy' ? 'Copy' : 'Move'} {selectedPaths.size} Item(s)
            </h2>
            <label className="mt-3 block text-[11px] text-[var(--text-muted)]">Destination Approved Folder</label>
            <select
              value={transferModal.destDir}
              onChange={(e) => setTransferModal({ ...transferModal, destDir: e.target.value })}
              className="mt-1 w-full rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-3 py-2 text-xs text-[var(--text-primary)]"
            >
              {roots.filter((r) => r.available && r.path).map((r) => (
                <option key={r.path} value={r.path}>{r.label} ({r.path})</option>
              ))}
            </select>
            <label className="mt-3 block text-[11px] text-[var(--text-muted)]">If Name Exists</label>
            <select
              value={transferModal.strategy}
              onChange={(e) => setTransferModal({ ...transferModal, strategy: e.target.value as FileConflictStrategy })}
              className="mt-1 w-full rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-3 py-2 text-xs text-[var(--text-primary)]"
            >
              <option value="rename">Keep both (auto-rename)</option>
              <option value="skip">Skip conflicting items</option>
              <option value="overwrite">Replace existing</option>
            </select>
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" onClick={() => setTransferModal(null)} className="rounded border border-[var(--border-default)] px-3 py-1.5 text-xs text-[var(--text-primary)]">Cancel</button>
              <button type="button" onClick={() => void handleTransfer()} className="rounded bg-[var(--accent)] px-3 py-1.5 text-xs font-medium text-[var(--accent-contrast)]">
                {transferModal.mode === 'copy' ? 'Copy Here' : 'Move Here'}
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={deleteConfirmOpen}
        title={`Delete ${selectedPaths.size} item(s)?`}
        description="Selected files or folders will be permanently removed from disk. Protected system paths and symbolic links are always blocked."
        confirmLabel="Delete Selected"
        destructive
        onCancel={() => setDeleteConfirmOpen(false)}
        onConfirm={() => void handleDelete()}
      />
    </div>
  );
}
