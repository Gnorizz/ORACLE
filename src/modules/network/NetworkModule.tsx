import { PlannedModuleView } from '../../components/widgets/PlannedModuleView';

export function NetworkModule() {
  return (
    <PlannedModuleView
      title="Network"
      phase="Phase 2"
      summary="Clear overview of active adapters, throughput history, local IP assignments, and basic connectivity diagnostics."
      capabilities={[
        'Enumerate Ethernet, Wi-Fi, and virtual network interfaces.',
        'Plot real-time receive/send rates on the Overview performance chart.',
        'Run read-only DNS and gateway reachability checks on demand.',
        'Export diagnostic summaries for troubleshooting without leaving ORACLE.',
      ]}
      securityBoundary="Network diagnostics are read-only and strictly local. ORACLE does not capture packet payloads or alter firewall rules."
    />
  );
}
