import type { ValidatedAIActionDescriptor } from '../../../src/types/oracle';

export const VALIDATED_AI_ACTIONS: ValidatedAIActionDescriptor[] = [
  {
    id: 'system.explain_snapshot',
    label: 'Explain System Snapshot',
    description: 'Reads the current OS summary and explains CPU and memory headroom without modifying files.',
    tier: 'read-only',
    phase: 'phase-1',
  },
  {
    id: 'app.open_view',
    label: 'Navigate ORACLE View',
    description: 'Directs the user interface to a specific ORACLE module such as Workspace or Settings.',
    tier: 'read-only',
    phase: 'phase-1',
  },
  {
    id: 'system.open_task_manager',
    label: 'Open Task Manager',
    description: 'Launches Windows Task Manager using the approved desktop quick action allowlist.',
    tier: 'approval-required',
    phase: 'phase-2',
  },
  {
    id: 'files.suggest_organisation',
    label: 'Organise Selected Folder',
    description: 'Proposes folder grouping rules inside user-approved directories before any move executes.',
    tier: 'approval-required',
    phase: 'phase-3',
  },
  {
    id: 'storage.remove_temp_items',
    label: 'Remove Temporary Files',
    description: 'Deletes explicitly reviewed temporary files after secondary confirmation.',
    tier: 'destructive',
    phase: 'phase-3',
  },
];
