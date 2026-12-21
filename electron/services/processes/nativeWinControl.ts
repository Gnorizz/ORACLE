import { createRequire } from 'node:module';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ProcessTerminationCode, ProcessTerminationMode } from '../../../src/types/oracle';
import { MAX_EXECUTABLE_PATH_LENGTH, MAX_PROCESS_PID } from '../../security/validators.js';

export interface NativeProcessTerminationRequest {
  pid: number;
  mode: ProcessTerminationMode;
  expectedStartTimeMs: number;
  expectedExecutablePath: string | null;
  timeoutMs: number;
  creationTimeToleranceMs?: number;
}

export interface NativeProcessTerminationResult {
  ok: boolean;
  code: ProcessTerminationCode;
  message: string;
  verified: boolean;
  handlePinned: boolean;
  executablePath: string | null;
  actualStartTimeMs: number | null;
  closedWindowCount: number;
  win32Error: number | null;
}

export type NativeProcessTerminationExecutor = (
  request: NativeProcessTerminationRequest
) => Promise<NativeProcessTerminationResult>;

export interface NativeAddonResolverOptions {
  isPackaged?: boolean;
  appPath?: string | null;
  resourcesPath?: string | null;
  moduleDir?: string;
}

export interface RawNativeTerminationOutput {
  ok: boolean;
  code: string;
  message: string;
  verified: boolean;
  handlePinned: boolean;
  executablePath: string | null;
  actualStartTimeMs: number | null;
  closedWindowCount: number;
  win32Error: number;
}

export interface RawNativeAddon {
  terminateVerifiedProcess: (options: {
    pid: number;
    mode: ProcessTerminationMode;
    expectedStartTimeMs: number;
    expectedExecutablePath: string | null;
    timeoutMs: number;
    creationTimeToleranceMs?: number;
  }) => Promise<RawNativeTerminationOutput> | RawNativeTerminationOutput;
}

export interface NativeAddonExecutionTestHooks {
  loadAddon?: () => { addon: RawNativeAddon | null; error: string | null };
  platform?: NodeJS.Platform;
}

const NATIVE_ADDON_FILENAME = 'oracle_win_process_control.node';

const VALID_NATIVE_CODES = new Set<ProcessTerminationCode>([
  'TERMINATED',
  'CLOSE_REQUEST_SENT',
  'WINDOWS_ONLY',
  'REINSPECTION_FAILED',
  'PROCESS_NOT_FOUND',
  'IDENTITY_MISMATCH',
  'ACCESS_DENIED',
  'TIMEOUT',
  'EXEC_FAILED',
]);

let cachedAddon: RawNativeAddon | null | undefined;
let cachedLoadError: string | null = null;

function readElectronRuntimeContext(): {
  isPackaged: boolean;
  appPath: string | null;
  resourcesPath: string | null;
} {
  let isPackaged = false;
  let appPath: string | null = null;
  const resourcesPath =
    typeof process.resourcesPath === 'string' && process.resourcesPath.length > 0
      ? process.resourcesPath
      : null;

  if (typeof process.versions?.electron === 'string') {
    try {
      const req = createRequire(import.meta.url);
      const electronModule = req('electron') as {
        app?: { isPackaged?: boolean; getAppPath?: () => string };
      };
      if (electronModule?.app) {
        isPackaged = Boolean(electronModule.app.isPackaged);
        if (typeof electronModule.app.getAppPath === 'function') {
          const candidate = electronModule.app.getAppPath();
          if (typeof candidate === 'string' && candidate.length > 0) {
            appPath = candidate;
          }
        }
      }
    } catch {
      // Fail closed if Electron runtime metadata cannot be read; never fall back to CWD.
      isPackaged = resourcesPath !== null;
    }
  }

  return { isPackaged, appPath, resourcesPath };
}

function inferProjectRootFromModuleDir(moduleDir: string): string {
  const normalized = path.resolve(moduleDir);
  const segments = normalized.split(path.sep);
  if (segments.includes('dist-electron')) {
    return path.resolve(normalized, '../../../..');
  }
  return path.resolve(normalized, '../../..');
}

/**
 * Resolves candidate paths for oracle_win_process_control.node strictly from
 * trusted application locations. Packaged mode checks ONLY the exact
 * app.asar.unpacked location emitted by electron-builder.
 */
export function resolveNativeAddonCandidates(
  options: NativeAddonResolverOptions = {}
): string[] {
  const runtime = readElectronRuntimeContext();
  const isPackaged = options.isPackaged ?? runtime.isPackaged;
  const resourcesPath =
    options.resourcesPath !== undefined ? options.resourcesPath : runtime.resourcesPath;
  const candidates: string[] = [];

  if (isPackaged) {
    if (typeof resourcesPath === 'string' && resourcesPath.length > 0) {
      const resolvedResources = path.resolve(resourcesPath);
      candidates.push(
        path.join(
          resolvedResources,
          'app.asar.unpacked',
          'electron',
          'native',
          'win-process-control',
          'build',
          'Release',
          NATIVE_ADDON_FILENAME
        )
      );
    }
    return candidates;
  }

  const appPath = options.appPath !== undefined ? options.appPath : runtime.appPath;
  const moduleDir =
    options.moduleDir ?? path.dirname(fileURLToPath(import.meta.url));
  const trustedRoot =
    typeof appPath === 'string' && appPath.length > 0
      ? path.resolve(appPath)
      : inferProjectRootFromModuleDir(moduleDir);

  candidates.push(
    path.join(
      trustedRoot,
      'electron',
      'native',
      'win-process-control',
      'build',
      'Release',
      NATIVE_ADDON_FILENAME
    ),
    path.join(
      trustedRoot,
      'electron',
      'native',
      'win-process-control',
      'build',
      'Debug',
      NATIVE_ADDON_FILENAME
    )
  );

  return Array.from(new Set(candidates));
}

function loadNativeAddon(): { addon: RawNativeAddon | null; error: string | null } {
  if (cachedAddon !== undefined) {
    return { addon: cachedAddon, error: cachedLoadError };
  }

  const req = createRequire(import.meta.url);
  const candidates = resolveNativeAddonCandidates();
  const errors: string[] = [];

  for (const candidate of candidates) {
    if (!existsSync(candidate)) {
      continue;
    }
    try {
      const loaded = req(candidate) as Partial<RawNativeAddon>;
      if (loaded && typeof loaded.terminateVerifiedProcess === 'function') {
        cachedAddon = loaded as RawNativeAddon;
        cachedLoadError = null;
        return { addon: cachedAddon, error: null };
      }
      errors.push(`${candidate}: missing terminateVerifiedProcess export`);
    } catch (err) {
      errors.push(`${candidate}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  cachedAddon = null;
  cachedLoadError =
    errors.length > 0
      ? `Native Windows process-control addon could not be loaded (${errors.join('; ')}).`
      : 'Native Windows process-control addon binary (oracle_win_process_control.node) is not built or packaged at the expected application location. Build it on Windows via "npm run electron:rebuild:native".';
  return { addon: null, error: cachedLoadError };
}

export function resetNativeAddonCacheForTest(): void {
  cachedAddon = undefined;
  cachedLoadError = null;
}

function makeBridgeFailure(message: string, code: ProcessTerminationCode = 'EXEC_FAILED'): NativeProcessTerminationResult {
  return {
    ok: false,
    code,
    message,
    verified: false,
    handlePinned: false,
    executablePath: null,
    actualStartTimeMs: null,
    closedWindowCount: 0,
    win32Error: null,
  };
}

export async function executeNativeHandlePinnedTermination(
  request: NativeProcessTerminationRequest,
  testHooks?: NativeAddonExecutionTestHooks
): Promise<NativeProcessTerminationResult> {
  const effectivePlatform = testHooks?.platform ?? process.platform;
  if (effectivePlatform !== 'win32') {
    return makeBridgeFailure(
      'Handle-pinned process termination is supported only on Windows.',
      'WINDOWS_ONLY'
    );
  }

  if (
    !Number.isInteger(request.pid) ||
    request.pid <= 0 ||
    request.pid === 4 ||
    request.pid > MAX_PROCESS_PID
  ) {
    return makeBridgeFailure(
      `Invalid target PID; expected integer between 1 and ${MAX_PROCESS_PID} (excluding PID 4).`,
      'EXEC_FAILED'
    );
  }

  if (!Number.isFinite(request.expectedStartTimeMs) || request.expectedStartTimeMs <= 0) {
    return makeBridgeFailure(
      'Valid expected creation timestamp is required before pinning a process handle.',
      'IDENTITY_MISMATCH'
    );
  }

  if (
    typeof request.expectedExecutablePath !== 'string' ||
    request.expectedExecutablePath.length > MAX_EXECUTABLE_PATH_LENGTH ||
    request.expectedExecutablePath.includes('\0') ||
    request.expectedExecutablePath.trim().length === 0
  ) {
    return makeBridgeFailure(
      'Valid verified executable path without NUL characters (<= 32,768 UTF-16 code units) is required before pinning a process handle.',
      'IDENTITY_MISMATCH'
    );
  }

  const { addon, error } = testHooks?.loadAddon ? testHooks.loadAddon() : loadNativeAddon();
  if (!addon || typeof addon.terminateVerifiedProcess !== 'function') {
    // Fail closed: never fall back to PID-only taskkill.exe or PowerShell termination.
    return makeBridgeFailure(
      error ??
        'Native handle-pinned process-control helper is unavailable; refusing unsafe PID-only fallback.',
      'EXEC_FAILED'
    );
  }

  try {
    const raw = await Promise.resolve(
      addon.terminateVerifiedProcess({
        pid: request.pid,
        mode: request.mode,
        expectedStartTimeMs: request.expectedStartTimeMs,
        expectedExecutablePath: request.expectedExecutablePath,
        timeoutMs: request.timeoutMs,
        creationTimeToleranceMs: request.creationTimeToleranceMs ?? 1000,
      })
    );

    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
      return makeBridgeFailure(
        'Native process-control addon returned a malformed response structure.',
        'EXEC_FAILED'
      );
    }

    if (
      typeof raw.ok !== 'boolean' ||
      typeof raw.code !== 'string' ||
      typeof raw.verified !== 'boolean' ||
      typeof raw.handlePinned !== 'boolean'
    ) {
      return makeBridgeFailure(
        'Native process-control addon response is missing required verification fields.',
        'EXEC_FAILED'
      );
    }

    if (!VALID_NATIVE_CODES.has(raw.code as ProcessTerminationCode)) {
      return makeBridgeFailure(
        `Native process-control addon returned an unrecognised result code ("${raw.code}").`,
        'EXEC_FAILED'
      );
    }

    const mappedCode = raw.code as ProcessTerminationCode;
    const executablePath =
      typeof raw.executablePath === 'string' && raw.executablePath.trim().length > 0
        ? raw.executablePath
        : null;
    const actualStartTimeMs =
      typeof raw.actualStartTimeMs === 'number' &&
      Number.isFinite(raw.actualStartTimeMs) &&
      raw.actualStartTimeMs > 0
        ? raw.actualStartTimeMs
        : null;
    const closedWindowCount =
      typeof raw.closedWindowCount === 'number' &&
      Number.isFinite(raw.closedWindowCount) &&
      Number.isInteger(raw.closedWindowCount) &&
      raw.closedWindowCount >= 0
        ? raw.closedWindowCount
        : 0;
    const win32Error =
      typeof raw.win32Error === 'number' && Number.isFinite(raw.win32Error) && raw.win32Error > 0
        ? raw.win32Error
        : null;
    const message =
      typeof raw.message === 'string' && raw.message.trim().length > 0
        ? raw.message
        : 'Native process-control call completed.';

    // For successful outcomes (TERMINATED or CLOSE_REQUEST_SENT), strictly require
    // handle pinning, verified identity, non-empty executable path, valid start time,
    // and (for CLOSE_REQUEST_SENT) at least one window receiving WM_CLOSE.
    if (raw.ok) {
      if (mappedCode !== 'TERMINATED' && mappedCode !== 'CLOSE_REQUEST_SENT') {
        return makeBridgeFailure(
          `Native process-control addon reported inconsistent ok=true with code "${mappedCode}".`,
          'EXEC_FAILED'
        );
      }
      if (!raw.verified || !raw.handlePinned) {
        return makeBridgeFailure(
          `Native process-control addon reported "${mappedCode}" without both verified=true and handlePinned=true; failing closed.`,
          'EXEC_FAILED'
        );
      }
      if (executablePath === null) {
        return makeBridgeFailure(
          `Native process-control addon reported "${mappedCode}" without a non-empty verified executable path; failing closed.`,
          'EXEC_FAILED'
        );
      }
      if (actualStartTimeMs === null) {
        return makeBridgeFailure(
          `Native process-control addon reported "${mappedCode}" without a valid positive actualStartTimeMs; failing closed.`,
          'EXEC_FAILED'
        );
      }
      if (
        mappedCode === 'CLOSE_REQUEST_SENT' &&
        (typeof raw.closedWindowCount !== 'number' ||
          !Number.isInteger(raw.closedWindowCount) ||
          raw.closedWindowCount <= 0)
      ) {
        return makeBridgeFailure(
          'Native process-control addon reported CLOSE_REQUEST_SENT without a positive integer closedWindowCount; failing closed.',
          'EXEC_FAILED'
        );
      }
      return {
        ok: true,
        code: mappedCode,
        message,
        verified: true,
        handlePinned: true,
        executablePath,
        actualStartTimeMs,
        closedWindowCount,
        win32Error,
      };
    }

    if (mappedCode === 'TERMINATED' || mappedCode === 'CLOSE_REQUEST_SENT') {
      return makeBridgeFailure(
        `Native process-control addon reported contradictory ok=false with success code "${mappedCode}"; failing closed.`,
        'EXEC_FAILED'
      );
    }

    return {
      ok: false,
      code: mappedCode,
      message,
      verified: raw.verified,
      handlePinned: raw.handlePinned,
      executablePath,
      actualStartTimeMs,
      closedWindowCount,
      win32Error,
    };
  } catch (err) {
    return makeBridgeFailure(
      err instanceof Error
        ? `Native handle-pinned process termination failed: ${err.message}`
        : 'Native handle-pinned process termination failed unexpectedly.',
      'EXEC_FAILED'
    );
  }
}
