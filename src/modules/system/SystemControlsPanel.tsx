import { useCallback, useEffect, useState } from 'react';
import {
  Bluetooth,
  Lock,
  MonitorOff,
  Moon,
  Power,
  RefreshCw,
  RotateCcw,
  LogOut,
  Sliders,
  Volume2,
  Sun,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useOracle } from '../../app/providers/OracleProvider';
import { ConfirmDialog } from '../../components/common/ConfirmDialog';
import { oracleClient } from '../../services/oracleClient';
import type { SystemControlDescriptor, SystemControlId } from '../../types/oracle';

const CONTROL_ICONS: Record<SystemControlId, LucideIcon> = {
  'lock-workstation': Lock,
  sleep: Moon,
  'display-off': MonitorOff,
  'sign-out': LogOut,
  restart: RotateCcw,
  shutdown: Power,
  'open-power-settings': Sliders,
  'open-display-settings': Sun,
  'open-sound-settings': Volume2,
  'open-bluetooth-settings': Bluetooth,
  'open-windows-update': RefreshCw,
};

export function SystemControlsPanel() {
  const { isElectron, showToast } = useOracle();
  const [controls, setControls] = useState<SystemControlDescriptor[]>([]);
  const [busyId, setBusyId] = useState<SystemControlId | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<SystemControlDescriptor | null>(null);

  useEffect(() => {
    void oracleClient.systemControls.list().then(setControls);
  }, []);

  const runControl = useCallback(
    async (control: SystemControlDescriptor, confirmed: boolean) => {
      if (busyId) return;
      setBusyId(control.id);
      try {
        const result = await oracleClient.systemControls.execute({
          controlId: control.id,
          confirmed,
        });
        showToast(result.message, result.ok ? 'success' : 'warning');
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Unable to execute system control.', 'error');
      } finally {
        setBusyId(null);
      }
    },
    [busyId, showToast]
  );

  const handleClick = (control: SystemControlDescriptor) => {
    if (control.requiresConfirmation) {
      setPendingConfirm(control);
      return;
    }
    void runControl(control, false);
  };

  const reversible = controls.filter((c) => c.kind === 'reversible');
  const disruptive = controls.filter((c) => c.kind === 'disruptive');
  const settingsLinks = controls.filter((c) => c.kind === 'settings');

  const renderGroup = (
    title: string,
    subtitle: string,
    items: SystemControlDescriptor[],
    tone: 'default' | 'danger' | 'settings'
  ) => (
    <section className="space-y-3">
      <div>
        <h2 className="text-sm font-semibold text-[var(--text-primary)]">{title}</h2>
        <p className="mt-0.5 text-xs text-[var(--text-muted)]">{subtitle}</p>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {items.map((ctrl) => {
          const Icon = CONTROL_ICONS[ctrl.id];
          const isBusy = busyId === ctrl.id;
          return (
            <button
              key={ctrl.id}
              type="button"
              disabled={!isElectron || Boolean(busyId)}
              onClick={() => handleClick(ctrl)}
              className={`group flex flex-col items-start rounded-md border p-4 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-55 ${
                tone === 'danger'
                  ? 'border-[var(--status-error)]/30 bg-[var(--bg-card)] hover:border-[var(--status-error)]/70 hover:bg-[var(--status-error)]/5'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-card)] hover:border-[var(--accent)]/60 hover:bg-[var(--bg-elevated)]'
              }`}
            >
              <div className="flex w-full items-center justify-between">
                <span
                  className={`inline-flex h-8 w-8 items-center justify-center rounded ${
                    tone === 'danger'
                      ? 'bg-[var(--status-error)]/12 text-[var(--status-error)]'
                      : 'bg-[var(--accent-soft)] text-[var(--accent)]'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                </span>
                {ctrl.requiresConfirmation && (
                  <span className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                    Confirms first
                  </span>
                )}
              </div>
              <p className="mt-3 text-sm font-medium text-[var(--text-primary)]">
                {isBusy ? 'Processing...' : ctrl.label}
              </p>
              <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
                {ctrl.description}
              </p>
            </button>
          );
        })}
      </div>
    </section>
  );

  return (
    <div className="space-y-7">
      {!isElectron && (
        <div className="rounded-md border border-[var(--status-warning)]/40 bg-[var(--status-warning)]/10 px-4 py-3 text-xs text-[var(--text-primary)]">
          System controls (sleep, lock, display power, restart, shutdown, sign-out, and Windows settings shortcuts) run inside the Windows Electron desktop app.
        </div>
      )}

      {renderGroup(
        'Session & Display',
        'Quick reversible controls for locking, suspending, or turning off connected monitors.',
        reversible,
        'default'
      )}

      {renderGroup(
        'Power & Session Exit',
        'Disruptive actions always require explicit confirmation and guard against double-clicks.',
        disruptive,
        'danger'
      )}

      {renderGroup(
        'Native Windows Controls',
        'Direct shortcuts to official Windows settings pages without modifying system files.',
        settingsLinks,
        'settings'
      )}

      <ConfirmDialog
        open={Boolean(pendingConfirm)}
        title={`Confirm ${pendingConfirm?.label ?? 'Action'}`}
        description={
          pendingConfirm?.confirmationWarning ??
          'Are you sure you want to perform this Windows system control action?'
        }
        confirmLabel={pendingConfirm?.label ?? 'Confirm'}
        destructive={pendingConfirm?.kind === 'disruptive'}
        onCancel={() => setPendingConfirm(null)}
        onConfirm={() => {
          const target = pendingConfirm;
          setPendingConfirm(null);
          if (target) void runControl(target, true);
        }}
      />
    </div>
  );
}
