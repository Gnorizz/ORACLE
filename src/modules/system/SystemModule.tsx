import { PlannedModuleView } from '../../components/widgets/PlannedModuleView';

export function SystemModule() {
  return (
    <PlannedModuleView
      title="System"
      phase="Phase 2"
      summary="Detailed hardware specifications, operating system build metadata, power profile awareness, and exportable diagnostic reports."
      capabilities={[
        'Display CPU topology, installed memory modules, motherboard, and BIOS version.',
        'Surface GPU adapter identity, driver version, and display configuration.',
        'Detect Windows 10/11 build, uptime, and battery/power state.',
        'Generate structured local diagnostic summaries for ORACLE AI explanations.',
      ]}
      securityBoundary="Hardware inspection uses read-only OS queries in the Electron main process without requiring administrator elevation."
    />
  );
}
