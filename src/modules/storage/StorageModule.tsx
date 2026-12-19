import { PlannedModuleView } from '../../components/widgets/PlannedModuleView';

export function StorageModule() {
  return (
    <PlannedModuleView
      title="Storage"
      phase="Phase 2"
      summary="Volume-level capacity analysis, disk usage trends, and transparent recommendations for reviewing large folders and temporary files."
      capabilities={[
        'Inspect mounted local drives, free space, and filesystem types.',
        'Identify top storage consumers inside user-approved directories.',
        'Track capacity warnings against your configured threshold in Settings.',
        'Queue temporary file cleanup candidates for explicit manual review.',
      ]}
      securityBoundary="ORACLE never deletes files automatically. Any future cleanup operation requires an itemised preview and secondary user confirmation."
    />
  );
}
