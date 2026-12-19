import { PlannedModuleView } from '../../components/widgets/PlannedModuleView';

export function ProcessesModule() {
  return (
    <PlannedModuleView
      title="Processes"
      phase="Phase 2"
      summary="Low-overhead inspection of active Windows processes with CPU and memory attribution, grouping, and safe shutdown prompts."
      capabilities={[
        'Configurable polling interval to remain responsive on older laptops.',
        'Group multi-process apps (browsers, IDEs) for clearer memory reading.',
        'Highlight sustained resource spikes against notification thresholds.',
        'Allow graceful termination requests with explicit confirmation.',
      ]}
      securityBoundary="Protected OS processes cannot be terminated from ORACLE, and the AI assistant can never end processes autonomously."
    />
  );
}
