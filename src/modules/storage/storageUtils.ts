import type {
  StorageReviewStatus,
  StorageTempCandidate,
  StorageTempClassification,
  StorageVolumeInfo,
  StorageVolumeStatus,
  TelemetrySample,
  TelemetryWindow,
} from '../../types/oracle';

export const STORAGE_CLASSIFICATION_LABELS: Record<StorageTempClassification, string> = {
  'stale-temp-file': 'Stale temp file',
  'old-installer': 'Old installer / archive',
  'log-artifact': 'Diagnostic log',
  'crash-dump': 'Crash dump',
  'cache-artifact': 'Cache artifact',
  'large-temp-file': 'Large temp file',
};

export const STORAGE_REVIEW_STATUS_LABELS: Record<StorageReviewStatus, string> = {
  pending: 'Pending review',
  marked: 'Marked for review',
  ignored: 'Ignored',
};

export function clampStorageThreshold(value: number | undefined | null): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 90;
  return Math.max(50, Math.min(98, Math.round(value)));
}

export function getStorageCriticalThreshold(warningThreshold: number): number {
  const safe = clampStorageThreshold(warningThreshold);
  return Math.max(97, Math.min(99, safe + 5));
}

export function getStorageUsageStatus(
  usagePercent: number | null,
  warningThreshold: number
): StorageVolumeStatus {
  if (usagePercent === null || !Number.isFinite(usagePercent)) {
    return 'unavailable';
  }
  const safeWarn = clampStorageThreshold(warningThreshold);
  const critical = getStorageCriticalThreshold(safeWarn);
  if (usagePercent >= critical) return 'critical';
  if (usagePercent >= safeWarn) return 'warning';
  return 'ok';
}

export function getStorageStatusBarClass(status: StorageVolumeStatus): string {
  if (status === 'critical') return 'bg-[var(--status-error)]';
  if (status === 'warning') return 'bg-[var(--status-warning)]';
  if (status === 'unavailable') return 'bg-[var(--border-default)]';
  return 'bg-[var(--accent)]';
}

export function getStorageStatusTextClass(status: StorageVolumeStatus): string {
  if (status === 'critical') return 'text-[var(--status-error)]';
  if (status === 'warning') return 'text-[var(--status-warning)]';
  if (status === 'unavailable') return 'text-[var(--text-muted)]';
  return 'text-[var(--status-success)]';
}

export function getStorageStatusLabel(status: StorageVolumeStatus): string {
  if (status === 'critical') return 'Critical';
  if (status === 'warning') return 'Warning';
  if (status === 'unavailable') return 'Unavailable';
  return 'Nominal';
}

export function matchesVolumeMount(volume: StorageVolumeInfo, targetMount?: string | null): boolean {
  if (!targetMount) return false;
  const norm = (v: string) => v.trim().replace(/[\\/]+$/, '').toLowerCase();
  return norm(volume.mount) === norm(targetMount);
}

export interface StorageTrendPoint {
  timestampMs: number;
  label: string;
  fullTime: string;
  usagePercent: number | null;
  usedBytes: number | null;
  freeBytes: number | null;
  totalBytes: number | null;
}

export interface StorageTrendStats {
  current: number | null;
  avg: number | null;
  peak: number | null;
  min: number | null;
  validPoints: number;
  volumeLabel: string | null;
}

function formatAxisTime(timestampMs: number, windowKey: TelemetryWindow): string {
  const date = new Date(timestampMs);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleTimeString(undefined, {
    hour: '2-digit',
    minute: '2-digit',
    second: windowKey === '5m' ? '2-digit' : undefined,
  });
}

function formatTooltipTime(timestampMs: number): string {
  const date = new Date(timestampMs);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleTimeString(undefined, {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function buildStorageTrendData(
  samples: TelemetrySample[],
  windowKey: TelemetryWindow
): { points: StorageTrendPoint[]; stats: StorageTrendStats } {
  const points: StorageTrendPoint[] = [];
  let sum = 0;
  let validPoints = 0;
  let peak: number | null = null;
  let min: number | null = null;
  let current: number | null = null;
  let volumeLabel: string | null = null;

  for (const sample of samples) {
    const pct =
      typeof sample.storageUsagePercent === 'number' && Number.isFinite(sample.storageUsagePercent)
        ? sample.storageUsagePercent
        : null;

    if (sample.storageVolume) {
      volumeLabel = sample.storageVolume;
    }

    if (pct !== null) {
      current = pct;
      sum += pct;
      validPoints += 1;
      if (peak === null || pct > peak) peak = pct;
      if (min === null || pct < min) min = pct;
    }

    points.push({
      timestampMs: sample.timestampMs,
      label: formatAxisTime(sample.timestampMs, windowKey),
      fullTime: formatTooltipTime(sample.timestampMs),
      usagePercent: pct,
      usedBytes: sample.storageUsedBytes,
      freeBytes: sample.storageFreeBytes,
      totalBytes: sample.storageTotalBytes,
    });
  }

  return {
    points,
    stats: {
      current,
      avg: validPoints > 0 ? Math.round((sum / validPoints) * 10) / 10 : null,
      peak,
      min,
      validPoints,
      volumeLabel,
    },
  };
}

export function formatAgeDays(ageDays: number | null): string {
  if (ageDays === null || !Number.isFinite(ageDays) || ageDays < 0) return 'Unknown age';
  if (ageDays < 1) return '< 1 day';
  if (ageDays < 2) return '1 day';
  return `${Math.floor(ageDays)} days`;
}

export type StorageTempFilter = 'all' | StorageReviewStatus;

export function filterTempCandidates(
  candidates: StorageTempCandidate[],
  filter: StorageTempFilter,
  query: string
): StorageTempCandidate[] {
  const q = query.trim().toLowerCase();
  return candidates.filter((item) => {
    if (filter !== 'all' && item.reviewStatus !== filter) return false;
    if (!q) return true;
    return (
      item.name.toLowerCase().includes(q) ||
      item.relativePath.toLowerCase().includes(q) ||
      item.reason.toLowerCase().includes(q) ||
      STORAGE_CLASSIFICATION_LABELS[item.classification].toLowerCase().includes(q)
    );
  });
}

export function summarizeVolumeTotals(volumes: StorageVolumeInfo[]): {
  totalBytes: number;
  usedBytes: number;
  freeBytes: number;
  measuredCount: number;
  warningCount: number;
  criticalCount: number;
  removableCount: number;
} {
  let totalBytes = 0;
  let usedBytes = 0;
  let freeBytes = 0;
  let measuredCount = 0;
  let warningCount = 0;
  let criticalCount = 0;
  let removableCount = 0;

  for (const vol of volumes) {
    if (vol.driveType === 'removable') removableCount += 1;
    if (vol.status === 'warning') warningCount += 1;
    if (vol.status === 'critical') criticalCount += 1;
    if (vol.totalBytes !== null && vol.usedBytes !== null && vol.freeBytes !== null) {
      totalBytes += vol.totalBytes;
      usedBytes += vol.usedBytes;
      freeBytes += vol.freeBytes;
      measuredCount += 1;
    }
  }

  return {
    totalBytes,
    usedBytes,
    freeBytes,
    measuredCount,
    warningCount,
    criticalCount,
    removableCount,
  };
}
