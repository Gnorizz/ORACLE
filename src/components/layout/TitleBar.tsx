import { useState } from 'react';
import {
  Bell,
  Copy,
  MessageSquareText,
  Minus,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Square,
  X,
} from 'lucide-react';
import { useOracle } from '../../app/providers/OracleProvider';
import { getNavItem } from '../../app/router';
import { oracleClient } from '../../services/oracleClient';
import { OracleMark } from '../common/OracleMark';
import { NotificationsPopover } from './NotificationsPopover';

export function TitleBar() {
  const {
    activeRoute,
    sidebarCollapsed,
    setSidebarCollapsed,
    setCommandOpen,
    assistantOpen,
    setAssistantOpen,
    notificationsOpen,
    setNotificationsOpen,
    unreadCount,
    isElectron,
    showToast,
  } = useOracle();

  const [isMaximised, setIsMaximised] = useState(false);
  const currentItem = getNavItem(activeRoute);

  const handleMinimise = async () => {
    const res = await oracleClient.window.minimise();
    if (!res.ok) showToast(res.message, 'info');
  };

  const handleToggleMaximise = async () => {
    if (!isElectron) {
      setIsMaximised((prev) => !prev);
      showToast('Full window maximise operates in the Windows Electron build.', 'info');
      return;
    }
    const max = await oracleClient.window.toggleMaximise();
    setIsMaximised(max);
  };

  const handleClose = async () => {
    const res = await oracleClient.window.close();
    if (!res.ok) showToast(res.message, 'info');
  };

  return (
    <header className="oracle-drag relative z-30 flex h-11 shrink-0 items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--bg-sidebar)] pl-3 select-none">
      {/* Left: Brand & Breadcrumb */}
      <div className="flex min-w-0 items-center gap-3">
        <div className="flex items-center gap-2 pr-1">
          <OracleMark size={17} />
          <span className="whitespace-nowrap text-[13px] font-semibold tracking-[0.14em] text-[var(--text-primary)]">
            ORACLE
          </span>
        </div>

        <button
          type="button"
          onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
          aria-label={sidebarCollapsed ? 'Expand navigation' : 'Collapse navigation'}
          title={sidebarCollapsed ? 'Expand navigation' : 'Collapse navigation'}
          className="oracle-no-drag flex h-7 w-7 shrink-0 items-center justify-center rounded text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
        >
          {sidebarCollapsed ? (
            <PanelLeftOpen className="h-3.5 w-3.5" />
          ) : (
            <PanelLeftClose className="h-3.5 w-3.5" />
          )}
        </button>

        <span className="hidden h-3.5 w-px bg-[var(--border-default)] sm:block" aria-hidden="true" />
        <span className="hidden truncate text-xs text-[var(--text-secondary)] sm:block">
          {currentItem.label}
        </span>
      </div>

      {/* Right: Command trigger, AI Drawer, Notifications, Windows Controls */}
      <div className="oracle-no-drag flex h-full items-center">
        <button
          type="button"
          onClick={() => setCommandOpen(true)}
          className="mr-1.5 hidden h-7 items-center gap-2 rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)] px-2.5 text-xs text-[var(--text-secondary)] transition-colors hover:border-[var(--border-default)] hover:text-[var(--text-primary)] md:flex"
        >
          <Search className="h-3.5 w-3.5" />
          <span className="whitespace-nowrap">Command</span>
          <span className="font-mono-tabular text-[11px] text-[var(--text-muted)]">Ctrl K</span>
        </button>

        <button
          type="button"
          onClick={() => setAssistantOpen(!assistantOpen)}
          aria-label="Toggle ORACLE AI panel"
          title="ORACLE AI panel (Ctrl+J)"
          className={`flex h-7 items-center gap-1.5 rounded px-2.5 text-xs transition-colors ${
            assistantOpen
              ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
              : 'text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]'
          }`}
        >
          <MessageSquareText className="h-3.5 w-3.5" />
          <span className="hidden whitespace-nowrap lg:inline">Assistant</span>
        </button>

        <div className="relative">
          <button
            type="button"
            onClick={() => setNotificationsOpen(!notificationsOpen)}
            aria-label="Notifications"
            title="Notifications"
            className={`relative flex h-7 w-8 items-center justify-center rounded transition-colors ${
              notificationsOpen
                ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)]'
                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]'
            }`}
          >
            <Bell className="h-3.5 w-3.5" />
            {unreadCount > 0 && (
              <span className="ml-0.5 font-mono-tabular text-[10px] font-medium text-[var(--accent)]">
                {unreadCount}
              </span>
            )}
          </button>
          <NotificationsPopover />
        </div>

        <span className="mx-1.5 h-4 w-px bg-[var(--border-subtle)]" aria-hidden="true" />

        {/* Native Windows Caption Controls */}
        <div className="flex h-full items-center">
          <button
            type="button"
            onClick={handleMinimise}
            aria-label="Minimise window"
            title="Minimise"
            className="flex h-full w-11 items-center justify-center text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
          >
            <Minus className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={handleToggleMaximise}
            aria-label={isMaximised ? 'Restore window' : 'Maximise window'}
            title={isMaximised ? 'Restore' : 'Maximise'}
            className="flex h-full w-11 items-center justify-center text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
          >
            {isMaximised ? (
              <Copy className="h-3 w-3 rotate-180" />
            ) : (
              <Square className="h-3 w-3" />
            )}
          </button>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close window"
            title="Close"
            className="flex h-full w-11 items-center justify-center text-[var(--text-secondary)] transition-colors hover:bg-[var(--status-error)] hover:text-[#101114]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </header>
  );
}
