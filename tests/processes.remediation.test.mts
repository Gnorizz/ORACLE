import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { DatabaseShutdownError, ShutdownCoordinator } from '../electron/main/shutdown.js';
import {
  assertProcessPid,
  assertProcessTerminationRequest,
  MAX_EXECUTABLE_PATH_LENGTH,
  MAX_PROCESS_PID,
} from '../electron/security/validators.js';
import {
  classifyProcessProtection,
  normalizeExecutablePath,
  ProcessMonitorService,
  PROTECTED_WINDOWS_CRITICAL_NAMES,
  type NativeProcessTerminationRequest,
  type NativeProcessTerminationResult,
} from '../electron/services/processes/index.js';
import {
  executeNativeHandlePinnedTermination,
  resetNativeAddonCacheForTest,
  resolveNativeAddonCandidates,
  type RawNativeAddon,
  type RawNativeTerminationOutput,
} from '../electron/services/processes/nativeWinControl.js';
import { ProcessDetailPanel } from '../src/modules/processes/ProcessDetailPanel';
import {
  getTerminationFeedbackHeading,
  getTerminationFeedbackStyle,
  getTerminationToastLevel,
  TerminationFeedbackBanner,
} from '../src/modules/processes/ProcessesModule';
import { ProcessHistoryChart } from '../src/modules/processes/ProcessHistoryChart';
import {
  buildProcessHistoryChartPoints,
  computeHistoryTimeDomain,
  ProcessSnapshotCoordinator,
  resolveProcessHistoryViewState,
} from '../src/modules/processes/processUtils';
import { oracleClient } from '../src/services/oracleClient';
import type {
  ProcessDiscoverySnapshot,
  ProcessesNavigationContext,
  ProcessHistoryResult,
  ProcessInfo,
  ProcessResourceHistorySample,
  ProcessTerminationResult,
} from '../src/types/oracle';

function buildMinimalPeBuffer(options?: {
  dosSignature?: [number, number];
  eLfanew?: number;
  peSignature?: [number, number, number, number];
  machine?: number;
  numberOfSections?: number;
  sizeOfOptionalHeader?: number;
  characteristics?: number;
  optionalHeaderMagic?: number;
  includeSectionTable?: boolean;
  totalSize?: number;
}): Buffer {
  const eLfanew = options?.eLfanew ?? 0x40;
  const numberOfSections = options?.numberOfSections ?? 4;
  const sizeOfOptionalHeader = options?.sizeOfOptionalHeader ?? 0xf0;
  const includeSectionTable = options?.includeSectionTable ?? true;
  const sectionTableBytes = includeSectionTable ? numberOfSections * 40 : 0;
  const minSize = Math.max(64, eLfanew + 24 + sizeOfOptionalHeader + sectionTableBytes);
  const buf = Buffer.alloc(options?.totalSize ?? minSize, 0);

  const [mz0, mz1] = options?.dosSignature ?? [0x4d, 0x5a];
  if (buf.length > 1) {
    buf[0] = mz0;
    buf[1] = mz1;
  }
  if (buf.length >= 64) {
    buf.writeUInt32LE(eLfanew, 0x3c);
  }

  if (eLfanew >= 0 && eLfanew + 24 <= buf.length) {
    const [p0, p1, p2, p3] = options?.peSignature ?? [0x50, 0x45, 0x00, 0x00];
    buf[eLfanew] = p0;
    buf[eLfanew + 1] = p1;
    buf[eLfanew + 2] = p2;
    buf[eLfanew + 3] = p3;
    buf.writeUInt16LE(options?.machine ?? 0x8664, eLfanew + 4);
    buf.writeUInt16LE(numberOfSections, eLfanew + 6);
    buf.writeUInt16LE(sizeOfOptionalHeader, eLfanew + 20);
    // IMAGE_FILE_DLL (0x2000) | IMAGE_FILE_EXECUTABLE_IMAGE (0x0002)
    buf.writeUInt16LE(options?.characteristics ?? 0x2002, eLfanew + 22);

    const optOffset = eLfanew + 24;
    if (sizeOfOptionalHeader >= 2 && optOffset + 2 <= buf.length) {
      buf.writeUInt16LE(options?.optionalHeaderMagic ?? 0x020b, optOffset);
    }
  }

  return buf;
}

function makeRawRow(overrides: {
  p: number;
  n: string;
  ep?: string | null;
  si?: number | null;
  st?: string | null;
  ws?: number;
  ct?: number;
  pp?: number | null;
}) {
  return {
    p: overrides.p,
    pp: overrides.pp ?? 100,
    n: overrides.n,
    ep: overrides.ep === undefined ? `C:\\Apps\\${overrides.n}.exe` : overrides.ep,
    ws: overrides.ws ?? 64 * 1024 * 1024,
    pm: 32 * 1024 * 1024,
    ct: overrides.ct ?? 1000,
    tc: 4,
    si: overrides.si === undefined ? 1 : overrides.si,
    st: overrides.st === undefined ? '2026-12-19T08:00:00.000Z' : overrides.st,
    wt: null,
  };
}

function makeDeferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

test('M2-F01 [Mocked Native]: handle-pinned verification, PID reuse blocking, force & graceful termination', async () => {
  const startIso = '2026-12-19T08:00:00.000Z';
  const startMs = Date.parse(startIso);
  let currentRows = [makeRawRow({ p: 4200, n: 'notepad', ep: 'C:\\Windows\\System32\\notepad.exe', st: startIso })];
  const nativeCalls: NativeProcessTerminationRequest[] = [];
  const auditEvents: Array<{ outcome: string; code: string; mode: string }> = [];

  let mockNativeResult: NativeProcessTerminationResult = {
    ok: true,
    code: 'TERMINATED',
    message: 'Forcibly terminated verified process through its pinned kernel handle.',
    verified: true,
    handlePinned: true,
    executablePath: 'C:\\Windows\\System32\\notepad.exe',
    actualStartTimeMs: startMs,
    closedWindowCount: 0,
    win32Error: null,
  };

  const service = new ProcessMonitorService({
    now: () => Date.parse('2026-12-19T09:00:00.000Z'),
    queryProcesses: async () => ({
      ok: true,
      data: {
        capturedAt: '2026-12-19T09:00:00.000Z',
        processes: currentRows,
        warnings: [],
      },
    }),
    nativeTerminate: async (req) => {
      nativeCalls.push(req);
      return mockNativeResult;
    },
    auditLog: (entry) => {
      auditEvents.push({ outcome: entry.outcome, code: entry.code, mode: entry.mode });
    },
  });

  await service.getSnapshot();

  // 1. Force termination passes main-process-recorded startTimeMs and path to handle-pinned executor
  const forceResult = await service.terminateForce({
    pid: 4200,
    confirmed: true,
    expectedStartTime: startIso,
    expectedName: 'notepad',
    expectedExecutablePath: 'C:\\Windows\\System32\\notepad.exe',
  });
  assert.equal(forceResult.ok, true);
  assert.equal(forceResult.code, 'TERMINATED');
  assert.equal(forceResult.verified, true);
  assert.equal(nativeCalls.length, 1);
  assert.equal(nativeCalls[0].pid, 4200);
  assert.equal(nativeCalls[0].mode, 'force');
  assert.equal(nativeCalls[0].expectedStartTimeMs, startMs);
  assert.equal(nativeCalls[0].expectedExecutablePath, 'C:\\Windows\\System32\\notepad.exe');

  // 2. Refresh baseline and verify PID reuse reported by pinned native handle rejects cleanly
  currentRows = [makeRawRow({ p: 4300, n: 'worker', ep: 'C:\\Apps\\worker.exe', st: startIso })];
  await service.getSnapshot();
  mockNativeResult = {
    ok: false,
    code: 'IDENTITY_MISMATCH',
    message: 'Pinned process handle creation time does not match inspected baseline.',
    verified: false,
    handlePinned: true,
    executablePath: 'C:\\Apps\\other.exe',
    actualStartTimeMs: startMs + 60_000,
    closedWindowCount: 0,
    win32Error: null,
  };

  const reuseResult = await service.terminateForce({
    pid: 4300,
    confirmed: true,
    expectedStartTime: startIso,
    expectedName: 'worker',
    expectedExecutablePath: 'C:\\Apps\\worker.exe',
  });
  assert.equal(reuseResult.ok, false);
  assert.equal(reuseResult.outcome, 'rejected');
  assert.equal(reuseResult.code, 'IDENTITY_MISMATCH');
  assert.equal(reuseResult.verified, false);
  assert.equal(nativeCalls.length, 2);

  // 3. Graceful close failure never escalates automatically to force termination
  await service.getSnapshot();
  mockNativeResult = {
    ok: false,
    code: 'EXEC_FAILED',
    message: 'No closable top-level window belongs to this verified process; graceful termination cannot proceed without forcing termination.',
    verified: true,
    handlePinned: true,
    executablePath: 'C:\\Apps\\worker.exe',
    actualStartTimeMs: startMs,
    closedWindowCount: 0,
    win32Error: null,
  };

  const gracefulFail = await service.terminateGraceful({
    pid: 4300,
    confirmed: true,
    expectedStartTime: startIso,
    expectedName: 'worker',
    expectedExecutablePath: 'C:\\Apps\\worker.exe',
  });
  assert.equal(gracefulFail.ok, false);
  assert.equal(gracefulFail.code, 'EXEC_FAILED');
  assert.equal(gracefulFail.mode, 'graceful');
  assert.equal(nativeCalls.length, 3);
  assert.equal(nativeCalls[2].mode, 'graceful');
  assert.ok(auditEvents.some((e) => e.code === 'IDENTITY_MISMATCH' && e.outcome === 'rejected'));
});

test('M2-F01 [Native Guard & Source Contract]: fail-closed on non-Windows and C++ handle RAII + WM_CLOSE structure', async () => {
  resetNativeAddonCacheForTest();
  if (process.platform !== 'win32') {
    const res = await executeNativeHandlePinnedTermination({
      pid: 1234,
      mode: 'force',
      expectedStartTimeMs: Date.now() - 10_000,
      expectedExecutablePath: 'C:\\Apps\\demo.exe',
      timeoutMs: 5000,
    });
    assert.equal(res.ok, false);
    assert.equal(res.code, 'WINDOWS_ONLY');
  }

  const cppSource = fs.readFileSync(
    path.join(process.cwd(), 'electron/native/win-process-control/src/win_process_control.cc'),
    'utf8'
  );
  assert.match(cppSource, /\bclass ScopedHandle\b/);
  assert.match(cppSource, /\bCloseHandle\s*\(/);
  assert.match(cppSource, /\bOpenProcess\s*\(/);
  assert.match(cppSource, /\bGetProcessTimes\s*\(/);
  assert.match(cppSource, /\bQueryFullProcessImageNameW\s*\(/);
  assert.match(cppSource, /\bTerminateProcess\s*\(/);
  assert.match(cppSource, /\bEnumWindows\s*\(/);
  assert.match(cppSource, /\bGetWindowThreadProcessId\s*\(/);
  assert.match(cppSource, /\bSendMessageTimeoutW\s*\([^)]*\bWM_CLOSE\b/);

  const serviceSource = fs.readFileSync(
    path.join(process.cwd(), 'electron/services/processes/index.ts'),
    'utf8'
  );
  assert.doesNotMatch(serviceSource, /taskkill\.exe/);
});

test('M2-F03: protects Windows interactive shell/security hosts across sessions while avoiding overprotection', () => {
  const requiredProtected = [
    'explorer',
    'ShellExperienceHost',
    'StartMenuExperienceHost',
    'SearchHost',
    'SearchApp',
    'LockApp',
    'LogonUI',
    'TextInputHost',
    'SmartScreen',
    'CredentialUIBroker',
    'SecurityHealthSystray',
    'consent',
  ];

  for (const name of requiredProtected) {
    assert.equal(
      PROTECTED_WINDOWS_CRITICAL_NAMES.has(name.toLowerCase()),
      true,
      `Expected ${name} to be in PROTECTED_WINDOWS_CRITICAL_NAMES`
    );

    for (const sessionId of [1, 2]) {
      const result = classifyProcessProtection({
        pid: 1500 + sessionId,
        name: `${name}.exe`,
        executablePath: `C:\\Windows\\SystemApps\\${name}.exe`,
        sessionId,
        oraclePids: new Set([99999]),
      });
      assert.equal(result.isProtected, true, `${name} in session ${sessionId} must be protected`);
      assert.equal(result.isOracleProcess, false);
    }
  }

  // Session 0 protection
  const session0 = classifyProcessProtection({
    pid: 900,
    name: 'custom_service',
    executablePath: 'C:\\Program Files\\Vendor\\service.exe',
    sessionId: 0,
    oraclePids: new Set(),
  });
  assert.equal(session0.isProtected, true);

  // Conservative protection when both session and executable identity are withheld
  const unknownMetadata = classifyProcessProtection({
    pid: 901,
    name: 'restricted_proc',
    executablePath: null,
    sessionId: null,
    oraclePids: new Set(),
  });
  assert.equal(unknownMetadata.isProtected, true);

  // Restricted session for System32 binary
  const restrictedSystem32 = classifyProcessProtection({
    pid: 902,
    name: 'tool',
    executablePath: 'C:\\Windows\\System32\\tool.exe',
    sessionId: null,
    oraclePids: new Set(),
  });
  assert.equal(restrictedSystem32.isProtected, true);

  // Ordinary interactive user applications remain manageable (not overprotected)
  const notepadSession1 = classifyProcessProtection({
    pid: 2001,
    name: 'notepad',
    executablePath: 'C:\\Windows\\System32\\notepad.exe',
    sessionId: 1,
    oraclePids: new Set(),
  });
  assert.equal(notepadSession1.isProtected, false);

  const chromeSession1 = classifyProcessProtection({
    pid: 2002,
    name: 'chrome',
    executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    sessionId: 1,
    oraclePids: new Set(),
  });
  assert.equal(chromeSession1.isProtected, false);

  const customSession1NoPath = classifyProcessProtection({
    pid: 2003,
    name: 'usertool',
    executablePath: null,
    sessionId: 1,
    oraclePids: new Set(),
  });
  assert.equal(customSession1NoPath.isProtected, false);
});

test('M2-F04: mandatory main-process baseline cannot be bypassed with expectedStartTime', async () => {
  const startIso = '2026-12-19T08:00:00.000Z';
  let currentRows = [makeRawRow({ p: 7777, n: 'userapp', st: startIso })];
  let nativeInvokeCount = 0;

  const service = new ProcessMonitorService({
    queryProcesses: async () => ({
      ok: true,
      data: {
        capturedAt: '2026-12-19T09:00:00.000Z',
        processes: currentRows,
        warnings: [],
      },
    }),
    nativeTerminate: async () => {
      nativeInvokeCount += 1;
      return {
        ok: true,
        code: 'TERMINATED',
        message: 'Terminated',
        verified: true,
        handlePinned: true,
        executablePath: 'C:\\Apps\\userapp.exe',
        actualStartTimeMs: Date.parse(startIso),
        closedWindowCount: 0,
        win32Error: null,
      };
    },
  });

  // 1. Supplying expectedStartTime WITHOUT prior getSnapshot() baseline must reject
  const bypassAttempt = await service.terminateForce({
    pid: 7777,
    confirmed: true,
    expectedStartTime: startIso,
    expectedName: 'userapp',
    expectedExecutablePath: 'C:\\Apps\\userapp.exe',
  });
  assert.equal(bypassAttempt.ok, false);
  assert.equal(bypassAttempt.outcome, 'rejected');
  assert.equal(bypassAttempt.code, 'REINSPECTION_FAILED');
  assert.equal(nativeInvokeCount, 0);

  // 2. Recorded baseline missing startTime must reject
  currentRows = [makeRawRow({ p: 7778, n: 'nostart', st: null })];
  await service.getSnapshot();
  const missingStartAttempt = await service.terminateForce({
    pid: 7778,
    confirmed: true,
    expectedStartTime: null,
  });
  assert.equal(missingStartAttempt.ok, false);
  assert.equal(missingStartAttempt.outcome, 'rejected');
  assert.equal(missingStartAttempt.code, 'IDENTITY_MISMATCH');
  assert.equal(nativeInvokeCount, 0);

  // 3. Identity changed between discovery and reinspection must reject
  currentRows = [makeRawRow({ p: 7779, n: 'changedapp', st: startIso })];
  await service.getSnapshot();
  currentRows = [makeRawRow({ p: 7779, n: 'changedapp', st: '2026-12-19T08:05:00.000Z' })];
  const changedAttempt = await service.terminateForce({
    pid: 7779,
    confirmed: true,
    expectedStartTime: startIso,
  });
  assert.equal(changedAttempt.ok, false);
  assert.equal(changedAttempt.outcome, 'rejected');
  assert.equal(changedAttempt.code, 'IDENTITY_MISMATCH');
  assert.equal(nativeInvokeCount, 0);

  // 4. Valid recorded baseline + matching reinspection proceeds cleanly
  await service.getSnapshot();
  const validAttempt = await service.terminateForce({
    pid: 7779,
    confirmed: true,
    expectedStartTime: '2026-12-19T08:05:00.000Z',
  });
  assert.equal(validAttempt.ok, true);
  assert.equal(validAttempt.code, 'TERMINATED');
  assert.equal(nativeInvokeCount, 1);
});

test('M2-F02: ProcessHistoryChart header/view state never hangs on Loading history...', () => {
  const baseHistory: ProcessHistoryResult = {
    available: true,
    runtime: 'electron',
    pid: 4001,
    processName: 'node',
    executablePath: 'C:\\Apps\\node.exe',
    startTime: null,
    historyKey: null,
    active: false,
    sampleCount: 0,
    maxSamplesPerProcess: 60,
    samples: [],
  };

  assert.deepEqual(
    resolveProcessHistoryViewState({ isElectron: false, loading: false, error: null, history: null }),
    { status: 'browser-preview', subtitle: 'Requires Windows desktop' }
  );

  assert.deepEqual(
    resolveProcessHistoryViewState({ isElectron: true, loading: true, error: null, history: null }),
    { status: 'loading', subtitle: 'Loading history...' }
  );

  assert.deepEqual(
    resolveProcessHistoryViewState({
      isElectron: true,
      loading: false,
      error: null,
      history: baseHistory,
    }),
    { status: 'inactive', subtitle: '0 / 60 samples · Inactive' }
  );

  assert.deepEqual(
    resolveProcessHistoryViewState({
      isElectron: true,
      loading: false,
      error: null,
      history: { ...baseHistory, active: true, startTime: '2026-12-19T08:00:00.000Z' },
    }),
    { status: 'empty', subtitle: '0 / 60 samples' }
  );

  assert.deepEqual(
    resolveProcessHistoryViewState({
      isElectron: true,
      loading: false,
      error: 'IPC failure',
      history: null,
    }),
    { status: 'error', subtitle: 'History unavailable' }
  );

  assert.deepEqual(
    resolveProcessHistoryViewState({
      isElectron: true,
      loading: false,
      error: null,
      history: { ...baseHistory, active: true, sampleCount: 4, startTime: '2026-12-19T08:00:00.000Z' },
    }),
    { status: 'ready', subtitle: '4 / 60 samples' }
  );

  // SSR render check for browser preview
  const sampleProcess: ProcessInfo = {
    pid: 4001,
    parentPid: 100,
    name: 'node',
    executablePath: 'C:\\Apps\\node.exe',
    workingSetBytes: 50_000_000,
    privateBytes: 40_000_000,
    memoryPercent: 1.5,
    cpuTimeMs: 500,
    cpuUsagePercent: 2.1,
    threadCount: 8,
    sessionId: 1,
    startTime: '2026-12-19T08:00:00.000Z',
    windowTitle: null,
    isProtected: false,
    protectionReason: null,
    isOracleProcess: false,
  };

  const previewHtml = renderToStaticMarkup(
    React.createElement(ProcessHistoryChart, {
      process: sampleProcess,
      snapshotCollectedAt: null,
      isElectron: false,
    })
  );
  assert.match(previewHtml, /Requires Windows desktop/);
  assert.doesNotMatch(previewHtml, /Loading history\.\.\./);
});

test('M2-F05: ProcessSnapshotCoordinator queues and resolves contextual navigation arriving mid-flight', async () => {
  const staleDeferred = makeDeferred<ProcessDiscoverySnapshot>();
  const freshDeferred = makeDeferred<ProcessDiscoverySnapshot>();
  let callCount = 0;

  const appliedSnapshots: string[] = [];
  const resolvedOutcomes: Array<{ pid: number | null; notice: string | null }> = [];

  const coordinator = new ProcessSnapshotCoordinator({
    fetchSnapshot: () => {
      callCount += 1;
      return callCount === 1 ? staleDeferred.promise : freshDeferred.promise;
    },
    isMounted: () => true,
    onRefreshingChange: () => {},
    onLoadingComplete: () => {},
    onSnapshotApplied: (snap) => {
      appliedSnapshots.push(snap.collectedAt ?? 'none');
    },
    onFetchError: (msg) => {
      throw new Error(`Unexpected fetch error: ${msg}`);
    },
    onContextResolved: (res) => {
      resolvedOutcomes.push({
        pid: res.matchedProcess?.pid ?? null,
        notice: res.notice,
      });
    },
  });

  // Start initial snapshot request (in-flight)
  const initialPromise = coordinator.requestSnapshot();
  assert.equal(coordinator.isRequestInFlight(), true);

  // Navigation context arrives while initial request is STILL in flight
  const navContext: ProcessesNavigationContext = {
    source: 'system-alert',
    alertId: 'cpu-high-1',
    alertTitle: 'High CPU PID 2222',
    condition: 'cpu-high',
    sortField: 'cpu',
    viewMode: 'processes',
    targetPid: 2222,
    expectedStartTime: '2026-12-19T08:30:00.000Z',
    expectedName: 'ffmpeg',
    requestedAt: '2026-12-19T09:00:00.000Z',
  };

  await coordinator.enqueueNavigationContext(navContext);
  assert.equal(coordinator.hasPendingRefetch(), true);
  assert.equal(callCount, 1);

  // Initial stale snapshot settles WITHOUT PID 2222 -> must NOT resolve context yet
  staleDeferred.resolve({
    available: true,
    running: true,
    runtime: 'electron',
    collectedAt: '2026-12-19T08:59:55.000Z',
    warnings: [],
    cpuBasis: 'normalized-logical-cores',
    logicalCores: 8,
    totalMemoryBytes: 16_000_000_000,
    processCount: 0,
    applicationCount: 0,
    baselineEstablished: false,
    historyTrackedProcesses: 0,
    maxHistorySamplesPerProcess: 60,
    processes: [],
    applications: [],
  });

  // Flush microtasks so finally() starts snapshot #2
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(resolvedOutcomes.length, 0, 'Stale in-flight snapshot must not consume navigation context');
  assert.equal(callCount, 2, 'Queued fresh snapshot must trigger immediately after in-flight settles');

  // Fresh snapshot arrives with PID 2222
  freshDeferred.resolve({
    available: true,
    running: true,
    runtime: 'electron',
    collectedAt: '2026-12-19T09:00:01.000Z',
    warnings: [],
    cpuBasis: 'normalized-logical-cores',
    logicalCores: 8,
    totalMemoryBytes: 16_000_000_000,
    processCount: 1,
    applicationCount: 1,
    baselineEstablished: true,
    historyTrackedProcesses: 1,
    maxHistorySamplesPerProcess: 60,
    processes: [
      {
        pid: 2222,
        parentPid: 100,
        name: 'ffmpeg',
        executablePath: 'C:\\Apps\\ffmpeg.exe',
        workingSetBytes: 250_000_000,
        privateBytes: 240_000_000,
        memoryPercent: 1.5,
        cpuTimeMs: 40_000,
        cpuUsagePercent: 62.5,
        threadCount: 12,
        sessionId: 1,
        startTime: '2026-12-19T08:30:00.000Z',
        windowTitle: null,
        isProtected: false,
        protectionReason: null,
        isOracleProcess: false,
      },
    ],
    applications: [],
  });

  await initialPromise;
  assert.deepEqual(appliedSnapshots, ['2026-12-19T08:59:55.000Z', '2026-12-19T09:00:01.000Z']);
  assert.equal(resolvedOutcomes.length, 1);
  assert.equal(resolvedOutcomes[0].pid, 2222);
});

test('M2-F05 [Error During Queued Context]: preserves pending navigation context if stale in-flight request rejects', async () => {
  const staleDeferred = makeDeferred<ProcessDiscoverySnapshot>();
  const freshDeferred = makeDeferred<ProcessDiscoverySnapshot>();
  let callCount = 0;
  let capturedError: string | null = null;
  let resolvedPid: number | null = null;

  const coordinator = new ProcessSnapshotCoordinator({
    fetchSnapshot: () => {
      callCount += 1;
      return callCount === 1 ? staleDeferred.promise : freshDeferred.promise;
    },
    isMounted: () => true,
    onRefreshingChange: () => {},
    onLoadingComplete: () => {},
    onSnapshotApplied: () => {},
    onFetchError: (msg) => {
      capturedError = msg;
    },
    onContextResolved: (res) => {
      resolvedPid = res.matchedProcess?.pid ?? null;
    },
  });

  const initialPromise = coordinator.requestSnapshot();
  await coordinator.enqueueNavigationContext({
    source: 'overview-alert',
    sortField: 'memory',
    viewMode: 'processes',
    targetPid: 3333,
    expectedStartTime: '2026-12-19T08:40:00.000Z',
    expectedName: 'python',
    requestedAt: '2026-12-19T09:00:00.000Z',
  });

  staleDeferred.reject(new Error('Transient query failure'));
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(capturedError, 'Transient query failure');
  assert.equal(resolvedPid, null);
  assert.equal(callCount, 2);

  freshDeferred.resolve({
    available: true,
    running: true,
    runtime: 'electron',
    collectedAt: '2026-12-19T09:00:02.000Z',
    warnings: [],
    cpuBasis: 'normalized-logical-cores',
    logicalCores: 8,
    totalMemoryBytes: 16_000_000_000,
    processCount: 1,
    applicationCount: 1,
    baselineEstablished: true,
    historyTrackedProcesses: 1,
    maxHistorySamplesPerProcess: 60,
    processes: [
      {
        pid: 3333,
        parentPid: 100,
        name: 'python',
        executablePath: 'C:\\Apps\\python.exe',
        workingSetBytes: 128_000_000,
        privateBytes: 120_000_000,
        memoryPercent: 0.8,
        cpuTimeMs: 2000,
        cpuUsagePercent: 12.0,
        threadCount: 4,
        sessionId: 1,
        startTime: '2026-12-19T08:40:00.000Z',
        windowTitle: null,
        isProtected: false,
        protectionReason: null,
        isOracleProcess: false,
      },
    ],
    applications: [],
  });

  await initialPromise;
  assert.equal(resolvedPid, 3333);
});

test('M2-F06 [Chart Axis]: numeric timestamps, gap breaks on pauses, and time domain handling', () => {
  const baseMs = Date.parse('2026-12-19T09:00:00.000Z');
  const samples: ProcessResourceHistorySample[] = [
    { timestamp: new Date(baseMs).toISOString(), timestampMs: baseMs, cpuUsagePercent: 10, workingSetBytes: 100, privateBytes: 80, memoryPercent: 2, threadCount: 2 },
    { timestamp: new Date(baseMs + 5000).toISOString(), timestampMs: baseMs + 5000, cpuUsagePercent: 20, workingSetBytes: 100, privateBytes: 80, memoryPercent: 2.2, threadCount: 2 },
    // 60s pause -> should emit explicit null gap break without fabricating metrics
    { timestamp: new Date(baseMs + 65000).toISOString(), timestampMs: baseMs + 65000, cpuUsagePercent: 30, workingSetBytes: 120, privateBytes: 90, memoryPercent: 2.5, threadCount: 2 },
  ];

  const points = buildProcessHistoryChartPoints(samples);
  assert.equal(points.length, 4);
  assert.equal(points[0].timestampMs, baseMs);
  assert.equal(points[1].timestampMs, baseMs + 5000);
  assert.equal(points[2].isGap, true);
  assert.equal(points[2].cpu, null);
  assert.equal(points[2].memory, null);
  assert.equal(points[3].timestampMs, baseMs + 65000);
  assert.deepEqual(computeHistoryTimeDomain(points), [baseMs, baseMs + 65000]);

  const singleDomain = computeHistoryTimeDomain([points[0]]);
  assert.deepEqual(singleDomain, [baseMs - 1000, baseMs + 1000]);
});

test('M2-F06 [Bounded History]: inspected idle process is retained without exceeding maxHistoryProcesses', async () => {
  let tick = 1000;
  let currentRows = [
    makeRawRow({ p: 10, n: 'busy1', ws: 500_000_000, ct: 1000 }),
    makeRawRow({ p: 20, n: 'busy2', ws: 400_000_000, ct: 1000 }),
    makeRawRow({ p: 30, n: 'busy3', ws: 300_000_000, ct: 1000 }),
    makeRawRow({ p: 40, n: 'idle_inspected', ws: 10_000_000, ct: 100 }),
  ];

  const service = new ProcessMonitorService({
    maxHistoryProcesses: 3,
    maxPinnedHistoryProcesses: 1,
    maxHistorySamplesPerProcess: 10,
    now: () => {
      tick += 5000;
      return tick;
    },
    queryProcesses: async () => ({
      ok: true,
      data: {
        capturedAt: new Date(tick).toISOString(),
        processes: currentRows,
        warnings: [],
      },
    }),
  });

  // Snapshot 1 without inspecting PID 40: lowest-resource PID 40 is outside top 3
  const snap1 = await service.getSnapshot();
  assert.equal(snap1.historyTrackedProcesses, 3);
  assert.equal(service.getHistory(40).active, false);

  // Calling getHistory(40) pinned PID 40 for retention on subsequent snapshots
  currentRows = [
    makeRawRow({ p: 10, n: 'busy1', ws: 500_000_000, ct: 3000 }),
    makeRawRow({ p: 20, n: 'busy2', ws: 400_000_000, ct: 2500 }),
    makeRawRow({ p: 30, n: 'busy3', ws: 300_000_000, ct: 2000 }),
    makeRawRow({ p: 40, n: 'idle_inspected', ws: 10_000_000, ct: 100 }),
  ];
  const snap2 = await service.getSnapshot();
  assert.equal(snap2.historyTrackedProcesses, 3, 'Total tracked processes must still obey strict bound <= 3');

  const idleHistory = service.getHistory(40);
  assert.equal(idleHistory.active, true, 'Inspected idle PID 40 must be retained');
  assert.equal(idleHistory.sampleCount, 1);
  assert.equal(service.getHistory(30).active, false, 'Lowest unpinned PID 30 should be displaced instead');
});

test('M2 Round 2 [Mocked Native]: CLOSE_REQUEST_SENT vs TERMINATED, baseline retention, no escalation, and audit verified path', async () => {
  const startIso = '2026-12-19T08:00:00.000Z';
  const startMs = Date.parse(startIso);
  const discoveryPath = 'C:\\Apps\\Editor.exe';
  const nativeCanonicalPath = 'C:\\Program Files\\Editor\\Editor.exe';
  const currentRows = [makeRawRow({ p: 5100, n: 'Editor', ep: discoveryPath, st: startIso })];
  const calls: NativeProcessTerminationRequest[] = [];
  const audits: Array<{ outcome: string; code: string; verifiedIdentity: string | null }> = [];

  let mockResponse: NativeProcessTerminationResult = {
    ok: true,
    code: 'CLOSE_REQUEST_SENT',
    message: 'Delivered WM_CLOSE close request, exit not yet confirmed.',
    verified: true,
    handlePinned: true,
    executablePath: nativeCanonicalPath,
    actualStartTimeMs: startMs,
    closedWindowCount: 1,
    win32Error: null,
  };

  const service = new ProcessMonitorService({
    now: () => Date.parse('2026-12-19T09:00:00.000Z'),
    queryProcesses: async () => ({
      ok: true,
      data: {
        capturedAt: '2026-12-19T09:00:00.000Z',
        processes: currentRows,
        warnings: [],
      },
    }),
    nativeTerminate: async (req) => {
      calls.push(req);
      return mockResponse;
    },
    auditLog: (entry) => {
      audits.push({
        outcome: entry.outcome,
        code: entry.code,
        verifiedIdentity: entry.verifiedIdentity,
      });
    },
  });

  await service.getSnapshot();

  // 1. Graceful WM_CLOSE delivery without confirmed exit -> CLOSE_REQUEST_SENT, NOT TERMINATED
  const closeReq = await service.terminateGraceful({
    pid: 5100,
    confirmed: true,
    expectedStartTime: startIso,
    expectedName: 'Editor',
    expectedExecutablePath: discoveryPath,
  });
  assert.equal(closeReq.ok, true);
  assert.equal(closeReq.outcome, 'close_requested');
  assert.equal(closeReq.code, 'CLOSE_REQUEST_SENT');
  assert.equal(closeReq.executablePath, nativeCanonicalPath);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].mode, 'graceful');
  assert.equal(audits[0].outcome, 'close_requested');
  assert.equal(audits[0].code, 'CLOSE_REQUEST_SENT');
  assert.equal(audits[0].verifiedIdentity, nativeCanonicalPath);

  // 2. PID tracking & baseline MUST still be retained (no getSnapshot() needed to retry)
  mockResponse = {
    ok: true,
    code: 'TERMINATED',
    message: 'Confirmed exit on pinned handle.',
    verified: true,
    handlePinned: true,
    executablePath: nativeCanonicalPath,
    actualStartTimeMs: startMs,
    closedWindowCount: 1,
    win32Error: null,
  };
  const confirmedExit = await service.terminateGraceful({
    pid: 5100,
    confirmed: true,
    expectedStartTime: startIso,
    expectedName: 'Editor',
    expectedExecutablePath: discoveryPath,
  });
  assert.equal(confirmedExit.ok, true);
  assert.equal(confirmedExit.outcome, 'terminated');
  assert.equal(confirmedExit.code, 'TERMINATED');
  assert.equal(calls.length, 2);
  assert.equal(calls[1].mode, 'graceful');
  assert.equal(audits[1].verifiedIdentity, nativeCanonicalPath);

  // 3. After confirmed TERMINATED, baseline is cleared so a repeat attempt rejects with REINSPECTION_FAILED
  const afterExit = await service.terminateForce({
    pid: 5100,
    confirmed: true,
    expectedStartTime: startIso,
  });
  assert.equal(afterExit.ok, false);
  assert.equal(afterExit.outcome, 'rejected');
  assert.equal(afterExit.code, 'REINSPECTION_FAILED');
  assert.equal(calls.length, 2);

  // 4. Defense-in-depth: unexpected ok:true code without confirmed exit or close_requested fails closed
  await service.getSnapshot();
  mockResponse = {
    ok: true,
    code: 'EXEC_FAILED',
    message: 'Inconsistent native success payload.',
    verified: true,
    handlePinned: true,
    executablePath: nativeCanonicalPath,
    actualStartTimeMs: startMs,
    closedWindowCount: 0,
    win32Error: null,
  };
  const unexpectedOk = await service.terminateGraceful({
    pid: 5100,
    confirmed: true,
    expectedStartTime: startIso,
  });
  assert.equal(unexpectedOk.ok, false);
  assert.equal(unexpectedOk.outcome, 'failed');
  assert.equal(unexpectedOk.code, 'EXEC_FAILED');
});

test('M2 Round 2 [Mocked Native]: missing executable path is rejected and path normalization handles extended-length & UNC paths', async () => {
  const startIso = '2026-12-19T08:00:00.000Z';
  let nativeCalls = 0;
  const service = new ProcessMonitorService({
    queryProcesses: async () => ({
      ok: true,
      data: {
        capturedAt: '2026-12-19T09:00:00.000Z',
        processes: [makeRawRow({ p: 6100, n: 'nopathapp', ep: null, si: 1, st: startIso })],
        warnings: [],
      },
    }),
    nativeTerminate: async () => {
      nativeCalls += 1;
      throw new Error('Must not invoke native helper when executable path is missing');
    },
  });

  await service.getSnapshot();
  const res = await service.terminateForce({
    pid: 6100,
    confirmed: true,
    expectedStartTime: startIso,
    expectedName: 'nopathapp',
    expectedExecutablePath: null,
  });
  assert.equal(res.ok, false);
  assert.equal(res.outcome, 'rejected');
  assert.equal(res.code, 'IDENTITY_MISMATCH');
  assert.equal(nativeCalls, 0);

  // Extended-length, UNC, forward-slash, and trailing-slash normalization
  assert.equal(
    normalizeExecutablePath('\\\\?\\C:\\Program Files\\App\\app.exe'),
    'c:\\program files\\app\\app.exe'
  );
  assert.equal(
    normalizeExecutablePath('\\\\?\\UNC\\server\\share\\App\\app.exe\\'),
    '\\\\server\\share\\app\\app.exe'
  );
  assert.equal(
    normalizeExecutablePath('//server/share//App/app.exe/'),
    '\\\\server\\share\\app\\app.exe'
  );
  assert.equal(normalizeExecutablePath('C:\\'), 'c:\\');
  assert.equal(normalizeExecutablePath('   '), null);
});

test('M2 Round 2 [Static Source Contract]: async napi_async_work, error checks, monotonic deadline, PID validation & ordinal path compare', () => {
  const cppSource = fs.readFileSync(
    path.join(process.cwd(), 'electron/native/win-process-control/src/win_process_control.cc'),
    'utf8'
  );

  // Asynchronous execution & promise resolution (no synchronous main-thread blocking)
  assert.match(cppSource, /\bnapi_create_promise\s*\(/);
  assert.match(cppSource, /\bnapi_create_async_work\s*\(/);
  assert.match(cppSource, /\bnapi_queue_async_work\s*\(/);
  assert.match(cppSource, /\bnapi_delete_async_work\s*\(/);
  assert.match(cppSource, /\bnapi_resolve_deferred\s*\(/);
  assert.match(cppSource, /\bnapi_cancelled\b/);
  assert.match(cppSource, /\bnew\s*\(std::nothrow\)\s*AsyncTerminateWork/);

  // Distinct graceful semantics & monotonic deadline
  assert.match(cppSource, /"CLOSE_REQUEST_SENT"/);
  assert.match(cppSource, /\bGetTickCount64\s*\(/);
  assert.match(cppSource, /kMaxGracefulTotalMs/);
  assert.match(cppSource, /kMaxForceWaitMs/);
  assert.match(cppSource, /\bWAIT_OBJECT_0\b/);

  // Checked Win32 / N-API error handling & ordinal comparison
  assert.match(cppSource, /const int written = WideCharToMultiByte/);
  assert.match(cppSource, /\bnapi_is_exception_pending\s*\(/);
  assert.match(cppSource, /const BOOL enumOk = EnumWindows/);
  assert.match(cppSource, /const DWORD threadId = GetWindowThreadProcessId/);
  assert.match(cppSource, /const DWORD recheckThreadId = GetWindowThreadProcessId/);
  assert.match(cppSource, /\bCompareStringOrdinal\s*\(/);
  assert.match(cppSource, /rawPid <= 0\.0 \|\| rawPid == 4\.0/);
  assert.match(cppSource, /kMaxPathCodeUnits = 32768U/);
  assert.doesNotMatch(cppSource, /\bstd::towlower\b/);
  assert.doesNotMatch(cppSource, /\bstd::thread\b/);
});

test('M2 Round 2 [Security]: native addon resolution never uses process.cwd() and restricts packaged lookup to resourcesPath', () => {
  const nativeLoaderSource = fs.readFileSync(
    path.join(process.cwd(), 'electron/services/processes/nativeWinControl.ts'),
    'utf8'
  );
  const nativeLoaderCodeOnly = nativeLoaderSource
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*$/gm, '');
  assert.doesNotMatch(nativeLoaderCodeOnly, /process\.cwd\s*\(/);

  const packagedCandidates = resolveNativeAddonCandidates({
    isPackaged: true,
    resourcesPath: path.resolve('/opt/oracle/resources'),
    appPath: path.resolve('/untrusted/app'),
  });
  const expectedPackagedPath = path.join(
    path.resolve('/opt/oracle/resources'),
    'app.asar.unpacked',
    'electron',
    'native',
    'win-process-control',
    'build',
    'Release',
    'oracle_win_process_control.node'
  );
  assert.deepEqual(packagedCandidates, [expectedPackagedPath]);

  const devCandidates = resolveNativeAddonCandidates({
    isPackaged: false,
    appPath: path.resolve('/dev/oracle-repo'),
    resourcesPath: path.resolve('/opt/electron/resources'),
  });
  assert.ok(devCandidates.length === 2);
  for (const candidate of devCandidates) {
    assert.ok(
      candidate.startsWith(path.resolve('/dev/oracle-repo')),
      `Dev candidate escaped trusted appPath: ${candidate}`
    );
  }
});

test('M2 Round 2 [Packaging Guard]: x64 rebuild flag, asarUnpack, and pre-pack failure when native binary is absent', async () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'package.json'), 'utf8')) as {
    scripts: Record<string, string>;
    devDependencies: Record<string, string>;
  };
  assert.match(pkg.scripts['electron:rebuild:native'], /-a x64\b/);
  assert.match(pkg.scripts['electron:pack:win'], /electron:verify:native/);
  assert.equal(pkg.devDependencies.electron, '^45.8.2');

  const builderYml = fs.readFileSync(path.join(process.cwd(), 'electron-builder.yml'), 'utf8');
  assert.match(builderYml, /beforePack:\s*scripts\/before-pack\.cjs/);
  assert.match(builderYml, /asarUnpack:[\s\S]*"\*\*\/\*\.node"/);
  assert.match(builderYml, /electron\/native\/win-process-control\/build\/Release\/\*\.node/);

  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'oracle-native-guard-'));
  try {
    const verifyModule = await import('../scripts/verify-native-addon.mjs');
    assert.throws(
      () => verifyModule.verifyNativeAddonBinary(tempRoot),
      /Missing required native Windows addon binary/
    );

    const req = createRequire(import.meta.url);
    const beforePack = req('../scripts/before-pack.cjs') as (ctx: {
      electronPlatformName: string;
      packager: { projectDir: string };
    }) => Promise<void>;
    await assert.rejects(
      () =>
        beforePack({
          electronPlatformName: 'win32',
          packager: { projectDir: tempRoot },
        }),
      /Packaging aborted: missing required native addon binary/
    );

    // Minimal valid PE AMD64 (0x8664) fixture passes header check (does NOT prove ABI 150 load compatibility)
    const fakeAddonDir = path.join(
      tempRoot,
      'electron',
      'native',
      'win-process-control',
      'build',
      'Release'
    );
    fs.mkdirSync(fakeAddonDir, { recursive: true });
    const peAmd64Fixture = buildMinimalPeBuffer({ machine: 0x8664 });
    fs.writeFileSync(path.join(fakeAddonDir, 'oracle_win_process_control.node'), peAmd64Fixture);
    const verified = verifyModule.verifyNativeAddonBinary(tempRoot);
    assert.equal(verified.size, peAmd64Fixture.length);
    assert.equal(verified.peInfo.machine, verifyModule.IMAGE_FILE_MACHINE_AMD64);
    await beforePack({
      electronPlatformName: 'win32',
      packager: { projectDir: tempRoot },
    });
  } finally {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
});

test('M2-FA-01 & M2-FA-03 [Unit / Validators & Client]: executable path 32,768 limit and PID guards', async () => {
  assert.equal(MAX_EXECUTABLE_PATH_LENGTH, 32_768);
  assert.equal(MAX_PROCESS_PID, 4_194_304);

  // M2-FA-01: Normal path, >1024 path, exact 32,768 limit pass; 32,769 and non-strings fail
  const basePath = 'C:\\Apps\\oracle_test.exe';
  assert.equal(
    assertProcessTerminationRequest({
      pid: 2048,
      confirmed: true,
      expectedExecutablePath: basePath,
    }).expectedExecutablePath,
    basePath
  );

  const longValidPath = 'C:\\' + 'a'.repeat(2045);
  assert.equal(longValidPath.length, 2048);
  assert.equal(
    assertProcessTerminationRequest({
      pid: 2048,
      confirmed: true,
      expectedExecutablePath: longValidPath,
    }).expectedExecutablePath,
    longValidPath
  );

  const exactMaxPath = 'C:\\' + 'b'.repeat(MAX_EXECUTABLE_PATH_LENGTH - 3);
  assert.equal(exactMaxPath.length, MAX_EXECUTABLE_PATH_LENGTH);
  assert.equal(
    assertProcessTerminationRequest({
      pid: 2048,
      confirmed: true,
      expectedExecutablePath: exactMaxPath,
    }).expectedExecutablePath,
    exactMaxPath
  );

  const overMaxPath = 'C:\\' + 'c'.repeat(MAX_EXECUTABLE_PATH_LENGTH - 2);
  assert.equal(overMaxPath.length, MAX_EXECUTABLE_PATH_LENGTH + 1);
  assert.throws(
    () =>
      assertProcessTerminationRequest({
        pid: 2048,
        confirmed: true,
        expectedExecutablePath: overMaxPath,
      }),
    /exceeds maximum length/
  );

  for (const invalidPath of [123, {}, ['C:\\a.exe'], true]) {
    assert.throws(
      () =>
        assertProcessTerminationRequest({
          pid: 2048,
          confirmed: true,
          expectedExecutablePath: invalidPath,
        }),
      /expected string/
    );
  }

  // M2-FA-03: assertProcessPid rejects 0, -1, NaN, float, >MAX_PROCESS_PID
  for (const badPid of [0, -1, -999, Number.NaN, 1.5, Infinity, MAX_PROCESS_PID + 1]) {
    assert.throws(() => assertProcessPid(badPid), /Invalid process PID/);
  }
  assert.equal(assertProcessPid(1), 1);
  assert.equal(assertProcessPid(MAX_PROCESS_PID), MAX_PROCESS_PID);

  // assertProcessTerminationRequest rejects PID 0, -1, 4
  for (const blockedPid of [0, -1, 4]) {
    assert.throws(
      () =>
        assertProcessTerminationRequest({
          pid: blockedPid,
          confirmed: true,
        }),
      /Invalid process PID/
    );
  }

  // oracleClient rejects invalid PIDs before invoking IPC bridge
  const originalWindow = (globalThis as { window?: unknown }).window;
  let ipcCalled = false;
  (globalThis as { window?: unknown }).window = {
    oracleAPI: {
      processes: {
        getHistory: async () => {
          ipcCalled = true;
          throw new Error('Should not reach IPC');
        },
        terminateGraceful: async () => {
          ipcCalled = true;
          throw new Error('Should not reach IPC');
        },
        terminateForce: async () => {
          ipcCalled = true;
          throw new Error('Should not reach IPC');
        },
      },
    },
  };
  try {
    for (const badHistoryPid of [0, -1, 1.5, MAX_PROCESS_PID + 1]) {
      await assert.rejects(
        () => oracleClient.processes.getHistory(badHistoryPid),
        /Invalid process PID/
      );
    }
    for (const badTermPid of [0, -1, 4, 2.5, MAX_PROCESS_PID + 1]) {
      await assert.rejects(
        () => oracleClient.processes.terminateGraceful({ pid: badTermPid, confirmed: true }),
        /Invalid process PID/
      );
      await assert.rejects(
        () => oracleClient.processes.terminateForce({ pid: badTermPid, confirmed: true }),
        /Invalid process PID/
      );
    }
    assert.equal(ipcCalled, false);
  } finally {
    if (originalWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = originalWindow;
    }
  }
});

test('M2-FA-02 [Unit / Bridge via testHooks]: strict verification flags, valid codes, and malformed native responses fail closed', async () => {
  const baseRequest: NativeProcessTerminationRequest = {
    pid: 5555,
    mode: 'graceful',
    expectedStartTimeMs: Date.parse('2026-12-19T08:00:00.000Z'),
    expectedExecutablePath: 'C:\\Apps\\sample.exe',
    timeoutMs: 5000,
  };

  const makeMockAddon = (output: unknown): RawNativeAddon => ({
    terminateVerifiedProcess: async () => output as RawNativeTerminationOutput,
  });

  // 1. Valid TERMINATED
  const terminated = await executeNativeHandlePinnedTermination(baseRequest, {
    platform: 'win32',
    loadAddon: () => ({
      addon: makeMockAddon({
        ok: true,
        code: 'TERMINATED',
        message: 'Confirmed exit',
        verified: true,
        handlePinned: true,
        executablePath: 'C:\\Apps\\sample.exe',
        actualStartTimeMs: baseRequest.expectedStartTimeMs,
        closedWindowCount: 1,
        win32Error: null,
      }),
      error: null,
    }),
  });
  assert.equal(terminated.ok, true);
  assert.equal(terminated.code, 'TERMINATED');
  assert.equal(terminated.verified, true);
  assert.equal(terminated.handlePinned, true);

  // 2. Valid CLOSE_REQUEST_SENT
  const closeSent = await executeNativeHandlePinnedTermination(baseRequest, {
    platform: 'win32',
    loadAddon: () => ({
      addon: makeMockAddon({
        ok: true,
        code: 'CLOSE_REQUEST_SENT',
        message: 'Close delivered',
        verified: true,
        handlePinned: true,
        executablePath: 'C:\\Apps\\sample.exe',
        actualStartTimeMs: baseRequest.expectedStartTimeMs,
        closedWindowCount: 1,
        win32Error: null,
      }),
      error: null,
    }),
  });
  assert.equal(closeSent.ok, true);
  assert.equal(closeSent.code, 'CLOSE_REQUEST_SENT');
  assert.equal(closeSent.verified, true);
  assert.equal(closeSent.handlePinned, true);

  // 3. Reject unknown codes (both ok:true and ok:false)
  for (const okFlag of [true, false]) {
    const unknownCode = await executeNativeHandlePinnedTermination(baseRequest, {
      platform: 'win32',
      loadAddon: () => ({
        addon: makeMockAddon({
          ok: okFlag,
          code: 'FUTURE_UNKNOWN_CODE',
          message: 'Unknown',
          verified: true,
          handlePinned: true,
        }),
        error: null,
      }),
    });
    assert.equal(unknownCode.ok, false);
    assert.equal(unknownCode.code, 'EXEC_FAILED');
    assert.equal(unknownCode.verified, false);
  }

  // 4. Reject ok:true with verified:false, handlePinned:false, or inconsistent non-success code
  for (const badSuccess of [
    { ok: true, code: 'TERMINATED', verified: false, handlePinned: true },
    { ok: true, code: 'TERMINATED', verified: true, handlePinned: false },
    { ok: true, code: 'CLOSE_REQUEST_SENT', verified: false, handlePinned: true },
    { ok: true, code: 'CLOSE_REQUEST_SENT', verified: true, handlePinned: false },
    { ok: true, code: 'ACCESS_DENIED', verified: true, handlePinned: true },
  ]) {
    const res = await executeNativeHandlePinnedTermination(baseRequest, {
      platform: 'win32',
      loadAddon: () => ({
        addon: makeMockAddon({ ...badSuccess, message: 'Invalid success' }),
        error: null,
      }),
    });
    assert.equal(res.ok, false);
    assert.equal(res.code, 'EXEC_FAILED');
    assert.equal(res.verified, false);
    assert.equal(res.handlePinned, false);
  }

  // 5. Reject malformed native outputs
  for (const malformed of [
    null,
    undefined,
    'TERMINATED',
    ['ok'],
    { ok: 'true', code: 'TERMINATED', verified: true, handlePinned: true },
    { ok: true, code: 'TERMINATED', verified: 'yes', handlePinned: true },
    { ok: true, code: 'TERMINATED', verified: true },
    { ok: false, code: 404, verified: false, handlePinned: false },
  ]) {
    const res = await executeNativeHandlePinnedTermination(baseRequest, {
      platform: 'win32',
      loadAddon: () => ({
        addon: makeMockAddon(malformed),
        error: null,
      }),
    });
    assert.equal(res.ok, false);
    assert.equal(res.code, 'EXEC_FAILED');
  }

  // 6. Missing addon & throwing native call fail closed
  const missingAddon = await executeNativeHandlePinnedTermination(baseRequest, {
    platform: 'win32',
    loadAddon: () => ({ addon: null, error: 'Simulated missing .node binary' }),
  });
  assert.equal(missingAddon.ok, false);
  assert.equal(missingAddon.code, 'EXEC_FAILED');
  assert.match(missingAddon.message, /Simulated missing/);

  const throwingAddon = await executeNativeHandlePinnedTermination(baseRequest, {
    platform: 'win32',
    loadAddon: () => ({
      addon: {
        terminateVerifiedProcess: async () => {
          throw new Error('Simulated native exception');
        },
      },
      error: null,
    }),
  });
  assert.equal(throwingAddon.ok, false);
  assert.equal(throwingAddon.code, 'EXEC_FAILED');
  assert.match(throwingAddon.message, /Simulated native exception/);
});

test('M2-FA-02 & Service Contracts [Mocked Native]: defense-in-depth flags, confirmation, concurrency lock, and baseline authority', async () => {
  const startIso = '2026-12-19T08:00:00.000Z';
  const startMs = Date.parse(startIso);
  const realPath = 'C:\\Apps\\real-baseline.exe';
  const deferred = makeDeferred<NativeProcessTerminationResult>();
  const receivedNativeRequests: NativeProcessTerminationRequest[] = [];
  let mode: 'unverified' | 'unpinned' | 'deferred' = 'unverified';

  const service = new ProcessMonitorService({
    now: () => Date.parse('2026-12-19T09:00:00.000Z'),
    queryProcesses: async () => ({
      ok: true,
      data: {
        capturedAt: '2026-12-19T09:00:00.000Z',
        processes: [makeRawRow({ p: 6200, n: 'svcapp', ep: realPath, st: startIso })],
        warnings: [],
      },
    }),
    nativeTerminate: async (req) => {
      receivedNativeRequests.push(req);
      if (mode === 'unverified') {
        return {
          ok: true,
          code: 'TERMINATED',
          message: 'Claimed success without verified flag',
          verified: false,
          handlePinned: true,
          executablePath: realPath,
          actualStartTimeMs: startMs,
          closedWindowCount: 0,
          win32Error: null,
        };
      }
      if (mode === 'unpinned') {
        return {
          ok: true,
          code: 'CLOSE_REQUEST_SENT',
          message: 'Claimed close without handlePinned flag',
          verified: true,
          handlePinned: false,
          executablePath: realPath,
          actualStartTimeMs: startMs,
          closedWindowCount: 1,
          win32Error: null,
        };
      }
      return deferred.promise;
    },
  });

  // 1. confirmed: false rejected before baseline or native call
  const unconfirmed = await service.terminateForce({
    pid: 6200,
    confirmed: false,
    expectedStartTime: startIso,
  });
  assert.equal(unconfirmed.ok, false);
  assert.equal(unconfirmed.code, 'CONFIRMATION_REQUIRED');
  assert.equal(receivedNativeRequests.length, 0);

  // 2. Establish baseline
  await service.getSnapshot();

  // 3. Service defense-in-depth rejects ok:true with verified:false and preserves baseline
  mode = 'unverified';
  const unverifiedRes = await service.terminateForce({
    pid: 6200,
    confirmed: true,
    expectedStartTime: startIso,
  });
  assert.equal(unverifiedRes.ok, false);
  assert.equal(unverifiedRes.outcome, 'failed');
  assert.equal(unverifiedRes.code, 'EXEC_FAILED');

  // 4. Service defense-in-depth rejects ok:true with handlePinned:false and preserves baseline
  mode = 'unpinned';
  const unpinnedRes = await service.terminateGraceful({
    pid: 6200,
    confirmed: true,
    expectedStartTime: startIso,
  });
  assert.equal(unpinnedRes.ok, false);
  assert.equal(unpinnedRes.outcome, 'failed');
  assert.equal(unpinnedRes.code, 'EXEC_FAILED');

  // 5. Renderer-supplied mismatched identity is rejected rather than overriding baseline
  const spoofedRes = await service.terminateForce({
    pid: 6200,
    confirmed: true,
    expectedStartTime: startIso,
    expectedExecutablePath: 'C:\\Apps\\spoofed.exe',
  });
  assert.equal(spoofedRes.ok, false);
  assert.equal(spoofedRes.code, 'IDENTITY_MISMATCH');

  // 6. Per-PID CONCURRENT_OPERATION lock prevents simultaneous termination of same PID
  mode = 'deferred';
  const firstPromise = service.terminateForce({
    pid: 6200,
    confirmed: true,
    expectedStartTime: startIso,
  });
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(service.getInFlightTerminationCount(), 1);

  const concurrentRes = await service.terminateGraceful({
    pid: 6200,
    confirmed: true,
    expectedStartTime: startIso,
  });
  assert.equal(concurrentRes.ok, false);
  assert.equal(concurrentRes.outcome, 'rejected');
  assert.equal(concurrentRes.code, 'CONCURRENT_OPERATION');

  deferred.resolve({
    ok: true,
    code: 'TERMINATED',
    message: 'Done',
    verified: true,
    handlePinned: true,
    executablePath: realPath,
    actualStartTimeMs: startMs,
    closedWindowCount: 0,
    win32Error: null,
  });
  const firstRes = await firstPromise;
  assert.equal(firstRes.ok, true);
  assert.equal(firstRes.code, 'TERMINATED');
  assert.equal(service.getInFlightTerminationCount(), 0);
});

test('M2-FA-04 [Shutdown]: drains in-flight ops, handles duplicate before-quit, rejects new ops, and closes DB once', async () => {
  // Case A: 0 in-flight ops
  {
    let dbCloseCount = 0;
    let quitCallCount = 0;
    let preventCount = 0;
    const coordinator = new ShutdownCoordinator({
      drainOperations: async () => {},
      closeDatabase: () => {
        dbCloseCount += 1;
      },
      requestQuit: () => {
        quitCallCount += 1;
      },
    });
    await coordinator.handleBeforeQuit({ preventDefault: () => { preventCount += 1; } });
    assert.equal(preventCount, 1);
    assert.equal(dbCloseCount, 1);
    assert.equal(quitCallCount, 1);
    assert.equal(coordinator.isComplete(), true);
    assert.equal(coordinator.canWriteToDatabase(), false);

    // Follow-up before-quit after completion must not preventDefault or double-close
    await coordinator.handleBeforeQuit({ preventDefault: () => { preventCount += 1; } });
    assert.equal(preventCount, 1);
    assert.equal(dbCloseCount, 1);
    assert.equal(quitCallCount, 1);
  }

  // Case B: 1 active op completing during shutdown, audit written BEFORE DB close
  {
    const startIso = '2026-12-19T08:00:00.000Z';
    const startMs = Date.parse(startIso);
    const nativeDeferred = makeDeferred<NativeProcessTerminationResult>();
    const events: string[] = [];
    let dbCloseCount = 0;
    let quitCallCount = 0;
    let coordinator!: ShutdownCoordinator;

    const service = new ProcessMonitorService({
      queryProcesses: async () => ({
        ok: true,
        data: {
          capturedAt: '2026-12-19T09:00:00.000Z',
          processes: [makeRawRow({ p: 7001, n: 'drain1', ep: 'C:\\Apps\\drain1.exe', st: startIso })],
          warnings: [],
        },
      }),
      nativeTerminate: async () => nativeDeferred.promise,
      auditLog: () => {
        if (coordinator.canWriteToDatabase()) {
          events.push('audit-while-db-open');
        } else {
          events.push('ERROR-audit-after-db-close');
        }
      },
    });

    coordinator = new ShutdownCoordinator({
      onBeforeDrain: () => {
        events.push('before-drain');
        service.beginShutdown();
      },
      drainOperations: () => service.drainPendingOperations(),
      closeDatabase: () => {
        dbCloseCount += 1;
        events.push('db-close');
      },
      requestQuit: () => {
        quitCallCount += 1;
        events.push('request-quit');
      },
    });

    await service.getSnapshot();
    const activeOp = service.terminateForce({ pid: 7001, confirmed: true, expectedStartTime: startIso });
    await new Promise((r) => setTimeout(r, 0));

    let prevents = 0;
    const drainPromise1 = coordinator.handleBeforeQuit({ preventDefault: () => { prevents += 1; } });
    // Duplicate before-quit while draining reuses single drain promise
    const drainPromise2 = coordinator.handleBeforeQuit({ preventDefault: () => { prevents += 1; } });
    assert.strictEqual(drainPromise1, drainPromise2);
    assert.equal(prevents, 2);

    // New request arriving after beginShutdown() must reject immediately
    const rejectedDuringShutdown = await service.terminateForce({
      pid: 7001,
      confirmed: true,
      expectedStartTime: startIso,
    });
    assert.equal(rejectedDuringShutdown.ok, false);
    assert.equal(rejectedDuringShutdown.code, 'EXEC_FAILED');

    nativeDeferred.resolve({
      ok: true,
      code: 'TERMINATED',
      message: 'Drained cleanly',
      verified: true,
      handlePinned: true,
      executablePath: 'C:\\Apps\\drain1.exe',
      actualStartTimeMs: startMs,
      closedWindowCount: 0,
      win32Error: null,
    });

    await Promise.all([activeOp, drainPromise1]);
    assert.equal(dbCloseCount, 1);
    assert.equal(quitCallCount, 1);
    assert.ok(!events.includes('ERROR-audit-after-db-close'));
    const auditIndices = events
      .map((name, idx) => (name === 'audit-while-db-open' ? idx : -1))
      .filter((idx) => idx >= 0);
    // Exactly 2 audits: rejected request during shutdown + drained activeOp completion
    assert.equal(auditIndices.length, 2);
    const dbCloseIdx = events.indexOf('db-close');
    const requestQuitIdx = events.indexOf('request-quit');
    assert.ok(auditIndices[auditIndices.length - 1] < dbCloseIdx);
    assert.ok(dbCloseIdx < requestQuitIdx);
  }

  // Case C: Multiple outstanding ops (one succeeding, one rejecting) all drain and audit before DB closes once
  {
    const startIso = '2026-12-19T08:00:00.000Z';
    const startMs = Date.parse(startIso);
    const d1 = makeDeferred<NativeProcessTerminationResult>();
    const d2 = makeDeferred<NativeProcessTerminationResult>();
    const audits: Array<{ pid: number; outcome: string; code: string; dbClosedAtAudit: boolean }> = [];
    let dbCloseCount = 0;
    let dbClosed = false;

    const service = new ProcessMonitorService({
      queryProcesses: async () => ({
        ok: true,
        data: {
          capturedAt: '2026-12-19T09:00:00.000Z',
          processes: [
            makeRawRow({ p: 8001, n: 'procA', ep: 'C:\\Apps\\procA.exe', st: startIso }),
            makeRawRow({ p: 8002, n: 'procB', ep: 'C:\\Apps\\procB.exe', st: startIso }),
          ],
          warnings: [],
        },
      }),
      nativeTerminate: async (req) => (req.pid === 8001 ? d1.promise : d2.promise),
      auditLog: (entry) => {
        audits.push({
          pid: entry.pid,
          outcome: entry.outcome,
          code: entry.code,
          dbClosedAtAudit: dbClosed,
        });
      },
    });

    const coordinator = new ShutdownCoordinator({
      onBeforeDrain: () => service.beginShutdown(),
      drainOperations: () => service.drainPendingOperations(),
      closeDatabase: () => {
        dbCloseCount += 1;
        dbClosed = true;
      },
      requestQuit: () => {},
    });

    await service.getSnapshot();
    const opA = service.terminateForce({ pid: 8001, confirmed: true, expectedStartTime: startIso });
    const opB = service.terminateGraceful({ pid: 8002, confirmed: true, expectedStartTime: startIso });
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(service.getInFlightTerminationCount(), 2);

    const quitPromise = coordinator.handleBeforeQuit({ preventDefault: () => {} });
    assert.equal(dbClosed, false);

    d1.resolve({
      ok: true,
      code: 'TERMINATED',
      message: 'A done',
      verified: true,
      handlePinned: true,
      executablePath: 'C:\\Apps\\procA.exe',
      actualStartTimeMs: startMs,
      closedWindowCount: 0,
      win32Error: null,
    });
    await new Promise((r) => setTimeout(r, 0));
    // Must STILL be waiting for opB
    assert.equal(dbClosed, false);

    d2.reject(new Error('Simulated native rejection'));
    const [resA, resB] = await Promise.all([opA, opB]);
    await quitPromise;

    assert.equal(resA.ok, true);
    assert.equal(resA.code, 'TERMINATED');
    assert.equal(resB.ok, false);
    assert.equal(resB.code, 'EXEC_FAILED');
    assert.equal(audits.length, 2);
    assert.ok(audits.some((a) => a.pid === 8001 && a.code === 'TERMINATED' && a.outcome === 'terminated'));
    assert.ok(audits.some((a) => a.pid === 8002 && a.code === 'EXEC_FAILED' && a.outcome === 'failed'));
    assert.ok(audits.every((a) => a.dbClosedAtAudit === false), 'Every audit write must occur before DB closure');
    assert.equal(dbCloseCount, 1);
    assert.equal(dbClosed, true);
    assert.equal(service.getInFlightTerminationCount(), 0);
  }
});

test('M2-FA-05 [UI SSR]: TerminationFeedbackBanner outcomes and ProcessDetailPanel per-mode active labels', () => {
  const closeResult: ProcessTerminationResult = {
    ok: true,
    pid: 4100,
    mode: 'graceful',
    outcome: 'close_requested',
    code: 'CLOSE_REQUEST_SENT',
    message: 'WM_CLOSE delivered; exit not yet confirmed.',
    timestamp: '2026-12-19T09:00:00.000Z',
    processName: 'Editor',
    executablePath: 'C:\\Apps\\Editor.exe',
    startTime: '2026-12-19T08:00:00.000Z',
    verified: true,
  };
  assert.equal(getTerminationToastLevel(closeResult), 'info');
  assert.match(getTerminationFeedbackStyle(closeResult), /border-\[var\(--accent\)\]/);
  assert.equal(
    getTerminationFeedbackHeading(closeResult),
    'Graceful close request delivered (exit not yet confirmed)'
  );
  const closeBannerHtml = renderToStaticMarkup(
    React.createElement(TerminationFeedbackBanner, {
      result: closeResult,
      onDismiss: () => {},
    })
  );
  assert.match(closeBannerHtml, /Graceful close request delivered \(exit not yet confirmed\)/);
  assert.match(closeBannerHtml, /CLOSE_REQUEST_SENT/);
  assert.doesNotMatch(closeBannerHtml, /Process termination confirmed/);

  const terminatedResult: ProcessTerminationResult = {
    ...closeResult,
    outcome: 'terminated',
    code: 'TERMINATED',
    message: 'Pinned handle signaled process exit.',
  };
  assert.equal(getTerminationToastLevel(terminatedResult), 'success');
  assert.equal(getTerminationFeedbackHeading(terminatedResult), 'Process termination confirmed');
  const termBannerHtml = renderToStaticMarkup(
    React.createElement(TerminationFeedbackBanner, {
      result: terminatedResult,
      onDismiss: () => {},
    })
  );
  assert.match(termBannerHtml, /Process termination confirmed/);
  assert.match(termBannerHtml, /TERMINATED/);

  const sampleProcess: ProcessInfo = {
    pid: 4100,
    parentPid: 100,
    name: 'Editor',
    executablePath: 'C:\\Apps\\Editor.exe',
    workingSetBytes: 64_000_000,
    privateBytes: 48_000_000,
    memoryPercent: 1.2,
    cpuTimeMs: 900,
    cpuUsagePercent: 1.5,
    threadCount: 6,
    sessionId: 1,
    startTime: '2026-12-19T08:00:00.000Z',
    windowTitle: 'Editor Window',
    isProtected: false,
    protectionReason: null,
    isOracleProcess: false,
  };

  // Idle state: default button labels
  const idleHtml = renderToStaticMarkup(
    React.createElement(ProcessDetailPanel, {
      process: sampleProcess,
      snapshotCollectedAt: null,
      isElectron: true,
      terminatingAction: null,
      onClose: () => {},
      onRequestTerminate: () => {},
    })
  );
  assert.match(idleHtml, /End Process \(Graceful\)/);
  assert.match(idleHtml, /Force Terminate/);
  assert.doesNotMatch(idleHtml, /Requesting close\.\.\./);
  assert.doesNotMatch(idleHtml, /Force terminating\.\.\./);

  // Active graceful state: graceful button says "Requesting close...", force stays "Force Terminate", both disabled
  const gracefulHtml = renderToStaticMarkup(
    React.createElement(ProcessDetailPanel, {
      process: sampleProcess,
      snapshotCollectedAt: null,
      isElectron: true,
      terminatingAction: { pid: 4100, mode: 'graceful' },
      onClose: () => {},
      onRequestTerminate: () => {},
    })
  );
  assert.match(gracefulHtml, /Requesting close\.\.\./);
  assert.match(gracefulHtml, /Force Terminate/);
  assert.doesNotMatch(gracefulHtml, /Force terminating\.\.\./);
  assert.equal((gracefulHtml.match(/disabled=""/g) ?? []).length, 2);

  // Active force state: force button says "Force terminating...", graceful stays "End Process (Graceful)", both disabled
  const forceHtml = renderToStaticMarkup(
    React.createElement(ProcessDetailPanel, {
      process: sampleProcess,
      snapshotCollectedAt: null,
      isElectron: true,
      terminatingAction: { pid: 4100, mode: 'force' },
      onClose: () => {},
      onRequestTerminate: () => {},
    })
  );
  assert.match(forceHtml, /End Process \(Graceful\)/);
  assert.match(forceHtml, /Force terminating\.\.\./);
  assert.doesNotMatch(forceHtml, /Requesting close\.\.\./);
  assert.equal((forceHtml.match(/disabled=""/g) ?? []).length, 2);
});

test('M2-FA-06 [Packaging fixture tests]: strict PE32+ AMD64 DLL header and section-table validation', async () => {
  const verifyModule = await import('../scripts/verify-native-addon.mjs');
  const req = createRequire(import.meta.url);
  const beforePack = req('../scripts/before-pack.cjs') as (ctx: {
    electronPlatformName: string;
    packager: { projectDir: string };
  }) => Promise<void>;

  // Valid PE32+ AMD64 DLL fixture passes
  const validBuf = buildMinimalPeBuffer({
    machine: 0x8664,
    numberOfSections: 5,
    sizeOfOptionalHeader: 0xf0,
    characteristics: 0x2002,
    optionalHeaderMagic: 0x020b,
  });
  const okHeader = verifyModule.validatePeAmd64Header(validBuf, 'oracle_x64.node');
  assert.equal(okHeader.machine, 0x8664);
  assert.equal(okHeader.optionalHeaderMagic, 0x020b);
  assert.equal(okHeader.numberOfSections, 5);
  assert.equal(okHeader.sectionTableSize, 5 * 40);

  const invalidCases: Array<{ label: string; buf: Buffer; expectedErr: RegExp }> = [
    {
      label: 'ARM64 PE disguised with x64 filename',
      buf: buildMinimalPeBuffer({ machine: 0xaa64 }),
      expectedErr: /ARM64|0xaa64/i,
    },
    {
      label: 'i386/x86 PE disguised with x64 filename',
      buf: buildMinimalPeBuffer({ machine: 0x014c }),
      expectedErr: /i386|x86|0x014c/i,
    },
    {
      label: 'Missing MZ DOS signature',
      buf: buildMinimalPeBuffer({ dosSignature: [0x7f, 0x45] }),
      expectedErr: /MZ/i,
    },
    {
      label: 'Bad PE signature',
      buf: buildMinimalPeBuffer({ peSignature: [0x4e, 0x45, 0x00, 0x00] }),
      expectedErr: /PE/i,
    },
    {
      label: 'Out-of-bounds e_lfanew',
      buf: buildMinimalPeBuffer({ eLfanew: 99999, totalSize: 128 }),
      expectedErr: /out of bounds/i,
    },
    {
      label: 'Truncated file (<64 bytes)',
      buf: Buffer.alloc(16, 0x4d),
      expectedErr: /truncated|minimum/i,
    },
    {
      label: 'Zero sections',
      buf: buildMinimalPeBuffer({ numberOfSections: 0 }),
      expectedErr: /section count/i,
    },
    {
      label: 'Section count exceeding Windows loader max (>96)',
      buf: buildMinimalPeBuffer({ numberOfSections: 97, includeSectionTable: false }),
      expectedErr: /section count/i,
    },
    {
      label: 'Zero optional header size',
      buf: buildMinimalPeBuffer({ sizeOfOptionalHeader: 0 }),
      expectedErr: /optional header size/i,
    },
    {
      label: 'Optional header smaller than PE32+ minimum (<112)',
      buf: buildMinimalPeBuffer({ sizeOfOptionalHeader: 64 }),
      expectedErr: /optional header size|minimum/i,
    },
    {
      label: 'Missing IMAGE_FILE_DLL characteristic (EXE instead of DLL)',
      buf: buildMinimalPeBuffer({ characteristics: 0x0002 }),
      expectedErr: /IMAGE_FILE_DLL|0x2000/i,
    },
    {
      label: 'PE32 (0x010b) rather than PE32+ (0x020b)',
      buf: buildMinimalPeBuffer({ optionalHeaderMagic: 0x010b }),
      expectedErr: /PE32|0x010b/i,
    },
    {
      label: 'Missing PE32+ magic (0x0000)',
      buf: buildMinimalPeBuffer({ optionalHeaderMagic: 0x0000 }),
      expectedErr: /PE32\+|0x020b/i,
    },
    {
      label: 'Out-of-bounds optional header',
      buf: buildMinimalPeBuffer({ sizeOfOptionalHeader: 0xf0, totalSize: 0x40 + 24 + 120 }),
      expectedErr: /optional header extends out of bounds/i,
    },
    {
      label: 'Truncated section table',
      buf: buildMinimalPeBuffer({ numberOfSections: 4, includeSectionTable: false }),
      expectedErr: /section table is truncated/i,
    },
    {
      label: 'Section table partially truncated',
      buf: buildMinimalPeBuffer({
        numberOfSections: 4,
        sizeOfOptionalHeader: 0xf0,
        totalSize: 0x40 + 24 + 0xf0 + 4 * 40 - 1,
      }),
      expectedErr: /section table is truncated/i,
    },
  ];

  for (const tc of invalidCases) {
    assert.throws(
      () => verifyModule.validatePeAmd64Header(tc.buf, 'oracle_win_process_control_x64.node'),
      tc.expectedErr,
      `Expected rejection for: ${tc.label}`
    );
  }

  // Confirm verifyNativeAddonBinary & beforePack both share the same validator on disk
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'oracle-pe-guard-'));
  try {
    const addonDir = path.join(
      tempRoot,
      'electron',
      'native',
      'win-process-control',
      'build',
      'Release'
    );
    fs.mkdirSync(addonDir, { recursive: true });
    fs.writeFileSync(
      path.join(addonDir, 'oracle_win_process_control.node'),
      buildMinimalPeBuffer({ characteristics: 0x0002 })
    );
    assert.throws(() => verifyModule.verifyNativeAddonBinary(tempRoot), /IMAGE_FILE_DLL/i);
    await assert.rejects(
      () =>
        beforePack({
          electronPlatformName: 'win32',
          packager: { projectDir: tempRoot },
        }),
      /IMAGE_FILE_DLL/i
    );
  } finally {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
});

test('M2-IA-01 [Shutdown / Mocked Native]: beginShutdown during pending queryProcesses aborts before nativeTerminate', async () => {
  const startIso = '2026-12-19T08:00:00.000Z';
  const queryDeferred = makeDeferred<{
    ok: boolean;
    data: { capturedAt: string; processes: ReturnType<typeof makeRawRow>[]; warnings: string[] };
  }>();
  let queryCalls = 0;
  let nativeCalls = 0;
  const audits: Array<{ pid: number; outcome: string; code: string; reason: string }> = [];

  const service = new ProcessMonitorService({
    queryProcesses: async () => {
      queryCalls += 1;
      if (queryCalls === 1) {
        return {
          ok: true,
          data: {
            capturedAt: '2026-12-19T09:00:00.000Z',
            processes: [makeRawRow({ p: 9100, n: 'raceapp', ep: 'C:\\Apps\\raceapp.exe', st: startIso })],
            warnings: [],
          },
        };
      }
      return queryDeferred.promise;
    },
    nativeTerminate: async () => {
      nativeCalls += 1;
      throw new Error('nativeTerminate MUST NOT be invoked after beginShutdown()');
    },
    auditLog: (entry) => {
      audits.push({
        pid: entry.pid,
        outcome: entry.outcome,
        code: entry.code,
        reason: entry.reason,
      });
    },
  });

  // Establish baseline first
  await service.getSnapshot();

  // Start termination (queryProcesses #2 stays pending)
  const terminationPromise = service.terminateForce({
    pid: 9100,
    confirmed: true,
    expectedStartTime: startIso,
    expectedExecutablePath: 'C:\\Apps\\raceapp.exe',
  });
  assert.equal(service.getInFlightTerminationCount(), 1);

  // Trigger shutdown while reinspection query is still pending
  service.beginShutdown();
  const drainPromise = service.drainPendingOperations();

  // Now resolve the pending queryProcesses() call
  queryDeferred.resolve({
    ok: true,
    data: {
      capturedAt: '2026-12-19T09:00:05.000Z',
      processes: [makeRawRow({ p: 9100, n: 'raceapp', ep: 'C:\\Apps\\raceapp.exe', st: startIso })],
      warnings: [],
    },
  });

  const [result] = await Promise.all([terminationPromise, drainPromise]);
  assert.equal(nativeCalls, 0);
  assert.equal(result.ok, false);
  assert.equal(result.outcome, 'rejected');
  assert.equal(result.code, 'EXEC_FAILED');
  assert.match(result.message, /shutting down/i);
  assert.equal(service.getInFlightTerminationCount(), 0);
  assert.equal(audits.length, 1);
  assert.equal(audits[0].pid, 9100);
  assert.equal(audits[0].outcome, 'rejected');
  assert.equal(audits[0].code, 'EXEC_FAILED');
});

test('M2-IA-02 [Shutdown / Behavioural unit tests]: centralized DatabaseLifecycleGuard lifecycle policy', async () => {
  const drainDeferred = makeDeferred<void>();
  let dbOpsExecuted = 0;
  let dbCloseCount = 0;
  let quitCalls = 0;

  const coordinator = new ShutdownCoordinator({
    drainOperations: () => drainDeferred.promise,
    closeDatabase: () => {
      dbCloseCount += 1;
    },
    requestQuit: () => {
      quitCalls += 1;
    },
  });
  const guard = coordinator.createDatabaseGuard();

  // 1. Normal operation: reads and writes succeed
  assert.equal(guard.canRead(), true);
  assert.equal(guard.canWriteFromIpc(), true);
  assert.equal(
    guard.runRead(() => {
      dbOpsExecuted += 1;
      return 'ok-read';
    }),
    'ok-read'
  );
  assert.equal(
    guard.runWrite(() => {
      dbOpsExecuted += 1;
      return 'ok-write';
    }),
    'ok-write'
  );
  assert.deepEqual(
    guard.runWriteAction(() => {
      dbOpsExecuted += 1;
      return { ok: true, message: 'saved' };
    }),
    { ok: true, message: 'saved' }
  );
  assert.equal(dbOpsExecuted, 3);

  // 2. Begin draining: new IPC writes rejected, internal drain writes still allowed, reads still allowed
  const quitPromise = coordinator.handleBeforeQuit({ preventDefault: () => {} });
  assert.equal(guard.canWriteFromIpc(), false);
  assert.equal(guard.canWriteInternal(), true);
  assert.equal(guard.canRead(), true);

  assert.throws(
    () =>
      guard.runWrite(() => {
        dbOpsExecuted += 1;
      }),
    (err: unknown) =>
      err instanceof DatabaseShutdownError && err.code === 'SHUTDOWN_IN_PROGRESS'
  );
  const actionDuringDrain = guard.runWriteAction(() => {
    dbOpsExecuted += 1;
    return { ok: true, message: 'should-not-run' };
  });
  assert.equal(actionDuringDrain.ok, false);
  assert.equal(actionDuringDrain.code, 'SHUTDOWN_IN_PROGRESS');
  assert.equal(dbOpsExecuted, 3, 'No SQLite write may execute during draining');

  // 3. Complete draining: DB closes once, ALL reads and writes rejected with DATABASE_CLOSED
  drainDeferred.resolve();
  await quitPromise;
  assert.equal(dbCloseCount, 1);
  assert.equal(quitCalls, 1);
  assert.equal(guard.canRead(), false);
  assert.equal(guard.canWriteFromIpc(), false);
  assert.equal(guard.canWriteInternal(), false);

  assert.throws(
    () =>
      guard.runRead(() => {
        dbOpsExecuted += 1;
      }),
    (err: unknown) => err instanceof DatabaseShutdownError && err.code === 'DATABASE_CLOSED'
  );
  assert.throws(
    () =>
      guard.runWrite(() => {
        dbOpsExecuted += 1;
      }),
    (err: unknown) => err instanceof DatabaseShutdownError && err.code === 'DATABASE_CLOSED'
  );
  const actionAfterClose = guard.runWriteAction(() => {
    dbOpsExecuted += 1;
    return { ok: true, message: 'should-not-run' };
  });
  assert.equal(actionAfterClose.ok, false);
  assert.equal(actionAfterClose.code, 'DATABASE_CLOSED');
  assert.equal(dbOpsExecuted, 3, 'Zero SQLite access may occur after database closure');
});

test('M2-IA-02 [Static source-contract tests]: pre-ready before-quit and centralized IPC dbGuard wiring', () => {
  const mainSource = fs.readFileSync(
    path.join(process.cwd(), 'electron/main/index.ts'),
    'utf8'
  );
  const beforeQuitIdx = mainSource.indexOf("app.on('before-quit'");
  const whenReadyIdx = mainSource.indexOf('app.whenReady().then(');
  assert.ok(beforeQuitIdx > 0 && whenReadyIdx > 0 && beforeQuitIdx < whenReadyIdx);
  assert.match(mainSource, /quitRequestedBeforeReady/);
  assert.match(mainSource, /dbGuard:\s*shutdownCoordinator\.createDatabaseGuard\(\)/);
  assert.match(mainSource, /if \(!dbHandle \|\| \(shutdownCoordinator && !shutdownCoordinator\.canReadDatabase\(\)\)\)/);
  assert.match(mainSource, /dbHandle\?\.close\(\);\s*dbHandle = null;/);

  const ipcSource = fs.readFileSync(
    path.join(process.cwd(), 'electron/main/ipc/index.ts'),
    'utf8'
  );
  assert.doesNotMatch(ipcSource, /ipcMain\.handle\([^,]+,\s*\(\)\s*=>\s*db\./);
  assert.match(ipcSource, /dbGuard\.runRead\(/);
  assert.match(ipcSource, /dbGuard\.runWrite\(/);
  assert.match(ipcSource, /dbGuard\.runWriteAction\(/);
});

test('M2-IA-04, M2-IA-05 & M2-IA-06 [Behavioural unit tests]: strict native response, PID ceiling, and NUL path rejection', async () => {
  const baseStartMs = Date.parse('2026-12-19T08:00:00.000Z');
  const baseRequest: NativeProcessTerminationRequest = {
    pid: 5555,
    mode: 'graceful',
    expectedStartTimeMs: baseStartMs,
    expectedExecutablePath: 'C:\\Apps\\sample.exe',
    timeoutMs: 5000,
  };

  let addonInvoked = false;
  const makeHooks = (output: unknown) => ({
    platform: 'win32' as const,
    loadAddon: () => ({
      addon: {
        terminateVerifiedProcess: async () => {
          addonInvoked = true;
          return output as RawNativeTerminationOutput;
        },
      },
      error: null,
    }),
  });

  // M2-IA-04: Reject ok:false with success codes
  for (const successCode of ['TERMINATED', 'CLOSE_REQUEST_SENT']) {
    const res = await executeNativeHandlePinnedTermination(
      baseRequest,
      makeHooks({
        ok: false,
        code: successCode,
        message: 'Contradictory',
        verified: true,
        handlePinned: true,
        executablePath: 'C:\\Apps\\sample.exe',
        actualStartTimeMs: baseStartMs,
        closedWindowCount: 1,
        win32Error: 0,
      })
    );
    assert.equal(res.ok, false);
    assert.equal(res.code, 'EXEC_FAILED');
  }

  // M2-IA-04: Reject ok:true missing non-empty executablePath or valid actualStartTimeMs
  for (const badPayload of [
    {
      ok: true,
      code: 'TERMINATED',
      verified: true,
      handlePinned: true,
      executablePath: null,
      actualStartTimeMs: baseStartMs,
      closedWindowCount: 0,
    },
    {
      ok: true,
      code: 'TERMINATED',
      verified: true,
      handlePinned: true,
      executablePath: '   ',
      actualStartTimeMs: baseStartMs,
      closedWindowCount: 0,
    },
    {
      ok: true,
      code: 'TERMINATED',
      verified: true,
      handlePinned: true,
      executablePath: 'C:\\Apps\\sample.exe',
      actualStartTimeMs: null,
      closedWindowCount: 0,
    },
    {
      ok: true,
      code: 'TERMINATED',
      verified: true,
      handlePinned: true,
      executablePath: 'C:\\Apps\\sample.exe',
      actualStartTimeMs: Number.NaN,
      closedWindowCount: 0,
    },
    {
      ok: true,
      code: 'TERMINATED',
      verified: true,
      handlePinned: true,
      executablePath: 'C:\\Apps\\sample.exe',
      actualStartTimeMs: 0,
      closedWindowCount: 0,
    },
    {
      ok: true,
      code: 'CLOSE_REQUEST_SENT',
      verified: true,
      handlePinned: true,
      executablePath: 'C:\\Apps\\sample.exe',
      actualStartTimeMs: baseStartMs,
      closedWindowCount: 0,
    },
    {
      ok: true,
      code: 'CLOSE_REQUEST_SENT',
      verified: true,
      handlePinned: true,
      executablePath: 'C:\\Apps\\sample.exe',
      actualStartTimeMs: baseStartMs,
      closedWindowCount: -1,
    },
    {
      ok: true,
      code: 'CLOSE_REQUEST_SENT',
      verified: true,
      handlePinned: true,
      executablePath: 'C:\\Apps\\sample.exe',
      actualStartTimeMs: baseStartMs,
      closedWindowCount: 1.5,
    },
  ]) {
    const res = await executeNativeHandlePinnedTermination(baseRequest, makeHooks(badPayload));
    assert.equal(res.ok, false);
    assert.equal(res.code, 'EXEC_FAILED');
  }

  // M2-IA-05: Native bridge rejects invalid PIDs including > 4,194,304 before invoking addon
  addonInvoked = false;
  for (const badPid of [0, -1, -500, 4, MAX_PROCESS_PID + 1, Number.NaN, Infinity, 1.5]) {
    const res = await executeNativeHandlePinnedTermination(
      { ...baseRequest, pid: badPid },
      makeHooks({})
    );
    assert.equal(res.ok, false);
    assert.equal(res.code, 'EXEC_FAILED');
  }
  assert.equal(addonInvoked, false);

  // M2-IA-06: Reject leading, embedded, and trailing NUL bytes in both validator and bridge
  const nulPaths = ['\0C:\\Apps\\sample.exe', 'C:\\Apps\\sam\0ple.exe', 'C:\\Apps\\sample.exe\0'];
  for (const nulPath of nulPaths) {
    assert.throws(
      () =>
        assertProcessTerminationRequest({
          pid: 5555,
          confirmed: true,
          expectedExecutablePath: nulPath,
        }),
      /NUL/i
    );
    const bridgeRes = await executeNativeHandlePinnedTermination(
      { ...baseRequest, expectedExecutablePath: nulPath },
      makeHooks({})
    );
    assert.equal(bridgeRes.ok, false);
    assert.equal(bridgeRes.code, 'IDENTITY_MISMATCH');
  }

  // Native bridge also rejects paths > MAX_EXECUTABLE_PATH_LENGTH (32,768) before invoking addon
  const overLimitPath = 'C:\\' + 'z'.repeat(MAX_EXECUTABLE_PATH_LENGTH - 2);
  const overRes = await executeNativeHandlePinnedTermination(
    { ...baseRequest, expectedExecutablePath: overLimitPath },
    makeHooks({})
  );
  assert.equal(overRes.ok, false);
  assert.equal(overRes.code, 'IDENTITY_MISMATCH');
  assert.equal(addonInvoked, false);
});

test('P2-Low-16: ProcessMonitorService.drainPendingOperations awaits in-flight snapshot discovery', async () => {
  let releaseQuery!: () => void;
  const service = new ProcessMonitorService({
    platform: 'win32',
    queryProcesses: async () => {
      await new Promise<void>((resolve) => {
        releaseQuery = resolve;
      });
      return { ok: true, data: { capturedAt: new Date().toISOString(), processes: [], warnings: [] } };
    },
  });

  const snapPromise = service.getSnapshot();
  await new Promise((r) => setTimeout(r, 10));

  let drained = false;
  const drainPromise = service.drainPendingOperations().then(() => {
    drained = true;
  });
  await Promise.resolve();
  assert.equal(drained, false, 'drainPendingOperations must wait for in-flight discovery scan');

  releaseQuery();
  await drainPromise;
  assert.equal(drained, true);
  await snapPromise;
});
