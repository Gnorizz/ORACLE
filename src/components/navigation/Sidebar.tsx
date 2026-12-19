import { useOracle } from '../../app/providers/OracleProvider';
import { NAV_GROUPS, NAV_ITEMS } from '../../app/router';

export function Sidebar() {
  const { activeRoute, navigate, sidebarCollapsed, isElectron } = useOracle();

  return (
    <aside
      aria-label="Primary navigation"
      className={`flex shrink-0 flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-sidebar)] transition-[width] duration-150 ${
        sidebarCollapsed ? 'w-[64px]' : 'w-[228px]'
      }`}
    >
      <nav className="oracle-scroll flex-1 overflow-y-auto px-2.5 py-4">
        <div className="space-y-6">
          {NAV_GROUPS.map((group) => {
            const items = NAV_ITEMS.filter((item) => item.group === group.id);
            return (
              <div key={group.id}>
                {!sidebarCollapsed && (
                  <p className="mb-1.5 px-2.5 text-[11px] font-medium text-[var(--text-muted)]">
                    {group.label}
                  </p>
                )}
                <ul className="space-y-0.5">
                  {items.map((item) => {
                    const Icon = item.icon;
                    const active = activeRoute === item.id;
                    const planned = item.phase !== 'phase-1';

                    return (
                      <li key={item.id}>
                        <button
                          type="button"
                          onClick={() => navigate(item.id)}
                          title={sidebarCollapsed ? item.label : undefined}
                          aria-current={active ? 'page' : undefined}
                          className={`flex w-full items-center gap-2.5 rounded px-2.5 py-2 text-left text-[13px] transition-colors duration-150 ${
                            active
                              ? 'bg-[var(--accent-soft)] font-medium text-[var(--accent)]'
                              : planned
                              ? 'text-[var(--text-secondary)]/85 hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]'
                              : 'text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]'
                          } ${sidebarCollapsed ? 'justify-center px-0' : ''}`}
                        >
                          <Icon
                            className={`h-4 w-4 shrink-0 ${
                              active ? 'text-[var(--accent)]' : 'text-[var(--text-muted)]'
                            }`}
                          />
                          {!sidebarCollapsed && (
                            <span className="min-w-0 flex-1 truncate">{item.label}</span>
                          )}
                          {!sidebarCollapsed && planned && (
                            <span className="shrink-0 font-mono-tabular text-[10px] text-[var(--text-muted)]">
                              P{item.phase === 'phase-2' ? '2' : '3'}
                            </span>
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })}
        </div>
      </nav>

      {/* Honest runtime footer */}
      <div className="border-t border-[var(--border-subtle)] px-3 py-3">
        {sidebarCollapsed ? (
          <p
            className="text-center font-mono-tabular text-[10px] text-[var(--text-muted)]"
            title={isElectron ? 'Desktop runtime active' : 'Browser preview mode'}
          >
            {isElectron ? 'WIN' : 'WEB'}
          </p>
        ) : (
          <div className="space-y-0.5 text-[11px] leading-snug text-[var(--text-muted)]">
            <p className="font-medium text-[var(--text-secondary)]">
              {isElectron ? 'Desktop runtime' : 'Browser preview'}
            </p>
            <p className="font-mono-tabular">ORACLE 0.1.0 · Phase 1</p>
          </div>
        )}
      </div>
    </aside>
  );
}
