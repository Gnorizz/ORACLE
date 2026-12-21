import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Calculator,
  Clock,
  Flag,
  Pause,
  Play,
  RotateCcw,
  Square,
  Timer,
} from 'lucide-react';
import { oracleClient } from '../../services/oracleClient';
import type { FocusSessionMode, FocusSessionRecord } from '../../types/oracle';
import { formatTimestamp } from '../../utils/format';
import {
  computeElapsedMs,
  computeRemainingMs,
  convertUnitValue,
  evaluateArithmeticExpression,
  formatClockMs,
  UNIT_CATEGORIES,
  type UnitCategory,
} from '../../utils/productivity';

type ToolSubTab = 'focus' | 'stopwatch' | 'countdown' | 'calculator' | 'converter';

interface ProductivityToolsPanelProps {
  onFocusRecorded: () => Promise<void>;
  pushNotification: (input: {
    level: 'info' | 'warning' | 'error' | 'success';
    title: string;
    message: string;
  }) => Promise<void>;
  showToast: (message: string, level?: 'info' | 'success' | 'warning' | 'error') => void;
}

export function ProductivityToolsPanel({
  onFocusRecorded,
  pushNotification,
  showToast,
}: ProductivityToolsPanelProps) {
  const [subTab, setSubTab] = useState<ToolSubTab>('focus');

  // === Focus Timer (wall-clock drift-free) ===
  const [focusMinutes, setFocusMinutes] = useState(25);
  const [shortBreakMinutes, setShortBreakMinutes] = useState(5);
  const [longBreakMinutes, setLongBreakMinutes] = useState(15);
  const [focusMode, setFocusMode] = useState<FocusSessionMode>('focus');
  const [focusLabel, setFocusLabel] = useState('');
  const [focusRunning, setFocusRunning] = useState(false);
  const [focusEndMs, setFocusEndMs] = useState<number | null>(null);
  const [focusPausedRemainingMs, setFocusPausedRemainingMs] = useState(25 * 60 * 1000);
  const [focusStartedIso, setFocusStartedIso] = useState<string | null>(null);
  const [focusDisplayMs, setFocusDisplayMs] = useState(25 * 60 * 1000);
  const [recentSessions, setRecentSessions] = useState<FocusSessionRecord[]>([]);
  const focusCompletingRef = useRef(false);

  const getModeTargetMs = (mode: FocusSessionMode): number => {
    if (mode === 'short-break') return Math.max(1, shortBreakMinutes) * 60 * 1000;
    if (mode === 'long-break') return Math.max(1, longBreakMinutes) * 60 * 1000;
    return Math.max(1, focusMinutes) * 60 * 1000;
  };

  useEffect(() => {
    void (async () => {
      try {
        const list = await oracleClient.focusSessions.list(10);
        setRecentSessions(list);
      } catch {
        // Ignore non-fatal load failure
      }
    })();
  }, []);

  useEffect(() => {
    if (!focusRunning || focusEndMs === null) return;
    const tick = () => {
      const remaining = computeRemainingMs(focusEndMs, focusPausedRemainingMs);
      setFocusDisplayMs(remaining);
      if (remaining === 0 && !focusCompletingRef.current) {
        focusCompletingRef.current = true;
        setFocusRunning(false);
        setFocusEndMs(null);
        const targetSec = Math.round(getModeTargetMs(focusMode) / 1000);
        const startedAt = focusStartedIso ?? new Date(Date.now() - targetSec * 1000).toISOString();
        const completedAt = new Date().toISOString();
        void (async () => {
          try {
            const saved = await oracleClient.focusSessions.record({
              mode: focusMode,
              targetDurationSec: targetSec,
              actualDurationSec: targetSec,
              status: 'completed',
              label: focusLabel.trim(),
              startedAt,
              completedAt,
            });
            setRecentSessions((prev) => [saved, ...prev].slice(0, 10));
            const modeTitle =
              focusMode === 'focus'
                ? 'Focus session complete'
                : focusMode === 'short-break'
                  ? 'Short break finished'
                  : 'Long break finished';
            await pushNotification({
              level: 'success',
              title: modeTitle,
              message: `${Math.round(targetSec / 60)} min${focusLabel.trim() ? ` · ${focusLabel.trim()}` : ''}`,
            });
            showToast(modeTitle, 'success');
            await onFocusRecorded();
          } catch (error) {
            showToast(
              error instanceof Error ? error.message : 'Unable to save completed focus session.',
              'error'
            );
          } finally {
            setFocusStartedIso(null);
            setFocusPausedRemainingMs(getModeTargetMs(focusMode));
            setFocusDisplayMs(getModeTargetMs(focusMode));
            focusCompletingRef.current = false;
          }
        })();
      }
    };
    tick();
    const id = window.setInterval(tick, 250);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusRunning, focusEndMs, focusMode, focusLabel, focusStartedIso]);

  const switchFocusMode = (nextMode: FocusSessionMode) => {
    if (focusRunning) return;
    setFocusMode(nextMode);
    const nextMs = getModeTargetMs(nextMode);
    setFocusPausedRemainingMs(nextMs);
    setFocusDisplayMs(nextMs);
    setFocusStartedIso(null);
  };

  const applyFocusDurations = (focusM: number, shortM: number, longM: number) => {
    const safeF = Math.max(1, Math.min(180, focusM || 25));
    const safeS = Math.max(1, Math.min(60, shortM || 5));
    const safeL = Math.max(1, Math.min(90, longM || 15));
    setFocusMinutes(safeF);
    setShortBreakMinutes(safeS);
    setLongBreakMinutes(safeL);
    if (!focusRunning && !focusStartedIso) {
      const target =
        focusMode === 'short-break' ? safeS : focusMode === 'long-break' ? safeL : safeF;
      setFocusPausedRemainingMs(target * 60 * 1000);
      setFocusDisplayMs(target * 60 * 1000);
    }
  };

  const startOrResumeFocus = () => {
    const now = Date.now();
    if (!focusStartedIso) setFocusStartedIso(new Date(now).toISOString());
    setFocusEndMs(now + focusPausedRemainingMs);
    setFocusRunning(true);
  };

  const pauseFocus = () => {
    if (!focusRunning || focusEndMs === null) return;
    const remaining = computeRemainingMs(focusEndMs, focusPausedRemainingMs);
    setFocusRunning(false);
    setFocusEndMs(null);
    setFocusPausedRemainingMs(remaining);
    setFocusDisplayMs(remaining);
  };

  const stopAndRecordFocus = async () => {
    const targetMs = getModeTargetMs(focusMode);
    const remaining = focusRunning && focusEndMs !== null
      ? computeRemainingMs(focusEndMs, focusPausedRemainingMs)
      : focusPausedRemainingMs;
    const elapsedSec = Math.max(0, Math.round((targetMs - remaining) / 1000));
    const startedAt = focusStartedIso;

    setFocusRunning(false);
    setFocusEndMs(null);
    setFocusPausedRemainingMs(targetMs);
    setFocusDisplayMs(targetMs);
    setFocusStartedIso(null);

    if (startedAt && elapsedSec >= 5) {
      try {
        const saved = await oracleClient.focusSessions.record({
          mode: focusMode,
          targetDurationSec: Math.round(targetMs / 1000),
          actualDurationSec: elapsedSec,
          status: 'interrupted',
          label: focusLabel.trim(),
          startedAt,
          completedAt: new Date().toISOString(),
        });
        setRecentSessions((prev) => [saved, ...prev].slice(0, 10));
        await onFocusRecorded();
        showToast('Partial session logged as interrupted.', 'info');
      } catch (error) {
        showToast(error instanceof Error ? error.message : 'Unable to log session.', 'error');
      }
    }
  };

  // === Stopwatch (wall-clock drift-free) ===
  const [swRunning, setSwRunning] = useState(false);
  const [swStartMs, setSwStartMs] = useState<number | null>(null);
  const [swAccumulatedMs, setSwAccumulatedMs] = useState(0);
  const [swDisplayMs, setSwDisplayMs] = useState(0);
  const [swLaps, setSwLaps] = useState<Array<{ lap: number; totalMs: number; splitMs: number }>>([]);

  useEffect(() => {
    if (!swRunning || swStartMs === null) return;
    const id = window.setInterval(() => {
      setSwDisplayMs(computeElapsedMs(swStartMs, swAccumulatedMs));
    }, 50);
    return () => window.clearInterval(id);
  }, [swRunning, swStartMs, swAccumulatedMs]);

  const toggleStopwatch = () => {
    if (swRunning) {
      const elapsed = computeElapsedMs(swStartMs, swAccumulatedMs);
      setSwRunning(false);
      setSwStartMs(null);
      setSwAccumulatedMs(elapsed);
      setSwDisplayMs(elapsed);
    } else {
      setSwStartMs(Date.now());
      setSwRunning(true);
    }
  };

  const resetStopwatch = () => {
    setSwRunning(false);
    setSwStartMs(null);
    setSwAccumulatedMs(0);
    setSwDisplayMs(0);
    setSwLaps([]);
  };

  const recordLap = () => {
    const totalMs = computeElapsedMs(swStartMs, swAccumulatedMs);
    if (totalMs <= 0) return;
    const prevTotal = swLaps[0]?.totalMs ?? 0;
    setSwLaps((prev) => [{ lap: prev.length + 1, totalMs, splitMs: Math.max(0, totalMs - prevTotal) }, ...prev]);
  };

  // === Countdown Timer ===
  const [cdHours, setCdHours] = useState(0);
  const [cdMinutes, setCdMinutes] = useState(10);
  const [cdSeconds, setCdSeconds] = useState(0);
  const [cdRunning, setCdRunning] = useState(false);
  const [cdEndMs, setCdEndMs] = useState<number | null>(null);
  const [cdPausedRemainingMs, setCdPausedRemainingMs] = useState(10 * 60 * 1000);
  const [cdDisplayMs, setCdDisplayMs] = useState(10 * 60 * 1000);

  const getCdTargetMs = (h = cdHours, m = cdMinutes, s = cdSeconds) =>
    Math.max(1000, (Math.max(0, h) * 3600 + Math.max(0, m) * 60 + Math.max(0, s)) * 1000);

  useEffect(() => {
    if (!cdRunning || cdEndMs === null) return;
    const id = window.setInterval(() => {
      const rem = computeRemainingMs(cdEndMs, cdPausedRemainingMs);
      setCdDisplayMs(rem);
      if (rem === 0) {
        setCdRunning(false);
        setCdEndMs(null);
        setCdPausedRemainingMs(getCdTargetMs());
        setCdDisplayMs(getCdTargetMs());
        void pushNotification({
          level: 'info',
          title: 'Countdown timer complete',
          message: 'Your scheduled countdown has reached zero.',
        });
        showToast('Countdown timer complete.', 'success');
      }
    }, 250);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cdRunning, cdEndMs]);

  const updateCdInputs = (h: number, m: number, s: number) => {
    const safeH = Math.max(0, Math.min(23, h || 0));
    const safeM = Math.max(0, Math.min(59, m || 0));
    const safeS = Math.max(0, Math.min(59, s || 0));
    setCdHours(safeH);
    setCdMinutes(safeM);
    setCdSeconds(safeS);
    if (!cdRunning) {
      const ms = getCdTargetMs(safeH, safeM, safeS);
      setCdPausedRemainingMs(ms);
      setCdDisplayMs(ms);
    }
  };

  // === Safe Arithmetic Calculator ===
  const [calcExpr, setCalcExpr] = useState('');
  const [calcError, setCalcError] = useState<string | null>(null);
  const [calcHistory, setCalcHistory] = useState<Array<{ expr: string; result: string }>>([]);

  const runCalc = () => {
    const res = evaluateArithmeticExpression(calcExpr);
    if (!res.ok) {
      setCalcError(res.error);
      return;
    }
    setCalcError(null);
    setCalcHistory((prev) => [{ expr: calcExpr.trim(), result: res.formatted }, ...prev].slice(0, 12));
    setCalcExpr(res.formatted);
  };

  const CALC_KEYS = [
    '(', ')', '%', 'C',
    '7', '8', '9', '÷',
    '4', '5', '6', '×',
    '1', '2', '3', '−',
    '0', '.', '⌫', '+',
  ];

  // === Unit Converter ===
  const [unitCategory, setUnitCategory] = useState<UnitCategory>('length');
  const [unitValue, setUnitValue] = useState('1');
  const [fromUnit, setFromUnit] = useState('km');
  const [toUnit, setToUnit] = useState('mi');

  const handleCategoryChange = (cat: UnitCategory) => {
    setUnitCategory(cat);
    const units = UNIT_CATEGORIES[cat].units;
    setFromUnit(units[0].id);
    setToUnit(units[Math.min(1, units.length - 1)].id);
  };

  const parsedUnitInput = Number(unitValue);
  const convertedResult =
    unitValue.trim() !== '' && Number.isFinite(parsedUnitInput)
      ? convertUnitValue(unitCategory, parsedUnitInput, fromUnit, toUnit)
      : null;

  return (
    <div className="mt-6 flex min-h-0 flex-1 flex-col gap-5">
      {/* Sub-navigation */}
      <div className="flex flex-wrap items-center gap-1 self-start rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)] p-0.5">
        {(
          [
            { id: 'focus', label: 'Focus Timer', icon: Timer },
            { id: 'stopwatch', label: 'Stopwatch', icon: Clock },
            { id: 'countdown', label: 'Countdown', icon: Clock },
            { id: 'calculator', label: 'Calculator', icon: Calculator },
            { id: 'converter', label: 'Unit Converter', icon: ArrowLeftRight },
          ] as Array<{ id: ToolSubTab; label: string; icon: typeof Timer }>
        ).map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => setSubTab(id)}
            className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-sm px-3 py-1.5 text-xs font-medium transition-colors ${
              subTab === id
                ? 'bg-[var(--bg-elevated)] text-[var(--accent)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <Icon className="h-3.5 w-3.5" />
            <span>{label}</span>
          </button>
        ))}
      </div>

      {/* FOCUS TIMER */}
      {subTab === 'focus' && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] p-6 lg:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)] p-0.5">
                {(
                  [
                    { id: 'focus', label: 'Focus' },
                    { id: 'short-break', label: 'Short break' },
                    { id: 'long-break', label: 'Long break' },
                  ] as Array<{ id: FocusSessionMode; label: string }>
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    disabled={focusRunning}
                    onClick={() => switchFocusMode(m.id)}
                    className={`rounded-sm px-3 py-1 text-xs font-medium transition-colors disabled:opacity-50 ${
                      focusMode === m.id
                        ? 'bg-[var(--bg-elevated)] text-[var(--accent)]'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
              <span className="font-mono-tabular text-[11px] text-[var(--text-muted)]">
                Drift-free clock
              </span>
            </div>

            <div className="my-8 text-center">
              <p className="font-mono-tabular text-6xl font-semibold tracking-tight text-[var(--text-primary)]">
                {formatClockMs(focusDisplayMs)}
              </p>
              <input
                value={focusLabel}
                onChange={(e) => setFocusLabel(e.target.value)}
                disabled={focusRunning}
                placeholder="Optional session label (e.g. Review system diagnostics)"
                className="mx-auto mt-5 block w-full max-w-sm rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)] px-3 py-1.5 text-center text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none disabled:opacity-60"
              />
            </div>

            <div className="flex items-center justify-center gap-3">
              {focusRunning ? (
                <button
                  type="button"
                  onClick={pauseFocus}
                  className="inline-flex items-center gap-1.5 rounded bg-[var(--accent)] px-5 py-2 text-xs font-medium text-[var(--accent-contrast)] hover:bg-[var(--accent-secondary)]"
                >
                  <Pause className="h-3.5 w-3.5" />
                  <span>Pause</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={startOrResumeFocus}
                  className="inline-flex items-center gap-1.5 rounded bg-[var(--accent)] px-5 py-2 text-xs font-medium text-[var(--accent-contrast)] hover:bg-[var(--accent-secondary)]"
                >
                  <Play className="h-3.5 w-3.5" />
                  <span>{focusStartedIso ? 'Resume' : 'Start session'}</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => void stopAndRecordFocus()}
                disabled={!focusStartedIso && !focusRunning}
                className="inline-flex items-center gap-1.5 rounded border border-[var(--border-default)] px-4 py-2 text-xs text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-40"
              >
                <Square className="h-3.5 w-3.5" />
                <span>Stop & reset</span>
              </button>
            </div>

            {/* Duration settings */}
            <div className="mt-8 grid grid-cols-3 gap-3 border-t border-[var(--border-subtle)] pt-5">
              <label className="text-[11px] text-[var(--text-secondary)]">
                Focus (min)
                <input
                  type="number"
                  min={1}
                  max={180}
                  value={focusMinutes}
                  disabled={focusRunning}
                  onChange={(e) =>
                    applyFocusDurations(Number(e.target.value), shortBreakMinutes, longBreakMinutes)
                  }
                  className="mt-1 w-full rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)] px-2.5 py-1.5 font-mono-tabular text-xs text-[var(--text-primary)] disabled:opacity-50"
                />
              </label>
              <label className="text-[11px] text-[var(--text-secondary)]">
                Short break (min)
                <input
                  type="number"
                  min={1}
                  max={60}
                  value={shortBreakMinutes}
                  disabled={focusRunning}
                  onChange={(e) =>
                    applyFocusDurations(focusMinutes, Number(e.target.value), longBreakMinutes)
                  }
                  className="mt-1 w-full rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)] px-2.5 py-1.5 font-mono-tabular text-xs text-[var(--text-primary)] disabled:opacity-50"
                />
              </label>
              <label className="text-[11px] text-[var(--text-secondary)]">
                Long break (min)
                <input
                  type="number"
                  min={1}
                  max={90}
                  value={longBreakMinutes}
                  disabled={focusRunning}
                  onChange={(e) =>
                    applyFocusDurations(focusMinutes, shortBreakMinutes, Number(e.target.value))
                  }
                  className="mt-1 w-full rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)] px-2.5 py-1.5 font-mono-tabular text-xs text-[var(--text-primary)] disabled:opacity-50"
                />
              </label>
            </div>
          </div>

          {/* Recent sessions */}
          <div className="flex flex-col overflow-hidden rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] lg:col-span-5">
            <div className="border-b border-[var(--border-subtle)] px-4 py-3">
              <h2 className="text-xs font-semibold text-[var(--text-primary)]">
                Recent recorded sessions
              </h2>
              <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                Saved locally and summarised in Focus Intelligence
              </p>
            </div>
            <div className="oracle-scroll flex-1 overflow-y-auto">
              {recentSessions.length === 0 ? (
                <p className="px-5 py-12 text-center text-xs text-[var(--text-secondary)]">
                  No sessions recorded yet.
                </p>
              ) : (
                <ul className="divide-y divide-[var(--border-subtle)]">
                  {recentSessions.map((s) => (
                    <li key={s.id} className="px-4 py-3">
                      <div className="flex items-center justify-between gap-2">
                        <p className="truncate text-xs font-medium text-[var(--text-primary)]">
                          {s.label ||
                            (s.mode === 'focus'
                              ? 'Focus session'
                              : s.mode === 'short-break'
                                ? 'Short break'
                                : 'Long break')}
                        </p>
                        <span
                          className={`text-[10px] font-medium capitalize ${
                            s.status === 'completed'
                              ? 'text-[var(--status-success)]'
                              : 'text-[var(--status-warning)]'
                          }`}
                        >
                          {s.status}
                        </span>
                      </div>
                      <p className="mt-0.5 flex items-center justify-between font-mono-tabular text-[10px] text-[var(--text-muted)]">
                        <span>
                          {Math.floor(s.actualDurationSec / 60)}m {s.actualDurationSec % 60}s /{' '}
                          {Math.round(s.targetDurationSec / 60)}m
                        </span>
                        <span>{formatTimestamp(s.completedAt)}</span>
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      )}

      {/* STOPWATCH */}
      {subTab === 'stopwatch' && (
        <div className="grid max-w-4xl grid-cols-1 gap-5 lg:grid-cols-12">
          <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] p-8 text-center lg:col-span-7">
            <p className="font-mono-tabular text-5xl font-semibold tracking-tight text-[var(--text-primary)]">
              {formatClockMs(swDisplayMs, true)}
            </p>
            <div className="mt-7 flex items-center justify-center gap-3">
              <button
                type="button"
                onClick={toggleStopwatch}
                className="inline-flex items-center gap-1.5 rounded bg-[var(--accent)] px-5 py-2 text-xs font-medium text-[var(--accent-contrast)] hover:bg-[var(--accent-secondary)]"
              >
                {swRunning ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                <span>{swRunning ? 'Pause' : swDisplayMs > 0 ? 'Resume' : 'Start'}</span>
              </button>
              <button
                type="button"
                onClick={recordLap}
                disabled={swDisplayMs === 0}
                className="inline-flex items-center gap-1.5 rounded border border-[var(--border-default)] px-4 py-2 text-xs text-[var(--text-primary)] hover:border-[var(--accent)] disabled:opacity-40"
              >
                <Flag className="h-3.5 w-3.5" />
                <span>Lap</span>
              </button>
              <button
                type="button"
                onClick={resetStopwatch}
                disabled={swDisplayMs === 0 && swLaps.length === 0}
                className="inline-flex items-center gap-1.5 rounded border border-[var(--border-default)] px-4 py-2 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-40"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Reset</span>
              </button>
            </div>
          </div>

          <div className="flex flex-col overflow-hidden rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] lg:col-span-5">
            <div className="border-b border-[var(--border-subtle)] px-4 py-3">
              <h2 className="text-xs font-semibold text-[var(--text-primary)]">Recorded laps</h2>
            </div>
            <div className="oracle-scroll max-h-72 flex-1 overflow-y-auto">
              {swLaps.length === 0 ? (
                <p className="px-5 py-10 text-center text-xs text-[var(--text-muted)]">
                  Press Lap while running to record split intervals.
                </p>
              ) : (
                <ul className="divide-y divide-[var(--border-subtle)]">
                  {swLaps.map((lap) => (
                    <li
                      key={lap.lap}
                      className="flex items-center justify-between px-4 py-2.5 font-mono-tabular text-xs"
                    >
                      <span className="text-[var(--text-muted)]">Lap {lap.lap}</span>
                      <span className="text-[var(--text-secondary)]">
                        +{formatClockMs(lap.splitMs, true)}
                      </span>
                      <span className="text-[var(--text-primary)]">
                        {formatClockMs(lap.totalMs, true)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      )}

      {/* COUNTDOWN TIMER */}
      {subTab === 'countdown' && (
        <div className="max-w-xl rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] p-8">
          <p className="text-center font-mono-tabular text-5xl font-semibold tracking-tight text-[var(--text-primary)]">
            {formatClockMs(cdDisplayMs)}
          </p>

          <div className="mt-6 grid grid-cols-3 gap-3">
            <label className="text-[11px] text-[var(--text-secondary)]">
              Hours
              <input
                type="number"
                min={0}
                max={23}
                value={cdHours}
                disabled={cdRunning}
                onChange={(e) => updateCdInputs(Number(e.target.value), cdMinutes, cdSeconds)}
                className="mt-1 w-full rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)] px-3 py-1.5 font-mono-tabular text-xs text-[var(--text-primary)] disabled:opacity-50"
              />
            </label>
            <label className="text-[11px] text-[var(--text-secondary)]">
              Minutes
              <input
                type="number"
                min={0}
                max={59}
                value={cdMinutes}
                disabled={cdRunning}
                onChange={(e) => updateCdInputs(cdHours, Number(e.target.value), cdSeconds)}
                className="mt-1 w-full rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)] px-3 py-1.5 font-mono-tabular text-xs text-[var(--text-primary)] disabled:opacity-50"
              />
            </label>
            <label className="text-[11px] text-[var(--text-secondary)]">
              Seconds
              <input
                type="number"
                min={0}
                max={59}
                value={cdSeconds}
                disabled={cdRunning}
                onChange={(e) => updateCdInputs(cdHours, cdMinutes, Number(e.target.value))}
                className="mt-1 w-full rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)] px-3 py-1.5 font-mono-tabular text-xs text-[var(--text-primary)] disabled:opacity-50"
              />
            </label>
          </div>

          <div className="mt-7 flex items-center justify-center gap-3">
            {cdRunning ? (
              <button
                type="button"
                onClick={() => {
                  if (cdEndMs === null) return;
                  const rem = computeRemainingMs(cdEndMs, cdPausedRemainingMs);
                  setCdRunning(false);
                  setCdEndMs(null);
                  setCdPausedRemainingMs(rem);
                  setCdDisplayMs(rem);
                }}
                className="inline-flex items-center gap-1.5 rounded bg-[var(--accent)] px-5 py-2 text-xs font-medium text-[var(--accent-contrast)]"
              >
                <Pause className="h-3.5 w-3.5" />
                <span>Pause</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  const target = cdPausedRemainingMs > 0 ? cdPausedRemainingMs : getCdTargetMs();
                  setCdEndMs(Date.now() + target);
                  setCdRunning(true);
                }}
                className="inline-flex items-center gap-1.5 rounded bg-[var(--accent)] px-5 py-2 text-xs font-medium text-[var(--accent-contrast)]"
              >
                <Play className="h-3.5 w-3.5" />
                <span>Start</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                const target = getCdTargetMs();
                setCdRunning(false);
                setCdEndMs(null);
                setCdPausedRemainingMs(target);
                setCdDisplayMs(target);
              }}
              className="inline-flex items-center gap-1.5 rounded border border-[var(--border-default)] px-4 py-2 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Reset</span>
            </button>
          </div>
        </div>
      )}

      {/* CALCULATOR */}
      {subTab === 'calculator' && (
        <div className="grid max-w-3xl grid-cols-1 gap-5 md:grid-cols-12">
          <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] p-5 md:col-span-7">
            <input
              value={calcExpr}
              onChange={(e) => {
                setCalcExpr(e.target.value);
                setCalcError(null);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  runCalc();
                }
              }}
              placeholder="e.g. (128 + 256) * 1.5"
              className="w-full rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-3.5 py-3 text-right font-mono-tabular text-lg text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
            />
            {calcError && (
              <p className="mt-2 text-right text-[11px] text-[var(--status-error)]">{calcError}</p>
            )}
            <div className="mt-4 grid grid-cols-4 gap-2">
              {CALC_KEYS.map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => {
                    setCalcError(null);
                    if (key === 'C') setCalcExpr('');
                    else if (key === '⌫') setCalcExpr((prev) => prev.slice(0, -1));
                    else setCalcExpr((prev) => prev + key);
                  }}
                  className="rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)] py-2.5 font-mono-tabular text-sm text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)]"
                >
                  {key}
                </button>
              ))}
              <button
                type="button"
                onClick={runCalc}
                className="col-span-4 rounded bg-[var(--accent)] py-2.5 text-sm font-medium text-[var(--accent-contrast)] hover:bg-[var(--accent-secondary)]"
              >
                = Calculate
              </button>
            </div>
            <p className="mt-3 text-[10px] text-[var(--text-muted)]">
              Uses a safe arithmetic parser supporting +, −, ×, ÷, %, decimals, and parentheses.
            </p>
          </div>

          <div className="flex flex-col overflow-hidden rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] md:col-span-5">
            <div className="border-b border-[var(--border-subtle)] px-4 py-3">
              <h2 className="text-xs font-semibold text-[var(--text-primary)]">Session history</h2>
            </div>
            <div className="oracle-scroll flex-1 overflow-y-auto">
              {calcHistory.length === 0 ? (
                <p className="px-4 py-10 text-center text-xs text-[var(--text-muted)]">
                  Calculations from this session appear here.
                </p>
              ) : (
                <ul className="divide-y divide-[var(--border-subtle)]">
                  {calcHistory.map((item, idx) => (
                    <li key={`${item.expr}-${idx}`} className="px-4 py-2.5 text-right font-mono-tabular">
                      <p className="truncate text-[11px] text-[var(--text-muted)]">{item.expr}</p>
                      <button
                        type="button"
                        onClick={() => setCalcExpr(item.result)}
                        className="text-sm font-semibold text-[var(--text-primary)] hover:text-[var(--accent)]"
                      >
                        {item.result}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      )}

      {/* UNIT CONVERTER */}
      {subTab === 'converter' && (
        <div className="max-w-2xl rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] p-6">
          <div className="flex flex-wrap gap-1.5">
            {(Object.keys(UNIT_CATEGORIES) as UnitCategory[]).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => handleCategoryChange(cat)}
                className={`rounded px-3 py-1.5 text-xs font-medium transition-colors ${
                  unitCategory === cat
                    ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                    : 'bg-[var(--bg-secondary)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {UNIT_CATEGORIES[cat].label}
              </button>
            ))}
          </div>

          <div className="mt-6 grid grid-cols-1 items-end gap-3 sm:grid-cols-11">
            <div className="sm:col-span-5">
              <label className="block text-[11px] text-[var(--text-secondary)]">
                From
                <input
                  type="number"
                  step="any"
                  value={unitValue}
                  onChange={(e) => setUnitValue(e.target.value)}
                  className="mt-1 w-full rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-3 py-2 font-mono-tabular text-sm text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                />
              </label>
              <select
                value={fromUnit}
                onChange={(e) => setFromUnit(e.target.value)}
                aria-label="Source unit"
                className="mt-2 w-full rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
              >
                {UNIT_CATEGORIES[unitCategory].units.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.label} ({u.symbol})
                  </option>
                ))}
              </select>
            </div>

            <div className="flex justify-center sm:col-span-1">
              <button
                type="button"
                onClick={() => {
                  const prevFrom = fromUnit;
                  setFromUnit(toUnit);
                  setToUnit(prevFrom);
                }}
                aria-label="Swap units"
                className="rounded border border-[var(--border-subtle)] p-2 text-[var(--text-secondary)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
              >
                <ArrowLeftRight className="h-4 w-4" />
              </button>
            </div>

            <div className="sm:col-span-5">
              <div className="text-[11px] text-[var(--text-secondary)]">
                Result
                <div className="mt-1 flex min-h-[38px] items-center rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)] px-3 py-2 font-mono-tabular text-sm font-semibold text-[var(--accent)]">
                  {convertedResult === null ? '—' : convertedResult}
                </div>
              </div>
              <select
                value={toUnit}
                onChange={(e) => setToUnit(e.target.value)}
                aria-label="Target unit"
                className="mt-2 w-full rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
              >
                {UNIT_CATEGORIES[unitCategory].units.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.label} ({u.symbol})
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
