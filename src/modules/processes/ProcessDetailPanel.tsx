import { AlertTriangle, Lock, ShieldCheck, Skull, X, XCircle } from 'lucide-react';
import type { ProcessInfo, ProcessTerminationMode } from '../../types/oracle';
import { formatBytes, formatTimestamp } from '../../utils/format';
import { ProcessHistoryChart } from './ProcessHistoryChart';
import { formatProcessPercentage } from './processUtils';

export interface ActiveTerminationAction {
  pid: number;
  mode: ProcessTerminationMode;
}

interface ProcessDetailPanelProps {
  process: ProcessInfo;
  snapshotCollectedAt: string | null;
  isElectron: boolean;
  terminatingAction: ActiveTerminationAction | null;
  onClose: () => void;
  onRequestTerminate: (process: ProcessInfo, mode: ProcessTerminationMode) => void;
}

export function ProcessDetailPanel({
  process,
  snapshotCollectedAt,
  isElectron,
  terminatingAction,
  onClose,
  onRequestTerminate,
}: ProcessDetailPanelProps) {
  const isBusy = terminatingAction !== null;
  const isCurrentGraceful =
    terminatingAction !== null &&
    terminatingAction.pid === process.pid &&
    terminatingAction.mode === 'graceful';
  const isCurrentForce =
    terminatingAction !== null &&
    terminatingAction.pid === process.pid &&
    terminatingAction.mode === 'force';
  const canTerminate = isElectron && !process.isProtected && !process.isOracleProcess && !isBusy;

  const protectionLabel = process.isOracleProcess
    ? 'Active ORACLE Process'
    : process.isProtected
    ? 'Protected OS Process'
    : 'User / Manageable Process';

  const detailRows: Array<{ label: string; value: string; mono?: boolean }> = [
    { label: 'PID', value: String(process.pid), mono: true },
    {
      label: 'Parent PID',
      value: process.parentPid !== null ? String(process.parentPid) : 'Unavailable',
      mono: process.parentPid !== null,
    },
    {
      label: 'Session ID',
      value: process.sessionId !== null ? String(process.sessionId) : 'Unavailable',
      mono: process.sessionId !== null,
    },
    {
      label: 'Start time',
      value: process.startTime ? formatTimestamp(process.startTime) : 'Unavailable',
      mono: Boolean(process.startTime),
    },
    {
      label: 'CPU utilisation',
      value: formatProcessPercentage(process.cpuUsagePercent),
      mono: true,
    },
    {
      label: 'Memory utilisation',
      value: formatProcessPercentage(process.memoryPercent),
      mono: true,
    },
    {
      label: 'Working set',
      value: formatBytes(process.workingSetBytes),
      mono: true,
    },
    {
      label: 'Private memory',
      value: formatBytes(process.privateBytes),
      mono: true,
    },
    {
      label: 'Thread count',
      value: process.threadCount !== null ? String(process.threadCount) : 'Unavailable',
      mono: true,
    },
  ];

  return (
    <aside
      aria-label="Process details"
      className="flex flex-col rounded-md border border-[var(--border-default)] bg-[var(--bg-card)] p-5"
    >
      <div className="flex items-start justify-between gap-3 border-b border-[var(--border-subtle)] pb-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h2 className="truncate text-base font-semibold text-[var(--text-primary)]" title={process.name}>
              {process.name}
            </h2>
            <span className="shrink-0 font-mono-tabular text-xs text-[var(--accent)]">
              PID {process.pid}
            </span>
          </div>
          {process.windowTitle && (
            <p
              className="mt-1 truncate text-xs text-[var(--text-secondary)]"
              title={process.windowTitle}
            >
              {process.windowTitle}
            </p>
          )}
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close process details"
          className="rounded p-1 text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Protection classification */}
      <div
        className={`mt-4 rounded border px-3 py-2.5 text-xs ${
          process.isProtected || process.isOracleProcess
            ? 'border-[var(--accent)]/40 bg-[var(--accent-soft)] text-[var(--text-primary)]'
            : 'border-[var(--border-subtle)] bg-[var(--bg-secondary)] text-[var(--text-secondary)]'
        }`}
      >
        <div className="flex items-center gap-2 font-medium">
          {process.isProtected || process.isOracleProcess ? (
            <Lock className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
          ) : (
            <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[var(--status-success)]" />
          )}
          <span>{protectionLabel}</span>
        </div>
        <p className="mt-1 text-[11px] text-[var(--text-secondary)]">
          {process.protectionReason ??
            'Standard user-space process. Termination still requires live main-process identity verification.'}
        </p>
      </div>

      {/* Executable path */}
      <div className="mt-4">
        <p className="text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
          Executable path
        </p>
        <p
          className={`mt-1 break-all rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)] px-2.5 py-2 text-[11px] ${
            process.executablePath
              ? 'font-mono-tabular text-[var(--text-primary)]'
              : 'text-[var(--text-muted)]'
          }`}
        >
          {process.executablePath ?? 'Unavailable (access restricted or kernel process)'}
        </p>
      </div>

      {/* Metadata grid */}
      <dl className="mt-4 divide-y divide-[var(--border-subtle)] border-t border-[var(--border-subtle)] text-xs">
        {detailRows.map((row) => (
          <div key={row.label} className="flex items-center justify-between gap-4 py-2">
            <dt className="text-[var(--text-secondary)]">{row.label}</dt>
            <dd
              className={`text-right text-[var(--text-primary)] ${
                row.mono ? 'font-mono-tabular' : ''
              }`}
            >
              {row.value}
            </dd>
          </div>
        ))}
        <div className="py-2">
          <dt className="text-[var(--text-secondary)]">Window title</dt>
          <dd className="mt-0.5 break-words text-[var(--text-primary)]">
            {process.windowTitle ?? 'No active window title'}
          </dd>
        </div>
      </dl>

      {/* Live Per-Process Resource History Chart */}
      <ProcessHistoryChart
        process={process}
        snapshotCollectedAt={snapshotCollectedAt}
        isElectron={isElectron}
      />

      {/* Safe Termination Controls */}
      <div className="mt-5 border-t border-[var(--border-subtle)] pt-4">
        <p className="text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
          Process control
        </p>

        <div className="mt-3 flex flex-col gap-2">
          <button
            type="button"
            disabled={!canTerminate}
            onClick={() => onRequestTerminate(process, 'graceful')}
            className="inline-flex w-full items-center justify-center gap-2 rounded border border-[var(--border-default)] bg-[var(--bg-elevated)] px-3.5 py-2 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <XCircle className="h-3.5 w-3.5" />
            <span>
              {isCurrentGraceful ? 'Requesting close...' : 'End Process (Graceful)'}
            </span>
          </button>

          <button
            type="button"
            disabled={!canTerminate}
            onClick={() => onRequestTerminate(process, 'force')}
            className="inline-flex w-full items-center justify-center gap-2 rounded border border-[var(--status-error)]/50 bg-[var(--status-error)]/10 px-3.5 py-2 text-xs font-medium text-[var(--status-error)] transition-colors hover:bg-[var(--status-error)]/20 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Skull className="h-3.5 w-3.5" />
            <span>
              {isCurrentForce ? 'Force terminating...' : 'Force Terminate'}
            </span>
          </button>
        </div>

        {(process.isProtected || process.isOracleProcess) && (
          <div className="mt-2.5 flex items-start gap-1.5 text-[11px] text-[var(--text-muted)]">
            <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0 text-[var(--accent)]" />
            <span>
              Termination controls are locked because this process is protected by ORACLE main-process policy.
            </span>
          </div>
        )}
      </div>
    </aside>
  );
}
