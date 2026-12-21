import type {
  BlackBoxEventCategory,
  BlackBoxEventSeverity,
  NavRouteId,
} from '../../types/oracle';

export const BLACK_BOX_CATEGORIES: Array<{ id: BlackBoxEventCategory; label: string }> = [
  { id: 'system', label: 'System' },
  { id: 'performance', label: 'Performance' },
  { id: 'process', label: 'Processes' },
  { id: 'applications', label: 'Applications' },
  { id: 'storage', label: 'Storage' },
  { id: 'network', label: 'Network' },
  { id: 'security', label: 'Security' },
  { id: 'alert', label: 'Alerts' },
  { id: 'maintenance', label: 'Maintenance' },
  { id: 'startup', label: 'Startup' },
  { id: 'command', label: 'Command Architect' },
  { id: 'automation', label: 'Automation' },
  { id: 'workspace', label: 'Workspace' },
  { id: 'oracle', label: 'ORACLE Lifecycle' },
];

export const BLACK_BOX_SEVERITIES: Array<{ id: BlackBoxEventSeverity; label: string }> = [
  { id: 'critical', label: 'Critical' },
  { id: 'error', label: 'Error' },
  { id: 'warning', label: 'Warning' },
  { id: 'info', label: 'Info' },
  { id: 'success', label: 'Recovered / OK' },
];

export function getCategoryLabel(category: BlackBoxEventCategory): string {
  return BLACK_BOX_CATEGORIES.find((c) => c.id === category)?.label ?? category;
}

export function getSeverityColorClass(severity: BlackBoxEventSeverity): string {
  switch (severity) {
    case 'critical':
    case 'error':
      return 'text-[var(--status-error)]';
    case 'warning':
      return 'text-[var(--status-warning)]';
    case 'success':
      return 'text-[var(--status-success)]';
    default:
      return 'text-[var(--text-secondary)]';
  }
}

export function getSeverityDotClass(severity: BlackBoxEventSeverity): string {
  switch (severity) {
    case 'critical':
    case 'error':
      return 'bg-[var(--status-error)]';
    case 'warning':
      return 'bg-[var(--status-warning)]';
    case 'success':
      return 'bg-[var(--status-success)]';
    default:
      return 'bg-[var(--accent)]';
  }
}

export function resolveModuleRouteForCategory(
  category: BlackBoxEventCategory
): { route: NavRouteId; label: string } {
  switch (category) {
    case 'process':
      return { route: 'processes', label: 'Open Processes' };
    case 'applications':
      return { route: 'applications', label: 'Open Applications' };
    case 'storage':
      return { route: 'storage', label: 'Open Storage' };
    case 'network':
      return { route: 'network', label: 'Open Network' };
    case 'startup':
      return { route: 'startup', label: 'Open Startup Manager' };
    case 'maintenance':
      return { route: 'maintenance', label: 'Open Maintenance' };
    case 'workspace':
      return { route: 'workspace', label: 'Open Workspace' };
    case 'command':
    case 'automation':
      return { route: 'oracle-ai', label: 'Open ORACLE AI' };
    case 'security':
      return { route: 'settings', label: 'Open Security Settings' };
    case 'alert':
    case 'performance':
    case 'system':
      return { route: 'system', label: 'Open System Monitor' };
    default:
      return { route: 'overview', label: 'Open Overview' };
  }
}

export type BlackBoxPresetRange = '1h' | '6h' | '24h' | '7d' | '30d' | 'all' | 'custom';

export function computePresetWindow(
  preset: Exclude<BlackBoxPresetRange, 'custom'>
): { startAt: string | null; endAt: string | null } {
  if (preset === 'all') {
    return { startAt: null, endAt: null };
  }
  const now = Date.now();
  const hours =
    preset === '1h'
      ? 1
      : preset === '6h'
      ? 6
      : preset === '24h'
      ? 24
      : preset === '7d'
      ? 24 * 7
      : 24 * 30;
  return {
    startAt: new Date(now - hours * 3_600_000).toISOString(),
    endAt: new Date(now).toISOString(),
  };
}

export function isoToLocalInputValue(iso: string | null | undefined): string {
  if (!iso) return '';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}T${pad(dt.getHours())}:${pad(dt.getMinutes())}`;
}

export function localInputValueToIso(val: string): string | null {
  if (!val || !val.trim()) return null;
  const dt = new Date(val);
  if (Number.isNaN(dt.getTime())) return null;
  return dt.toISOString();
}

export function formatThroughputBps(bps: number | null | undefined): string {
  if (bps === null || bps === undefined || !Number.isFinite(bps)) return '—';
  if (bps >= 1024 * 1024) return `${(bps / (1024 * 1024)).toFixed(2)} MB/s`;
  if (bps >= 1024) return `${(bps / 1024).toFixed(1)} KB/s`;
  return `${Math.round(bps)} B/s`;
}

export function formatSignedMetricDelta(
  value: number | null | undefined,
  unit: string,
  decimals = 1
): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return 'Unavailable';
  const sign = value > 0 ? '+' : '';
  return `${sign}${value.toFixed(decimals)}${unit}`;
}
