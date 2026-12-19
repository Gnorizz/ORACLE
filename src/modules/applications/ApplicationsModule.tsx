import { PlannedModuleView } from '../../components/widgets/PlannedModuleView';

export function ApplicationsModule() {
  return (
    <PlannedModuleView
      title="Applications"
      phase="Phase 2"
      summary="Unified inventory of installed Windows desktop software with publisher metadata, launch frequency, and direct shortcuts to native uninstall controls."
      capabilities={[
        'Read installed software entries from Windows registry keys (read-only).',
        'Distinguish Win32 installers, portable tools, and Microsoft Store packages.',
        'Record ORACLE-initiated application launches in local activity history.',
        'Provide AI-assisted explanations of unfamiliar background utilities.',
      ]}
      securityBoundary="Read-only inventory enumeration runs in the Electron main process. Uninstallation always routes through official Windows system dialogs."
    />
  );
}
