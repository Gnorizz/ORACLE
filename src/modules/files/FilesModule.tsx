import { PlannedModuleView } from '../../components/widgets/PlannedModuleView';

export function FilesModule() {
  return (
    <PlannedModuleView
      title="Files"
      phase="Phase 3"
      summary="Bounded workspace file explorer focused on user-selected folders such as Downloads, Documents, and Desktop with AI organisation suggestions."
      capabilities={[
        'Browse only directories explicitly authorised by the user.',
        'Detect stale installers, duplicate names, and oversized archives.',
        'Preview proposed folder organisation rules before applying any move.',
        'Maintain undoable local logs for every approved file operation.',
      ]}
      securityBoundary="Strict path-containment checks in the main process prevent traversal outside authorised roots. Private files are never scanned without consent."
    />
  );
}
