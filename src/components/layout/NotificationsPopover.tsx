import { CheckCheck, Trash2 } from 'lucide-react';
import { useOracle } from '../../app/providers/OracleProvider';
import { formatTimestamp } from '../../utils/format';

export function NotificationsPopover() {
  const {
    notificationsOpen,
    notifications,
    markAllNotificationsRead,
    clearNotifications,
    settings,
  } = useOracle();

  if (!notificationsOpen) return null;

  return (
    <div
      role="dialog"
      aria-label="Notifications"
      className="fixed right-4 top-12 z-40 w-[340px] overflow-hidden rounded-md border border-[var(--border-default)] bg-[var(--bg-elevated)] shadow-[var(--shadow-popover)]"
    >
      <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-4 py-3">
        <div>
          <h3 className="text-xs font-semibold text-[var(--text-primary)]">Notifications</h3>
          <p className="text-[11px] text-[var(--text-muted)]">
            {settings.notifications.enabled ? 'Desktop alerts enabled' : 'Desktop alerts muted'}
          </p>
        </div>
        {notifications.length > 0 && (
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => void markAllNotificationsRead()}
              title="Mark all read"
              className="rounded p-1.5 text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-card)] hover:text-[var(--text-primary)]"
            >
              <CheckCheck className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => void clearNotifications()}
              title="Clear notifications"
              className="rounded p-1.5 text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-card)] hover:text-[var(--status-error)]"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>

      <div className="oracle-scroll max-h-80 overflow-y-auto">
        {notifications.length === 0 ? (
          <div className="px-4 py-8 text-center">
            <p className="text-xs font-medium text-[var(--text-primary)]">No notifications</p>
            <p className="mt-1 text-[11px] text-[var(--text-secondary)]">
              System events and resource alerts will appear here.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-[var(--border-subtle)]">
            {notifications.map((entry) => (
              <li
                key={entry.id}
                className={`px-4 py-3 ${entry.read ? 'opacity-75' : 'bg-[var(--accent-soft)]/30'}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-xs font-medium text-[var(--text-primary)]">
                    {entry.title}
                  </span>
                  <span className="shrink-0 font-mono-tabular text-[10px] text-[var(--text-muted)]">
                    {formatTimestamp(entry.createdAt)}
                  </span>
                </div>
                <p className="mt-1 text-[11px] leading-relaxed text-[var(--text-secondary)]">
                  {entry.message}
                </p>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
