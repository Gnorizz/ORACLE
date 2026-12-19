import { PlannedModuleView } from '../../components/widgets/PlannedModuleView';

export function StartupModule() {
  return (
    <PlannedModuleView
      title="Startup"
      phase="Phase 2"
      summary="Visibility into Windows login items, startup folders, and scheduled user tasks so you can keep boot times predictable."
      capabilities={[
        'List Run registry entries and user Startup folder shortcuts.',
        'Display publisher and executable path context for each item.',
        'Toggle approved user-level startup entries with change history.',
        'Coordinate cleanly with ORACLE’s own Start with Windows preference.',
      ]}
      securityBoundary="ORACLE modifies only user-approved startup entries and logs every change locally so decisions remain reversible."
    />
  );
}
