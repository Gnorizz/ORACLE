import type { LucideIcon } from 'lucide-react';
import {
  Activity,
  AppWindow,
  FolderOpen,
  HardDrive,
  LayoutDashboard,
  MessageSquareText,
  MonitorCog,
  Network,
  Power,
  Settings,
  NotebookPen,
} from 'lucide-react';
import type { NavRouteId } from '../types/oracle';

export interface NavItemDefinition {
  id: NavRouteId;
  label: string;
  group: 'primary' | 'personal' | 'configuration';
  icon: LucideIcon;
  phase: 'phase-1' | 'phase-2' | 'phase-3';
  description: string;
}

export const NAV_ITEMS: NavItemDefinition[] = [
  {
    id: 'overview',
    label: 'Overview',
    group: 'primary',
    icon: LayoutDashboard,
    phase: 'phase-1',
    description: 'System summary, performance history, quick actions, and recent activity.',
  },
  {
    id: 'applications',
    label: 'Applications',
    group: 'primary',
    icon: AppWindow,
    phase: 'phase-2',
    description: 'Installed desktop software inventory, launch history, and uninstall routing.',
  },
  {
    id: 'storage',
    label: 'Storage',
    group: 'primary',
    icon: HardDrive,
    phase: 'phase-2',
    description: 'Local volumes, disk utilisation breakdown, and reviewed cleanup guidance.',
  },
  {
    id: 'processes',
    label: 'Processes',
    group: 'primary',
    icon: Activity,
    phase: 'phase-2',
    description: 'Active Windows processes, resource attribution, and safe termination prompts.',
  },
  {
    id: 'network',
    label: 'Network',
    group: 'primary',
    icon: Network,
    phase: 'phase-2',
    description: 'Network interfaces, throughput monitoring, and local connectivity checks.',
  },
  {
    id: 'files',
    label: 'Files',
    group: 'primary',
    icon: FolderOpen,
    phase: 'phase-3',
    description: 'Authorised user-folder explorer, large-file review, and workspace shortcuts.',
  },
  {
    id: 'startup',
    label: 'Startup',
    group: 'primary',
    icon: Power,
    phase: 'phase-2',
    description: 'Windows sign-in entries, startup impact context, and enable/disable controls.',
  },
  {
    id: 'system',
    label: 'System',
    group: 'primary',
    icon: MonitorCog,
    phase: 'phase-2',
    description: 'Hardware specifications, BIOS/OS metadata, power plans, and diagnostics.',
  },
  {
    id: 'workspace',
    label: 'Workspace',
    group: 'personal',
    icon: NotebookPen,
    phase: 'phase-1',
    description: 'Local notes, tasks, due dates, and Overview widget preferences.',
  },
  {
    id: 'oracle-ai',
    label: 'ORACLE AI',
    group: 'personal',
    icon: MessageSquareText,
    phase: 'phase-1',
    description: 'Guarded assistant workspace, conversation history, and approved action registry.',
  },
  {
    id: 'settings',
    label: 'Settings',
    group: 'configuration',
    icon: Settings,
    phase: 'phase-1',
    description: 'Appearance, desktop behaviour, notifications, AI provider, privacy, and about.',
  },
];

export const NAV_GROUPS: Array<{ id: NavItemDefinition['group']; label: string }> = [
  { id: 'primary', label: 'Primary' },
  { id: 'personal', label: 'Personal' },
  { id: 'configuration', label: 'Configuration' },
];

export function getNavItem(id: NavRouteId): NavItemDefinition {
  return NAV_ITEMS.find((item) => item.id === id) ?? NAV_ITEMS[0];
}
