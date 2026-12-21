import type {
  FocusIntelligenceDailyBucket,
  FocusIntelligenceSnapshot,
  FocusSessionRecord,
  TaskRecord,
} from '../../../src/types/oracle';

function toLocalDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatDayShort(date: Date): string {
  return date.toLocaleDateString(undefined, { weekday: 'short' });
}

function isValidDueKey(val: string | null): val is string {
  if (!val) return false;
  return /^\d{4}-\d{2}-\d{2}$/.test(val);
}

/**
 * Computes privacy-conscious Focus Intelligence strictly from actual
 * SQLite-persisted focus sessions and tasks. Never fabricates data or
 * claims awareness of uncollected activity.
 */
export function computeFocusIntelligence(
  sessions: FocusSessionRecord[],
  tasks: TaskRecord[],
  now: Date = new Date()
): FocusIntelligenceSnapshot {
  const todayKey = toLocalDateKey(now);
  const buckets: FocusIntelligenceDailyBucket[] = [];
  const bucketMap = new Map<string, FocusIntelligenceDailyBucket>();

  for (let offset = 6; offset >= 0; offset -= 1) {
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() - offset);
    const dateKey = toLocalDateKey(day);
    const bucket: FocusIntelligenceDailyBucket = {
      dateKey,
      label: formatDayShort(day),
      focusMinutes: 0,
      completedSessions: 0,
      interruptedSessions: 0,
      tasksCompleted: 0,
    };
    buckets.push(bucket);
    bucketMap.set(dateKey, bucket);
  }

  let totalFocusSeconds = 0;
  let todayFocusSeconds = 0;
  let weekFocusSeconds = 0;
  let completedFocusSessions = 0;
  let interruptedFocusSessions = 0;
  let completedFocusSecondsSum = 0;

  for (const session of sessions) {
    if (session.mode !== 'focus') continue;
    const secs = Math.max(0, Math.floor(session.actualDurationSec));
    totalFocusSeconds += secs;

    if (session.status === 'completed') {
      completedFocusSessions += 1;
      completedFocusSecondsSum += secs;
    } else {
      interruptedFocusSessions += 1;
    }

    const dt = new Date(session.completedAt || session.startedAt);
    if (Number.isNaN(dt.getTime())) continue;
    const key = toLocalDateKey(dt);
    if (key === todayKey) todayFocusSeconds += secs;

    const bucket = bucketMap.get(key);
    if (bucket) {
      weekFocusSeconds += secs;
      bucket.focusMinutes = Math.round(((bucket.focusMinutes * 60 + secs) / 60) * 10) / 10;
      if (session.status === 'completed') bucket.completedSessions += 1;
      else bucket.interruptedSessions += 1;
    }
  }

  // Recompute bucket focusMinutes cleanly from exact summed seconds to avoid rounding drift
  const exactBucketSeconds = new Map<string, number>();
  for (const session of sessions) {
    if (session.mode !== 'focus') continue;
    const dt = new Date(session.completedAt || session.startedAt);
    if (Number.isNaN(dt.getTime())) continue;
    const key = toLocalDateKey(dt);
    if (!bucketMap.has(key)) continue;
    exactBucketSeconds.set(key, (exactBucketSeconds.get(key) ?? 0) + Math.max(0, Math.floor(session.actualDurationSec)));
  }
  for (const b of buckets) {
    const secs = exactBucketSeconds.get(b.dateKey) ?? 0;
    b.focusMinutes = Math.round((secs / 60) * 10) / 10;
  }

  const tasksTotal = tasks.length;
  let tasksCompleted = 0;
  let tasksPending = 0;
  let tasksOverdue = 0;
  let tasksCompletedToday = 0;
  let tasksCompletedThisWeek = 0;

  for (const task of tasks) {
    const done = task.completed || task.status === 'done';
    if (done) {
      tasksCompleted += 1;
      const doneIso = task.completedAt || task.updatedAt;
      const dt = new Date(doneIso);
      if (!Number.isNaN(dt.getTime())) {
        const key = toLocalDateKey(dt);
        if (key === todayKey) tasksCompletedToday += 1;
        const bucket = bucketMap.get(key);
        if (bucket) {
          tasksCompletedThisWeek += 1;
          bucket.tasksCompleted += 1;
        }
      }
    } else {
      tasksPending += 1;
      if (isValidDueKey(task.dueDate) && task.dueDate < todayKey) {
        tasksOverdue += 1;
      }
    }
  }

  const averageFocusSessionSec =
    completedFocusSessions > 0 ? Math.round(completedFocusSecondsSum / completedFocusSessions) : null;

  const observations: string[] = [];
  if (sessions.length === 0 && tasks.length === 0) {
    observations.push(
      'No recorded focus sessions or tasks yet. Complete a Focus Timer session or add tasks to generate local insights.'
    );
  } else {
    if (todayFocusSeconds > 0) {
      const mins = Math.round(todayFocusSeconds / 60);
      observations.push(`Recorded ${mins} minute${mins === 1 ? '' : 's'} of focus time today.`);
    } else if (weekFocusSeconds > 0) {
      observations.push('No focus time recorded today yet. Your 7-day total is active.');
    } else {
      observations.push('No focus sessions have been recorded in the past 7 days.');
    }

    if (tasksOverdue > 0) {
      observations.push(
        `${tasksOverdue} pending task${tasksOverdue === 1 ? ' is' : 's are'} past due based on your local calendar date.`
      );
    } else if (tasksPending > 0) {
      observations.push(`All ${tasksPending} pending task${tasksPending === 1 ? ' is' : 's are'} on schedule or undated.`);
    } else if (tasksTotal > 0) {
      observations.push('Every recorded task is currently marked complete.');
    }

    if (completedFocusSessions > 0 && interruptedFocusSessions > 0) {
      const rate = Math.round((completedFocusSessions / (completedFocusSessions + interruptedFocusSessions)) * 100);
      observations.push(
        `Session completion rate is ${rate}% (${completedFocusSessions} completed, ${interruptedFocusSessions} interrupted).`
      );
    }
  }

  return {
    computedAt: now.toISOString(),
    totalFocusSeconds,
    todayFocusSeconds,
    weekFocusSeconds,
    completedFocusSessions,
    interruptedFocusSessions,
    averageFocusSessionSec,
    tasksTotal,
    tasksCompleted,
    tasksPending,
    tasksOverdue,
    tasksCompletedToday,
    tasksCompletedThisWeek,
    dailyBuckets: buckets,
    recentSessions: sessions.slice(0, 20),
    observations,
  };
}
