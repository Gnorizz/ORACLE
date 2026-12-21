import os from 'node:os';
import type {
  ApplicationGroup,
  ProcessDiscoverySnapshot,
  ProcessHistoryResult,
  ProcessInfo,
  ProcessResourceHistorySample,
  ProcessTerminationCode,
  ProcessTerminationMode,
  ProcessTerminationOutcome,
  ProcessTerminationRequest,
  ProcessTerminationResult,
} from '../../../src/types/oracle';
import type { OracleLogger } from '../../main/logger';
import {
  assertProcessHistoryLimit,
  assertProcessPid,
  assertProcessTerminationRequest,
  MAX_PROCESS_HISTORY_LIMIT,
} from '../../security/validators.js';
import { runAllowlistedPowerShellQuery, type PowerShellQueryResult } from '../system/powershell.js';
import {
  executeNativeHandlePinnedTermination,
  type NativeProcessTerminationExecutor,
  type NativeProcessTerminationRequest,
  type NativeProcessTerminationResult,
} from './nativeWinControl.js';

export const PROCESS_QUERY_TIMEOUT_MS = 10_000;
export const PROCESS_TERMINATION_TIMEOUT_MS = 8_000;
export const PROCESS_QUERY_MAX_BUFFER_BYTES = 4 * 1024 * 1024;
export const DEFAULT_MAX_HISTORY_SAMPLES_PER_PROCESS = 60;
export const DEFAULT_MAX_HISTORY_PROCESSES = 512;

export interface RawProcessEntry {
  p?: unknown; // pid
  pp?: unknown; // parentPid
  n?: unknown; // name
  ep?: unknown; // executablePath
  ws?: unknown; // workingSetBytes
  pm?: unknown; // privateBytes
  ct?: unknown; // cpuTimeMs
  tc?: unknown; // threadCount
  si?: unknown; // sessionId
  st?: unknown; // startTime ISO
  wt?: unknown; // windowTitle
}

export interface RawProcessListPayload {
  capturedAt?: unknown;
  processes?: RawProcessEntry[] | null;
  warnings?: unknown[];
}

interface CpuBaselineEntry {
  cpuTimeMs: number;
  capturedAtMs: number;
  startTime: string | null;
  name: string;
}

interface InspectedProcessIdentity {
  pid: number;
  name: string;
  executablePath: string | null;
  startTime: string | null;
}

interface ProcessHistoryRecord {
  historyKey: string;
  pid: number;
  processName: string;
  executablePath: string | null;
  startTime: string | null;
  samples: ProcessResourceHistorySample[];
}

export type {
  NativeProcessTerminationExecutor,
  NativeProcessTerminationRequest,
  NativeProcessTerminationResult,
};

export interface ProcessTerminationAuditEvent {
  timestamp: string;
  pid: number;
  processName: string | null;
  verifiedIdentity: string | null;
  mode: ProcessTerminationMode;
  outcome: ProcessTerminationOutcome;
  code: ProcessTerminationCode;
  reason: string;
}

export interface ProcessMonitorOptions {
  logger?: OracleLogger;
  queryProcesses?: () => Promise<PowerShellQueryResult<RawProcessListPayload>>;
  nativeTerminate?: NativeProcessTerminationExecutor;
  auditLog?: (entry: ProcessTerminationAuditEvent) => void;
  getLogicalCores?: () => number;
  getTotalMemoryBytes?: () => number;
  getOraclePids?: () => Set<number>;
  now?: () => number;
  maxHistorySamplesPerProcess?: number;
  maxHistoryProcesses?: number;
  maxPinnedHistoryProcesses?: number;
}

const PROTECTED_KERNEL_NAMES = new Set([
  'idle',
  'system',
  'registry',
  'memory compression',
  'secure system',
]);

export const PROTECTED_WINDOWS_CRITICAL_NAMES = new Set([
  // Core Windows session, logon, and security subsystems
  'smss',
  'csrss',
  'wininit',
  'services',
  'lsass',
  'lsm',
  'winlogon',
  'dwm',
  'svchost',
  'fontdrvhost',
  'sihost',
  'taskhostw',
  'ctfmon',
  'audiodg',
  'conhost',
  'wudfhost',
  'dashost',
  'spoolsv',
  'searchindexer',
  'securityhealthservice',
  'securityhealthsystray',
  'msmpeng',
  'nissrv',
  'sgrmbroker',
  'vmmem',
  'wslservice',
  'runtimebroker',
  'dllhost',
  'lsaiso',
  'winresume',
  // Interactive Windows desktop shell & security UI hosts (Session 1+)
  'explorer',
  'shellexperiencehost',
  'startmenuexperiencehost',
  'searchhost',
  'searchapp',
  'lockapp',
  'logonui',
  'textinputhost',
  'smartscreen',
  'credentialuibroker',
  'consent',
]);

function normalizeProcessKey(name: string): string {
  return name.trim().toLowerCase().replace(/\.exe$/i, '');
}

export function normalizeExecutablePath(executablePath: string | null): string | null {
  if (typeof executablePath !== 'string') return null;
  const trimmed = executablePath.trim();
  if (trimmed.length === 0) return null;

  let working = trimmed.replace(/\//g, '\\');
  if (/^\\\\\?\\unc\\/i.test(working)) {
    working = `\\\\${working.slice(8)}`;
  } else if (working.length > 4 && working.startsWith('\\\\?\\')) {
    working = working.slice(4);
  }

  const isUnc = working.startsWith('\\\\');
  let normalized = working.replace(/\\{2,}/g, '\\');
  if (isUnc) {
    normalized = `\\${normalized}`;
  }
  const isDriveRoot = /^[A-Za-z]:\\$/.test(normalized);
  if (!isDriveRoot && normalized.length > 2 && normalized.endsWith('\\')) {
    normalized = normalized.slice(0, -1);
  }
  return normalized.toLowerCase();
}

export function makeProcessHistoryKey(pid: number, startTime: string | null, name: string): string {
  if (startTime !== null) {
    return `${pid}:${startTime}`;
  }
  return `${pid}:no-start-time:${normalizeProcessKey(name)}`;
}

function cleanString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function cleanNonNegativeInt(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return null;
  return Math.round(value);
}

function cleanNonNegativeFloat(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return null;
  return Math.round(value * 100) / 100;
}

function defaultGetOraclePids(): Set<number> {
  return new Set<number>([process.pid]);
}

function defaultGetLogicalCores(): number {
  const count = os.cpus().length;
  return count > 0 ? count : 1;
}

function clampPercentage(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value * 10) / 10));
}

function sumNullableIntegers(values: Array<number | null>): number | null {
  let hasValue = false;
  let total = 0;
  for (const val of values) {
    if (val !== null) {
      hasValue = true;
      total += val;
    }
  }
  return hasValue ? Math.round(total) : null;
}

export function classifyProcessProtection(params: {
  pid: number;
  name: string;
  executablePath: string | null;
  sessionId: number | null;
  oraclePids: Set<number>;
}): { isProtected: boolean; protectionReason: string | null; isOracleProcess: boolean } {
  const { pid, name, executablePath, sessionId, oraclePids } = params;

  if (oraclePids.has(pid)) {
    return {
      isProtected: true,
      protectionReason: 'Active ORACLE application process',
      isOracleProcess: true,
    };
  }

  const normalized = normalizeProcessKey(name);

  if (pid === 0 || pid === 4 || PROTECTED_KERNEL_NAMES.has(normalized)) {
    return {
      isProtected: true,
      protectionReason: 'Core Windows kernel or memory process',
      isOracleProcess: false,
    };
  }

  if (PROTECTED_WINDOWS_CRITICAL_NAMES.has(normalized)) {
    return {
      isProtected: true,
      protectionReason: 'Critical Windows session or system service',
      isOracleProcess: false,
    };
  }

  const normalizedPath = executablePath ? normalizeExecutablePath(executablePath) : null;
  if (
    normalizedPath &&
    (normalizedPath.includes('\\windows\\winsxs\\') ||
      normalizedPath.includes('\\windows\\servicing\\'))
  ) {
    return {
      isProtected: true,
      protectionReason: 'Protected Windows servicing system binary',
      isOracleProcess: false,
    };
  }

  if (sessionId === 0) {
    return {
      isProtected: true,
      protectionReason: 'Session 0 protected Windows system or service context',
      isOracleProcess: false,
    };
  }

  // Conservative fallback when OS access restrictions withhold both session and binary identity
  if (sessionId === null && normalizedPath === null) {
    return {
      isProtected: true,
      protectionReason: 'Access-restricted process with unavailable session and executable identity',
      isOracleProcess: false,
    };
  }

  if (
    sessionId === null &&
    normalizedPath !== null &&
    (normalizedPath.includes('\\windows\\system32\\') ||
      normalizedPath.includes('\\windows\\syswow64\\'))
  ) {
    return {
      isProtected: true,
      protectionReason: 'Windows system directory binary with restricted session identity',
      isOracleProcess: false,
    };
  }

  return {
    isProtected: false,
    protectionReason: null,
    isOracleProcess: false,
  };
}

/**
 * Groups discovered processes into application entries:
 * - Primary grouping key: normalised executable path (`path:<normalizedPath>`).
 * - Fallback grouping key ONLY when executablePath is inaccessible (`name:<normalizedName>`).
 * - Never merges distinct executable paths or merges a path-known process with a path-unavailable process.
 */
export function groupProcessesByApplication(
  processes: ProcessInfo[],
  totalMemoryBytes: number | null
): ApplicationGroup[] {
  const buckets = new Map<
    string,
    { groupedBy: 'executable-path' | 'process-name'; members: ProcessInfo[] }
  >();

  for (const proc of processes) {
    const normalizedPath = normalizeExecutablePath(proc.executablePath);
    const groupedBy = normalizedPath !== null ? 'executable-path' : 'process-name';
    const groupKey =
      normalizedPath !== null ? `path:${normalizedPath}` : `name:${normalizeProcessKey(proc.name)}`;

    let bucket = buckets.get(groupKey);
    if (!bucket) {
      bucket = { groupedBy, members: [] };
      buckets.set(groupKey, bucket);
    }
    bucket.members.push(proc);
  }

  const groups: ApplicationGroup[] = [];

  for (const [groupKey, bucket] of buckets) {
    const { groupedBy, members } = bucket;
    const memberPids = new Set(members.map((p) => p.pid));

    const orderedMembers = [...members].sort((a, b) => {
      const aIsRoot = a.parentPid === null || !memberPids.has(a.parentPid) ? 1 : 0;
      const bIsRoot = b.parentPid === null || !memberPids.has(b.parentPid) ? 1 : 0;
      if (aIsRoot !== bIsRoot) return bIsRoot - aIsRoot;

      const aHasWindow = a.windowTitle !== null ? 1 : 0;
      const bHasWindow = b.windowTitle !== null ? 1 : 0;
      if (aHasWindow !== bHasWindow) return bHasWindow - aHasWindow;

      const memDiff = (b.workingSetBytes ?? -1) - (a.workingSetBytes ?? -1);
      if (memDiff !== 0) return memDiff;

      return a.pid - b.pid;
    });

    const primary = orderedMembers[0];
    const primaryPid = primary.pid;
    const childPids = orderedMembers
      .filter((p) => p.pid !== primaryPid)
      .map((p) => p.pid)
      .sort((a, b) => a - b);
    const pids = [primaryPid, ...childPids];

    let hasCpu = false;
    let cpuSum = 0;
    for (const member of orderedMembers) {
      if (member.cpuUsagePercent !== null) {
        hasCpu = true;
        cpuSum += member.cpuUsagePercent;
      }
    }
    const cpuUsagePercent = hasCpu ? clampPercentage(cpuSum) : null;

    const workingSetBytes = sumNullableIntegers(orderedMembers.map((p) => p.workingSetBytes));
    const privateBytes = sumNullableIntegers(orderedMembers.map((p) => p.privateBytes));
    const threadCount = sumNullableIntegers(orderedMembers.map((p) => p.threadCount));

    let memoryPercent: number | null = null;
    if (workingSetBytes !== null && totalMemoryBytes !== null && totalMemoryBytes > 0) {
      memoryPercent = clampPercentage((workingSetBytes / totalMemoryBytes) * 100);
    } else {
      let hasMemPct = false;
      let memPctSum = 0;
      for (const member of orderedMembers) {
        if (member.memoryPercent !== null) {
          hasMemPct = true;
          memPctSum += member.memoryPercent;
        }
      }
      memoryPercent = hasMemPct ? clampPercentage(memPctSum) : null;
    }

    const isOracleProcess = orderedMembers.some((p) => p.isOracleProcess);
    const isProtected = orderedMembers.some((p) => p.isProtected);
    const oracleReason =
      orderedMembers.find((p) => p.isOracleProcess && p.protectionReason !== null)
        ?.protectionReason ?? null;
    const firstProtectedReason =
      orderedMembers.find((p) => p.isProtected && p.protectionReason !== null)?.protectionReason ??
      null;

    const windowTitle =
      primary.windowTitle ??
      orderedMembers.find((p) => p.windowTitle !== null)?.windowTitle ??
      null;

    groups.push({
      groupKey,
      name: primary.name,
      executablePath:
        primary.executablePath ??
        orderedMembers.find((p) => p.executablePath !== null)?.executablePath ??
        null,
      groupedBy,
      processCount: orderedMembers.length,
      primaryPid,
      pids,
      childPids,
      cpuUsagePercent,
      workingSetBytes,
      privateBytes,
      memoryPercent,
      threadCount,
      isProtected,
      protectionReason: oracleReason ?? firstProtectedReason,
      isOracleProcess,
      windowTitle,
      processes: orderedMembers,
    });
  }

  groups.sort((a, b) => {
    const cpuDiff = (b.cpuUsagePercent ?? -1) - (a.cpuUsagePercent ?? -1);
    if (cpuDiff !== 0) return cpuDiff;

    const memDiff = (b.workingSetBytes ?? -1) - (a.workingSetBytes ?? -1);
    if (memDiff !== 0) return memDiff;

    const nameDiff = a.name.localeCompare(b.name);
    if (nameDiff !== 0) return nameDiff;

    return a.groupKey.localeCompare(b.groupKey);
  });

  return groups;
}

/**
 * Demand-driven main-process discovery, grouping, bounded resource history,
 * and guarded termination service for running Windows processes.
 */
export class ProcessMonitorService {
  private readonly logger?: OracleLogger;
  private readonly queryProcesses: () => Promise<PowerShellQueryResult<RawProcessListPayload>>;
  private readonly nativeTerminate: NativeProcessTerminationExecutor;
  private readonly auditLog?: (entry: ProcessTerminationAuditEvent) => void;
  private readonly getLogicalCores: () => number;
  private readonly getTotalMemoryBytes: () => number;
  private readonly getOraclePids: () => Set<number>;
  private readonly now: () => number;
  private readonly maxHistorySamplesPerProcess: number;
  private readonly maxHistoryProcesses: number;
  private readonly maxPinnedHistoryProcesses: number;

  private readonly baselines = new Map<number, CpuBaselineEntry>();
  private readonly lastInspectedIdentities = new Map<number, InspectedProcessIdentity>();
  private readonly processHistory = new Map<string, ProcessHistoryRecord>();
  private readonly pidToHistoryKey = new Map<number, string>();
  private readonly inspectedHistoryPids = new Map<number, string | null>();
  private readonly inFlightTerminationPromises = new Map<number, Promise<ProcessTerminationResult>>();
  private shuttingDown = false;
  private inFlightPromise: Promise<ProcessDiscoverySnapshot> | null = null;
  private hasCompletedBaseline = false;

  constructor(options: ProcessMonitorOptions = {}) {
    this.logger = options.logger;
    this.queryProcesses =
      options.queryProcesses ??
      (() =>
        runAllowlistedPowerShellQuery<RawProcessListPayload>(
          'process-list',
          PROCESS_QUERY_TIMEOUT_MS,
          PROCESS_QUERY_MAX_BUFFER_BYTES
        ));
    this.nativeTerminate = options.nativeTerminate ?? executeNativeHandlePinnedTermination;
    this.auditLog = options.auditLog;
    this.getLogicalCores = options.getLogicalCores ?? defaultGetLogicalCores;
    this.getTotalMemoryBytes = options.getTotalMemoryBytes ?? (() => os.totalmem());
    this.getOraclePids = options.getOraclePids ?? defaultGetOraclePids;
    this.now = options.now ?? (() => Date.now());

    const rawMaxSamples =
      options.maxHistorySamplesPerProcess ?? DEFAULT_MAX_HISTORY_SAMPLES_PER_PROCESS;
    this.maxHistorySamplesPerProcess = Math.max(
      1,
      Math.min(MAX_PROCESS_HISTORY_LIMIT, Math.round(rawMaxSamples))
    );

    const rawMaxProcesses = options.maxHistoryProcesses ?? DEFAULT_MAX_HISTORY_PROCESSES;
    this.maxHistoryProcesses = Math.max(1, Math.min(2048, Math.round(rawMaxProcesses)));

    const defaultMaxPinned = Math.min(32, Math.max(1, Math.floor(this.maxHistoryProcesses / 2)));
    const rawMaxPinned = options.maxPinnedHistoryProcesses ?? defaultMaxPinned;
    this.maxPinnedHistoryProcesses = Math.max(
      1,
      Math.min(this.maxHistoryProcesses, Math.round(rawMaxPinned))
    );
  }

  async getSnapshot(): Promise<ProcessDiscoverySnapshot> {
    if (this.inFlightPromise) {
      return this.inFlightPromise;
    }

    this.inFlightPromise = this.collectSnapshot().finally(() => {
      this.inFlightPromise = null;
    });

    return this.inFlightPromise;
  }

  getHistory(rawPid: number, rawLimit?: number): ProcessHistoryResult {
    const pid = assertProcessPid(rawPid);
    const limit = assertProcessHistoryLimit(rawLimit);
    const effectiveLimit = Math.min(
      this.maxHistorySamplesPerProcess,
      limit ?? this.maxHistorySamplesPerProcess
    );

    const inspected = this.lastInspectedIdentities.get(pid);
    if (inspected) {
      this.touchInspectedHistoryPid(pid, inspected.startTime);
    }

    const historyKey = this.pidToHistoryKey.get(pid) ?? null;
    const record = historyKey ? this.processHistory.get(historyKey) : undefined;
    const samples = record ? record.samples.slice(-effectiveLimit) : [];

    return {
      available: true,
      runtime: 'electron',
      pid,
      processName: record?.processName ?? null,
      executablePath: record?.executablePath ?? null,
      startTime: record?.startTime ?? null,
      historyKey: record?.historyKey ?? null,
      active: Boolean(record),
      sampleCount: samples.length,
      maxSamplesPerProcess: this.maxHistorySamplesPerProcess,
      samples,
    };
  }

  terminateGraceful(request: ProcessTerminationRequest): Promise<ProcessTerminationResult> {
    return this.executeTermination(request, 'graceful');
  }

  terminateForce(request: ProcessTerminationRequest): Promise<ProcessTerminationResult> {
    return this.executeTermination(request, 'force');
  }

  beginShutdown(): void {
    this.shuttingDown = true;
  }

  isShuttingDown(): boolean {
    return this.shuttingDown;
  }

  getInFlightTerminationCount(): number {
    return this.inFlightTerminationPromises.size;
  }

  async drainPendingOperations(): Promise<void> {
    this.shuttingDown = true;
    while (this.inFlightPromise || this.inFlightTerminationPromises.size > 0) {
      const pending: Promise<unknown>[] = Array.from(this.inFlightTerminationPromises.values());
      if (this.inFlightPromise) {
        pending.push(this.inFlightPromise);
      }
      await Promise.allSettled(pending);
    }
  }

  clearBaselines(): void {
    this.baselines.clear();
    this.lastInspectedIdentities.clear();
    this.hasCompletedBaseline = false;
  }

  clearHistory(): void {
    this.processHistory.clear();
    this.pidToHistoryKey.clear();
    this.inspectedHistoryPids.clear();
  }

  private touchInspectedHistoryPid(pid: number, startTime: string | null): void {
    if (this.inspectedHistoryPids.has(pid)) {
      this.inspectedHistoryPids.delete(pid);
    }
    this.inspectedHistoryPids.set(pid, startTime);
    while (this.inspectedHistoryPids.size > this.maxPinnedHistoryProcesses) {
      const oldestKey = this.inspectedHistoryPids.keys().next().value;
      if (oldestKey === undefined) break;
      this.inspectedHistoryPids.delete(oldestKey);
    }
  }

  private emitAudit(event: ProcessTerminationAuditEvent): void {
    try {
      this.auditLog?.(event);
    } catch {
      // Never allow audit logging failure to compromise safety checks or termination flow
    }
  }

  private removePidTracking(pid: number): void {
    this.lastInspectedIdentities.delete(pid);
    this.baselines.delete(pid);
    this.inspectedHistoryPids.delete(pid);
    const key = this.pidToHistoryKey.get(pid);
    if (key) {
      this.processHistory.delete(key);
      this.pidToHistoryKey.delete(pid);
    }
  }

  private executeTermination(
    rawRequest: ProcessTerminationRequest,
    mode: ProcessTerminationMode
  ): Promise<ProcessTerminationResult> {
    const request = assertProcessTerminationRequest(rawRequest);
    const { pid } = request;
    const timestamp = new Date(this.now()).toISOString();

    if (this.shuttingDown) {
      const message = 'ORACLE is shutting down; refusing new process termination requests.';
      this.emitAudit({
        timestamp,
        pid,
        processName: this.lastInspectedIdentities.get(pid)?.name ?? null,
        verifiedIdentity: this.lastInspectedIdentities.get(pid)?.executablePath ?? null,
        mode,
        outcome: 'rejected',
        code: 'EXEC_FAILED',
        reason: message,
      });
      return Promise.resolve({
        ok: false,
        pid,
        mode,
        outcome: 'rejected',
        code: 'EXEC_FAILED',
        message,
        timestamp,
        processName: this.lastInspectedIdentities.get(pid)?.name ?? null,
        executablePath: null,
        startTime: null,
        verified: false,
      });
    }

    if (this.inFlightTerminationPromises.has(pid)) {
      const message = `A termination request for PID ${pid} is already in progress.`;
      this.emitAudit({
        timestamp,
        pid,
        processName: this.lastInspectedIdentities.get(pid)?.name ?? null,
        verifiedIdentity: this.lastInspectedIdentities.get(pid)?.executablePath ?? null,
        mode,
        outcome: 'rejected',
        code: 'CONCURRENT_OPERATION',
        reason: message,
      });
      return Promise.resolve({
        ok: false,
        pid,
        mode,
        outcome: 'rejected',
        code: 'CONCURRENT_OPERATION',
        message,
        timestamp,
        processName: this.lastInspectedIdentities.get(pid)?.name ?? null,
        executablePath: null,
        startTime: null,
        verified: false,
      });
    }

    const workPromise = this.runTerminationWorkflow(request, mode, timestamp).finally(() => {
      this.inFlightTerminationPromises.delete(pid);
    });
    this.inFlightTerminationPromises.set(pid, workPromise);
    return workPromise;
  }

  private async runTerminationWorkflow(
    request: ProcessTerminationRequest,
    mode: ProcessTerminationMode,
    timestamp: string
  ): Promise<ProcessTerminationResult> {
    const { pid } = request;
    {
      if (!request.confirmed) {
        const message = 'Explicit user confirmation is required before terminating a process.';
        this.emitAudit({
          timestamp,
          pid,
          processName: this.lastInspectedIdentities.get(pid)?.name ?? null,
          verifiedIdentity: this.lastInspectedIdentities.get(pid)?.executablePath ?? null,
          mode,
          outcome: 'rejected',
          code: 'CONFIRMATION_REQUIRED',
          reason: message,
        });
        return {
          ok: false,
          pid,
          mode,
          outcome: 'rejected',
          code: 'CONFIRMATION_REQUIRED',
          message,
          timestamp,
          processName: this.lastInspectedIdentities.get(pid)?.name ?? null,
          executablePath: null,
          startTime: null,
          verified: false,
        };
      }

      // Always reinspect live OS state immediately before termination; never trust renderer claims.
      const reinspect = await this.queryProcesses();

      if (this.shuttingDown) {
        const message =
          'ORACLE is shutting down; aborting process termination before native execution.';
        this.emitAudit({
          timestamp,
          pid,
          processName: this.lastInspectedIdentities.get(pid)?.name ?? null,
          verifiedIdentity: this.lastInspectedIdentities.get(pid)?.executablePath ?? null,
          mode,
          outcome: 'rejected',
          code: 'EXEC_FAILED',
          reason: message,
        });
        return {
          ok: false,
          pid,
          mode,
          outcome: 'rejected',
          code: 'EXEC_FAILED',
          message,
          timestamp,
          processName: this.lastInspectedIdentities.get(pid)?.name ?? null,
          executablePath: null,
          startTime: null,
          verified: false,
        };
      }

      if (!reinspect.ok || !reinspect.data) {
        const code: ProcessTerminationCode =
          reinspect.code === 'WINDOWS_ONLY' ? 'WINDOWS_ONLY' : 'REINSPECTION_FAILED';
        const message =
          reinspect.code === 'WINDOWS_ONLY'
            ? 'Process termination is supported only on Windows.'
            : reinspect.message ?? 'Live process reinspection failed; aborting termination.';
        this.emitAudit({
          timestamp,
          pid,
          processName: null,
          verifiedIdentity: null,
          mode,
          outcome: 'failed',
          code,
          reason: message,
        });
        return {
          ok: false,
          pid,
          mode,
          outcome: 'failed',
          code,
          message,
          timestamp,
          processName: null,
          executablePath: null,
          startTime: null,
          verified: false,
        };
      }

      const rawRows = Array.isArray(reinspect.data.processes) ? reinspect.data.processes : [];
      const liveRaw = rawRows.find((row) => cleanNonNegativeInt(row?.p) === pid);

      if (!liveRaw) {
        this.removePidTracking(pid);
        const message = `Process PID ${pid} is no longer running and may have already exited.`;
        this.emitAudit({
          timestamp,
          pid,
          processName: null,
          verifiedIdentity: null,
          mode,
          outcome: 'failed',
          code: 'PROCESS_NOT_FOUND',
          reason: message,
        });
        return {
          ok: false,
          pid,
          mode,
          outcome: 'failed',
          code: 'PROCESS_NOT_FOUND',
          message,
          timestamp,
          processName: null,
          executablePath: null,
          startTime: null,
          verified: false,
        };
      }

      const liveName = cleanString(liveRaw.n);
      const liveExecutablePath = cleanString(liveRaw.ep);
      const liveSessionId = cleanNonNegativeInt(liveRaw.si);
      const liveStartTime = cleanString(liveRaw.st);
      const verifiedIdentity =
        liveExecutablePath ?? (liveName && liveStartTime ? `${liveName}@${liveStartTime}` : liveName);

      if (!liveName) {
        const message = `Live process identity for PID ${pid} could not be verified safely.`;
        this.emitAudit({
          timestamp,
          pid,
          processName: null,
          verifiedIdentity: null,
          mode,
          outcome: 'rejected',
          code: 'REINSPECTION_FAILED',
          reason: message,
        });
        return {
          ok: false,
          pid,
          mode,
          outcome: 'rejected',
          code: 'REINSPECTION_FAILED',
          message,
          timestamp,
          processName: null,
          executablePath: liveExecutablePath,
          startTime: liveStartTime,
          verified: false,
        };
      }

      // Main-process authoritative protection check (ignores any renderer-supplied protection flags).
      const protection = classifyProcessProtection({
        pid,
        name: liveName,
        executablePath: liveExecutablePath,
        sessionId: liveSessionId,
        oraclePids: this.getOraclePids(),
      });

      if (protection.isOracleProcess) {
        const message =
          protection.protectionReason ??
          'Terminating active ORACLE processes is blocked for application safety.';
        this.emitAudit({
          timestamp,
          pid,
          processName: liveName,
          verifiedIdentity,
          mode,
          outcome: 'rejected',
          code: 'ORACLE_PROCESS',
          reason: message,
        });
        return {
          ok: false,
          pid,
          mode,
          outcome: 'rejected',
          code: 'ORACLE_PROCESS',
          message,
          timestamp,
          processName: liveName,
          executablePath: liveExecutablePath,
          startTime: liveStartTime,
          verified: false,
        };
      }

      if (protection.isProtected) {
        const message =
          protection.protectionReason ??
          'This Windows system or protected process cannot be terminated from ORACLE.';
        this.emitAudit({
          timestamp,
          pid,
          processName: liveName,
          verifiedIdentity,
          mode,
          outcome: 'rejected',
          code: 'PROTECTED_PROCESS',
          reason: message,
        });
        return {
          ok: false,
          pid,
          mode,
          outcome: 'rejected',
          code: 'PROTECTED_PROCESS',
          message,
          timestamp,
          processName: liveName,
          executablePath: liveExecutablePath,
          startTime: liveStartTime,
          verified: false,
        };
      }

      // Mandatory main-process baseline: renderer-supplied expectations may narrow checks
      // but can never substitute for a main-process-recorded process identity.
      const recorded = this.lastInspectedIdentities.get(pid);
      if (!recorded) {
        const message = `Process PID ${pid} has no verified main-process inspection baseline; refresh process list before terminating.`;
        this.emitAudit({
          timestamp,
          pid,
          processName: liveName,
          verifiedIdentity,
          mode,
          outcome: 'rejected',
          code: 'REINSPECTION_FAILED',
          reason: message,
        });
        return {
          ok: false,
          pid,
          mode,
          outcome: 'rejected',
          code: 'REINSPECTION_FAILED',
          message,
          timestamp,
          processName: liveName,
          executablePath: liveExecutablePath,
          startTime: liveStartTime,
          verified: false,
        };
      }

      if (recorded.startTime === null || liveStartTime === null) {
        const message = `Process start time for PID ${pid} is inaccessible; refusing termination because PID reuse cannot be ruled out.`;
        this.emitAudit({
          timestamp,
          pid,
          processName: liveName,
          verifiedIdentity,
          mode,
          outcome: 'rejected',
          code: 'IDENTITY_MISMATCH',
          reason: message,
        });
        return {
          ok: false,
          pid,
          mode,
          outcome: 'rejected',
          code: 'IDENTITY_MISMATCH',
          message,
          timestamp,
          processName: liveName,
          executablePath: liveExecutablePath,
          startTime: liveStartTime,
          verified: false,
        };
      }

      const normLivePath = normalizeExecutablePath(liveExecutablePath);
      const sameName = recorded.name.toLowerCase() === liveName.toLowerCase();
      const sameStart = recorded.startTime === liveStartTime;
      const normRecordedPath = normalizeExecutablePath(recorded.executablePath);
      const samePath = normRecordedPath === normLivePath;

      if (!sameName || !sameStart || !samePath) {
        this.removePidTracking(pid);
        const message = `Process identity for PID ${pid} changed since main-process discovery (possible PID reuse); aborting termination.`;
        this.emitAudit({
          timestamp,
          pid,
          processName: liveName,
          verifiedIdentity,
          mode,
          outcome: 'rejected',
          code: 'IDENTITY_MISMATCH',
          reason: message,
        });
        return {
          ok: false,
          pid,
          mode,
          outcome: 'rejected',
          code: 'IDENTITY_MISMATCH',
          message,
          timestamp,
          processName: liveName,
          executablePath: liveExecutablePath,
          startTime: liveStartTime,
          verified: false,
        };
      }

      if (
        request.expectedStartTime !== undefined &&
        request.expectedStartTime !== liveStartTime
      ) {
        const message = `Process start time for PID ${pid} no longer matches the inspected process.`;
        this.emitAudit({
          timestamp,
          pid,
          processName: liveName,
          verifiedIdentity,
          mode,
          outcome: 'rejected',
          code: 'IDENTITY_MISMATCH',
          reason: message,
        });
        return {
          ok: false,
          pid,
          mode,
          outcome: 'rejected',
          code: 'IDENTITY_MISMATCH',
          message,
          timestamp,
          processName: liveName,
          executablePath: liveExecutablePath,
          startTime: liveStartTime,
          verified: false,
        };
      }

      if (
        request.expectedName !== undefined &&
        request.expectedName !== null &&
        request.expectedName.trim().toLowerCase() !== liveName.toLowerCase()
      ) {
        const message = `Process name for PID ${pid} does not match live reinspected identity.`;
        this.emitAudit({
          timestamp,
          pid,
          processName: liveName,
          verifiedIdentity,
          mode,
          outcome: 'rejected',
          code: 'IDENTITY_MISMATCH',
          reason: message,
        });
        return {
          ok: false,
          pid,
          mode,
          outcome: 'rejected',
          code: 'IDENTITY_MISMATCH',
          message,
          timestamp,
          processName: liveName,
          executablePath: liveExecutablePath,
          startTime: liveStartTime,
          verified: false,
        };
      }

      if (
        request.expectedExecutablePath !== undefined &&
        normalizeExecutablePath(request.expectedExecutablePath) !== normLivePath
      ) {
        const message = `Executable path for PID ${pid} does not match live reinspected identity.`;
        this.emitAudit({
          timestamp,
          pid,
          processName: liveName,
          verifiedIdentity,
          mode,
          outcome: 'rejected',
          code: 'IDENTITY_MISMATCH',
          reason: message,
        });
        return {
          ok: false,
          pid,
          mode,
          outcome: 'rejected',
          code: 'IDENTITY_MISMATCH',
          message,
          timestamp,
          processName: liveName,
          executablePath: liveExecutablePath,
          startTime: liveStartTime,
          verified: false,
        };
      }

      const expectedStartTimeMs = Date.parse(recorded.startTime);
      if (!Number.isFinite(expectedStartTimeMs) || expectedStartTimeMs <= 0) {
        const message = `Recorded baseline start time for PID ${pid} is unparseable; refusing termination.`;
        this.emitAudit({
          timestamp,
          pid,
          processName: liveName,
          verifiedIdentity,
          mode,
          outcome: 'rejected',
          code: 'IDENTITY_MISMATCH',
          reason: message,
        });
        return {
          ok: false,
          pid,
          mode,
          outcome: 'rejected',
          code: 'IDENTITY_MISMATCH',
          message,
          timestamp,
          processName: liveName,
          executablePath: liveExecutablePath,
          startTime: liveStartTime,
          verified: false,
        };
      }

      if (recorded.executablePath === null || liveExecutablePath === null) {
        const message = `Executable path for PID ${pid} is inaccessible; refusing termination because executable identity cannot be verified.`;
        this.emitAudit({
          timestamp,
          pid,
          processName: liveName,
          verifiedIdentity,
          mode,
          outcome: 'rejected',
          code: 'IDENTITY_MISMATCH',
          reason: message,
        });
        return {
          ok: false,
          pid,
          mode,
          outcome: 'rejected',
          code: 'IDENTITY_MISMATCH',
          message,
          timestamp,
          processName: liveName,
          executablePath: liveExecutablePath,
          startTime: liveStartTime,
          verified: false,
        };
      }

      // Final synchronous shutdown check with zero await boundary before native invocation.
      if (this.shuttingDown) {
        const message =
          'ORACLE is shutting down; aborting process termination before native execution.';
        this.emitAudit({
          timestamp,
          pid,
          processName: liveName,
          verifiedIdentity,
          mode,
          outcome: 'rejected',
          code: 'EXEC_FAILED',
          reason: message,
        });
        return {
          ok: false,
          pid,
          mode,
          outcome: 'rejected',
          code: 'EXEC_FAILED',
          message,
          timestamp,
          processName: liveName,
          executablePath: liveExecutablePath,
          startTime: liveStartTime,
          verified: false,
        };
      }

      // Execute through handle-pinned native Windows control using main-process-recorded identity.
      let execResult: NativeProcessTerminationResult;
      try {
        execResult = await this.nativeTerminate({
          pid,
          mode,
          expectedStartTimeMs,
          expectedExecutablePath: recorded.executablePath,
          timeoutMs: PROCESS_TERMINATION_TIMEOUT_MS,
          creationTimeToleranceMs: 1000,
        });
      } catch (err) {
        const message =
          err instanceof Error && err.message
            ? `Native process-control executor threw unexpectedly: ${err.message}`
            : 'Native process-control executor threw an unexpected error.';
        this.emitAudit({
          timestamp,
          pid,
          processName: liveName,
          verifiedIdentity,
          mode,
          outcome: 'failed',
          code: 'EXEC_FAILED',
          reason: message,
        });
        return {
          ok: false,
          pid,
          mode,
          outcome: 'failed',
          code: 'EXEC_FAILED',
          message,
          timestamp,
          processName: liveName,
          executablePath: liveExecutablePath,
          startTime: liveStartTime,
          verified: false,
        };
      }

      const resolvedExecPath = execResult.executablePath ?? liveExecutablePath;
      const auditVerifiedIdentity = execResult.executablePath ?? verifiedIdentity;

      const hasValidVerification =
        execResult.verified === true && execResult.handlePinned === true;

      if (execResult.ok && hasValidVerification && execResult.code === 'TERMINATED') {
        this.removePidTracking(pid);
        const message =
          execResult.message ||
          (mode === 'force'
            ? `Forcibly terminated ${liveName} (PID ${pid}) and confirmed exit via verified process handle.`
            : `Verified ${liveName} (PID ${pid}) exited after graceful close request.`);
        this.emitAudit({
          timestamp,
          pid,
          processName: liveName,
          verifiedIdentity: auditVerifiedIdentity,
          mode,
          outcome: 'terminated',
          code: 'TERMINATED',
          reason: message,
        });
        return {
          ok: true,
          pid,
          mode,
          outcome: 'terminated',
          code: 'TERMINATED',
          message,
          timestamp,
          processName: liveName,
          executablePath: resolvedExecPath,
          startTime: liveStartTime,
          verified: true,
        };
      }

      if (execResult.ok && hasValidVerification && execResult.code === 'CLOSE_REQUEST_SENT') {
        // Exit has NOT been confirmed — retain lastInspectedIdentities and PID tracking.
        const message =
          execResult.message ||
          `Delivered graceful close request to ${liveName} (PID ${pid}), but process exit has not been confirmed.`;
        this.emitAudit({
          timestamp,
          pid,
          processName: liveName,
          verifiedIdentity: auditVerifiedIdentity,
          mode,
          outcome: 'close_requested',
          code: 'CLOSE_REQUEST_SENT',
          reason: message,
        });
        return {
          ok: true,
          pid,
          mode,
          outcome: 'close_requested',
          code: 'CLOSE_REQUEST_SENT',
          message,
          timestamp,
          processName: liveName,
          executablePath: resolvedExecPath,
          startTime: liveStartTime,
          verified: true,
        };
      }

      if (execResult.ok) {
        const message = !hasValidVerification
          ? `Native process-control addon reported "${execResult.code}" without verified=true and handlePinned=true; failing closed.`
          : `Unexpected native success code "${execResult.code}" without confirmed exit; treating as failed.`;
        this.emitAudit({
          timestamp,
          pid,
          processName: liveName,
          verifiedIdentity: auditVerifiedIdentity,
          mode,
          outcome: 'failed',
          code: 'EXEC_FAILED',
          reason: message,
        });
        return {
          ok: false,
          pid,
          mode,
          outcome: 'failed',
          code: 'EXEC_FAILED',
          message,
          timestamp,
          processName: liveName,
          executablePath: resolvedExecPath,
          startTime: liveStartTime,
          verified: execResult.verified,
        };
      }

      const failureCode: ProcessTerminationCode = execResult.code ?? 'EXEC_FAILED';
      if (failureCode === 'PROCESS_NOT_FOUND' || failureCode === 'IDENTITY_MISMATCH') {
        this.removePidTracking(pid);
      }

      this.emitAudit({
        timestamp,
        pid,
        processName: liveName,
        verifiedIdentity: auditVerifiedIdentity,
        mode,
        outcome: failureCode === 'IDENTITY_MISMATCH' ? 'rejected' : 'failed',
        code: failureCode,
        reason: execResult.message,
      });

      return {
        ok: false,
        pid,
        mode,
        outcome: failureCode === 'IDENTITY_MISMATCH' ? 'rejected' : 'failed',
        code: failureCode,
        message: execResult.message,
        timestamp,
        processName: liveName,
        executablePath: resolvedExecPath,
        startTime: liveStartTime,
        verified: execResult.verified,
      };
    }
  }

  private updateBoundedHistory(
    processes: ProcessInfo[],
    timestampIso: string,
    timestampMs: number,
    resetKeys: Set<string>
  ): void {
    const liveByPid = new Map<number, ProcessInfo>();
    for (const proc of processes) {
      liveByPid.set(proc.pid, proc);
    }

    // Prune pinned inspected PIDs that exited or changed startTime (PID reuse)
    for (const [pinnedPid, pinnedStartTime] of this.inspectedHistoryPids) {
      const live = liveByPid.get(pinnedPid);
      if (!live || (pinnedStartTime !== null && live.startTime !== pinnedStartTime)) {
        this.inspectedHistoryPids.delete(pinnedPid);
      }
    }

    let candidates: ProcessInfo[];
    if (processes.length <= this.maxHistoryProcesses) {
      candidates = processes;
    } else {
      const pinnedCandidates: ProcessInfo[] = [];
      const pinnedPidSet = new Set<number>();
      for (const [pinnedPid] of this.inspectedHistoryPids) {
        const live = liveByPid.get(pinnedPid);
        if (!live || pinnedPidSet.has(live.pid)) continue;
        if (pinnedCandidates.length >= this.maxHistoryProcesses) break;
        pinnedCandidates.push(live);
        pinnedPidSet.add(live.pid);
      }

      const remainingSlots = Math.max(0, this.maxHistoryProcesses - pinnedCandidates.length);
      const unpinnedSorted = processes
        .filter((proc) => !pinnedPidSet.has(proc.pid))
        .sort((a, b) => {
          const cpuDiff = (b.cpuUsagePercent ?? -1) - (a.cpuUsagePercent ?? -1);
          if (cpuDiff !== 0) return cpuDiff;
          const memDiff = (b.workingSetBytes ?? -1) - (a.workingSetBytes ?? -1);
          if (memDiff !== 0) return memDiff;
          return a.pid - b.pid;
        })
        .slice(0, remainingSlots);

      candidates = [...pinnedCandidates, ...unpinnedSorted];
    }

    const activeKeys = new Set<string>();
    const activePidKeys = new Map<number, string>();

    for (const proc of candidates) {
      const key = makeProcessHistoryKey(proc.pid, proc.startTime, proc.name);
      activeKeys.add(key);
      activePidKeys.set(proc.pid, key);
    }

    for (const existingKey of Array.from(this.processHistory.keys())) {
      if (!activeKeys.has(existingKey) || resetKeys.has(existingKey)) {
        this.processHistory.delete(existingKey);
      }
    }

    this.pidToHistoryKey.clear();
    for (const [pid, key] of activePidKeys) {
      this.pidToHistoryKey.set(pid, key);
    }

    for (const proc of candidates) {
      const key = makeProcessHistoryKey(proc.pid, proc.startTime, proc.name);
      const sample: ProcessResourceHistorySample = {
        timestamp: timestampIso,
        timestampMs,
        cpuUsagePercent: proc.cpuUsagePercent,
        workingSetBytes: proc.workingSetBytes,
        privateBytes: proc.privateBytes,
        memoryPercent: proc.memoryPercent,
        threadCount: proc.threadCount,
      };

      let record = this.processHistory.get(key);
      if (!record) {
        record = {
          historyKey: key,
          pid: proc.pid,
          processName: proc.name,
          executablePath: proc.executablePath,
          startTime: proc.startTime,
          samples: [sample],
        };
        this.processHistory.set(key, record);
      } else {
        record.processName = proc.name;
        if (proc.executablePath !== null) {
          record.executablePath = proc.executablePath;
        }
        record.samples.push(sample);
        if (record.samples.length > this.maxHistorySamplesPerProcess) {
          record.samples.splice(0, record.samples.length - this.maxHistorySamplesPerProcess);
        }
      }
    }
  }

  private async collectSnapshot(): Promise<ProcessDiscoverySnapshot> {
    const logicalCores = Math.max(1, this.getLogicalCores());
    const rawTotalMemory = this.getTotalMemoryBytes();
    const totalMemoryBytes =
      Number.isFinite(rawTotalMemory) && rawTotalMemory > 0 ? Math.round(rawTotalMemory) : null;

    const psResult = await this.queryProcesses();

    if (!psResult.ok || !psResult.data) {
      const code = psResult.code;
      const message = psResult.message ?? 'Process discovery query failed.';
      if (code && code !== 'WINDOWS_ONLY') {
        this.logger?.warn('processes', `Process discovery unavailable (${code}): ${message}`);
      }
      return {
        available: false,
        running: false,
        runtime: 'electron',
        collectedAt: null,
        reason: message,
        error: code === 'WINDOWS_ONLY' ? null : message,
        warnings: [],
        cpuBasis: 'normalized-logical-cores',
        logicalCores,
        totalMemoryBytes,
        processCount: 0,
        applicationCount: 0,
        baselineEstablished: this.hasCompletedBaseline,
        historyTrackedProcesses: this.processHistory.size,
        maxHistorySamplesPerProcess: this.maxHistorySamplesPerProcess,
        processes: [],
        applications: [],
      };
    }

    const capturedAtMs = this.now();
    const collectedAt =
      cleanString(psResult.data.capturedAt) ?? new Date(capturedAtMs).toISOString();

    const warnings: string[] = [];
    if (Array.isArray(psResult.data.warnings)) {
      for (const item of psResult.data.warnings) {
        const msg = cleanString(item);
        if (msg) warnings.push(msg);
      }
    }

    const rawList = Array.isArray(psResult.data.processes) ? psResult.data.processes : [];
    const oraclePids = this.getOraclePids();
    const nextBaselines = new Map<number, CpuBaselineEntry>();
    const nextIdentities = new Map<number, InspectedProcessIdentity>();
    const resetHistoryKeys = new Set<string>();
    const processes: ProcessInfo[] = [];

    for (const raw of rawList) {
      const pid = cleanNonNegativeInt(raw?.p);
      const name = cleanString(raw?.n);
      if (pid === null || !name) continue;

      const parentPid = cleanNonNegativeInt(raw?.pp);
      const executablePath = cleanString(raw?.ep);
      const workingSetBytes = cleanNonNegativeInt(raw?.ws);
      const privateBytes = cleanNonNegativeInt(raw?.pm);
      const cpuTimeMs = cleanNonNegativeFloat(raw?.ct);
      const threadCount = cleanNonNegativeInt(raw?.tc);
      const sessionId = cleanNonNegativeInt(raw?.si);
      const startTime = cleanString(raw?.st);
      const windowTitle = cleanString(raw?.wt);

      nextIdentities.set(pid, {
        pid,
        name,
        executablePath,
        startTime,
      });

      const memoryPercent =
        workingSetBytes !== null && totalMemoryBytes !== null && totalMemoryBytes > 0
          ? clampPercentage((workingSetBytes / totalMemoryBytes) * 100)
          : null;

      let cpuUsagePercent: number | null = null;
      if (cpuTimeMs !== null) {
        const prev = this.baselines.get(pid);
        if (prev) {
          const sameStartTime = prev.startTime === startTime;
          const sameName = prev.name.toLowerCase() === name.toLowerCase();
          const elapsedWallMs = capturedAtMs - prev.capturedAtMs;
          const deltaCpuMs = cpuTimeMs - prev.cpuTimeMs;

          if (sameStartTime && sameName && elapsedWallMs > 0 && deltaCpuMs >= 0) {
            const pct = (deltaCpuMs / (elapsedWallMs * logicalCores)) * 100;
            cpuUsagePercent = clampPercentage(pct);
          } else if (deltaCpuMs < 0) {
            resetHistoryKeys.add(makeProcessHistoryKey(pid, startTime, name));
          }
        }

        nextBaselines.set(pid, {
          cpuTimeMs,
          capturedAtMs,
          startTime,
          name,
        });
      }

      const protection = classifyProcessProtection({
        pid,
        name,
        executablePath,
        sessionId,
        oraclePids,
      });

      processes.push({
        pid,
        parentPid,
        name,
        executablePath,
        workingSetBytes,
        privateBytes,
        memoryPercent,
        cpuTimeMs,
        cpuUsagePercent,
        threadCount,
        sessionId,
        startTime,
        windowTitle,
        isProtected: protection.isProtected,
        protectionReason: protection.protectionReason,
        isOracleProcess: protection.isOracleProcess,
      });
    }

    this.baselines.clear();
    for (const [pid, entry] of nextBaselines) {
      this.baselines.set(pid, entry);
    }

    this.lastInspectedIdentities.clear();
    for (const [pid, ident] of nextIdentities) {
      this.lastInspectedIdentities.set(pid, ident);
    }

    this.updateBoundedHistory(processes, collectedAt, capturedAtMs, resetHistoryKeys);
    const applications = groupProcessesByApplication(processes, totalMemoryBytes);

    const baselineEstablished = this.hasCompletedBaseline;
    this.hasCompletedBaseline = true;

    return {
      available: true,
      running: true,
      runtime: 'electron',
      collectedAt,
      error: null,
      warnings,
      cpuBasis: 'normalized-logical-cores',
      logicalCores,
      totalMemoryBytes,
      processCount: processes.length,
      applicationCount: applications.length,
      baselineEstablished,
      historyTrackedProcesses: this.processHistory.size,
      maxHistorySamplesPerProcess: this.maxHistorySamplesPerProcess,
      processes,
      applications,
    };
  }
}
