import { X } from 'lucide-react';
import { useOracle } from '../../app/providers/OracleProvider';

export function ToastBar() {
  const { toast, dismissToast } = useOracle();
  if (!toast) return null;

  const toneLabel =
    toast.level === 'error'
      ? 'Notice'
      : toast.level === 'warning'
      ? 'Warning'
      : toast.level === 'success'
      ? 'Done'
      : 'Info';

  const toneColor =
    toast.level === 'error'
      ? 'var(--status-error)'
      : toast.level === 'warning'
      ? 'var(--status-warning)'
      : toast.level === 'success'
      ? 'var(--status-success)'
      : 'var(--accent)';

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-5 right-5 z-50 flex max-w-sm items-start gap-3 rounded-md border border-[var(--border-default)] bg-[var(--bg-elevated)] px-4 py-3 shadow-[var(--shadow-popover)]"
    >
      <div className="min-w-0 flex-1">
        <p className="text-[11px] font-semibold" style={{ color: toneColor }}>
          {toneLabel}
        </p>
        <p className="mt-0.5 text-xs leading-relaxed text-[var(--text-primary)]">{toast.message}</p>
      </div>
      <button
        type="button"
        onClick={dismissToast}
        aria-label="Dismiss message"
        className="shrink-0 rounded p-1 text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-card)] hover:text-[var(--text-primary)]"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}
