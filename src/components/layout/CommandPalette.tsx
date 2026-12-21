import { useMemo, useState } from 'react';
import { ArrowUpRight, Search, TerminalSquare } from 'lucide-react';
import { useOracle } from '../../app/providers/OracleProvider';
import { NAV_ITEMS } from '../../app/router';
import { oracleClient } from '../../services/oracleClient';

export function CommandPalette() {
  const {
    commandOpen,
    setCommandOpen,
    navigate,
    openOracleAiWithContext,
    setAssistantOpen,
    settings,
    showToast,
    refreshActivity,
  } = useOracle();
  const [query, setQuery] = useState('');

  const filteredRoutes = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return NAV_ITEMS;
    return NAV_ITEMS.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q)
    );
  }, [query]);

  const filteredActions = useMemo(() => {
    const q = query.trim().toLowerCase();
    return settings.quickActions.filter((action) => {
      if (!action.enabled) return false;
      if (!q) return true;
      return (
        action.label.toLowerCase().includes(q) ||
        action.description.toLowerCase().includes(q)
      );
    });
  }, [query, settings.quickActions]);

  if (!commandOpen) return null;

  const close = () => {
    setQuery('');
    setCommandOpen(false);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/55 px-4 pt-[12vh] backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Command palette"
      onClick={close}
    >
      <div
        className="w-full max-w-xl overflow-hidden rounded-md border border-[var(--border-default)] bg-[var(--bg-elevated)] shadow-[var(--shadow-popover)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 border-b border-[var(--border-subtle)] px-4 py-3">
          <Search className="h-4 w-4 shrink-0 text-[var(--text-muted)]" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Navigate views or run an approved quick action..."
            className="w-full bg-transparent text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
          />
          <button
            type="button"
            onClick={close}
            className="shrink-0 font-mono-tabular text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
          >
            Esc
          </button>
        </div>

        <div className="oracle-scroll max-h-[55vh] overflow-y-auto p-2">
          <p className="px-2.5 pb-1 pt-1.5 text-[11px] font-medium text-[var(--text-muted)]">
            Navigation
          </p>
          {filteredRoutes.length === 0 ? (
            <p className="px-2.5 py-2 text-xs text-[var(--text-secondary)]">No matching views.</p>
          ) : (
            <ul>
              {filteredRoutes.map((item) => {
                const Icon = item.icon;
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => {
                        navigate(item.id);
                        close();
                      }}
                      className="flex w-full items-center gap-3 rounded px-2.5 py-2 text-left text-xs text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-card)]"
                    >
                      <Icon className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
                      <span className="font-medium">{item.label}</span>
                      <span className="min-w-0 flex-1 truncate text-[var(--text-secondary)]">
                        {item.description}
                      </span>
                      <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}

          {filteredActions.length > 0 && (
            <>
              <p className="mt-3 px-2.5 pb-1 text-[11px] font-medium text-[var(--text-muted)]">
                Quick actions
              </p>
              <ul>
                {filteredActions.map((action) => (
                  <li key={action.id}>
                    <button
                      type="button"
                      onClick={async () => {
                        const result = await oracleClient.system.runQuickAction(action.id);
                        await refreshActivity();
                        showToast(result.message, result.ok ? 'success' : 'info');
                        close();
                      }}
                      className="flex w-full items-center gap-3 rounded px-2.5 py-2 text-left text-xs text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-card)]"
                    >
                      <TerminalSquare className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                      <span className="font-medium">{action.label}</span>
                      <span className="min-w-0 flex-1 truncate text-[var(--text-secondary)]">
                        {action.description}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}

          <p className="mt-3 px-2.5 pb-1 text-[11px] font-medium text-[var(--text-muted)]">
            AI &amp; Automation workspaces
          </p>
          <ul>
            {(
              [
                { tab: 'time-machine', label: 'System Time Machine', desc: 'Historical telemetry snapshots, comparisons & events' },
                { tab: 'intelligence', label: 'ORACLE System Intelligence', desc: 'Evidence-based diagnostics across OS & history' },
                { tab: 'architect', label: 'Command Architect', desc: 'Plan & approve allowlisted multi-step actions' },
                { tab: 'automation', label: 'Controlled Automation', desc: 'Manage schedules, condition triggers & approval queue' },
              ] as const
            )
              .filter(
                (entry) =>
                  !query.trim() ||
                  entry.label.toLowerCase().includes(query.trim().toLowerCase()) ||
                  entry.desc.toLowerCase().includes(query.trim().toLowerCase())
              )
              .map((entry) => (
                <li key={entry.tab}>
                  <button
                    type="button"
                    onClick={() => {
                      openOracleAiWithContext({ tab: entry.tab });
                      close();
                    }}
                    className="flex w-full items-center gap-3 rounded px-2.5 py-2 text-left text-xs text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-card)]"
                  >
                    <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                    <span className="font-medium">{entry.label}</span>
                    <span className="min-w-0 flex-1 truncate text-[var(--text-secondary)]">{entry.desc}</span>
                  </button>
                </li>
              ))}
            {(!query.trim() || 'black box forensic event timeline'.includes(query.trim().toLowerCase())) && (
              <li>
                <button
                  type="button"
                  onClick={() => {
                    navigate('black-box');
                    close();
                  }}
                  className="flex w-full items-center gap-3 rounded px-2.5 py-2 text-left text-xs text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-card)]"
                >
                  <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                  <span className="font-medium">Black Box Investigation Console</span>
                  <span className="min-w-0 flex-1 truncate text-[var(--text-secondary)]">
                    Search system events, correlate telemetry &amp; manage sessions
                  </span>
                </button>
              </li>
            )}
            {(!query.trim() || 'ask oracle assistant drawer'.includes(query.trim().toLowerCase())) && (
              <li>
                <button
                  type="button"
                  onClick={() => {
                    setAssistantOpen(true);
                    close();
                  }}
                  className="flex w-full items-center gap-3 rounded px-2.5 py-2 text-left text-xs text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-card)]"
                >
                  <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                  <span className="font-medium">Toggle Contextual Assistant</span>
                  <span className="min-w-0 flex-1 truncate text-[var(--text-secondary)]">
                    Open side drawer with live view context
                  </span>
                </button>
              </li>
            )}
          </ul>
        </div>
      </div>
    </div>
  );
}
