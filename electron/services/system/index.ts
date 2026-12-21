import os from 'node:os';
import type {
  ActionResult,
  GpuDeviceProfile,
  QuickActionId,
  StorageDeviceProfile,
  StorageVolumeProfile,
  SystemHardwareProfile,
  SystemIdentity,
  SystemMetricSnapshot,
} from '../../../src/types/oracle';
import type { OracleLogger } from '../../main/logger';
import { runAllowlistedPowerShellQuery } from './powershell.js';

import { createCpuSampler } from './telemetry.js';
export { createCpuSampler };

const defaultCpuSampler = createCpuSampler();

export function getSystemIdentity(appVersion: string, schemaVersion: number): SystemIdentity {
  return {
    runtime: 'electron',
    platform: os.platform(),
    osVersion: `${os.type()} ${os.release()}`,
    hostname: os.hostname(),
    arch: os.arch(),
    appVersion,
    schemaVersion,
  };
}

export function getSystemMetricSnapshot(
  cpuSampler: () => number | null = defaultCpuSampler
): SystemMetricSnapshot {
  const cpus = os.cpus();
  const totalMem = os.totalmem();
  const freeMem = os.freemem();
  const usedMem = Math.max(0, totalMem - freeMem);

  return {
    available: true,
    capturedAt: new Date().toISOString(),
    cpu: {
      usagePercent: cpuSampler(),
      cores: cpus.length || null,
      model: cpus[0]?.model?.trim() || null,
    },
    memory: {
      usedBytes: usedMem,
      totalBytes: totalMem,
      usagePercent: totalMem > 0 ? Math.round((usedMem / totalMem) * 1000) / 10 : null,
    },
    storage: {
      usedBytes: null,
      totalBytes: null,
      usagePercent: null,
      volume: null,
    },
    gpu: {
      name: null,
      driverVersion: null,
      available: false,
    },
  };
}

interface RawHardwareProfilePayload {
  os?: {
    caption?: unknown;
    version?: unknown;
    displayVersion?: unknown;
    buildNumber?: unknown;
    architecture?: unknown;
    totalVisibleMemoryBytes?: unknown;
  } | null;
  device?: {
    manufacturer?: unknown;
    model?: unknown;
    systemType?: unknown;
    totalPhysicalMemoryBytes?: unknown;
    biosVendor?: unknown;
    biosVersion?: unknown;
  } | null;
  cpu?: {
    model?: unknown;
    manufacturer?: unknown;
    physicalCores?: unknown;
    logicalCores?: unknown;
    maxClockMhz?: unknown;
  } | null;
  memory?: {
    slotCount?: unknown;
    speedMhz?: unknown;
  } | null;
  gpus?: Array<{
    name?: unknown;
    vendor?: unknown;
    driverVersion?: unknown;
    vramBytes?: unknown;
    status?: unknown;
  }> | null;
  storageDevices?: Array<{
    name?: unknown;
    model?: unknown;
    interfaceType?: unknown;
    mediaType?: unknown;
    sizeBytes?: unknown;
  }> | null;
  storageVolumes?: Array<{
    mount?: unknown;
    label?: unknown;
    fileSystem?: unknown;
    totalBytes?: unknown;
    freeBytes?: unknown;
  }> | null;
  warnings?: unknown[];
}

function cleanString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function cleanPositiveInt(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return null;
  return Math.round(value);
}

function cleanNonNegativeInt(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return null;
  return Math.round(value);
}

export async function getSystemHardwareProfile(
  logger?: OracleLogger
): Promise<SystemHardwareProfile> {
  const cpus = os.cpus();
  const nodeTotalMem = os.totalmem();
  const nodeCpuModel = cleanString(cpus[0]?.model);
  const nodeLogicalCores = cpus.length > 0 ? cpus.length : null;
  const nodeMaxClock =
    cpus.length > 0 && typeof cpus[0]?.speed === 'number' && cpus[0].speed > 0
      ? Math.round(cpus[0].speed)
      : null;

  const warnings: string[] = [];
  const psResult = await runAllowlistedPowerShellQuery<RawHardwareProfilePayload>('hardware-profile');
  const payload = psResult.ok ? psResult.data : null;

  if (!psResult.ok && psResult.message) {
    warnings.push(psResult.message);
    if (psResult.code !== 'WINDOWS_ONLY') {
      logger?.warn('system', `Hardware profile PowerShell fallback: ${psResult.message}`);
    }
  }

  if (Array.isArray(payload?.warnings)) {
    for (const w of payload.warnings) {
      const msg = cleanString(w);
      if (msg) warnings.push(msg);
    }
  }

  const gpus: GpuDeviceProfile[] = Array.isArray(payload?.gpus)
    ? payload.gpus
        .map((gpu): GpuDeviceProfile | null => {
          const name = cleanString(gpu?.name);
          if (!name) return null;
          return {
            name,
            vendor: cleanString(gpu?.vendor),
            driverVersion: cleanString(gpu?.driverVersion),
            vramBytes: cleanPositiveInt(gpu?.vramBytes),
            status: cleanString(gpu?.status),
          };
        })
        .filter((item): item is GpuDeviceProfile => item !== null)
    : [];

  const storageDevices: StorageDeviceProfile[] = Array.isArray(payload?.storageDevices)
    ? payload.storageDevices
        .map((disk): StorageDeviceProfile | null => {
          const name = cleanString(disk?.name) ?? cleanString(disk?.model);
          if (!name) return null;
          return {
            name,
            model: cleanString(disk?.model),
            interfaceType: cleanString(disk?.interfaceType),
            mediaType: cleanString(disk?.mediaType),
            sizeBytes: cleanPositiveInt(disk?.sizeBytes),
          };
        })
        .filter((item): item is StorageDeviceProfile => item !== null)
    : [];

  const storageVolumes: StorageVolumeProfile[] = Array.isArray(payload?.storageVolumes)
    ? payload.storageVolumes
        .map((vol): StorageVolumeProfile | null => {
          const mount = cleanString(vol?.mount);
          if (!mount) return null;
          const totalBytes = cleanPositiveInt(vol?.totalBytes);
          const freeBytes = cleanNonNegativeInt(vol?.freeBytes);
          const usedBytes =
            totalBytes !== null && freeBytes !== null ? Math.max(0, totalBytes - freeBytes) : null;
          return {
            mount,
            label: cleanString(vol?.label),
            fileSystem: cleanString(vol?.fileSystem),
            totalBytes,
            freeBytes,
            usedBytes,
          };
        })
        .filter((item): item is StorageVolumeProfile => item !== null)
    : [];

  const totalBytes =
    cleanPositiveInt(payload?.device?.totalPhysicalMemoryBytes) ??
    (Number.isFinite(nodeTotalMem) && nodeTotalMem > 0 ? nodeTotalMem : null);

  const usableBytes = cleanPositiveInt(payload?.os?.totalVisibleMemoryBytes);

  return {
    available: true,
    runtime: 'electron',
    collectedAt: new Date().toISOString(),
    powershellAvailable: psResult.ok,
    warnings,
    os: {
      platform: os.platform(),
      caption: cleanString(payload?.os?.caption) ?? `${os.type()} ${os.release()}`,
      version: cleanString(payload?.os?.version) ?? os.release(),
      displayVersion: cleanString(payload?.os?.displayVersion),
      buildNumber: cleanString(payload?.os?.buildNumber),
      architecture: cleanString(payload?.os?.architecture) ?? os.arch(),
      hostname: os.hostname(),
      uptimeSeconds: Number.isFinite(os.uptime()) ? Math.floor(os.uptime()) : null,
    },
    device: {
      manufacturer: cleanString(payload?.device?.manufacturer),
      model: cleanString(payload?.device?.model),
      systemType: cleanString(payload?.device?.systemType),
      biosVendor: cleanString(payload?.device?.biosVendor),
      biosVersion: cleanString(payload?.device?.biosVersion),
    },
    cpu: {
      model: cleanString(payload?.cpu?.model) ?? nodeCpuModel,
      manufacturer: cleanString(payload?.cpu?.manufacturer),
      physicalCores: cleanPositiveInt(payload?.cpu?.physicalCores),
      logicalCores: cleanPositiveInt(payload?.cpu?.logicalCores) ?? nodeLogicalCores,
      maxClockMhz: cleanPositiveInt(payload?.cpu?.maxClockMhz) ?? nodeMaxClock,
      architecture: os.arch(),
    },
    memory: {
      totalBytes,
      usableBytes,
      slotCount: cleanPositiveInt(payload?.memory?.slotCount),
      speedMhz: cleanPositiveInt(payload?.memory?.speedMhz),
    },
    gpus,
    storageDevices,
    storageVolumes,
  };
}

export async function executeAllowlistedQuickAction(actionId: QuickActionId): Promise<ActionResult> {
  const { QuickActionsService } = await import('./quickActions.js');
  const service = new QuickActionsService();
  return service.execute(actionId);
}
