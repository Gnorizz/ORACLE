import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Clock,
  ExternalLink,
  Search,
  Star,
  X,
  Zap,
} from 'lucide-react';
import { useOracle } from '../../app/providers/OracleProvider';
import { oracleClient } from '../../services/oracleClient';
import type { QuickActionCategory, QuickActionDescriptor } from '../../types/oracle';
import { formatTimeOnly } from '../../utils/format';

const CATEGORIES: Array<QuickActionCategory | 'All'> = [
  'All',
  'System Tools',
  'Settings',
  'Storage & Files',
  'Hardware & Network',
  'Security',
];

export function QuickActionsModule() {
  const { isElectron, showToast } = useOracle();
  const [actions, setActions] = useState<QuickActionDescriptor[]>([]);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<QuickActionCategory | 'All'>('All');
  const [runningId, setRunningId] = useState<string | null>(null);

  const loadActions = useCallback(async () => {
    const list = await oracleClient.quickActions.list();
    setActions(list);
  }, []);

  useEffect(() => {
    void loadActions();
  }, [loadActions]);

  const handleExecute = async (action: QuickActionDescriptor) => {
    if (runningId) return;
    setRunningId(action.id);
    try {
      const res = await oracleClient.quickActions.execute(action.id);
      showToast(res.message, res.ok ? 'success' : 'warning');
      if (res.ok) {
        await loadActions();
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to launch quick action.', 'error');
    } finally {
      setRunningId(null);
    }
  };

  const handleToggleFavorite = async (action: QuickActionDescriptor) => {
    const next = await oracleClient.quickActions.updatePreference({
      actionId: action.id,
      isFavorite: !action.isFavorite,
    });
    setActions(next);
  };

  const handleMove = async (action: QuickActionDescriptor, direction: -1 | 1) => {
    const pool = actions.filter((a) => a.isFavorite === action.isFavorite);
    const idx = pool.findIndex((a) => a.id === action.id);
    const nextIdx = idx + direction;
    if (idx < 0 || nextIdx < 0 || nextIdx >= pool.length) return;
    const swapped = [...pool];
    const tmp = swapped[idx];
    swapped[idx] = swapped[nextIdx];
    swapped[nextIdx] = tmp;
    const fullOrder = [
      ...(action.isFavorite ? swapped : actions.filter((a) => a.isFavorite)),
      ...(action.isFavorite ? actions.filter((a) => !a.isFavorite) : swapped),
    ].map((a) => a.id);
    const updated = await oracleClient.quickActions.reorder(fullOrder);
    setActions(updated);
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return actions.filter((a) => {
      if (category !== 'All' && a.category !== category) return false;
      if (q) {
        return (
          a.label.toLowerCase().includes(q) ||
          a.description.toLowerCase().includes(q) ||
          a.category.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [actions, category, search]);

  const favorites = filtered.filter((a) => a.isFavorite);
  const others = filtered.filter((a) => !a.isFavorite);
  const recent = useMemo(
    () =>
      actions
        .filter((a) => Boolean(a.lastUsedAt))
        .sort((a, b) => (b.lastUsedAt ?? '').localeCompare(a.lastUsedAt ?? ''))
        .slice(0, 4),
    [actions]
  );

  const renderCard = (action: QuickActionDescriptor, groupList: QuickActionDescriptor[], idx: number) => (
    <div
      key={action.id}
      className="flex flex-col justify-between rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 transition-colors hover:border-[var(--border-strong)]"
    >
      <div>
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
              {action.category}
            </p>
            <h3 className="mt-1 text-sm font-semibold text-[var(--text-primary)]">{action.label}</h3>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              aria-label={`Move ${action.label} up`}
              disabled={idx === 0}
              onClick={() => void handleMove(action, -1)}
              className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-secondary)] hover:text-[var(--text-primary)] disabled:opacity-30"
            >
              <ArrowUp className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              aria-label={`Move ${action.label} down`}
              disabled={idx === groupList.length - 1}
              onClick={() => void handleMove(action, 1)}
              className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-secondary)] hover:text-[var(--text-primary)] disabled:opacity-30"
            >
              <ArrowDown className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              aria-label={action.isFavorite ? 'Remove from favourites' : 'Add to favourites'}
              onClick={() => void handleToggleFavorite(action)}
              className={`rounded p-1 transition-colors hover:bg-[var(--bg-secondary)] ${
                action.isFavorite ? 'text-[var(--accent)]' : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Star className={`h-3.5 w-3.5 ${action.isFavorite ? 'fill-current' : ''}`} />
            </button>
          </div>
        </div>
        <p className="mt-2 text-xs leading-relaxed text-[var(--text-secondary)]">
          {action.description}
        </p>
      </div>

      <div className="mt-4 flex items-center justify-between border-t border-[var(--border-subtle)] pt-3">
        <span className="text-[11px] text-[var(--text-muted)]">
          {action.useCount > 0
            ? `Used ${action.useCount}×`
            : action.windowsOnly
              ? 'Windows tool'
              : 'Cross-platform'}
        </span>
        <button
          type="button"
          disabled={Boolean(runningId)}
          onClick={() => void handleExecute(action)}
          className="inline-flex items-center gap-1.5 rounded bg-[var(--accent-soft)] px-3 py-1.5 text-xs font-medium text-[var(--accent)] transition-colors hover:bg-[var(--accent)] hover:text-[var(--accent-contrast)] disabled:opacity-50"
        >
          <ExternalLink className="h-3 w-3" />
          <span>{runningId === action.id ? 'Opening...' : 'Launch'}</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="mx-auto w-full max-w-[1440px] space-y-6 p-6 lg:p-8">
      <div className="border-b border-[var(--border-subtle)] pb-5">
        <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
          Quick Actions
        </h1>
        <p className="mt-1.5 text-xs text-[var(--text-secondary)]">
          Central allowlisted launcher for native Windows utilities, settings consoles, and system folders.
        </p>
      </div>

      {!isElectron && (
        <div className="rounded-md border border-[var(--status-warning)]/40 bg-[var(--status-warning)]/10 px-4 py-3 text-xs text-[var(--text-primary)]">
          Favourites and ordering are previewed locally in the browser; launching native Windows tools requires the Electron desktop app.
        </div>
      )}

      {recent.length > 0 && (
        <section className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4">
          <div className="mb-3 flex items-center gap-2 text-xs font-medium text-[var(--text-secondary)]">
            <Clock className="h-3.5 w-3.5 text-[var(--accent)]" />
            <span>Recent Actions</span>
          </div>
          <div className="flex flex-wrap gap-2">
            {recent.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => void handleExecute(item)}
                className="inline-flex items-center gap-2 rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-3 py-1.5 text-xs text-[var(--text-primary)] transition-colors hover:border-[var(--accent)]"
              >
                <Zap className="h-3 w-3 text-[var(--accent)]" />
                <span>{item.label}</span>
                {item.lastUsedAt && (
                  <span className="font-mono-tabular text-[10px] text-[var(--text-muted)]">
                    {formatTimeOnly(item.lastUsedAt)}
                  </span>
                )}
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Search & Category Filter */}
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div className="flex flex-wrap gap-1.5">
          {CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategory(cat)}
              className={`rounded border px-3 py-1.5 text-xs font-medium transition-colors ${
                category === cat
                  ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                  : 'border-[var(--border-default)] bg-[var(--bg-card)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
        <div className="relative min-w-[230px]">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter quick actions..."
            className="w-full rounded border border-[var(--border-default)] bg-[var(--bg-card)] py-1.5 pl-8 pr-7 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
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

      {favorites.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--accent)]">
            Favourites
          </h2>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {favorites.map((item, idx) => renderCard(item, favorites, idx))}
          </div>
        </section>
      )}

      {others.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            All Approved Actions
          </h2>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {others.map((item, idx) => renderCard(item, others, idx))}
          </div>
        </section>
      )}

      {filtered.length === 0 && (
        <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] px-6 py-10 text-center text-xs text-[var(--text-muted)]">
          No approved quick actions match your search or category filter.
        </div>
      )}
    </div>
  );
}
