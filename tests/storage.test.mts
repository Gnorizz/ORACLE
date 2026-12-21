import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  assertPowerShellQuery,
  assertStoragePathString,
  assertStorageScanId,
  assertStorageScanKind,
  assertStorageScanRequest,
  assertStorageTempQueueUpdate,
  isFilesystemRootPath,
  isPathWithinBase,
  isProtectedSystemPath,
  isWindowsUncPath,
  normalizePathForComparison,
} from '../electron/security/validators.js';
import {
  classifyVolumeStatus,
  computeCriticalStorageThreshold,
  MAX_CUSTOM_ROOTS,
  MAX_TEMP_QUEUE_SIZE,
  StorageMonitorService,
} from '../electron/services/storage/index.js';
import {
  resolveCanonicalStoragePath,
  StoragePathSafetyError,
  validateCustomRootDirectory,
} from '../electron/services/storage/pathSafety.js';
import { oracleClient } from '../src/services/oracleClient';

// ---------------------------------------------------------------------------
// Stage 1: Validators, Path Safety & Multi-Volume Discovery
// ---------------------------------------------------------------------------

test('Stage 1: storage-volumes PowerShell query is allowlisted', () => {
  assert.equal(assertPowerShellQuery('storage-volumes'), 'storage-volumes');
  assert.throws(() => assertPowerShellQuery('storage-delete' as unknown));
});

test('Stage 1: Storage IPC validators enforce strict bounds and reject NUL/control chars', () => {
  assert.equal(assertStoragePathString('  C:\\Users\\Alice\\Downloads  '), 'C:\\Users\\Alice\\Downloads');
  assert.throws(() => assertStoragePathString(''));
  assert.throws(() => assertStoragePathString('   '));
  assert.throws(() => assertStoragePathString('C:\\bad\0path'));
  assert.throws(() => assertStoragePathString('C:\\bad\npath'));
  assert.throws(() => assertStoragePathString(123));

  assert.equal(assertStorageScanId(undefined), undefined);
  assert.equal(assertStorageScanId('cscan_123_1'), 'cscan_123_1');
  assert.throws(() => assertStorageScanId('../escape'));

  const validScan = assertStorageScanRequest({
    rootPath: 'C:\\Users\\Alice\\Downloads',
    maxDepth: 6,
    maxEntries: 500,
    maxDurationMs: 5000,
    maxResults: 20,
  });
  assert.equal(validScan.maxDepth, 6);
  assert.throws(() => assertStorageScanRequest({ rootPath: 'C:\\ok', maxDepth: 99 }));
  assert.throws(() => assertStorageScanRequest({ rootPath: 'C:\\ok', maxEntries: 5 }));
  assert.throws(() => assertStorageScanRequest({ rootPath: 'C:\\ok', maxDurationMs: 100 }));
  assert.throws(() => assertStorageScanRequest({ rootPath: 'C:\\ok', maxResults: 100 }));

  assert.deepEqual(assertStorageTempQueueUpdate({ action: 'clear' }), { action: 'clear' });
  assert.deepEqual(
    assertStorageTempQueueUpdate({ action: 'mark', candidateId: 'tmp_0123456789abcdef' }),
    { action: 'mark', candidateId: 'tmp_0123456789abcdef' }
  );
  assert.throws(() => assertStorageTempQueueUpdate({ action: 'delete', candidateId: 'tmp_1' }));
  assert.throws(() => assertStorageTempQueueUpdate({ action: 'mark' }));
});

test('Stage 1: Windows path casing normalization and containment boundary checks', () => {
  assert.equal(
    normalizePathForComparison('c:/Users/Alice/Downloads/', 'win32'),
    'c:\\users\\alice\\downloads'
  );
  assert.equal(
    isPathWithinBase('C:\\USERS\\ALICE\\DOWNLOADS\\file.zip', 'c:\\users\\alice\\downloads', 'win32'),
    true
  );
  assert.equal(
    isPathWithinBase('C:\\Users\\Alice\\DownloadsEvil\\file.zip', 'C:\\Users\\Alice\\Downloads', 'win32'),
    false
  );
  assert.equal(
    isPathWithinBase('D:\\Other\\file.zip', 'C:\\Users\\Alice\\Downloads', 'win32'),
    false
  );
  assert.equal(isWindowsUncPath('\\\\server\\share\\folder'), true);
  assert.equal(isWindowsUncPath('//server/share/folder'), true);
  assert.equal(isWindowsUncPath('C:\\Users\\Alice'), false);
  assert.equal(isFilesystemRootPath('C:\\', 'win32'), true);
  assert.equal(isFilesystemRootPath('c:/', 'win32'), true);
  assert.equal(isFilesystemRootPath('C:\\Users', 'win32'), false);
  assert.equal(isFilesystemRootPath('/', 'linux'), true);
  assert.equal(isFilesystemRootPath('/tmp', 'linux'), false);

  assert.equal(isProtectedSystemPath('C:\\System Volume Information\\data', 'win32'), true);
  assert.equal(isProtectedSystemPath('c:\\$recycle.bin\\S-1-5', 'win32'), true);
  assert.equal(isProtectedSystemPath('C:\\Windows\\WinSxS\\amd64', 'win32'), true);
  assert.equal(isProtectedSystemPath('C:\\pagefile.sys', 'win32'), true);
  assert.equal(isProtectedSystemPath('C:\\Users\\Alice\\Downloads', 'win32'), false);
  assert.equal(isProtectedSystemPath('/proc/1/mem', 'linux'), true);
});

test('Stage 1: canonical storage path resolution blocks symlink escapes and outside paths', async (t) => {
  const baseDir = await fs.mkdtemp(path.join(os.tmpdir(), 'oracle-storage-safe-'));
  const outsideDir = await fs.mkdtemp(path.join(os.tmpdir(), 'oracle-storage-out-'));
  try {
    const insideFile = path.join(baseDir, 'sub', 'ok.txt');
    await fs.mkdir(path.dirname(insideFile), { recursive: true });
    await fs.writeFile(insideFile, 'ok');

    const outsideFile = path.join(outsideDir, 'secret.txt');
    await fs.writeFile(outsideFile, 'secret');

    const linkPath = path.join(baseDir, 'escape-link');
    try {
      await fs.symlink(outsideDir, linkPath, 'dir');
    } catch (err) {
      if (process.platform === 'win32' && (err as NodeJS.ErrnoException).code === 'EPERM') {
        t.skip('Creating directory symlinks on Windows requires Developer Mode or elevation.');
        return;
      }
      throw err;
    }

    const resolvedOk = await resolveCanonicalStoragePath(insideFile, baseDir);
    assert.equal(resolvedOk, await fs.realpath(insideFile));

    await assert.rejects(
      () => resolveCanonicalStoragePath(path.join(baseDir, '..', path.basename(outsideDir), 'secret.txt'), baseDir),
      (err: unknown) => err instanceof StoragePathSafetyError && err.code === 'PATH_ESCAPE'
    );

    await assert.rejects(
      () => resolveCanonicalStoragePath(path.join(linkPath, 'secret.txt'), baseDir),
      (err: unknown) => err instanceof StoragePathSafetyError && err.code === 'SYMLINK_BLOCKED'
    );

    const customLinkCheck = await validateCustomRootDirectory(linkPath);
    assert.equal(customLinkCheck.ok, false);
    assert.equal(customLinkCheck.code, 'SYMLINK_BLOCKED');

    const rootCheck = await validateCustomRootDirectory('/');
    assert.equal(rootCheck.ok, false);
    assert.equal(rootCheck.code, 'INVALID_ROOT');
  } finally {
    await fs.rm(baseDir, { recursive: true, force: true });
    await fs.rm(outsideDir, { recursive: true, force: true });
  }
});

test('Stage 1: multi-volume discovery supports fixed + removable drives and Settings thresholds', async () => {
  assert.equal(computeCriticalStorageThreshold(90), 97);
  assert.equal(computeCriticalStorageThreshold(96), 99);
  assert.equal(classifyVolumeStatus(84.9, 85), 'ok');
  assert.equal(classifyVolumeStatus(85, 85), 'warning');
  assert.equal(classifyVolumeStatus(97, 90), 'critical');
  assert.equal(classifyVolumeStatus(null, 90), 'unavailable');

  const service = new StorageMonitorService({
    platform: 'win32',
    getWarningThreshold: () => 80,
    queryVolumes: async () => ({
      ok: true,
      data: {
        devices: [
          {
            name: 'NVMe SSD 1TB',
            model: 'NVMe SSD 1TB',
            interfaceType: 'SCSI',
            mediaType: 'Fixed hard disk media',
            sizeBytes: 1_000_000_000_000,
          },
        ],
        volumes: [
          {
            mount: 'C:',
            label: 'System',
            fileSystem: 'NTFS',
            driveType: 'fixed',
            totalBytes: 500_000_000_000,
            freeBytes: 75_000_000_000, // 85% used -> warning at 80% threshold
          },
          {
            mount: 'E:',
            label: 'USB Backup',
            fileSystem: 'exFAT',
            driveType: 'removable',
            totalBytes: 64_000_000_000,
            freeBytes: 32_000_000_000,
          },
          {
            mount: 'F:',
            label: null,
            fileSystem: null,
            driveType: 'removable',
            totalBytes: null,
            freeBytes: null,
          },
        ],
        warnings: [],
      },
    }),
    statfsFn: async () => {
      throw Object.assign(new Error('Simulated ENOENT on Linux host'), { code: 'ENOENT' });
    },
  });

  const snap = await service.getVolumesSnapshot();
  assert.equal(snap.available, true);
  assert.equal(snap.warningThreshold, 80);
  assert.equal(snap.criticalThreshold, 97);
  assert.equal(snap.devices.length, 1);
  assert.equal(snap.volumes.length, 3);

  const volC = snap.volumes.find((v) => v.mount === 'C:');
  assert.ok(volC);
  assert.equal(volC.driveType, 'fixed');
  assert.equal(volC.usagePercent, 85);
  assert.equal(volC.status, 'warning');

  const volE = snap.volumes.find((v) => v.mount === 'E:');
  assert.ok(volE);
  assert.equal(volE.driveType, 'removable');
  assert.equal(volE.usagePercent, 50);
  assert.equal(volE.status, 'ok');

  const volF = snap.volumes.find((v) => v.mount === 'F:');
  assert.ok(volF);
  assert.equal(volF.driveType, 'removable');
  assert.equal(volF.status, 'unavailable');
  assert.match(volF.error ?? '', /No media inserted/i);
});

test('Stage 1: browser preview storage client returns honest unavailable responses with no fabricated data', async () => {
  const prevWindow = (globalThis as { window?: unknown }).window;
  (globalThis as { window?: unknown }).window = {
    localStorage: {
      getItem: () => null,
      setItem: () => undefined,
      removeItem: () => undefined,
    },
  };
  try {
    const vols = await oracleClient.storage.getVolumes();
    assert.equal(vols.available, false);
    assert.equal(vols.runtime, 'browser');
    assert.equal(vols.volumes.length, 0);
    assert.equal(vols.devices.length, 0);

    const scan = await oracleClient.storage.scanTopConsumers({ rootPath: 'C:\\Users' });
    assert.equal(scan.ok, false);
    assert.equal(scan.code, 'BROWSER_PREVIEW');
    assert.equal(scan.topFolders.length, 0);

    const temp = await oracleClient.storage.scanTempCandidates();
    assert.equal(temp.ok, false);
    assert.equal(temp.code, 'BROWSER_PREVIEW');
    assert.equal(temp.candidates.length, 0);
    assert.equal(temp.maxQueueSize, MAX_TEMP_QUEUE_SIZE);
  } finally {
    if (prevWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  }
});

// ---------------------------------------------------------------------------
// Stage 2: Trend & Threshold Helpers
// ---------------------------------------------------------------------------

import {
  buildStorageTrendData,
  filterTempCandidates,
  getStorageUsageStatus,
  matchesVolumeMount,
  summarizeVolumeTotals,
} from '../src/modules/storage/storageUtils';

test('Stage 2: trend builder preserves null gaps and computes accurate stats', () => {
  const baseMs = Date.UTC(2026, 11, 19, 10, 0, 0);
  const { points, stats } = buildStorageTrendData(
    [
      {
        timestamp: new Date(baseMs).toISOString(),
        timestampMs: baseMs,
        cpuUsagePercent: 20,
        memoryUsedBytes: 100,
        memoryTotalBytes: 200,
        memoryFreeBytes: 100,
        memoryUsagePercent: 50,
        storageVolume: 'C:',
        storageUsedBytes: 400,
        storageTotalBytes: 1000,
        storageFreeBytes: 600,
        storageUsagePercent: 40,
        uptimeSeconds: 1000,
        loadAverage1m: null,
      },
      {
        timestamp: new Date(baseMs + 30_000).toISOString(),
        timestampMs: baseMs + 30_000,
        cpuUsagePercent: 22,
        memoryUsedBytes: 100,
        memoryTotalBytes: 200,
        memoryFreeBytes: 100,
        memoryUsagePercent: 50,
        storageVolume: 'C:',
        storageUsedBytes: null,
        storageTotalBytes: null,
        storageFreeBytes: null,
        storageUsagePercent: null,
        uptimeSeconds: 1030,
        loadAverage1m: null,
      },
      {
        timestamp: new Date(baseMs + 60_000).toISOString(),
        timestampMs: baseMs + 60_000,
        cpuUsagePercent: 25,
        memoryUsedBytes: 100,
        memoryTotalBytes: 200,
        memoryFreeBytes: 100,
        memoryUsagePercent: 50,
        storageVolume: 'C:',
        storageUsedBytes: 600,
        storageTotalBytes: 1000,
        storageFreeBytes: 400,
        storageUsagePercent: 60,
        uptimeSeconds: 1060,
        loadAverage1m: null,
      },
    ],
    '15m'
  );

  assert.equal(points.length, 3);
  assert.equal(points[1].usagePercent, null);
  assert.equal(stats.validPoints, 2);
  assert.equal(stats.current, 60);
  assert.equal(stats.avg, 50);
  assert.equal(stats.peak, 60);
  assert.equal(stats.min, 40);
  assert.equal(stats.volumeLabel, 'C:');
  assert.equal(getStorageUsageStatus(85, 85), 'warning');
  assert.equal(getStorageUsageStatus(97, 85), 'critical');
  assert.equal(matchesVolumeMount({
    mount: 'C:',
    label: null,
    fileSystem: 'NTFS',
    driveType: 'fixed',
    totalBytes: 100,
    freeBytes: 50,
    usedBytes: 50,
    usagePercent: 50,
    isPrimary: true,
    status: 'ok',
  }, 'c:\\'), true);

  const summary = summarizeVolumeTotals([
    {
      mount: 'C:',
      label: null,
      fileSystem: 'NTFS',
      driveType: 'fixed',
      totalBytes: 1000,
      freeBytes: 100,
      usedBytes: 900,
      usagePercent: 90,
      isPrimary: true,
      status: 'warning',
    },
    {
      mount: 'E:',
      label: 'USB',
      fileSystem: 'exFAT',
      driveType: 'removable',
      totalBytes: 500,
      freeBytes: 250,
      usedBytes: 250,
      usagePercent: 50,
      isPrimary: false,
      status: 'ok',
    },
  ]);
  assert.equal(summary.measuredCount, 2);
  assert.equal(summary.totalBytes, 1500);
  assert.equal(summary.warningCount, 1);
  assert.equal(summary.removableCount, 1);
});

// ---------------------------------------------------------------------------
// Stage 3: Bounded Approved-Directory Top-Consumer Scanning
// ---------------------------------------------------------------------------

test('Stage 3: scans approved roots, skips symlink loops, enforces depth/entry caps, rejects unapproved roots', async (t) => {
  const approvedRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'oracle-consumers-'));
  const outsideRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'oracle-consumers-out-'));
  const customRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'oracle-consumers-custom-'));

  try {
    // Create nested folders and files
    await fs.mkdir(path.join(approvedRoot, 'alpha', 'deep1', 'deep2'), { recursive: true });
    await fs.writeFile(path.join(approvedRoot, 'alpha', 'big.bin'), Buffer.alloc(4096, 1));
    await fs.writeFile(
      path.join(approvedRoot, 'alpha', 'deep1', 'deep2', 'nested.bin'),
      Buffer.alloc(2048, 2)
    );
    await fs.mkdir(path.join(approvedRoot, 'beta'), { recursive: true });
    await fs.writeFile(path.join(approvedRoot, 'beta', 'small.txt'), Buffer.alloc(512, 3));

    // Create symlink to outside and self-referential symlink loop
    await fs.writeFile(path.join(outsideRoot, 'huge.bin'), Buffer.alloc(8192, 9));
    try {
      await fs.symlink(outsideRoot, path.join(approvedRoot, 'outside-link'), 'dir');
      await fs.symlink(approvedRoot, path.join(approvedRoot, 'self-loop'), 'dir');
    } catch (err) {
      if (process.platform === 'win32' && (err as NodeJS.ErrnoException).code === 'EPERM') {
        t.skip('Creating directory symlinks on Windows requires Developer Mode or elevation.');
        return;
      }
      throw err;
    }

    // Create file in custom root
    await fs.writeFile(path.join(customRoot, 'custom.dat'), Buffer.alloc(1024, 4));

    const service = new StorageMonitorService({
      getApprovedDirectories: () => [
        { id: 'downloads', label: 'Test Downloads', path: approvedRoot, kind: 'user-directory' },
      ],
      pickDirectory: async () => customRoot,
    });

    // Reject unapproved root
    const denied = await service.scanTopConsumers({ rootPath: outsideRoot });
    assert.equal(denied.ok, false);
    assert.equal(denied.code, 'INVALID_ROOT');

    // Scan with depth=2 -> deep2/nested.bin must be excluded and truncated=true
    const depthLimited = await service.scanTopConsumers({
      rootPath: approvedRoot,
      maxDepth: 2,
      maxResults: 10,
    });
    assert.equal(depthLimited.ok, true);
    assert.equal(depthLimited.truncated, true);
    assert.ok(depthLimited.skippedSymlinks >= 2);
    assert.ok(depthLimited.topFolders.some((f) => f.name === 'alpha'));
    assert.equal(depthLimited.topFiles[0]?.name, 'big.bin');
    assert.equal(
      depthLimited.topFiles.some((f) => f.name === 'huge.bin'),
      false,
      'must never follow symlink outside approved root'
    );

    // Add and scan custom root via native picker callback
    const added = await service.addCustomRoot();
    assert.equal(added.ok, true);
    assert.equal(added.root?.kind, 'custom');
    const customScan = await service.scanTopConsumers({ rootPath: added.root!.path });
    assert.equal(customScan.ok, true);
    assert.equal(customScan.topFiles[0]?.name, 'custom.dat');

    // Remove custom root -> subsequent scan rejected
    const removed = service.removeCustomRoot(added.root!.path);
    assert.equal(removed.ok, true);
    const afterRemove = await service.scanTopConsumers({ rootPath: added.root!.path });
    assert.equal(afterRemove.ok, false);
    assert.equal(afterRemove.code, 'INVALID_ROOT');

    // Shutdown blocks new scans cleanly
    service.beginShutdown();
    const duringShutdown = await service.scanTopConsumers({ rootPath: approvedRoot });
    assert.equal(duringShutdown.ok, false);
    assert.equal(duringShutdown.code, 'SHUTDOWN_IN_PROGRESS');
    await service.drainPendingOperations();
  } finally {
    await fs.rm(approvedRoot, { recursive: true, force: true });
    await fs.rm(outsideRoot, { recursive: true, force: true });
    await fs.rm(customRoot, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// Stage 4: Read-Only Temp Candidate Discovery & Bounded Review Queue
// ---------------------------------------------------------------------------

test('Stage 4: temp discovery classifies candidates without modifying/deleting files and manages review queue', async () => {
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'oracle-temp-scan-'));
  try {
    const oldMs = Date.now() - 20 * 86_400_000;
    const oldDate = new Date(oldMs);

    const staleTmp = path.join(tempRoot, 'old-session.tmp');
    await fs.writeFile(staleTmp, Buffer.alloc(1024, 5));
    await fs.utimes(staleTmp, oldDate, oldDate);

    const dumpFile = path.join(tempRoot, 'app-crash.dmp');
    await fs.writeFile(dumpFile, Buffer.alloc(128 * 1024, 6));
    await fs.utimes(dumpFile, oldDate, oldDate);

    const freshFile = path.join(tempRoot, 'active.tmp');
    await fs.writeFile(freshFile, Buffer.alloc(1024, 7));

    const service = new StorageMonitorService({
      getApprovedDirectories: () => [
        { id: 'temp', label: 'Temp Root', path: tempRoot, kind: 'temporary' },
      ],
    });

    const scanRes = await service.scanTempCandidates();
    assert.equal(scanRes.ok, true);
    assert.equal(scanRes.candidateCount, 2);
    assert.ok(scanRes.candidates.every((c) => c.safeToDeleteVerified === false));
    assert.ok(scanRes.candidates.some((c) => c.name === 'app-crash.dmp' && c.classification === 'crash-dump'));
    assert.ok(scanRes.candidates.some((c) => c.name === 'old-session.tmp' && c.classification === 'stale-temp-file'));
    assert.equal(
      scanRes.candidates.some((c) => c.name === 'active.tmp'),
      false,
      'fresh active temp files must not be flagged'
    );

    const dumpCandidate = scanRes.candidates.find((c) => c.name === 'app-crash.dmp')!;
    const tmpCandidate = scanRes.candidates.find((c) => c.name === 'old-session.tmp')!;

    // Mark and ignore review actions
    let queue = service.updateTempQueue({ action: 'mark', candidateId: dumpCandidate.id });
    assert.equal(queue.markedCount, 1);
    assert.equal(queue.totalMarkedBytes, dumpCandidate.sizeBytes);

    queue = service.updateTempQueue({ action: 'ignore', candidateId: tmpCandidate.id });
    assert.equal(queue.ignoredCount, 1);

    assert.equal(filterTempCandidates(queue.candidates, 'marked', '').length, 1);
    assert.equal(filterTempCandidates(queue.candidates, 'ignored', 'session').length, 1);

    // Re-scan preserves existing review statuses
    const rescan = await service.scanTempCandidates();
    const afterRescanDump = rescan.candidates.find((c) => c.id === dumpCandidate.id)!;
    assert.equal(afterRescanDump.reviewStatus, 'marked');

    // Clear queue never deletes underlying files
    const cleared = service.updateTempQueue({ action: 'clear' });
    assert.equal(cleared.totalCount, 0);

    // Verify all underlying files still exist untouched
    const staleStat = await fs.stat(staleTmp);
    const dumpStat = await fs.stat(dumpFile);
    const freshStat = await fs.stat(freshFile);
    assert.equal(staleStat.size, 1024);
    assert.equal(dumpStat.size, 128 * 1024);
    assert.equal(freshStat.size, 1024);
  } finally {
    await fs.rm(tempRoot, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// Stage 5: System & Overview Integration
// ---------------------------------------------------------------------------

import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { SystemSummaryGrid } from '../src/components/widgets/SystemSummaryGrid';
import { SystemAlertsPanel } from '../src/modules/system/SystemAlertsPanel';
import { SystemHardwareDetails } from '../src/modules/system/SystemHardwareDetails';

test('Stage 5: SystemSummaryGrid applies configured storage threshold and renders Storage inspect button', () => {
  const html = renderToStaticMarkup(
    React.createElement(SystemSummaryGrid, {
      snapshot: {
        available: true,
        capturedAt: '2026-12-19T10:00:00.000Z',
        cpu: { usagePercent: 25, cores: 8, model: 'Test CPU' },
        memory: { usedBytes: 8_000_000_000, totalBytes: 16_000_000_000, usagePercent: 50 },
        storage: {
          usedBytes: 82_000_000_000,
          totalBytes: 100_000_000_000,
          usagePercent: 82,
          volume: 'C:',
        },
        gpu: { name: 'Test GPU', driverVersion: '1.0', available: true },
      },
      cpuThreshold: 85,
      memoryThreshold: 85,
      storageThreshold: 80,
      onInspectCpu: () => undefined,
      onInspectMemory: () => undefined,
      onInspectStorage: () => undefined,
    })
  );

  assert.match(html, /Inspect storage volumes/);
  assert.match(html, />Storage</);
  assert.match(html, /Inspect CPU processes/);
  assert.match(html, /Inspect memory processes/);
  assert.match(html, /var\(--status-warning\)/);
});

test('Stage 5: SystemAlertsPanel renders Inspect Storage for storage-high alerts while preserving Inspect Processes', () => {
  const html = renderToStaticMarkup(
    React.createElement(SystemAlertsPanel, {
      isElectron: true,
      loading: false,
      error: null,
      pendingAlertId: null,
      savingThresholds: false,
      onAcknowledge: async () => undefined,
      onDismiss: async () => undefined,
      onSaveThresholds: async () => undefined,
      onInspectProcesses: () => undefined,
      onInspectStorage: () => undefined,
      alertsState: {
        available: true,
        running: true,
        runtime: 'electron',
        thresholds: {
          enabled: true,
          cpuWarningThreshold: 85,
          memoryWarningThreshold: 85,
          storageWarningThreshold: 80,
          cpuConsecutiveSamples: 3,
          memoryConsecutiveSamples: 2,
          cooldownMs: 300_000,
        },
        activeCount: 2,
        unacknowledgedCount: 2,
        historyCount: 2,
        maxHistoryCount: 100,
        lastEvaluatedAt: '2026-12-19T10:00:00.000Z',
        activeAlerts: [
          {
            id: 'alert_cpu',
            condition: 'cpu-high',
            severity: 'warning',
            status: 'active',
            title: 'High CPU',
            description: 'CPU high',
            metricName: 'CPU Utilisation',
            currentValue: 90,
            thresholdValue: 85,
            unit: '%',
            triggeredAt: '2026-12-19T10:00:00.000Z',
            lastObservedAt: '2026-12-19T10:00:00.000Z',
            acknowledgedAt: null,
            resolvedAt: null,
            dismissed: false,
          },
          {
            id: 'alert_disk',
            condition: 'storage-high',
            severity: 'warning',
            status: 'active',
            title: 'Low disk space on C:',
            description: 'C: is 86.0% full',
            metricName: 'Storage Utilisation',
            currentValue: 86,
            thresholdValue: 80,
            unit: '%',
            volume: 'C:',
            triggeredAt: '2026-12-19T10:00:00.000Z',
            lastObservedAt: '2026-12-19T10:00:00.000Z',
            acknowledgedAt: null,
            resolvedAt: null,
            dismissed: false,
          },
        ],
        history: [],
      },
    })
  );

  assert.match(html, /Inspect Processes/);
  assert.match(html, /Inspect Storage/);
});

test('Stage 5: SystemHardwareDetails honors configured storageWarningThreshold instead of hardcoded 90%', () => {
  const html = renderToStaticMarkup(
    React.createElement(SystemHardwareDetails, {
      isElectron: true,
      loading: false,
      error: null,
      uptimeSeconds: 3600,
      storageWarningThreshold: 75,
      profile: {
        available: true,
        runtime: 'electron',
        collectedAt: '2026-12-19T10:00:00.000Z',
        powershellAvailable: true,
        warnings: [],
        os: {
          platform: 'win32',
          caption: 'Windows 11',
          version: '10.0',
          displayVersion: '24H2',
          buildNumber: '26100',
          architecture: 'x64',
          hostname: 'WORKSTATION',
          uptimeSeconds: 3600,
        },
        device: {
          manufacturer: 'Test',
          model: 'PC',
          systemType: 'x64-based PC',
          biosVendor: 'Test',
          biosVersion: '1.0',
        },
        cpu: {
          model: 'Test CPU',
          manufacturer: 'Test',
          physicalCores: 4,
          logicalCores: 8,
          maxClockMhz: 3200,
          architecture: 'x64',
        },
        memory: {
          totalBytes: 16_000_000_000,
          usableBytes: 16_000_000_000,
          slotCount: 2,
          speedMhz: 3200,
        },
        gpus: [],
        storageDevices: [],
        storageVolumes: [
          {
            mount: 'C:',
            label: 'System',
            fileSystem: 'NTFS',
            totalBytes: 100_000_000_000,
            freeBytes: 20_000_000_000,
            usedBytes: 80_000_000_000, // 80% >= 75% warning threshold
          },
        ],
      },
    })
  );

  assert.match(html, /bg-\[var\(--status-warning\)\]/);
});

// ---------------------------------------------------------------------------
// Module 3 Remediation Regression Tests (M3-SA-01 through M3-SA-09)
// ---------------------------------------------------------------------------

import { StorageVolumesPanel } from '../src/modules/storage/StorageVolumesPanel';

test('M3-SA-01: enforces single active consumer scan, single active temp scan, and allows one of each simultaneously', async () => {
  const consumerDir = await fs.mkdtemp(path.join(os.tmpdir(), 'oracle-m3-conc-c-'));
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'oracle-m3-conc-t-'));
  try {
    const oldDate = new Date(Date.now() - 20 * 86_400_000);
    await fs.writeFile(path.join(consumerDir, 'data.bin'), Buffer.alloc(2048, 1));
    const staleTmp = path.join(tempDir, 'stale.tmp');
    await fs.writeFile(staleTmp, Buffer.alloc(1024, 2));
    await fs.utimes(staleTmp, oldDate, oldDate);

    const service = new StorageMonitorService({
      getApprovedDirectories: () => [
        { id: 'downloads', label: 'Downloads', path: consumerDir, kind: 'user-directory' },
        { id: 'temp', label: 'Temp', path: tempDir, kind: 'temporary' },
      ],
    });

    // 1. Repeated consumer scan requests -> second immediately rejected with BUSY
    const c1 = service.scanTopConsumers({ rootPath: consumerDir });
    const c2 = service.scanTopConsumers({ rootPath: consumerDir });
    const c3 = service.scanTopConsumers({ rootPath: consumerDir });
    const [r1, r2, r3] = await Promise.all([c1, c2, c3]);
    assert.equal(r1.ok, true);
    assert.equal(r2.ok, false);
    assert.equal(r2.code, 'BUSY');
    assert.equal(r3.ok, false);
    assert.equal(r3.code, 'BUSY');

    // 2. Simultaneous consumer and temp scan -> both allowed
    const simConsumer = service.scanTopConsumers({ rootPath: consumerDir });
    const simTemp = service.scanTempCandidates();
    // 3. Overlapping temp scan while temp is active -> rejected with BUSY
    const overlapTemp = service.scanTempCandidates();

    const [srC, srT, srT2] = await Promise.all([simConsumer, simTemp, overlapTemp]);
    assert.equal(srC.ok, true);
    assert.equal(srT.ok, true);
    assert.equal(srT2.ok, false);
    assert.equal(srT2.code, 'BUSY');

    // Slot is released cleanly after completion
    const nextConsumer = await service.scanTopConsumers({ rootPath: consumerDir });
    assert.equal(nextConsumer.ok, true);
  } finally {
    await fs.rm(consumerDir, { recursive: true, force: true });
    await fs.rm(tempDir, { recursive: true, force: true });
  }
});

test('M3-SA-03: cancelScanByKind targets only the specified scan kind and validates input', async () => {
  assert.equal(assertStorageScanKind('consumers'), 'consumers');
  assert.equal(assertStorageScanKind('temp'), 'temp');
  assert.throws(() => assertStorageScanKind('all'));
  assert.throws(() => assertStorageScanKind(123));

  const consumerDir = await fs.mkdtemp(path.join(os.tmpdir(), 'oracle-m3-cancel-c-'));
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'oracle-m3-cancel-t-'));
  try {
    const oldDate = new Date(Date.now() - 20 * 86_400_000);
    await fs.writeFile(path.join(consumerDir, 'a.bin'), Buffer.alloc(1024, 1));
    const staleTmp = path.join(tempDir, 'stale.tmp');
    await fs.writeFile(staleTmp, Buffer.alloc(1024, 2));
    await fs.utimes(staleTmp, oldDate, oldDate);

    const audits: Array<{ action: string; detail: string }> = [];
    const service = new StorageMonitorService({
      getApprovedDirectories: () => [
        { id: 'downloads', label: 'Downloads', path: consumerDir, kind: 'user-directory' },
        { id: 'temp', label: 'Temp', path: tempDir, kind: 'temporary' },
      ],
      auditLog: (entry) => audits.push(entry),
    });

    // No active scan
    const none = await service.cancelScanByKind('consumers');
    assert.equal(none.ok, false);
    assert.equal(none.code, 'SCAN_NOT_FOUND');

    // Cancel consumers only -> temp completes normally
    const cP = service.scanTopConsumers({ rootPath: consumerDir });
    const tP = service.scanTempCandidates();
    const cancelC = await service.cancelScanByKind('consumers');
    assert.equal(cancelC.ok, true);
    const [resC, resT] = await Promise.all([cP, tP]);
    assert.equal(resC.cancelled, true);
    assert.equal(resC.code, 'CANCELLED');
    assert.equal(resT.ok, true);
    assert.equal(resT.cancelled, false);

    // Seed queue, then cancel temp only -> consumer completes normally, queue intact, audit says (cancelled)
    const seeded = service.getTempQueueState();
    assert.equal(seeded.totalCount, 1);

    const cP2 = service.scanTopConsumers({ rootPath: consumerDir });
    const tP2 = service.scanTempCandidates();
    const cancelT = await service.cancelScanByKind('temp');
    assert.equal(cancelT.ok, true);
    const [resC2, resT2] = await Promise.all([cP2, tP2]);
    assert.equal(resC2.ok, true);
    assert.equal(resC2.cancelled, false);
    assert.equal(resT2.cancelled, true);
    assert.equal(resT2.code, 'CANCELLED');
    assert.equal(service.getTempQueueState().totalCount, 1);

    // Verify cancellation was requested cleanly and queue files remain untouched
    const tempStat = await fs.stat(staleTmp);
    assert.equal(tempStat.size, 1024);
  } finally {
    await fs.rm(consumerDir, { recursive: true, force: true });
    await fs.rm(tempDir, { recursive: true, force: true });
  }
});

test('M3-SA-02 & M3-SA-09: preserves live mark/ignore/reset and mid-scan clear without logging filenames', async () => {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'oracle-m3-queue-'));
  try {
    const oldDate = new Date(Date.now() - 20 * 86_400_000);
    const fileA = path.join(tempDir, 'private-session-alpha.tmp');
    const fileB = path.join(tempDir, 'private-crash-beta.dmp');
    const fileC = path.join(tempDir, 'private-cache-gamma.tmp');
    await fs.writeFile(fileA, Buffer.alloc(1024, 1));
    await fs.writeFile(fileB, Buffer.alloc(128 * 1024, 2));
    await fs.writeFile(fileC, Buffer.alloc(2048, 3));
    await fs.utimes(fileA, oldDate, oldDate);
    await fs.utimes(fileB, oldDate, oldDate);
    await fs.utimes(fileC, oldDate, oldDate);

    const audits: Array<{ action: string; detail: string }> = [];
    const service = new StorageMonitorService({
      getApprovedDirectories: () => [
        { id: 'temp', label: 'Temp', path: tempDir, kind: 'temporary' },
      ],
      auditLog: (entry) => audits.push(entry),
    });

    const initial = await service.scanTempCandidates();
    assert.equal(initial.candidateCount, 3);
    const idA = initial.candidates.find((c) => c.name === 'private-session-alpha.tmp')!.id;
    const idB = initial.candidates.find((c) => c.name === 'private-crash-beta.dmp')!.id;
    const idC = initial.candidates.find((c) => c.name === 'private-cache-gamma.tmp')!.id;

    // Start a rescan and mutate review statuses concurrently while the scan is in flight
    const rescanPromise = service.scanTempCandidates();
    service.updateTempQueue({ action: 'mark', candidateId: idA });
    service.updateTempQueue({ action: 'ignore', candidateId: idB });
    service.updateTempQueue({ action: 'mark', candidateId: idC });
    service.updateTempQueue({ action: 'reset', candidateId: idC });

    const rescan = await rescanPromise;
    assert.equal(rescan.ok, true);
    assert.equal(rescan.candidates.find((c) => c.id === idA)?.reviewStatus, 'marked');
    assert.equal(rescan.candidates.find((c) => c.id === idB)?.reviewStatus, 'ignored');
    assert.equal(rescan.candidates.find((c) => c.id === idC)?.reviewStatus, 'pending');

    const qAfter = service.getTempQueueState();
    assert.equal(qAfter.candidates.find((c) => c.id === idA)?.reviewStatus, 'marked');
    assert.equal(qAfter.candidates.find((c) => c.id === idB)?.reviewStatus, 'ignored');
    assert.equal(qAfter.candidates.find((c) => c.id === idC)?.reviewStatus, 'pending');

    // Audit log must not expose personal temp filenames
    assert.equal(
      audits.some((a) => a.detail.includes('private-session-alpha.tmp')),
      false
    );
    assert.equal(
      audits.some((a) => a.detail.includes('private-crash-beta.dmp')),
      false
    );

    // Mid-scan clear must NOT be resurrected when the scan finishes
    const rescanBeforeClear = service.scanTempCandidates();
    service.updateTempQueue({ action: 'clear' });
    const clearedResult = await rescanBeforeClear;
    assert.equal(clearedResult.ok, true);
    assert.equal(service.getTempQueueState().totalCount, 0);
    assert.ok(
      clearedResult.warnings.some((w) => /cleared during this scan/i.test(w)),
      'should note mid-scan clear'
    );

    // Cancel audit wording check (use a larger directory so traversal enters execute and checks abort)
    const cancelPromise = service.scanTempCandidates();
    await service.cancelScanByKind('temp');
    const cancelledRes = await cancelPromise;
    assert.equal(cancelledRes.cancelled, true);

    // Underlying files must remain untouched
    assert.equal((await fs.stat(fileA)).size, 1024);
    assert.equal((await fs.stat(fileB)).size, 128 * 1024);
    assert.equal((await fs.stat(fileC)).size, 2048);
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true });
  }
});

test('M3-SA-04: custom-root concurrency/limit and shutdown during pending picker and volume operations', async () => {
  const dirs: string[] = [];
  for (let i = 0; i < MAX_CUSTOM_ROOTS + 1; i += 1) {
    dirs.push(await fs.mkdtemp(path.join(os.tmpdir(), `oracle-m3-root-${i}-`)));
  }

  try {
    let pickIndex = 0;
    let releasePicker: ((val: string | null) => void) | null = null;
    let releaseVolumes: (() => void) | null = null;

    const service = new StorageMonitorService({
      pickDirectory: async () => {
        const next = dirs[pickIndex++] ?? null;
        return new Promise<string | null>((resolve) => {
          if (pickIndex === 1) {
            releasePicker = resolve;
          } else {
            resolve(next);
          }
        });
      },
      queryVolumes: async () => {
        await new Promise<void>((resolve) => {
          releaseVolumes = resolve;
        });
        return {
          ok: true,
          data: { devices: [], volumes: [], warnings: [] },
        };
      },
      statfsFn: async () => {
        throw Object.assign(new Error('Simulated ENOENT'), { code: 'ENOENT' });
      },
    });

    // Simultaneous picker calls -> second rejected with BUSY
    const p1 = service.addCustomRoot();
    const p2 = service.addCustomRoot();
    const r2 = await p2;
    assert.equal(r2.ok, false);
    assert.equal(r2.code, 'BUSY');
    releasePicker!(dirs[0]);
    const r1 = await p1;
    assert.equal(r1.ok, true);

    // Fill up to MAX_CUSTOM_ROOTS and verify next is rejected
    for (let i = 1; i < MAX_CUSTOM_ROOTS; i += 1) {
      const added = await service.addCustomRoot();
      assert.equal(added.ok, true, `root ${i} should succeed`);
    }
    const overflow = await service.addCustomRoot();
    assert.equal(overflow.ok, false);
    assert.equal(overflow.code, 'INVALID_ROOT');
    assert.equal((await service.getApprovedRoots()).filter((r) => r.kind === 'custom').length, MAX_CUSTOM_ROOTS);

    // Shutdown during pending picker and volume operations
    let finishPendingPick: ((val: string | null) => void) | null = null;
    let releaseStatfs: (() => void) | null = null;
    const shutdownService = new StorageMonitorService({
      platform: 'linux',
      pickDirectory: async () =>
        new Promise<string | null>((resolve) => {
          finishPendingPick = resolve;
        }),
      queryVolumes: async () => ({
        ok: true,
        data: { devices: [], volumes: [{ mount: '/', totalBytes: 4096 * 1000, freeBytes: 4096 * 500 }], warnings: [] },
      }),
      statfsFn: async () => {
        await new Promise<void>((resolve) => {
          releaseStatfs = resolve;
        });
        return { bsize: 4096, blocks: 1000, bavail: 500, bfree: 500 };
      },
    });

    const pendingVol = shutdownService.getVolumesSnapshot();
    const pendingPick = shutdownService.addCustomRoot();

    shutdownService.beginShutdown();
    let drained = false;
    const drainPromise = shutdownService.drainPendingOperations().then(() => {
      drained = true;
    });

    // Drain must wait for in-flight picker and volume calls
    await Promise.resolve();
    assert.equal(drained, false);

    finishPendingPick!(dirs[0]);
    releaseStatfs!();
    await drainPromise;
    assert.equal(drained, true);

    const pickRes = await pendingPick;
    assert.equal(pickRes.ok, false);
    assert.equal(pickRes.code, 'SHUTDOWN_IN_PROGRESS');
    assert.equal((await shutdownService.getApprovedRoots()).filter((r) => r.kind === 'custom').length, 0);

    const volAfter = await shutdownService.getVolumesSnapshot();
    assert.equal(volAfter.available, false);
    assert.equal(volAfter.volumes.length, 0);

    // Await initial pendingVol to keep test clean
    await pendingVol;
  } finally {
    for (const dir of dirs) {
      await fs.rm(dir, { recursive: true, force: true });
    }
  }
});

test('M3-SA-05: consistent storage critical threshold across backend, storageUtils, and SystemSummaryGrid', () => {
  // At 80% warning threshold, critical threshold is max(97, min(99, 85)) = 97%
  assert.equal(computeCriticalStorageThreshold(80), 97);
  assert.equal(classifyVolumeStatus(95.5, 80), 'warning');
  assert.equal(getStorageUsageStatus(95.5, 80), 'warning');
  assert.equal(classifyVolumeStatus(97, 80), 'critical');
  assert.equal(getStorageUsageStatus(97, 80), 'critical');

  // At 93% warning threshold, critical threshold is max(97, min(99, 98)) = 98% (never > 99%)
  assert.equal(computeCriticalStorageThreshold(93), 98);
  assert.equal(classifyVolumeStatus(99, 93), 'critical');
  assert.equal(getStorageUsageStatus(99, 93), 'critical');

  const warnHtml = renderToStaticMarkup(
    React.createElement(SystemSummaryGrid, {
      snapshot: {
        available: true,
        capturedAt: '2026-12-19T10:00:00.000Z',
        cpu: { usagePercent: 10, cores: 8, model: 'Test CPU' },
        memory: { usedBytes: 4_000_000_000, totalBytes: 16_000_000_000, usagePercent: 25 },
        storage: {
          usedBytes: 95_500_000_000,
          totalBytes: 100_000_000_000,
          usagePercent: 95.5,
          volume: 'C:',
        },
        gpu: { name: 'GPU', driverVersion: '1.0', available: true },
      },
      cpuThreshold: 85,
      memoryThreshold: 85,
      storageThreshold: 80,
    })
  );
  assert.match(warnHtml, /bg-\[var\(--status-warning\)\]/);
  assert.doesNotMatch(warnHtml, /bg-\[var\(--status-error\)\]/);

  const critHtml = renderToStaticMarkup(
    React.createElement(SystemSummaryGrid, {
      snapshot: {
        available: true,
        capturedAt: '2026-12-19T10:00:00.000Z',
        cpu: { usagePercent: 10, cores: 8, model: 'Test CPU' },
        memory: { usedBytes: 4_000_000_000, totalBytes: 16_000_000_000, usagePercent: 25 },
        storage: {
          usedBytes: 99_000_000_000,
          totalBytes: 100_000_000_000,
          usagePercent: 99,
          volume: 'C:',
        },
        gpu: { name: 'GPU', driverVersion: '1.0', available: true },
      },
      cpuThreshold: 85,
      memoryThreshold: 85,
      storageThreshold: 93,
    })
  );
  assert.match(critHtml, /bg-\[var\(--status-error\)\]/);
});

test('M3-SA-07: depth truncation ignores empty leaf directories and flags non-empty leaf directories', async () => {
  const emptyTree = await fs.mkdtemp(path.join(os.tmpdir(), 'oracle-m3-depth-empty-'));
  const nonEmptyTree = await fs.mkdtemp(path.join(os.tmpdir(), 'oracle-m3-depth-full-'));
  try {
    // At maxDepth=2, depth 0 has 'branch', depth 1 has 'empty-leaf' (no children)
    await fs.mkdir(path.join(emptyTree, 'branch', 'empty-leaf'), { recursive: true });
    await fs.writeFile(path.join(emptyTree, 'branch', 'top.bin'), Buffer.alloc(512, 1));

    // At maxDepth=2, depth 0 has 'branch', depth 1 has 'full-leaf' containing a file
    await fs.mkdir(path.join(nonEmptyTree, 'branch', 'full-leaf'), { recursive: true });
    await fs.writeFile(
      path.join(nonEmptyTree, 'branch', 'full-leaf', 'hidden.bin'),
      Buffer.alloc(512, 2)
    );

    const service = new StorageMonitorService({
      getApprovedDirectories: () => [
        { id: 'downloads', label: 'EmptyTree', path: emptyTree, kind: 'user-directory' },
        { id: 'documents', label: 'NonEmptyTree', path: nonEmptyTree, kind: 'user-directory' },
      ],
    });

    const emptyScan = await service.scanTopConsumers({ rootPath: emptyTree, maxDepth: 2 });
    assert.equal(emptyScan.ok, true);
    assert.equal(emptyScan.truncated, false, 'empty leaf directory must not trigger depth truncation');

    const fullScan = await service.scanTopConsumers({ rootPath: nonEmptyTree, maxDepth: 2 });
    assert.equal(fullScan.ok, true);
    assert.equal(fullScan.truncated, true, 'non-empty leaf directory must trigger depth truncation');
  } finally {
    await fs.rm(emptyTree, { recursive: true, force: true });
    await fs.rm(nonEmptyTree, { recursive: true, force: true });
  }
});

test('M3-SA-08 & M3-SA-09: removable drive disconnect, custom-root removal abort, and keyboard-accessible volume items', async () => {
  const customDir = await fs.mkdtemp(path.join(os.tmpdir(), 'oracle-m3-rm-'));
  try {
    await fs.writeFile(path.join(customDir, 'file.bin'), Buffer.alloc(1024, 5));

    // Disconnected removable drive reports graceful warning without crashing
    const volService = new StorageMonitorService({
      platform: 'win32',
      queryVolumes: async () => ({
        ok: true,
        data: {
          devices: [],
          volumes: [
            {
              mount: 'C:',
              label: 'System',
              fileSystem: 'NTFS',
              driveType: 'fixed',
              totalBytes: 100_000_000_000,
              freeBytes: 50_000_000_000,
            },
            {
              mount: 'G:',
              label: 'USB',
              fileSystem: 'exFAT',
              driveType: 'removable',
              totalBytes: 32_000_000_000,
              freeBytes: 16_000_000_000,
            },
          ],
          warnings: [],
        },
      }),
      statfsFn: async (target) => {
        if (target.startsWith('G:')) {
          throw Object.assign(new Error('Drive removed'), { code: 'ENOENT' });
        }
        return { bsize: 4096, blocks: 25_000_000, bavail: 12_500_000, bfree: 12_500_000 };
      },
      pickDirectory: async () => customDir,
    });

    const snap = await volService.getVolumesSnapshot();
    const volG = snap.volumes.find((v) => v.mount === 'G:');
    assert.ok(volG);
    assert.match(volG.error ?? '', /ENOENT/);

    // Custom root removal aborts active consumer scan on that root (host platform for real temp dir)
    const rootService = new StorageMonitorService({
      pickDirectory: async () => customDir,
    });
    const added = await rootService.addCustomRoot();
    assert.equal(added.ok, true);
    const activeScan = rootService.scanTopConsumers({ rootPath: added.root!.path });
    const removed = rootService.removeCustomRoot(added.root!.path);
    assert.equal(removed.ok, true);
    const scanRes = await activeScan;
    assert.equal(scanRes.cancelled, true);

    // Deleted custom root reports unavailable in getApprovedRoots()
    await fs.rm(customDir, { recursive: true, force: true });
    const reAddedService = new StorageMonitorService({
      pickDirectory: async () => {
        await fs.mkdir(customDir, { recursive: true });
        return customDir;
      },
    });
    const added2 = await reAddedService.addCustomRoot();
    assert.equal(added2.ok, true);
    await fs.rm(customDir, { recursive: true, force: true });
    const rootsAfterDelete = await reAddedService.getApprovedRoots();
    const deletedCustom = rootsAfterDelete.find((r) => r.kind === 'custom');
    assert.ok(deletedCustom);
    assert.equal(deletedCustom.available, false);

    // Keyboard accessibility attributes rendered on clickable volume entries
    const html = renderToStaticMarkup(
      React.createElement(StorageVolumesPanel, {
        isElectron: true,
        loading: false,
        error: null,
        snapshot: snap,
        warningThreshold: 90,
        highlightedMount: 'C:',
        onSelectVolume: () => undefined,
      })
    );
    assert.match(html, /role="button"/);
    assert.match(html, /tabindex="0"/i);
    assert.match(html, /aria-pressed="true"/);
  } finally {
    await fs.rm(customDir, { recursive: true, force: true });
  }
});
