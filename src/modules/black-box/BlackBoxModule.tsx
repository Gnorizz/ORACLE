import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Clock,
  Pin,
  PinOff,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useOracle } from '../../app/providers/OracleProvider';
import { ConfirmDialog } from '../../components/common/ConfirmDialog';
import { oracleClient } from '../../services/oracleClient';
import type {
  BlackBoxAiInvestigationResult,
  BlackBoxEventCategory,
  BlackBoxEventDetail,
  BlackBoxEventQueryResult,
  BlackBoxEventSeverity,
  BlackBoxOverview,
  BlackBoxSessionRecord,
} from '../../types/oracle';
import { formatBytes, formatTimeOnly, formatTimestamp } from '../../utils/format';
import { BlackBoxForensicsPanel } from './BlackBoxForensicsPanel';
import { BlackBoxInspectorPanel } from './BlackBoxInspectorPanel';
import { BlackBoxSessionsPanel } from './BlackBoxSessionsPanel';
import {
  BLACK_BOX_CATEGORIES,
  BLACK_BOX_SEVERITIES,
  type BlackBoxPresetRange,
  computePresetWindow,
  getCategoryLabel,
  getSeverityDotClass,
  isoToLocalInputValue,
  localInputValueToIso,
} from './blackBoxUtils';

const PAGE_SIZE = 40;

const PRESETS: Array<{ id: Exclude<BlackBoxPresetRange, 'custom'>; label: string }> = [
  { id: '1h', label: '1h' },
  { id: '6h', label: '6h' },
  { id: '24h', label: '24h' },
  { id: '7d', label: '7d' },
  { id: '30d', label: '30d' },
  { id: 'all', label: 'All' },
];

export function BlackBoxModule() {
  const {
    isElectron,
    settings,
    navigate,
    showToast,
    blackBoxNavContext,
    clearBlackBoxNavContext,
  } = useOracle();

  const densityPadding = settings.appearance.density === 'compact' ? 'p-4 lg:p-5' : 'p-6 lg:p-8';

  const initialWindow = useMemo(() => computePresetWindow('24h'), []);

  const [preset, setPreset] = useState<BlackBoxPresetRange>('24h');
  const [startAt, setStartAt] = useState<string | null>(initialWindow.startAt);
  const [endAt, setEndAt] = useState<string | null>(initialWindow.endAt);
  const [selectedCategory, setSelectedCategory] = useState<BlackBoxEventCategory | 'all'>('all');
  const [selectedSeverity, setSelectedSeverity] = useState<BlackBoxEventSeverity | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [offset, setOffset] = useState<number>(0);

  const [overview, setOverview] = useState<BlackBoxOverview | null>(null);
  const [queryResult, setQueryResult] = useState<BlackBoxEventQueryResult | null>(null);
  const [sessions, setSessions] = useState<BlackBoxSessionRecord[]>([]);
  const [loading, setLoading] = useState<boolean>(true);

  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const [windowMinutes, setWindowMinutes] = useState<number>(15);
  const [eventDetail, setEventDetail] = useState<BlackBoxEventDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState<boolean>(false);

  const [pinnedEventIds, setPinnedEventIds] = useState<string[]>([]);

  const [analyzing, setAnalyzing] = useState<boolean>(false);
  const [forensicResult, setForensicResult] = useState<BlackBoxAiInvestigationResult | null>(null);

  const [confirmClearOpen, setConfirmClearOpen] = useState<boolean>(false);
  const [preserveSessionsOnClear, setPreserveSessionsOnClear] = useState<boolean>(true);

  // Consume deep-link navigation context from Time Machine, System Intelligence, or Alerts
  useEffect(() => {
    if (!blackBoxNavContext) return;

    if (blackBoxNavContext.startAt !== undefined || blackBoxNavContext.endAt !== undefined) {
      setPreset('custom');
      setStartAt(blackBoxNavContext.startAt ?? null);
      setEndAt(blackBoxNavContext.endAt ?? null);
    }
    if (blackBoxNavContext.categories && blackBoxNavContext.categories.length === 1) {
      setSelectedCategory(blackBoxNavContext.categories[0]);
    } else if (blackBoxNavContext.categories && blackBoxNavContext.categories.length === 0) {
      setSelectedCategory('all');
    }
    if (blackBoxNavContext.search !== undefined) {
      setSearchQuery(blackBoxNavContext.search);
    }
    if (blackBoxNavContext.selectedEventId) {
      setSelectedEventId(blackBoxNavContext.selectedEventId);
    }
    setOffset(0);
    clearBlackBoxNavContext();
  }, [blackBoxNavContext, clearBlackBoxNavContext]);

  const loadConsoleData = useCallback(async () => {
    setLoading(true);
    try {
      const [ovRes, qRes, sessRes] = await Promise.all([
        oracleClient.blackBox.getOverview(),
        oracleClient.blackBox.queryEvents({
          startAt,
          endAt,
          categories: selectedCategory === 'all' ? undefined : [selectedCategory],
          severities: selectedSeverity === 'all' ? undefined : [selectedSeverity],
          search: searchQuery.trim() || undefined,
          limit: PAGE_SIZE,
          offset,
          includeSnapshots: true,
        }),
        oracleClient.blackBox.listSessions(),
      ]);

      setOverview(ovRes);
      setQueryResult(qRes);
      setSessions(sessRes);

      setSelectedEventId((prev) => {
        if (prev && qRes.events.some((e) => e.id === prev)) return prev;
        if (prev && blackBoxNavContext?.selectedEventId === prev) return prev;
        return qRes.events[0]?.id ?? null;
      });
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to load Black Box timeline.', 'error');
    } finally {
      setLoading(false);
    }
  }, [startAt, endAt, selectedCategory, selectedSeverity, searchQuery, offset, showToast, blackBoxNavContext]);

  useEffect(() => {
    void loadConsoleData();
  }, [loadConsoleData]);

  useEffect(() => {
    let cancelled = false;
    if (!selectedEventId) {
      setEventDetail(null);
      return;
    }
    setDetailLoading(true);
    void oracleClient.blackBox
      .getEventDetail(selectedEventId, windowMinutes)
      .then((detail) => {
        if (!cancelled) {
          setEventDetail(detail);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          showToast(
            err instanceof Error ? err.message : 'Unable to inspect selected Black Box event.',
            'error'
          );
        }
      })
      .finally(() => {
        if (!cancelled) {
          setDetailLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [selectedEventId, windowMinutes, showToast]);

  const handleSelectPreset = (nextPreset: Exclude<BlackBoxPresetRange, 'custom'>) => {
    const win = computePresetWindow(nextPreset);
    setPreset(nextPreset);
    setStartAt(win.startAt);
    setEndAt(win.endAt);
    setOffset(0);
  };

  const handleResetFilters = () => {
    const win = computePresetWindow('24h');
    setPreset('24h');
    setStartAt(win.startAt);
    setEndAt(win.endAt);
    setSelectedCategory('all');
    setSelectedSeverity('all');
    setSearchQuery('');
    setOffset(0);
  };

  const handleTogglePin = (eventId: string) => {
    setPinnedEventIds((prev) =>
      prev.includes(eventId) ? prev.filter((id) => id !== eventId) : [...prev, eventId]
    );
  };

  const handleCreateSession = async (title: string, notes: string) => {
    const rangeStart =
      startAt ??
      queryResult?.windowStartAt ??
      overview?.earliestEventAt ??
      new Date(Date.now() - 3_600_000).toISOString();
    const rangeEnd =
      endAt ??
      queryResult?.windowEndAt ??
      overview?.latestEventAt ??
      new Date().toISOString();

    const created = await oracleClient.blackBox.createSession({
      title,
      notes,
      startAt: rangeStart <= rangeEnd ? rangeStart : rangeEnd,
      endAt: rangeEnd >= rangeStart ? rangeEnd : rangeStart,
      eventIds: pinnedEventIds,
      filters: {
        categories: selectedCategory === 'all' ? undefined : [selectedCategory],
        severities: selectedSeverity === 'all' ? undefined : [selectedSeverity],
        search: searchQuery.trim() || undefined,
      },
    });
    setSessions((prev) => [created, ...prev]);
    showToast(`Saved investigation session "${created.title}".`, 'success');
  };

  const handleOpenSession = (session: BlackBoxSessionRecord) => {
    setPreset('custom');
    setStartAt(session.startAt);
    setEndAt(session.endAt);
    setSelectedCategory(
      session.filters.categories && session.filters.categories.length === 1
        ? session.filters.categories[0]
        : 'all'
    );
    setSelectedSeverity(
      session.filters.severities && session.filters.severities.length === 1
        ? session.filters.severities[0]
        : 'all'
    );
    setSearchQuery(session.filters.search ?? '');
    setPinnedEventIds(session.eventIds);
    if (session.eventIds.length > 0) {
      setSelectedEventId(session.eventIds[0]);
    }
    setOffset(0);
    showToast(`Loaded session "${session.title}".`, 'info');
  };

  const handleUpdateSession = async (sessionId: string, title: string, notes: string) => {
    const updated = await oracleClient.blackBox.updateSession({
      id: sessionId,
      title,
      notes,
    });
    setSessions((prev) => prev.map((s) => (s.id === sessionId ? updated : s)));
    showToast('Updated investigation session.', 'success');
  };

  const handleDeleteSession = async (sessionId: string) => {
    await oracleClient.blackBox.deleteSession(sessionId);
    setSessions((prev) => prev.filter((s) => s.id !== sessionId));
    showToast('Deleted investigation session.', 'info');
  };

  const handleInvestigate = async (question: string, useAi: boolean) => {
    setAnalyzing(true);
    try {
      const res = await oracleClient.blackBox.investigateWithAi({
        question,
        startAt,
        endAt,
        selectedEventId,
        categories: selectedCategory === 'all' ? undefined : [selectedCategory],
        useAi,
      });
      setForensicResult(res);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Forensic investigation failed.', 'error');
    } finally {
      setAnalyzing(false);
    }
  };

  const handleClearHistory = async () => {
    const res = await oracleClient.blackBox.clearHistory({
      confirmed: true,
      preserveSessions: preserveSessionsOnClear,
    });
    setConfirmClearOpen(false);
    showToast(res.message, res.ok ? 'success' : 'warning');
    if (res.ok) {
      if (!preserveSessionsOnClear) {
        setPinnedEventIds([]);
      }
      setSelectedEventId(null);
      setEventDetail(null);
      setForensicResult(null);
      await loadConsoleData();
    }
  };

  const aiAllowed =
    isElectron &&
    settings.ai.provider !== 'none' &&
    !(settings.privacy.localOnlyMode && settings.ai.provider === 'gemini');

  const aiPolicyReason = useMemo(() => {
    if (!isElectron) return 'AI synthesis requires the Windows Electron runtime.';
    if (settings.ai.provider === 'none') {
      return 'Deterministic analysis active. Configure an AI provider in Settings to enable optional AI synthesis.';
    }
    if (settings.privacy.localOnlyMode && settings.ai.provider === 'gemini') {
      return 'Local-Only privacy mode blocks cloud Gemini calls; deterministic local evidence synthesis remains available.';
    }
    if (settings.ai.provider === 'gemini' && !settings.ai.hasStoredApiKey) {
      return 'Store a Gemini API key in Settings to enable AI synthesis.';
    }
    return null;
  }, [isElectron, settings.ai.hasStoredApiKey, settings.ai.provider, settings.privacy.localOnlyMode]);

  const snapshots = queryResult?.snapshots ?? [];
  const events = queryResult?.events ?? [];
  const totalMatching = queryResult?.totalMatchingEvents ?? 0;

  const chartData = useMemo(() => {
    const shortLabels = preset === '1h' || preset === '6h';
    return snapshots.map((s) => ({
      capturedAt: s.capturedAt,
      label: shortLabels ? formatTimeOnly(s.capturedAt) : formatTimestamp(s.capturedAt),
      cpu: s.cpuUsagePercent,
      memory: s.memoryUsagePercent,
      storage: s.storageUsagePercent,
    }));
  }, [snapshots, preset]);

  const selectedReferenceLabel = useMemo(() => {
    if (!eventDetail?.closestDuring) return null;
    const match = chartData.find((d) => d.capturedAt === eventDetail.closestDuring?.capturedAt);
    return match?.label ?? null;
  }, [chartData, eventDetail?.closestDuring]);

  const healthBadgeClass =
    overview?.healthStatus === 'recording'
      ? 'bg-[var(--status-success)]'
      : overview?.healthStatus === 'paused'
      ? 'bg-[var(--status-warning)]'
      : overview?.healthStatus === 'degraded'
      ? 'bg-[var(--status-error)]'
      : 'bg-[var(--text-muted)]';

  const topCategories = (overview?.categoryBreakdown ?? []).slice(0, 3);

  return (
    <div className={`mx-auto w-full max-w-[1380px] space-y-6 ${densityPadding}`}>
      {/* Header */}
      <div className="flex flex-col gap-4 border-b border-[var(--border-subtle)] pb-5 md:flex-row md:items-end md:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
              Black Box
            </h1>
            <span className="inline-flex items-center gap-1.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)] px-2 py-0.5 font-mono-tabular text-[11px] text-[var(--text-primary)]">
              <span className={`h-1.5 w-1.5 rounded-full ${healthBadgeClass}`} />
              <span className="uppercase">{overview?.healthStatus ?? (isElectron ? 'loading' : 'unavailable')}</span>
            </span>
          </div>
          <p className="mt-1.5 text-xs text-[var(--text-secondary)]">
            {overview?.healthNote ??
              'Historical system event recorder, telemetry correlation timeline, and forensic investigation console.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadConsoleData()}
            className="inline-flex items-center gap-1.5 rounded border border-[var(--border-default)] bg-[var(--bg-card)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 text-[var(--accent)] ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>

          <button
            type="button"
            disabled={!isElectron}
            onClick={() => setConfirmClearOpen(true)}
            className="inline-flex items-center gap-1.5 rounded border border-[var(--status-error)]/45 bg-[var(--bg-card)] px-3 py-1.5 text-xs font-medium text-[var(--status-error)] transition-colors hover:bg-[var(--status-error)]/10 disabled:opacity-40"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>Clear history</span>
          </button>
        </div>
      </div>

      {/* Honest Runtime / Scope Notice */}
      {(!isElectron || (overview && overview.limitations.length > 0)) && (
        <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-secondary)] px-4 py-3 text-xs text-[var(--text-secondary)]">
          <p className="font-medium text-[var(--text-primary)]">
            {isElectron
              ? 'Recording scope & observability boundaries'
              : 'Windows Electron runtime required'}
          </p>
          <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[11px]">
            {(overview?.limitations ?? [
              'Black Box records telemetry transitions, alerts, process actions, and ORACLE workspace operations inside the desktop runtime.',
            ]).map((lim, i) => (
              <li key={i}>{lim}</li>
            ))}
          </ul>
        </div>
      )}

      {/* 4-Column KPI Strip */}
      <section aria-label="Black Box overview metrics" className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4">
          <p className="text-[11px] text-[var(--text-muted)]">Events Recorded</p>
          <p className="mt-1 font-mono-tabular text-2xl font-semibold text-[var(--text-primary)]">
            {overview?.totalEvents ?? 0}
          </p>
          <p className="mt-1.5 truncate font-mono-tabular text-[10px] text-[var(--text-muted)]">
            {overview?.earliestEventAt && overview?.latestEventAt
              ? `${formatTimestamp(overview.earliestEventAt)} → ${formatTimestamp(overview.latestEventAt)}`
              : 'No events recorded yet'}
          </p>
        </div>

        <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4">
          <p className="text-[11px] text-[var(--text-muted)]">Telemetry Snapshots</p>
          <p className="mt-1 font-mono-tabular text-2xl font-semibold text-[var(--text-primary)]">
            {overview?.totalSnapshots ?? 0}
          </p>
          <p className="mt-1.5 font-mono-tabular text-[10px] text-[var(--text-muted)]">
            Cadence: {overview ? `${Math.round(overview.sampleIntervalMs / 1000)}s` : '—'} · Retention:{' '}
            {overview ? `${overview.retentionDays}d` : '—'}
          </p>
        </div>

        <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4">
          <p className="text-[11px] text-[var(--text-muted)]">Saved Sessions</p>
          <p className="mt-1 font-mono-tabular text-2xl font-semibold text-[var(--text-primary)]">
            {sessions.length}
          </p>
          <p className="mt-1.5 font-mono-tabular text-[10px] text-[var(--text-muted)]">
            {pinnedEventIds.length} active pinned event(s) in console
          </p>
        </div>

        <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4">
          <p className="text-[11px] text-[var(--text-muted)]">Black Box Storage</p>
          <p className="mt-1 font-mono-tabular text-2xl font-semibold text-[var(--text-primary)]">
            {overview?.storageBytes !== null && overview?.storageBytes !== undefined
              ? formatBytes(overview.storageBytes)
              : 'Unavailable'}
          </p>
          <p className="mt-1.5 truncate font-mono-tabular text-[10px] text-[var(--text-muted)]">
            {topCategories.length > 0
              ? topCategories.map((c) => `${getCategoryLabel(c.category)}: ${c.count}`).join(' · ')
              : 'No category breakdown yet'}
          </p>
        </div>
      </section>

      {/* Filter Toolbar & Correlated Telemetry Chart */}
      <section
        aria-label="Timeline filters and correlated telemetry"
        className="space-y-4 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] p-5"
      >
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] p-0.5">
              {PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => handleSelectPreset(p.id)}
                  className={`rounded px-2.5 py-1 font-mono-tabular text-[11px] transition-colors ${
                    preset === p.id
                      ? 'bg-[var(--accent-soft)] font-medium text-[var(--accent)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              <input
                type="datetime-local"
                aria-label="Timeline start time"
                value={isoToLocalInputValue(startAt)}
                onChange={(e) => {
                  const next = localInputValueToIso(e.target.value);
                  setPreset('custom');
                  setStartAt(next);
                  setOffset(0);
                }}
                className="rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-2 py-1 font-mono-tabular text-[11px] text-[var(--text-primary)]"
              />
              <span className="text-[var(--text-muted)]">→</span>
              <input
                type="datetime-local"
                aria-label="Timeline end time"
                value={isoToLocalInputValue(endAt)}
                onChange={(e) => {
                  const next = localInputValueToIso(e.target.value);
                  setPreset('custom');
                  setEndAt(next);
                  setOffset(0);
                }}
                className="rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-2 py-1 font-mono-tabular text-[11px] text-[var(--text-primary)]"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filter by event category"
              value={selectedCategory}
              onChange={(e) => {
                setSelectedCategory(e.target.value as BlackBoxEventCategory | 'all');
                setOffset(0);
              }}
              className="rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
            >
              <option value="all">All categories</option>
              {BLACK_BOX_CATEGORIES.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by event severity"
              value={selectedSeverity}
              onChange={(e) => {
                setSelectedSeverity(e.target.value as BlackBoxEventSeverity | 'all');
                setOffset(0);
              }}
              className="rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
            >
              <option value="all">All severities</option>
              {BLACK_BOX_SEVERITIES.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>

            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-[var(--text-muted)]" />
              <input
                type="text"
                aria-label="Search timeline events"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setOffset(0);
                }}
                placeholder="Search title, detail, source..."
                className="w-48 rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] py-1.5 pl-8 pr-2.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none sm:w-56"
              />
            </div>

            <button
              type="button"
              onClick={handleResetFilters}
              className="rounded border border-[var(--border-subtle)] px-2.5 py-1.5 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              Reset
            </button>
          </div>
        </div>

        {/* Correlated Telemetry Overlay */}
        <div>
          <div className="mb-2 flex items-center justify-between text-[11px]">
            <span className="flex items-center gap-1.5 font-medium text-[var(--text-secondary)]">
              <Clock className="h-3.5 w-3.5 text-[var(--accent)]" />
              <span>Measured Time Machine Snapshots in Window ({chartData.length})</span>
            </span>
            {selectedReferenceLabel && (
              <span className="font-mono-tabular text-[10px] text-[var(--accent)]">
                Marker aligned to closest snapshot ({selectedReferenceLabel})
              </span>
            )}
          </div>

          {chartData.length === 0 ? (
            <div className="flex h-[180px] flex-col items-center justify-center rounded border border-dashed border-[var(--border-subtle)] bg-[var(--bg-secondary)]/40 px-4 text-center">
              <p className="text-xs font-medium text-[var(--text-primary)]">
                No Time Machine telemetry snapshots recorded in this window
              </p>
              <p className="mt-1 text-[11px] text-[var(--text-secondary)]">
                Only genuine observed samples are plotted. Expand the range or inspect recorded events below.
              </p>
            </div>
          ) : (
            <div className="h-[190px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={chartData} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                  <CartesianGrid stroke="var(--border-subtle)" strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="label" tick={{ fill: 'var(--text-muted)', fontSize: 10 }} minTickGap={30} />
                  <YAxis
                    domain={[0, 100]}
                    tick={{ fill: 'var(--text-muted)', fontSize: 10 }}
                    tickFormatter={(v) => `${v}%`}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: 'var(--bg-elevated)',
                      border: '1px solid var(--border-default)',
                      borderRadius: '6px',
                      fontSize: '11px',
                    }}
                  />
                  {selectedReferenceLabel && (
                    <ReferenceLine
                      x={selectedReferenceLabel}
                      stroke="var(--accent)"
                      strokeDasharray="4 4"
                    />
                  )}
                  <Line
                    type="monotone"
                    dataKey="cpu"
                    name="CPU %"
                    stroke="#C5A66A"
                    strokeWidth={2}
                    dot={false}
                    connectNulls={false}
                  />
                  <Line
                    type="monotone"
                    dataKey="memory"
                    name="Memory %"
                    stroke="#60A5FA"
                    strokeWidth={1.75}
                    dot={false}
                    connectNulls={false}
                  />
                  <Line
                    type="monotone"
                    dataKey="storage"
                    name="Disk %"
                    stroke="#34D399"
                    strokeWidth={1.5}
                    dot={false}
                    connectNulls={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </section>

      {/* Main Split Investigation Grid */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left: Paginated Event Timeline */}
        <section
          aria-label="Recorded event timeline"
          className="flex flex-col rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] lg:col-span-5"
        >
          <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-4 py-3">
            <div>
              <h2 className="text-xs font-semibold text-[var(--text-primary)]">
                Recorded Timeline
              </h2>
              <p className="font-mono-tabular text-[11px] text-[var(--text-muted)]">
                {totalMatching} matching event(s)
              </p>
            </div>
            {pinnedEventIds.length > 0 && (
              <span className="font-mono-tabular text-[11px] text-[var(--accent)]">
                {pinnedEventIds.length} pinned
              </span>
            )}
          </div>

          <div className="oracle-scroll max-h-[820px] flex-1 overflow-y-auto">
            {loading && events.length === 0 ? (
              <div className="space-y-2 p-4" aria-busy="true">
                <div className="h-16 rounded bg-[var(--bg-secondary)]" />
                <div className="h-16 rounded bg-[var(--bg-secondary)]" />
                <div className="h-16 rounded bg-[var(--bg-secondary)]" />
              </div>
            ) : events.length === 0 ? (
              <div className="px-5 py-12 text-center">
                <p className="text-xs font-medium text-[var(--text-primary)]">
                  No Black Box events match the active filters
                </p>
                <p className="mt-1 text-[11px] text-[var(--text-secondary)]">
                  Adjust the time range, category, severity, or search query to inspect stored records.
                </p>
              </div>
            ) : (
              <ul className="divide-y divide-[var(--border-subtle)]">
                {events.map((evt) => {
                  const isSelected = selectedEventId === evt.id;
                  const isPinned = pinnedEventIds.includes(evt.id);

                  return (
                    <li
                      key={evt.id}
                      className={`transition-colors ${
                        isSelected ? 'bg-[var(--bg-elevated)]' : 'hover:bg-[var(--bg-secondary)]/70'
                      }`}
                    >
                      <div className="flex items-start gap-2 px-4 py-3">
                        <button
                          type="button"
                          onClick={() => setSelectedEventId(evt.id)}
                          className="min-w-0 flex-1 text-left"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="flex items-center gap-1.5 font-mono-tabular text-[10px] uppercase tracking-wide text-[var(--accent)]">
                              <span className={`h-1.5 w-1.5 rounded-full ${getSeverityDotClass(evt.severity)}`} />
                              <span>{getCategoryLabel(evt.category)}</span>
                              <span className="text-[var(--text-muted)]">· {evt.source}</span>
                            </span>
                            <span className="shrink-0 font-mono-tabular text-[10px] text-[var(--text-muted)]">
                              {formatTimestamp(evt.occurredAt)}
                            </span>
                          </div>
                          <p className="mt-1 truncate text-xs font-medium text-[var(--text-primary)]">
                            {evt.title}
                          </p>
                          <p className="mt-0.5 line-clamp-2 text-[11px] text-[var(--text-secondary)]">
                            {evt.detail}
                          </p>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleTogglePin(evt.id)}
                          aria-label={isPinned ? `Unpin ${evt.title}` : `Pin ${evt.title}`}
                          className={`mt-1 shrink-0 rounded p-1 transition-colors ${
                            isPinned
                              ? 'text-[var(--accent)] hover:bg-[var(--bg-card)]'
                              : 'text-[var(--text-muted)] hover:bg-[var(--bg-card)] hover:text-[var(--text-primary)]'
                          }`}
                        >
                          {isPinned ? <PinOff className="h-3.5 w-3.5" /> : <Pin className="h-3.5 w-3.5" />}
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          {/* Pagination */}
          {totalMatching > PAGE_SIZE && (
            <div className="flex items-center justify-between border-t border-[var(--border-subtle)] px-4 py-2.5 text-xs">
              <span className="font-mono-tabular text-[11px] text-[var(--text-muted)]">
                Showing {offset + 1}–{Math.min(offset + events.length, totalMatching)} of {totalMatching}
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={offset === 0}
                  onClick={() => setOffset((prev) => Math.max(0, prev - PAGE_SIZE))}
                  className="inline-flex items-center gap-1 rounded border border-[var(--border-default)] px-2 py-1 text-[11px] text-[var(--text-primary)] disabled:opacity-40"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                  <span>Prev</span>
                </button>
                <button
                  type="button"
                  disabled={!queryResult?.hasMore}
                  onClick={() => setOffset((prev) => prev + PAGE_SIZE)}
                  className="inline-flex items-center gap-1 rounded border border-[var(--border-default)] px-2 py-1 text-[11px] text-[var(--text-primary)] disabled:opacity-40"
                >
                  <span>Next</span>
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}
        </section>

        {/* Right: Event Inspector, Forensic Q&A, Sessions */}
        <div className="space-y-5 lg:col-span-7">
          <BlackBoxInspectorPanel
            detail={eventDetail}
            loading={detailLoading}
            windowMinutes={windowMinutes}
            isPinned={selectedEventId ? pinnedEventIds.includes(selectedEventId) : false}
            onWindowMinutesChange={setWindowMinutes}
            onSelectEvent={(eventId) => setSelectedEventId(eventId)}
            onTogglePin={handleTogglePin}
            onNavigateModule={navigate}
          />

          <BlackBoxForensicsPanel
            isElectron={isElectron}
            aiAllowed={aiAllowed}
            aiPolicyReason={aiPolicyReason}
            analyzing={analyzing}
            result={forensicResult}
            hasSelectedEvent={Boolean(selectedEventId)}
            onInvestigate={handleInvestigate}
          />

          <BlackBoxSessionsPanel
            isElectron={isElectron}
            sessions={sessions}
            pinnedEventIds={pinnedEventIds}
            activeRangeStart={startAt}
            activeRangeEnd={endAt}
            onCreateSession={handleCreateSession}
            onOpenSession={handleOpenSession}
            onUpdateSession={handleUpdateSession}
            onDeleteSession={handleDeleteSession}
          />
        </div>
      </div>

      {/* Clear History Confirm Dialog */}
      <ConfirmDialog
        open={confirmClearOpen}
        title="Clear Black Box recorded history?"
        description="This permanently erases recorded timeline events and historical telemetry snapshots from SQLite."
        confirmLabel="Clear Black Box History"
        destructive
        onCancel={() => setConfirmClearOpen(false)}
        onConfirm={() => void handleClearHistory()}
      >
        <label className="mt-4 flex items-center gap-2 rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)] px-3 py-2 text-xs text-[var(--text-primary)]">
          <input
            type="checkbox"
            checked={preserveSessionsOnClear}
            onChange={(e) => setPreserveSessionsOnClear(e.target.checked)}
            className="h-3.5 w-3.5 accent-[var(--accent)]"
          />
          <span>Preserve saved investigation sessions (recommended)</span>
        </label>
      </ConfirmDialog>
    </div>
  );
}
