import crypto from 'node:crypto';
import type { OracleDatabaseHandle } from '../../../database/migrations';
import type {
  AIProviderId,
  NavRouteId,
  ProcessDiscoverySnapshot,
  SimulationAiExplanationResult,
  SimulationBaselineSnapshot,
  SimulationComparisonResult,
  SimulationConfidenceLevel,
  SimulationMetricDelta,
  SimulationModelOutputs,
  SimulationRiskFactor,
  SimulationScenarioInputs,
  SimulationScenarioRecord,
  StartupDiscoverySnapshot,
  StorageVolumesSnapshot,
  SystemHardwareProfile,
  SystemMetricSnapshot,
  SystemTelemetryState,
  TimeMachineQueryResult,
} from '../../../src/types/oracle';
import { redactSecrets } from '../../security/redact.js';
import type { OracleLogger } from '../../main/logger';
import type { AIProviderService } from './provider.js';

export const SIMULATION_MODEL_VERSION = '1.0';

export interface SimulationChamberServiceOptions {
  simulationStore: OracleDatabaseHandle['simulationChamber'];
  getHardwareProfile: () => Promise<SystemHardwareProfile>;
  getTelemetryState: () => SystemTelemetryState;
  getStartupSnapshot: (forceRefresh?: boolean) => Promise<StartupDiscoverySnapshot>;
  getProcessSnapshot: () => Promise<ProcessDiscoverySnapshot>;
  getStorageVolumes: () => Promise<StorageVolumesSnapshot>;
  getTimeMachine24h?: () => Promise<TimeMachineQueryResult>;
  getBlackBoxOverview?: () => { totalEvents: number; healthStatus: string } | null;
  aiProviderService?: Pick<AIProviderService, 'generateText'>;
  getAiConfig?: () => { provider: AIProviderId; localOnlyMode: boolean; hasStoredApiKey?: boolean };
  canReadDb?: () => boolean;
  canWriteDb?: () => boolean;
  logger?: OracleLogger;
  nowIso?: () => string;
}

const CRITICAL_SYSTEM_PROCESS_NAMES = new Set([
  'csrss.exe',
  'services.exe',
  'lsass.exe',
  'smss.exe',
  'wininit.exe',
  'winlogon.exe',
  'explorer.exe',
  'svchost.exe',
  'system',
  'registry',
]);

export class SimulationChamberService {
  private readonly simulationStore: OracleDatabaseHandle['simulationChamber'];
  private readonly getHardwareProfile: () => Promise<SystemHardwareProfile>;
  private readonly getTelemetryState: () => SystemTelemetryState;
  private readonly getStartupSnapshot: (forceRefresh?: boolean) => Promise<StartupDiscoverySnapshot>;
  private readonly getProcessSnapshot: () => Promise<ProcessDiscoverySnapshot>;
  private readonly getStorageVolumes: () => Promise<StorageVolumesSnapshot>;
  private readonly getTimeMachine24h?: () => Promise<TimeMachineQueryResult>;
  private readonly getBlackBoxOverview?: () => { totalEvents: number; healthStatus: string } | null;
  private readonly aiProviderService?: Pick<AIProviderService, 'generateText'>;
  private readonly getAiConfig?: () => {
    provider: AIProviderId;
    localOnlyMode: boolean;
    hasStoredApiKey?: boolean;
  };
  private readonly canReadDb: () => boolean;
  private readonly canWriteDb: () => boolean;
  private readonly logger?: OracleLogger;
  private readonly nowIso: () => string;

  constructor(options: SimulationChamberServiceOptions) {
    this.simulationStore = options.simulationStore;
    this.getHardwareProfile = options.getHardwareProfile;
    this.getTelemetryState = options.getTelemetryState;
    this.getStartupSnapshot = options.getStartupSnapshot;
    this.getProcessSnapshot = options.getProcessSnapshot;
    this.getStorageVolumes = options.getStorageVolumes;
    this.getTimeMachine24h = options.getTimeMachine24h;
    this.getBlackBoxOverview = options.getBlackBoxOverview;
    this.aiProviderService = options.aiProviderService;
    this.getAiConfig = options.getAiConfig;
    this.canReadDb = options.canReadDb ?? (() => true);
    this.canWriteDb = options.canWriteDb ?? (() => true);
    this.logger = options.logger;
    this.nowIso = options.nowIso ?? (() => new Date().toISOString());
  }

  async getBaseline(forceRefresh = false): Promise<SimulationBaselineSnapshot> {
    const timestamp = this.nowIso();

    const [hwResult, telemState, startupSnap, procSnap, storageSnap, tmResult] =
      await Promise.allSettled([
        this.getHardwareProfile(),
        Promise.resolve(this.getTelemetryState()),
        this.getStartupSnapshot(forceRefresh),
        this.getProcessSnapshot(),
        this.getStorageVolumes(),
        this.getTimeMachine24h ? this.getTimeMachine24h() : Promise.resolve(null),
      ]);

    const hw = hwResult.status === 'fulfilled' ? hwResult.value : null;
    const telem = telemState.status === 'fulfilled' ? telemState.value.latest : null;
    const startup = startupSnap.status === 'fulfilled' ? startupSnap.value : null;
    const proc = procSnap.status === 'fulfilled' ? procSnap.value : null;
    const storage = storageSnap.status === 'fulfilled' ? storageSnap.value : null;
    const tm = tmResult.status === 'fulfilled' ? tmResult.value : null;
    const bb = this.getBlackBoxOverview ? this.getBlackBoxOverview() : null;

    // Build process lookup by executable path and lowercase name for startup correlation
    const procMapByPath = new Map<string, { pid: number; workingSetBytes: number | null }>();
    const procMapByName = new Map<string, { pid: number; workingSetBytes: number | null }>();
    if (proc?.processes) {
      for (const p of proc.processes) {
        if (p.executablePath) {
          procMapByPath.set(p.executablePath.toLowerCase(), {
            pid: p.pid,
            workingSetBytes: p.workingSetBytes,
          });
        }
        procMapByName.set(p.name.toLowerCase(), {
          pid: p.pid,
          workingSetBytes: p.workingSetBytes,
        });
      }
    }

    const startupEntries = (startup?.entries ?? []).map((e) => {
      let matched = e.executablePath ? procMapByPath.get(e.executablePath.toLowerCase()) : null;
      if (!matched) {
        const candidateName = e.name.toLowerCase().endsWith('.exe')
          ? e.name.toLowerCase()
          : `${e.name.toLowerCase()}.exe`;
        matched = procMapByName.get(candidateName) ?? null;
      }
      return {
        id: e.id,
        name: e.name,
        publisher: e.publisher,
        impactNote: e.impactNote || 'Impact unmeasured',
        enabled: e.enabled,
        scope: e.scope,
        executablePath: e.executablePath,
        currentRunningPid: matched?.pid ?? null,
        currentMemoryBytes: matched?.workingSetBytes ?? null,
      };
    });

    const volumes: SimulationBaselineSnapshot['storage']['volumes'] = [];
    for (const v of storage?.volumes ?? []) {
      if (
        v.totalBytes === null ||
        v.usedBytes === null ||
        v.freeBytes === null ||
        v.usagePercent === null
      ) {
        continue;
      }
      volumes.push({
        mount: v.mount,
        label: v.label || v.mount,
        fileSystem: v.fileSystem,
        totalBytes: v.totalBytes,
        usedBytes: v.usedBytes,
        freeBytes: v.freeBytes,
        usagePercent: Math.round(v.usagePercent * 10) / 10,
        isSystem: v.isPrimary,
      });
    }

    const topProcesses = (proc?.processes ?? [])
      .slice(0, 100)
      .map((p) => ({
        pid: p.pid,
        name: p.name,
        cpuUsagePercent: p.cpuUsagePercent,
        workingSetBytes: p.workingSetBytes,
        isCritical:
          p.isProtected || CRITICAL_SYSTEM_PROCESS_NAMES.has(p.name.toLowerCase()),
      }));

    const totalMemory = telem?.memoryTotalBytes ?? hw?.memory.totalBytes ?? null;
    const usedMemory = telem?.memoryUsedBytes ?? null;
    const memUsagePercent =
      telem?.memoryUsagePercent ??
      (usedMemory !== null && totalMemory !== null && totalMemory > 0
        ? Math.round((usedMemory / totalMemory) * 1000) / 10
        : null);

    // Compute genuine storage trend note only when two snapshots carry storageUsagePercent
    let storageGrowthNote: string | null = null;
    if (tm && tm.snapshots.length >= 2) {
      const storageSnaps = tm.snapshots
        .filter((s) => typeof s.storageUsagePercent === 'number' && Number.isFinite(s.storageUsagePercent))
        .sort((a, b) => a.capturedAt.localeCompare(b.capturedAt));
      if (storageSnaps.length >= 2) {
        const firstPct = storageSnaps[0].storageUsagePercent as number;
        const lastPct = storageSnaps[storageSnaps.length - 1].storageUsagePercent as number;
        const deltaPct = Math.round((lastPct - firstPct) * 10) / 10;
        storageGrowthNote =
          Math.abs(deltaPct) < 0.2
            ? `Observed primary volume change across ${storageSnaps.length} snapshots: ${deltaPct >= 0 ? '+' : ''}${deltaPct.toFixed(1)}%.`
            : `Observed primary volume ${deltaPct > 0 ? 'growth' : 'reduction'} across ${storageSnaps.length} snapshots: ${deltaPct > 0 ? '+' : ''}${deltaPct.toFixed(1)}%.`;
      }
    }

    return {
      capturedAt: timestamp,
      isStale: false,
      system: {
        cpuModel: hw?.cpu.model ?? null,
        physicalCores: hw?.cpu.physicalCores ?? null,
        logicalCores: hw?.cpu.logicalCores ?? null,
        currentCpuPercent: telem?.cpuUsagePercent ?? null,
        totalMemoryBytes: totalMemory,
        usedMemoryBytes: usedMemory,
        memoryUsagePercent: memUsagePercent,
        uptimeSeconds: telem?.uptimeSeconds ?? hw?.os.uptimeSeconds ?? null,
      },
      storage: {
        volumes,
      },
      startup: {
        totalCount: startup?.totalCount ?? startupEntries.length,
        enabledCount: startup?.enabledCount ?? startupEntries.filter((e) => e.enabled).length,
        disabledCount: startup?.disabledCount ?? startupEntries.filter((e) => !e.enabled).length,
        entries: startupEntries,
      },
      processes: {
        totalProcesses: proc?.processCount ?? topProcesses.length,
        topProcesses,
      },
      historicalContext: {
        hasTimeMachineData: Boolean(tm && tm.snapshots.length > 0),
        hasBlackBoxData: Boolean(bb && bb.totalEvents > 0),
        avgCpu24h: tm?.summary.avgCpuPercent ?? null,
        peakCpu24h: tm?.summary.maxCpuPercent ?? null,
        avgMemory24h: tm?.summary.avgMemoryPercent ?? null,
        peakMemory24h: tm?.summary.maxMemoryPercent ?? null,
        recentAlertCount24h: tm?.snapshots.reduce((acc, s) => acc + s.alertCount, 0) ?? 0,
        storageGrowthNote,
        blackBoxEventCount: bb?.totalEvents ?? null,
        blackBoxHealthStatus: bb?.healthStatus ?? null,
      },
    };
  }

  async runSimulation(
    inputs: SimulationScenarioInputs,
    providedBaseline?: SimulationBaselineSnapshot
  ): Promise<SimulationModelOutputs> {
    const baseline = providedBaseline ?? (await this.getBaseline(false));

    const risks: SimulationRiskFactor[] = [];
    const assumptions: string[] = [];
    const limitations: string[] = [];
    const deltas: SimulationMetricDelta[] = [];
    const missingEvidence: string[] = [];

    // Document core baseline assumptions
    assumptions.push('Simulation is strictly non-executing and models hypothetical what-if state.');
    assumptions.push(`Calculations use baseline snapshot captured at ${baseline.capturedAt}.`);

    // =========================================================================
    // 1. MEMORY & PROCESS REDUCTION MODEL
    // =========================================================================
    const currentTotalMem = baseline.system.totalMemoryBytes;
    const currentUsedMem = baseline.system.usedMemoryBytes;
    const currentMemPct =
      baseline.system.memoryUsagePercent ??
      (currentUsedMem !== null && currentTotalMem !== null && currentTotalMem > 0
        ? Math.round((currentUsedMem / currentTotalMem) * 1000) / 10
        : null);

    if (currentTotalMem === null) {
      missingEvidence.push('Total physical memory capacity is unavailable in baseline snapshot.');
    }
    if (currentUsedMem === null) {
      missingEvidence.push('Current memory usage bytes are unavailable in baseline snapshot.');
    }
    if (baseline.system.currentCpuPercent === null) {
      missingEvidence.push('Current CPU utilisation is unavailable in baseline snapshot.');
    }

    let targetPids: number[] = [];
    if (inputs.process?.targetPids && Array.isArray(inputs.process.targetPids)) {
      targetPids = Array.from(new Set(inputs.process.targetPids)); // deduplicate PIDs
    }

    let measuredWorkingSetBytes = 0;
    let selectedCriticalCount = 0;
    const selectedProcessNames: string[] = [];

    for (const pid of targetPids) {
      const proc = baseline.processes.topProcesses.find((p) => p.pid === pid);
      if (proc) {
        selectedProcessNames.push(proc.name);
        if (proc.workingSetBytes && proc.workingSetBytes > 0) {
          measuredWorkingSetBytes += proc.workingSetBytes;
        } else {
          missingEvidence.push(`Process "${proc.name}" (PID ${pid}) had no measured working set byte count.`);
        }
        if (proc.isCritical || CRITICAL_SYSTEM_PROCESS_NAMES.has(proc.name.toLowerCase())) {
          selectedCriticalCount++;
          risks.push({
            id: `risk-critical-${pid}`,
            severity: 'critical',
            title: `Critical System Process Included: ${proc.name} (PID ${pid})`,
            detail: `Terminating core Windows system components like ${proc.name} causes operating system failure, blue screen crash (BSOD), or session termination.`,
            mitigation: 'Remove core Windows system services and processes from hypothetical termination scenarios.',
          });
        }
      } else {
        missingEvidence.push(`Process PID ${pid} was not present in the captured baseline process snapshot.`);
      }
    }

    // Double-counting protection & reclaimable bounding (65% conservative min, 90% upper bound)
    const estimatedReclaimableBytesMin = Math.round(measuredWorkingSetBytes * 0.65);
    const estimatedReclaimableBytesMax = Math.round(measuredWorkingSetBytes * 0.9);
    const estimatedReclaimableAvg = Math.round(measuredWorkingSetBytes * 0.775);

    // Apply hardware RAM upgrade assumption if present
    let proposedTotalMem: number | null = currentTotalMem;
    if (inputs.hardware?.targetMemoryBytes !== undefined) {
      if (currentTotalMem === null || inputs.hardware.targetMemoryBytes >= currentTotalMem) {
        proposedTotalMem = inputs.hardware.targetMemoryBytes;
        assumptions.push(
          `Hardware capacity models hypothetical RAM capacity of ${(proposedTotalMem / (1024 ** 3)).toFixed(0)} GB.`
        );
      } else {
        proposedTotalMem = currentTotalMem;
        risks.push({
          id: 'risk-hw-ram-reduction',
          severity: 'high',
          title: 'Hypothetical RAM Downgrade Modeled',
          detail: 'Simulated total memory is smaller than current physical RAM installed.',
          mitigation: 'Specify an expanded target RAM capacity (e.g., 32 GB or 64 GB).',
        });
      }
    }

    const proposedUsedMem =
      currentUsedMem !== null ? Math.max(0, currentUsedMem - estimatedReclaimableAvg) : null;
    const proposedMemPct =
      proposedUsedMem !== null && proposedTotalMem !== null && proposedTotalMem > 0
        ? Math.round((proposedUsedMem / proposedTotalMem) * 1000) / 10
        : null;

    const memPctDelta =
      proposedMemPct !== null && currentMemPct !== null
        ? Math.round((proposedMemPct - currentMemPct) * 10) / 10
        : null;

    deltas.push({
      metric: 'Memory (RAM) Utilisation',
      unit: '%',
      currentValue: currentMemPct,
      proposedValue: proposedMemPct,
      deltaValue: memPctDelta,
      percentChange: memPctDelta,
      rangeMin:
        currentUsedMem !== null && proposedTotalMem !== null && proposedTotalMem > 0
          ? Math.round((Math.max(0, currentUsedMem - estimatedReclaimableBytesMax) / proposedTotalMem) * 1000) / 10
          : null,
      rangeMax:
        currentUsedMem !== null && proposedTotalMem !== null && proposedTotalMem > 0
          ? Math.round((Math.max(0, currentUsedMem - estimatedReclaimableBytesMin) / proposedTotalMem) * 1000) / 10
          : null,
      confidence:
        currentUsedMem === null || currentTotalMem === null
          ? 'cautious'
          : measuredWorkingSetBytes > 0
            ? 'moderate'
            : targetPids.length > 0
              ? 'cautious'
              : 'high',
      uncertaintyReason:
        currentUsedMem === null || currentTotalMem === null
          ? 'Live memory usage telemetry was unavailable when this simulation ran.'
          : targetPids.length > 0
            ? 'Operating systems maintain shared DLLs and standby caches; reclaimed memory falls within 65%–90% band.'
            : undefined,
    });

    // =========================================================================
    // 2. CPU UTILISATION MODEL
    // =========================================================================
    let selectedCpuSum = 0;
    for (const pid of targetPids) {
      const proc = baseline.processes.topProcesses.find((p) => p.pid === pid);
      if (proc && proc.cpuUsagePercent && proc.cpuUsagePercent > 0) {
        selectedCpuSum += proc.cpuUsagePercent;
      }
    }
    const currentCpu = baseline.system.currentCpuPercent;
    const theoreticalCpuReduction = Math.round(selectedCpuSum * 10) / 10;

    deltas.push({
      metric: 'Instantaneous CPU Load',
      unit: '%',
      currentValue: currentCpu,
      proposedValue:
        currentCpu !== null ? Math.max(0, Math.round((currentCpu - theoreticalCpuReduction) * 10) / 10) : null,
      deltaValue: currentCpu !== null ? -theoreticalCpuReduction : null,
      percentChange: theoreticalCpuReduction > 0 ? -theoreticalCpuReduction : 0,
      confidence: 'cautious',
      uncertaintyReason:
        'CPU consumption is dynamic and intermittent. Instantaneous process CPU does not equate to constant baseline reduction.',
    });

    assumptions.push(
      'Process CPU load represents instantaneous snapshot activity and cannot be assumed to yield static constant savings.'
    );

    // =========================================================================
    // 3. STORAGE MODEL
    // =========================================================================
    const affectedVolumes: SimulationModelOutputs['metrics']['storage']['affectedVolumes'] = [];
    const storageAssumption = inputs.storage;

    if (storageAssumption) {
      const targetMount = storageAssumption.targetVolume.toUpperCase();
      const targetVol = baseline.storage.volumes.find((v) => v.mount.toUpperCase() === targetMount);

      if (!targetVol) {
        risks.push({
          id: 'risk-storage-missing-vol',
          severity: 'high',
          title: `Specified Volume Not Found: ${storageAssumption.targetVolume}`,
          detail: 'The target volume specified in the scenario does not exist in discovered system storage volumes.',
          mitigation: 'Select a valid discovered volume mount (e.g. C:).',
        });
      } else if (storageAssumption.operation === 'free-space') {
        const freeAmount = Math.max(0, storageAssumption.freeBytes ?? 0);
        if (freeAmount > targetVol.usedBytes) {
          risks.push({
            id: 'risk-storage-excessive-free',
            severity: 'moderate',
            title: 'Hypothetical Cleanup Exceeds Volume Content',
            detail: `Simulated cleanup size (${(freeAmount / 1024 ** 3).toFixed(1)} GB) exceeds total currently used bytes on ${targetVol.mount}.`,
            mitigation: 'Cap simulated cleanup to realistic candidate sizes.',
          });
        }
        const effectiveFree = Math.min(freeAmount, targetVol.usedBytes);
        const proposedUsed = targetVol.usedBytes - effectiveFree;
        const proposedUsagePercent =
          targetVol.totalBytes > 0
            ? Math.round((proposedUsed / targetVol.totalBytes) * 1000) / 10
            : 0;

        affectedVolumes.push({
          mount: targetVol.mount,
          currentUsedBytes: targetVol.usedBytes,
          currentTotalBytes: targetVol.totalBytes,
          currentUsagePercent: targetVol.usagePercent,
          proposedUsedBytes: proposedUsed,
          proposedTotalBytes: targetVol.totalBytes,
          proposedUsagePercent,
          netChangeBytes: -effectiveFree,
          warningThresholdBreached: proposedUsagePercent >= 85,
        });

        deltas.push({
          metric: `Storage Utilisation (${targetVol.mount})`,
          unit: '%',
          currentValue: targetVol.usagePercent,
          proposedValue: proposedUsagePercent,
          deltaValue: Math.round((proposedUsagePercent - targetVol.usagePercent) * 10) / 10,
          percentChange: Math.round((proposedUsagePercent - targetVol.usagePercent) * 10) / 10,
          confidence: 'high',
          qualitativeAssessment:
            proposedUsagePercent < 85 && targetVol.usagePercent >= 85
              ? 'Drops volume below high-capacity warning threshold'
              : undefined,
        });
      } else if (storageAssumption.operation === 'move-files') {
        const destMount = (storageAssumption.destinationVolume ?? '').toUpperCase();
        const destVol = baseline.storage.volumes.find((v) => v.mount.toUpperCase() === destMount);
        const moveAmount = Math.max(0, storageAssumption.moveBytes ?? 0);

        if (!destVol) {
          risks.push({
            id: 'risk-storage-missing-dest',
            severity: 'high',
            title: `Destination Volume Not Found: ${storageAssumption.destinationVolume}`,
            detail: 'Target destination volume for simulated file movement was not found.',
            mitigation: 'Select an active discovered destination volume.',
          });
        } else if (destMount === targetMount) {
          risks.push({
            id: 'risk-storage-same-volume',
            severity: 'moderate',
            title: 'Source and Destination Volumes Are Identical',
            detail: 'Moving files within the same volume does not alter available capacity.',
            mitigation: 'Select distinct source and destination volumes.',
          });
        } else {
          if (moveAmount > targetVol.usedBytes) {
            risks.push({
              id: 'risk-storage-move-exceeds-src',
              severity: 'moderate',
              title: 'Move Size Exceeds Source Volume Content',
              detail: `Specified move size (${(moveAmount / 1024 ** 3).toFixed(1)} GB) exceeds used data on ${targetVol.mount}.`,
              mitigation: 'Verify move payload size.',
            });
          }
          if (moveAmount > destVol.freeBytes) {
            risks.push({
              id: 'risk-storage-dest-insufficient-space',
              severity: 'high',
              title: 'Destination Volume Has Insufficient Free Space',
              detail: `Destination volume ${destVol.mount} has ${(destVol.freeBytes / 1024 ** 3).toFixed(1)} GB free, which is less than the ${(moveAmount / 1024 ** 3).toFixed(1)} GB move payload.`,
              mitigation: 'Reduce move payload or free space on destination volume first.',
            });
          }

          const effectiveMove = Math.min(moveAmount, targetVol.usedBytes);
          const srcProposedUsed = targetVol.usedBytes - effectiveMove;
          const srcProposedPct =
            targetVol.totalBytes > 0
              ? Math.round((srcProposedUsed / targetVol.totalBytes) * 1000) / 10
              : 0;

          const destProposedUsed = destVol.usedBytes + effectiveMove;
          const destProposedPct =
            destVol.totalBytes > 0
              ? Math.round((destProposedUsed / destVol.totalBytes) * 1000) / 10
              : 0;

          affectedVolumes.push({
            mount: targetVol.mount,
            currentUsedBytes: targetVol.usedBytes,
            currentTotalBytes: targetVol.totalBytes,
            currentUsagePercent: targetVol.usagePercent,
            proposedUsedBytes: srcProposedUsed,
            proposedTotalBytes: targetVol.totalBytes,
            proposedUsagePercent: srcProposedPct,
            netChangeBytes: -effectiveMove,
            warningThresholdBreached: srcProposedPct >= 85,
          });

          affectedVolumes.push({
            mount: destVol.mount,
            currentUsedBytes: destVol.usedBytes,
            currentTotalBytes: destVol.totalBytes,
            currentUsagePercent: destVol.usagePercent,
            proposedUsedBytes: destProposedUsed,
            proposedTotalBytes: destVol.totalBytes,
            proposedUsagePercent: destProposedPct,
            netChangeBytes: effectiveMove,
            warningThresholdBreached: destProposedPct >= 85,
          });

          if (destProposedPct >= 85 && destVol.usagePercent < 85) {
            risks.push({
              id: 'risk-storage-dest-pressure',
              severity: 'moderate',
              title: `Destination Volume ${destVol.mount} Would Cross 85% Warning Limit`,
              detail: `Projected transfer increases destination utilisation to ${destProposedPct}%.`,
              mitigation: 'Ensure destination drive has adequate long-term headroom.',
            });
          }
        }
      }
    }

    // Apply hypothetical Primary Storage upgrade if present
    if (
      inputs.hardware?.targetPrimaryStorageBytes &&
      baseline.storage.volumes.length > 0
    ) {
      const primaryVol = baseline.storage.volumes.find((v) => v.isSystem) ?? baseline.storage.volumes[0];
      if (primaryVol && inputs.hardware.targetPrimaryStorageBytes >= primaryVol.totalBytes) {
        const hypTotal = inputs.hardware.targetPrimaryStorageBytes;
        const hypPct = Math.round((primaryVol.usedBytes / hypTotal) * 1000) / 10;
        assumptions.push(
          `Hardware capacity models primary volume expansion from ${(primaryVol.totalBytes / 1024 ** 3).toFixed(0)} GB to ${(hypTotal / 1024 ** 3).toFixed(0)} GB.`
        );
        const diskDelta = Math.round((hypPct - primaryVol.usagePercent) * 10) / 10;
        deltas.push({
          metric: `Expanded Primary Disk Capacity (${primaryVol.mount})`,
          unit: '%',
          currentValue: primaryVol.usagePercent,
          proposedValue: hypPct,
          deltaValue: diskDelta,
          percentChange: diskDelta,
          confidence: 'theoretical',
        });
      }
    }

    // =========================================================================
    // 4. STARTUP OPTIMIZATION MODEL
    // =========================================================================
    const disabledStartupIds = new Set(inputs.startup?.disableEntryIds ?? []);
    let highImpactDisabledCount = 0;
    let coldBootMemorySum = 0;

    for (const id of disabledStartupIds) {
      const entry = baseline.startup.entries.find((e) => e.id === id);
      if (entry) {
        if (/high/i.test(entry.impactNote)) {
          highImpactDisabledCount++;
        }
        if (entry.currentMemoryBytes) {
          coldBootMemorySum += entry.currentMemoryBytes;
        }
        if (entry.scope === 'system') {
          risks.push({
            id: `risk-startup-system-${id}`,
            severity: 'moderate',
            title: `System-Scope Startup Entry Selected: ${entry.name}`,
            detail: 'Disabling system-wide startup applications affects all Windows user profiles and may require administrative authorization.',
            mitigation: 'Verify user dependencies before disabling machine-wide services.',
          });
        }
      }
    }

    const proposedStartupEnabledCount = Math.max(
      0,
      baseline.startup.enabledCount - disabledStartupIds.size
    );

    let coldBootImpact: SimulationModelOutputs['metrics']['startup']['estimatedColdBootImpact'] =
      'negligible';
    if (disabledStartupIds.size === 0) {
      coldBootImpact = 'negligible';
    } else if (highImpactDisabledCount >= 3 || disabledStartupIds.size >= 6) {
      coldBootImpact = 'significant';
    } else if (highImpactDisabledCount >= 1 || disabledStartupIds.size >= 3) {
      coldBootImpact = 'moderate';
    } else {
      coldBootImpact = 'low';
    }

    deltas.push({
      metric: 'Enabled Startup Applications',
      unit: 'apps',
      currentValue: baseline.startup.enabledCount,
      proposedValue: proposedStartupEnabledCount,
      deltaValue: -disabledStartupIds.size,
      percentChange:
        baseline.startup.enabledCount > 0
          ? Math.round((-disabledStartupIds.size / baseline.startup.enabledCount) * 1000) / 10
          : 0,
      confidence: 'high',
      qualitativeAssessment: `Reduces initial sign-in footprint (${coldBootImpact} impact tier)`,
    });

    // =========================================================================
    // 5. COMMAND ARCHITECT HANDOFF ANALYSIS
    // =========================================================================
    const handoffIntentions: string[] = [];
    const handoffActionIds: string[] = [];

    if (disabledStartupIds.size > 0) {
      handoffActionIds.push('startup.toggle');
      handoffIntentions.push(
        `Disable ${disabledStartupIds.size} startup application(s) modeled in simulation.`
      );
    }
    if (storageAssumption?.operation === 'free-space') {
      handoffActionIds.push('maintenance.cleanup');
      handoffIntentions.push(
        `Inspect and clean temporary and cache files on ${storageAssumption.targetVolume}.`
      );
    }

    let unsupportedSimulationsNote: string | undefined;
    if (inputs.hardware?.targetMemoryBytes || inputs.hardware?.targetPrimaryStorageBytes) {
      unsupportedSimulationsNote =
        'Hardware capacity expansions (physical RAM modules, NVMe/SSD upgrades) require physical installation and cannot be executed via software commands.';
    }

    // =========================================================================
    // 6. CONFIDENCE & LIMITATIONS ASSESSMENT
    // =========================================================================
    let score = 90;
    if (baseline.storage.volumes.length === 0) missingEvidence.push('No storage volume metrics discovered.');
    if (baseline.startup.entries.length === 0 && baseline.startup.totalCount === 0) {
      score -= 10;
    }
    if (baseline.processes.topProcesses.length === 0) {
      score -= 15;
    }
    if (missingEvidence.length > 0) score -= missingEvidence.length * 10;
    if (selectedCriticalCount > 0) score -= 15;
    if (!baseline.historicalContext.hasTimeMachineData) score -= 10;
    score = Math.max(15, Math.min(95, score));

    let overallConfidence: SimulationConfidenceLevel = 'high';
    if (inputs.scenarioType === 'hardware' || inputs.hardware?.targetMemoryBytes) {
      overallConfidence = 'theoretical';
    } else if (score < 55) {
      overallConfidence = 'cautious';
    } else if (score < 80) {
      overallConfidence = 'moderate';
    }

    limitations.push('Boot-time elapsed seconds are not synthesized without ETW boot trace instrumentation.');
    limitations.push('Dynamic multi-threaded CPU schedules cannot be modeled as a flat linear deduction.');
    if (affectedVolumes.length === 0 && storageAssumption) {
      limitations.push('Storage predictions require verified discovered volume telemetry.');
    }

    return {
      metrics: {
        memory: {
          currentUsedBytes: currentUsedMem,
          currentTotalBytes: currentTotalMem,
          currentUsagePercent: currentMemPct,
          proposedUsedBytes: proposedUsedMem,
          proposedTotalBytes: proposedTotalMem,
          proposedUsagePercent: proposedMemPct,
          estimatedReclaimableBytesMin,
          estimatedReclaimableBytesMax,
          reclaimableUncertaintyNote:
            targetPids.length > 0
              ? `Estimated potential reclaim between ${(estimatedReclaimableBytesMin / 1024 ** 2).toFixed(0)} MB and ${(estimatedReclaimableBytesMax / 1024 ** 2).toFixed(0)} MB.`
              : 'No processes selected for hypothetical termination.',
        },
        cpu: {
          currentUsagePercent: currentCpu,
          theoreticalReductionPercent: theoreticalCpuReduction,
          note:
            theoreticalCpuReduction > 0
              ? `Removes ~${theoreticalCpuReduction}% measured instantaneous process load.`
              : 'No active CPU-consuming processes selected.',
        },
        storage: {
          affectedVolumes,
        },
        startup: {
          currentEnabledCount: baseline.startup.enabledCount,
          proposedEnabledCount: proposedStartupEnabledCount,
          disabledCount: disabledStartupIds.size,
          highImpactItemsRemoved: highImpactDisabledCount,
          estimatedColdBootImpact: coldBootImpact,
          bootTimeNotice:
            'Boot-time duration depends on BIOS POST, driver loading, and disk I/O; measured process footprints provide observable footprint reduction estimates rather than synthetic second-by-second boot times.',
        },
      },
      deltas,
      risks,
      assumptions,
      limitations,
      confidence: {
        overall: overallConfidence,
        scorePercent: score,
        summary: `Simulation model confidence evaluated at ${score}% based on measured baseline telemetry availability.`,
        missingEvidence,
      },
      commandArchitectHandoff: {
        available: handoffActionIds.length > 0,
        suggestedIntentions: handoffIntentions,
        actionIds: handoffActionIds,
        unsupportedSimulationsNote,
      },
    };
  }

  async saveScenario(input: {
    title: string;
    description?: string;
    inputs: SimulationScenarioInputs;
    baseline?: SimulationBaselineSnapshot;
  }): Promise<SimulationScenarioRecord> {
    if (!this.canWriteDb()) {
      throw new Error('Cannot save simulation scenario: database write is unavailable.');
    }

    const baseline = input.baseline ?? (await this.getBaseline(false));
    const results = await this.runSimulation(input.inputs, baseline);
    const ts = this.nowIso();
    const id = `sim-${crypto.randomUUID()}`;

    const scenario: SimulationScenarioRecord = {
      id,
      title: input.title.trim().slice(0, 120),
      description: (input.description ?? '').trim().slice(0, 400),
      scenarioType: input.inputs.scenarioType,
      modelVersion: SIMULATION_MODEL_VERSION,
      inputs: input.inputs,
      baseline,
      results,
      isSaved: true,
      createdAt: ts,
      updatedAt: ts,
    };

    return this.simulationStore.saveScenario(scenario);
  }

  listScenarios(limit = 60): SimulationScenarioRecord[] {
    if (!this.canReadDb()) return [];
    return this.simulationStore.listScenarios(limit);
  }

  getScenario(scenarioId: string): SimulationScenarioRecord | null {
    if (!this.canReadDb()) return null;
    return this.simulationStore.getScenario(scenarioId);
  }

  updateScenario(input: {
    id: string;
    title?: string;
    description?: string;
  }): SimulationScenarioRecord {
    if (!this.canWriteDb()) {
      throw new Error('Cannot update simulation scenario: database write is unavailable.');
    }
    return this.simulationStore.updateScenario(input);
  }

  deleteScenario(scenarioId: string): void {
    if (!this.canWriteDb()) {
      throw new Error('Cannot delete simulation scenario: database write is unavailable.');
    }
    this.simulationStore.deleteScenario(scenarioId);
  }

  async compareScenarios(scenarioIds: string[]): Promise<SimulationComparisonResult> {
    const timestamp = this.nowIso();
    const uniqueIds = Array.from(new Set(scenarioIds));
    const scenarios: SimulationScenarioRecord[] = [];

    for (const id of uniqueIds) {
      const s = this.getScenario(id);
      if (s) scenarios.push(s);
    }

    if (scenarios.length === 0) {
      throw new Error('No valid scenarios found to compare.');
    }

    const baseline = scenarios[0].baseline;
    const metricComparisons: SimulationComparisonResult['metricComparisons'] = [];

    // Compare RAM %
    const ramValues: Record<string, string> = {};
    const ramConfidence: Record<string, SimulationConfidenceLevel> = {};
    for (const s of scenarios) {
      const pct = s.results.metrics.memory.proposedUsagePercent;
      ramValues[s.id] = pct !== null ? `${pct.toFixed(1)}%` : 'Unavailable';
      ramConfidence[s.id] = s.results.confidence.overall;
    }
    metricComparisons.push({
      metricName: 'Projected RAM Utilisation',
      unit: '%',
      baselineValue:
        baseline.system.memoryUsagePercent !== null
          ? `${baseline.system.memoryUsagePercent.toFixed(1)}%`
          : 'Unavailable',
      valuesByScenarioId: ramValues,
      confidenceByScenarioId: ramConfidence,
    });

    // Compare Startup Enabled Count
    const startupValues: Record<string, string> = {};
    const startupConfidence: Record<string, SimulationConfidenceLevel> = {};
    for (const s of scenarios) {
      startupValues[s.id] = `${s.results.metrics.startup.proposedEnabledCount} apps`;
      startupConfidence[s.id] = s.results.confidence.overall;
    }
    metricComparisons.push({
      metricName: 'Enabled Startup Apps',
      unit: 'count',
      baselineValue: `${baseline.startup.enabledCount} apps`,
      valuesByScenarioId: startupValues,
      confidenceByScenarioId: startupConfidence,
    });

    // Trade-off matrix
    const tradeOffMatrix = scenarios.map((s) => {
      let primaryBenefit = 'Evaluates modeled configuration changes';
      const propPct = s.results.metrics.memory.proposedUsagePercent;
      const basePct = baseline.system.memoryUsagePercent;
      if (propPct !== null && basePct !== null && propPct < basePct) {
        primaryBenefit = `Frees estimated ${(s.results.metrics.memory.estimatedReclaimableBytesMin / 1024 ** 2).toFixed(0)}–${(s.results.metrics.memory.estimatedReclaimableBytesMax / 1024 ** 2).toFixed(0)} MB RAM`;
      } else if (s.results.metrics.startup.disabledCount > 0) {
        primaryBenefit = `Disables ${s.results.metrics.startup.disabledCount} startup entry(s)`;
      } else if (s.results.metrics.storage.affectedVolumes.length > 0) {
        primaryBenefit = `Adjusts volume utilisation by ${s.results.metrics.storage.affectedVolumes[0].netChangeBytes < 0 ? '-' : '+'}${(Math.abs(s.results.metrics.storage.affectedVolumes[0].netChangeBytes) / 1024 ** 3).toFixed(1)} GB`;
      }

      const primaryRisk =
        s.results.risks.length > 0 ? s.results.risks[0].title : 'No severe risks identified';

      return {
        scenarioId: s.id,
        title: s.title,
        primaryBenefit,
        primaryRisk,
        confidence: s.results.confidence.overall,
        architectHandoffReady: s.results.commandArchitectHandoff.available,
      };
    });

    return {
      comparedAt: timestamp,
      scenarios,
      baseline,
      comparisonSummary: `Compared ${scenarios.length} simulation scenario(s) against baseline captured at ${baseline.capturedAt}.`,
      metricComparisons,
      tradeOffMatrix,
    };
  }

  async explainWithAi(input: {
    scenarioId: string;
    userQuestion?: string;
  }): Promise<SimulationAiExplanationResult> {
    const timestamp = this.nowIso();
    const scenario = this.getScenario(input.scenarioId);
    if (!scenario) {
      throw new Error(`Simulation scenario not found: ${input.scenarioId}`);
    }

    const { results, baseline, inputs } = scenario;

    // Deterministic analytical foundations (authoritative over AI)
    const keyDrivers: string[] = [];
    const sensitivityAnalysis: string[] = [];
    const tradeOffAnalysis: string[] = [];
    const supportingEvidence: string[] = [];
    const recommendations: string[] = [];

    if (results.metrics.memory.estimatedReclaimableBytesMax > 0) {
      keyDrivers.push(
        `Process memory termination is the dominant factor, contributing ${(results.metrics.memory.estimatedReclaimableBytesMax / 1024 ** 2).toFixed(0)} MB theoretical reduction.`
      );
      sensitivityAnalysis.push(
        'Sensitivity: Operating system page caching causes an estimated 25% uncertainty spread between private working set reclamation (65%) and total footprint (90%).'
      );
    }
    if (results.metrics.startup.disabledCount > 0) {
      keyDrivers.push(
        `Startup modification changes ${results.metrics.startup.disabledCount} entry(s) (${results.metrics.startup.highImpactItemsRemoved} high impact).`
      );
      tradeOffAnalysis.push(
        'Trade-off: Disabling startup items reduces background memory pressure upon sign-in, but requires manual launch when needed.'
      );
    }
    if (results.metrics.storage.affectedVolumes.length > 0) {
      const vol = results.metrics.storage.affectedVolumes[0];
      keyDrivers.push(
        `Storage operation models ${(Math.abs(vol.netChangeBytes) / 1024 ** 3).toFixed(1)} GB adjustment on ${vol.mount}.`
      );
    }

    if (baseline.historicalContext.hasTimeMachineData) {
      supportingEvidence.push(
        `Time Machine records indicate 24h average CPU was ${baseline.historicalContext.avgCpu24h ?? 'n/a'}% and memory peak was ${baseline.historicalContext.peakMemory24h ?? 'n/a'}%.`
      );
    } else {
      supportingEvidence.push('Baseline relies on instantaneous telemetry; no 24h historical Time Machine telemetry was recorded.');
    }

    if (results.risks.length > 0) {
      for (const r of results.risks) {
        recommendations.push(`${r.title}: ${r.mitigation}`);
      }
    } else {
      recommendations.push('Proposed scenario introduces no severe system integrity or stability conflicts.');
    }

    const fmtGb = (bytes: number | null) =>
      bytes !== null ? `${(bytes / 1024 ** 3).toFixed(1)} GB` : 'Unavailable';
    const fmtPct = (pct: number | null) => (pct !== null ? `${pct.toFixed(1)}%` : 'Unavailable');

    const deterministicSummary = [
      `Simulation Analysis for "${scenario.title}" (Model v${scenario.modelVersion}):`,
      `• Primary Outcome: Proposed RAM utilisation changes from ${fmtPct(results.metrics.memory.currentUsagePercent)} to ${fmtPct(results.metrics.memory.proposedUsagePercent)}.`,
      `• Confidence: ${results.confidence.overall.toUpperCase()} (${results.confidence.scorePercent}% input completeness).`,
      `• Caveat: ${results.limitations.join(' ')}`,
    ].join('\n');

    let aiUsed = false;
    let provider: AIProviderId = 'none';
    let explanationText = deterministicSummary;
    let note = 'Deterministic rule-based simulation explanation generated from verified inputs.';

    const aiCfg = this.getAiConfig ? this.getAiConfig() : null;
    const canUseAi =
      aiCfg &&
      aiCfg.provider !== 'none' &&
      !aiCfg.localOnlyMode &&
      (aiCfg.provider !== 'gemini' || aiCfg.hasStoredApiKey) &&
      this.aiProviderService;

    if (canUseAi && this.aiProviderService) {
      try {
        provider = aiCfg.provider;
        const prompt = [
          `You are ORACLE Intelligence explaining a non-executing PC Simulation Chamber what-if scenario.`,
          `Scenario Title: ${sanitizeSimulationText(scenario.title)}`,
          `Scenario Type: ${scenario.scenarioType}`,
          `User Question: ${sanitizeSimulationText(input.userQuestion ?? 'Explain the estimated consequences and key trade-offs of this simulation.')}`,
          `Current RAM: ${fmtPct(results.metrics.memory.currentUsagePercent)} (${fmtGb(results.metrics.memory.currentUsedBytes)} of ${fmtGb(results.metrics.memory.currentTotalBytes)})`,
          `Proposed RAM: ${fmtPct(results.metrics.memory.proposedUsagePercent)} (${fmtGb(results.metrics.memory.proposedUsedBytes)})`,
          `Reclaimable Range: ${(results.metrics.memory.estimatedReclaimableBytesMin / 1024 ** 2).toFixed(0)} MB to ${(results.metrics.memory.estimatedReclaimableBytesMax / 1024 ** 2).toFixed(0)} MB`,
          `Startup Enabled: ${results.metrics.startup.currentEnabledCount} -> ${results.metrics.startup.proposedEnabledCount}`,
          `Identified Risks: ${results.risks.map((r) => `${r.title} (${r.detail})`).join('; ') || 'None'}`,
          `Model Limitations: ${results.limitations.join('; ')}`,
          `Rules:`,
          `- Be technical, concise, and honest.`,
          `- Never invent numerical values not in the data above.`,
          `- Explain the difference between measured facts and user assumptions.`,
          `- Remind the user that this simulation is strictly non-executing.`,
        ].join('\n');

        const aiResponse = await this.aiProviderService.generateText({
          prompt,
          maxOutputTokens: 900,
          temperature: 0.2,
          stream: false,
        });
        if (aiResponse.ok && aiResponse.text && aiResponse.text.trim().length > 0) {
          explanationText = redactSecrets(aiResponse.text.trim(), 4000);
          aiUsed = true;
          note = `AI synthesis provided by ${provider} adhering to deterministic simulation calculations.`;
        }
      } catch (err) {
        this.logger?.warn(
          'simulation',
          `AI simulation explanation fallback: ${err instanceof Error ? err.message : String(err)}`
        );
      }
    }

    return {
      generatedAt: timestamp,
      scenarioId: scenario.id,
      provider,
      aiUsed,
      keyDrivers,
      sensitivityAnalysis,
      tradeOffAnalysis,
      supportingEvidence,
      recommendations,
      explanationText,
      note,
    };
  }
}

export function sanitizeSimulationText(text: string): string {
  return redactSecrets(text, 2000);
}
