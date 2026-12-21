import assert from 'node:assert/strict';
import test from 'node:test';
import {
  classifyApplicationCategory,
  normalizeInstalledApplications,
  ApplicationsMonitorService,
} from '../electron/services/applications/index.js';

test('Applications: classification categorizes known software correctly', () => {
  assert.equal(classifyApplicationCategory('Google Chrome', 'Google LLC'), 'Desktop Applications');
  assert.equal(classifyApplicationCategory('Microsoft Visual Studio Code', 'Microsoft Corporation'), 'Development Tools');
  assert.equal(classifyApplicationCategory('Steam', 'Valve Corporation'), 'Games');
  assert.equal(classifyApplicationCategory('NVIDIA Graphics Driver', 'NVIDIA Corporation'), 'System Utilities');
  assert.equal(classifyApplicationCategory('Unknown Widget', 'Independent'), 'Other');
});

test('Applications: normalization cleans strings, assigns stable IDs, and filters empty names', () => {
  const rawPayload = {
    warnings: [' Low risk registry warning '],
    applications: [
      {
        name: '  Visual Studio Code  ',
        publisher: 'Microsoft Corporation',
        version: '1.85.0',
        installLocation: 'C:\\Program Files\\VSCode',
        uninstallString: 'C:\\VSCode\\uninstall.exe',
        displayIcon: 'C:\\VSCode\\Code.ico',
        scope: 'system',
        registryKey: 'HKLM\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\VSCode',
      },
      {
        name: '', // Empty name should be skipped
        publisher: 'Bad',
      },
      {
        name: 'Visual Studio Code', // Duplicate name should get suffix ID
        publisher: 'Microsoft Corporation',
        version: '1.84.0',
        scope: 'user',
        registryKey: 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\VSCode',
      },
    ],
  };

  const { applications, warnings } = normalizeInstalledApplications(rawPayload);
  assert.equal(warnings.length, 1);
  assert.equal(warnings[0], 'Low risk registry warning');
  assert.equal(applications.length, 2);
  assert.equal(applications[0].id, 'app-visual-studio-code');
  assert.equal(applications[0].name, 'Visual Studio Code');
  assert.equal(applications[0].category, 'Development Tools');
  assert.equal(applications[0].scope, 'system');
  assert.equal(applications[1].id, 'app-visual-studio-code-2');
  assert.equal(applications[1].scope, 'user');
});

test('ApplicationsMonitorService: gets snapshot with process correlation enrichment', async () => {
  const mockQueryApps = async () => ({
    ok: true,
    data: {
      capturedAt: new Date().toISOString(),
      applications: [
        {
          name: 'Google Chrome',
          publisher: 'Google LLC',
          version: '120.0.0.0',
          installLocation: 'C:\\Program Files\\Google\\Chrome\\Application',
          scope: 'system',
          registryKey: 'HKLM\\Uninstall\\Chrome',
        },
      ],
      warnings: [],
    },
  });

  const mockGetProcessSnapshot = async () => ({
    available: true,
    running: true,
    runtime: 'electron' as const,
    collectedAt: new Date().toISOString(),
    warnings: [],
    cpuBasis: 'normalized-logical-cores' as const,
    logicalCores: 8,
    totalMemoryBytes: 16_000_000_000,
    processCount: 1,
    applicationCount: 1,
    baselineEstablished: true,
    historyTrackedProcesses: 1,
    maxHistorySamplesPerProcess: 60,
    processes: [
      {
        pid: 1234,
        parentPid: 100,
        name: 'chrome.exe',
        executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
        workingSetBytes: 256_000_000,
        privateBytes: 128_000_000,
        memoryPercent: 1.6,
        cpuTimeMs: 5000,
        cpuUsagePercent: 3.5,
        threadCount: 24,
        sessionId: 1,
        startTime: '2026-12-19T00:00:00Z',
        windowTitle: 'Google Chrome',
        isProtected: false,
        protectionReason: null,
        isOracleProcess: false,
      },
    ],
    applications: [],
  });

  const service = new ApplicationsMonitorService({
    platform: 'win32',
    queryApps: mockQueryApps,
    getProcessSnapshot: mockGetProcessSnapshot,
  });

  const snapshot = await service.getSnapshot({ forceRefresh: true });
  assert.equal(snapshot.available, true);
  assert.equal(snapshot.applications.length, 1);
  const chromeApp = snapshot.applications[0];
  assert.equal(chromeApp.name, 'Google Chrome');
  assert.equal(chromeApp.running, true);
  assert.deepEqual(chromeApp.activePids, [1234]);
  assert.equal(chromeApp.cpuUsagePercent, 3.5);
  assert.equal(chromeApp.memoryUsageBytes, 256_000_000);
});

test('P2-AUD-04: process correlation uses strict canonical path containment with zero false matches or double-counting', async () => {
  const { associateProcessesWithApplications } = await import(
    '../electron/services/applications/index.js'
  );

  const makeProc = (pid: number, name: string, executablePath: string | null, cpu: number, mem: number) => ({
    pid,
    parentPid: 1,
    name,
    executablePath,
    workingSetBytes: mem,
    privateBytes: mem,
    memoryPercent: 1,
    cpuTimeMs: 100,
    cpuUsagePercent: cpu,
    threadCount: 4,
    sessionId: 1,
    startTime: null,
    windowTitle: null,
    isProtected: false,
    protectionReason: null,
    isOracleProcess: false,
  });

  const apps = normalizeInstalledApplications({
    applications: [
      { name: 'Foo', publisher: 'Acme', installLocation: 'C:\\Program Files\\Foo', scope: 'system' },
      { name: 'FooBar', publisher: 'Acme', installLocation: 'C:\\Program Files\\FooBar', scope: 'system' },
      { name: 'Foo Suite Sub', publisher: 'Acme', installLocation: 'C:\\Program Files\\Foo\\Sub', scope: 'system' },
      { name: 'WinApp', publisher: 'Acme', installLocation: 'C:\\Program Files', scope: 'system' }, // generic root rejected
      { name: 'NoPath App', publisher: 'Acme', installLocation: null, scope: 'user' },
      { name: 'Git Edge', publisher: 'Acme', installLocation: 'C:\\Tools\\CustomTool', scope: 'system' },
    ],
  }).applications;

  associateProcessesWithApplications(
    apps,
    [
      // FooBar exe must NOT match Foo
      makeProc(10, 'foobar.exe', 'c:\\program files\\foobar\\foobar.exe', 5, 100_000_000),
      // Nested Sub exe must match ONLY Foo Suite Sub (longest canonical path), not Foo
      makeProc(20, 'sub.exe', 'C:\\Program Files\\Foo\\Sub\\bin\\sub.exe', 2.5, 50_000_000),
      // Duplicate PID must only be counted once
      makeProc(20, 'sub.exe', 'C:\\Program Files\\Foo\\Sub\\bin\\sub.exe', 2.5, 50_000_000),
      // Short unrelated executable names must NOT match by substring
      makeProc(30, 'app.exe', 'C:\\Random\\app.exe', 10, 200_000_000),
      makeProc(31, 'win.exe', 'C:\\Windows\\System32\\win.exe', 10, 200_000_000),
      makeProc(32, 'git.exe', 'C:\\PortableGit\\git.exe', 10, 200_000_000),
      makeProc(33, 'edge.exe', 'C:\\Other\\edge.exe', 10, 200_000_000),
      // Missing executablePath must not match
      makeProc(34, 'nopath.exe', null, 1, 10_000_000),
    ],
    'win32'
  );

  const byName = Object.fromEntries(apps.map((a) => [a.name, a]));
  assert.equal(byName['Foo'].running, false);
  assert.deepEqual(byName['FooBar'].activePids, [10]);
  assert.equal(byName['FooBar'].cpuUsagePercent, 5);
  assert.deepEqual(byName['Foo Suite Sub'].activePids, [20]);
  assert.equal(byName['Foo Suite Sub'].cpuUsagePercent, 2.5);
  assert.equal(byName['Foo Suite Sub'].memoryUsageBytes, 50_000_000);
  assert.equal(byName['WinApp'].running, false);
  assert.equal(byName['NoPath App'].running, false);
  assert.equal(byName['Git Edge'].running, false);
});

test('P2-AUD-08 & P2-AUD-13: deduplication, Microsoft desktop categorization, truncation metadata, failure running=false, and shutdown recheck', async () => {
  const { APPLICATIONS_MAX_ITEMS } = await import('../electron/services/applications/index.js');

  // Desktop apps from Microsoft classify as Desktop Applications, not System Utilities
  assert.equal(classifyApplicationCategory('Microsoft Word', 'Microsoft Corporation'), 'Desktop Applications');
  assert.equal(classifyApplicationCategory('Microsoft Edge', 'Microsoft Corporation'), 'Desktop Applications');
  assert.equal(classifyApplicationCategory('Microsoft Teams', 'Microsoft Corporation'), 'Desktop Applications');
  assert.equal(classifyApplicationCategory('Microsoft Excel', 'Microsoft Corporation'), 'Desktop Applications');
  assert.equal(classifyApplicationCategory('Digital Studio', 'Acme'), 'Other');

  // Case-insensitive composite dedup & source preservation
  const deduped = normalizeInstalledApplications({
    applications: [
      { name: 'Slack', publisher: 'Slack', version: '4.0', scope: 'user', source: 'msix', registryKey: 'AppxPackage' },
      { name: 'slack', publisher: 'slack', version: '4.0', scope: 'user', source: 'msix', registryKey: 'AppxPackage' },
    ],
  });
  assert.equal(deduped.applications.length, 1);
  assert.equal(deduped.applications[0].source, 'msix');

  // Pre-slice totalCount & truncated flag
  const many = Array.from({ length: APPLICATIONS_MAX_ITEMS + 25 }, (_, i) => ({
    name: `App ${String(i).padStart(4, '0')}`,
    publisher: 'Vendor',
    version: '1.0',
    scope: 'system',
    source: 'registry',
    registryKey: `HKLM\\${i}`,
  }));
  const truncService = new ApplicationsMonitorService({
    platform: 'win32',
    queryApps: async () => ({ ok: true, data: { applications: many, warnings: [] } }),
  });
  const truncSnap = await truncService.getSnapshot({ forceRefresh: true });
  assert.equal(truncSnap.applications.length, APPLICATIONS_MAX_ITEMS);
  assert.equal(truncSnap.totalCount, APPLICATIONS_MAX_ITEMS + 25);
  assert.equal(truncSnap.truncated, true);

  // Query failure returns running: false
  const failService = new ApplicationsMonitorService({
    platform: 'win32',
    queryApps: async () => ({ ok: false, data: null, message: 'boom' }),
  });
  const failSnap = await failService.getSnapshot({ forceRefresh: true });
  assert.equal(failSnap.available, false);
  assert.equal(failSnap.running, false);

  // Shutdown triggered during getProcessSnapshot must return unavailable without caching
  let releaseProc!: () => void;
  const procGate = new Promise<void>((r) => {
    releaseProc = r;
  });
  const shutdownService = new ApplicationsMonitorService({
    platform: 'win32',
    queryApps: async () => ({ ok: true, data: { applications: [{ name: 'AppA', scope: 'system' }] } }),
    getProcessSnapshot: async () => {
      await procGate;
      return {
        available: true,
        running: true,
        runtime: 'electron' as const,
        collectedAt: new Date().toISOString(),
        warnings: [],
        cpuBasis: 'normalized-logical-cores' as const,
        logicalCores: 4,
        totalMemoryBytes: 8_000_000_000,
        processCount: 0,
        applicationCount: 0,
        baselineEstablished: true,
        historyTrackedProcesses: 0,
        maxHistorySamplesPerProcess: 60,
        processes: [],
        applications: [],
      };
    },
  });
  const scanPromise = shutdownService.getSnapshot({ forceRefresh: true });
  await new Promise((r) => setTimeout(r, 15));
  shutdownService.beginShutdown();
  releaseProc();
  const shutSnap = await scanPromise;
  assert.equal(shutSnap.available, false);
  assert.equal(shutSnap.running, false);
});

test('P2-AUD-12: assertApplicationsSnapshotOptions validates forceRefresh strictly', async () => {
  const { assertApplicationsSnapshotOptions } = await import('../electron/security/validators.js');
  assert.deepEqual(assertApplicationsSnapshotOptions(undefined), {});
  assert.deepEqual(assertApplicationsSnapshotOptions(null), {});
  assert.deepEqual(assertApplicationsSnapshotOptions({ forceRefresh: true }), { forceRefresh: true });
  assert.deepEqual(assertApplicationsSnapshotOptions({ forceRefresh: false }), { forceRefresh: false });
  assert.throws(() => assertApplicationsSnapshotOptions({ forceRefresh: 'yes' }), /boolean/i);
  assert.throws(() => assertApplicationsSnapshotOptions({ extra: 1 }), /unexpected field/i);
  assert.throws(() => assertApplicationsSnapshotOptions([]), /object/i);
});

test('Phase 3 Applications: metadata normalization captures installDate, estimatedSizeBytes, and capability flags', () => {
  const { applications, serverMetadata } = normalizeInstalledApplications({
    applications: [
      {
        name: 'Example Desktop App',
        publisher: 'Example Corp',
        version: '2.1.0',
        installLocation: 'C:\\Program Files\\ExampleApp',
        installDate: '20261115',
        estimatedSizeKb: 20480,
        hasUninstall: true,
        hasModify: true,
        scope: 'system',
        source: 'registry',
        registryKey: 'HKLM\\Uninstall\\ExampleApp',
      },
      {
        name: 'Example Store App',
        publisher: 'Example Corp',
        version: '1.0.0',
        installLocation: 'C:\\Program Files\\WindowsApps\\Example.StoreApp',
        installDate: '2026-10-01T12:00:00Z',
        estimatedSizeKb: 1024,
        scope: 'user',
        source: 'msix',
        registryKey: 'AppxPackage',
        packageFamilyName: 'Example.StoreApp_abc123',
        packageFullName: 'Example.StoreApp_1.0.0_x64__abc123',
      },
    ],
  });

  const desktop = applications.find((a) => a.name === 'Example Desktop App')!;
  const store = applications.find((a) => a.name === 'Example Store App')!;

  assert.equal(desktop.installDate, '2026-11-15');
  assert.equal(desktop.estimatedSizeBytes, 20480 * 1024);
  assert.equal(desktop.uninstallAvailable, true);
  assert.equal(desktop.modifyAvailable, true);
  assert.equal(desktop.canLaunch, true);
  assert.equal(desktop.uninstallKind, 'win32');

  assert.equal(store.installDate, '2026-10-01');
  assert.equal(store.estimatedSizeBytes, 1024 * 1024);
  assert.equal(store.uninstallAvailable, true);
  assert.equal(store.modifyAvailable, false);
  assert.equal(store.canLaunch, true);
  assert.equal(store.uninstallKind, 'msix');

  assert.equal(serverMetadata.get(store.id)?.packageFullName, 'Example.StoreApp_1.0.0_x64__abc123');
});

test('Phase 3 ApplicationActionsService: enforces server-side lookup, confirmation, platform guard, MSIX removal, and Settings fallback', async () => {
  const { ApplicationActionsService } = await import('../electron/services/applications/actions.js');
  const { applications, serverMetadata } = normalizeInstalledApplications({
    applications: [
      {
        name: 'Desktop Tool',
        publisher: 'Acme',
        version: '3.0',
        installLocation: 'C:\\Program Files\\DesktopTool',
        hasUninstall: true,
        hasModify: true,
        scope: 'system',
        source: 'registry',
      },
      {
        name: 'Store Tool',
        publisher: 'Acme',
        version: '1.2',
        scope: 'user',
        source: 'msix',
        registryKey: 'AppxPackage',
        packageFamilyName: 'Acme.StoreTool_xyz',
        packageFullName: 'Acme.StoreTool_1.2.0_x64__xyz',
      },
    ],
  });

  const calls: string[] = [];
  let removeShouldFail = false;

  const service = new ApplicationActionsService({
    platform: 'win32',
    metadataLookup: (id) => serverMetadata.get(id) ?? null,
    appLookup: (id) => applications.find((a) => a.id === id) ?? null,
    executor: {
      openPath: async (p) => {
        calls.push(`openPath:${p}`);
        return { ok: true };
      },
      openSettingsUri: async (u) => {
        calls.push(`settings:${u}`);
        return { ok: true };
      },
      launchMsixApp: async (fam) => {
        calls.push(`launchMsix:${fam}`);
        return { ok: true };
      },
      removeMsixPackage: async (full) => {
        calls.push(`removeMsix:${full}`);
        return removeShouldFail
          ? { ok: false, accessDenied: true, message: 'Admin required.' }
          : { ok: true };
      },
      findPrimaryExecutable: (loc) => `${loc}\\tool.exe`,
      pathExists: () => true,
    },
  });

  const desktopId = applications.find((a) => a.name === 'Desktop Tool')!.id;
  const storeId = applications.find((a) => a.name === 'Store Tool')!.id;

  // Unknown ID rejected
  const missing = await service.performAction({ appId: 'nonexistent', action: 'open', confirmed: false });
  assert.equal(missing.ok, false);
  assert.equal(missing.code, 'NOT_FOUND');

  // Unconfirmed uninstall & modify rejected
  const unconfUninstall = await service.performAction({ appId: desktopId, action: 'uninstall', confirmed: false });
  assert.equal(unconfUninstall.code, 'CONFIRMATION_REQUIRED');
  const unconfModify = await service.performAction({ appId: desktopId, action: 'modify', confirmed: false });
  assert.equal(unconfModify.code, 'CONFIRMATION_REQUIRED');

  // Win32 uninstall routes safely to Windows Settings fallback (never raw registry string execution)
  const win32Uninstall = await service.performAction({ appId: desktopId, action: 'uninstall', confirmed: true });
  assert.equal(win32Uninstall.ok, true);
  assert.equal(win32Uninstall.usedSettingsFallback, true);
  assert.equal(calls.at(-1), 'settings:ms-settings:appsfeatures');

  // Win32 open launches resolved primary executable; open-location opens install folder
  const opened = await service.performAction({ appId: desktopId, action: 'open', confirmed: false });
  assert.equal(opened.ok, true);
  assert.equal(calls.at(-1), 'openPath:C:\\Program Files\\DesktopTool\\tool.exe');

  const openedFolder = await service.performAction({ appId: desktopId, action: 'open-location', confirmed: false });
  assert.equal(openedFolder.ok, true);
  assert.equal(calls.at(-1), 'openPath:C:\\Program Files\\DesktopTool');

  // MSIX launch & remove success
  const msixOpen = await service.performAction({ appId: storeId, action: 'open', confirmed: false });
  assert.equal(msixOpen.ok, true);
  assert.equal(calls.at(-1), 'launchMsix:Acme.StoreTool_xyz');

  const msixRemoveOk = await service.performAction({ appId: storeId, action: 'uninstall', confirmed: true });
  assert.equal(msixRemoveOk.ok, true);
  assert.equal(msixRemoveOk.code, 'OK');

  // MSIX remove failure falls back to Windows Installed Apps settings
  removeShouldFail = true;
  const msixRemoveFail = await service.performAction({ appId: storeId, action: 'uninstall', confirmed: true });
  assert.equal(msixRemoveFail.ok, false);
  assert.equal(msixRemoveFail.code, 'ACCESS_DENIED');
  assert.equal(msixRemoveFail.usedSettingsFallback, true);
  assert.equal(calls.at(-1), 'settings:ms-settings:appsfeatures');

  // Non-Windows guard
  const linuxService = new ApplicationActionsService({
    platform: 'linux',
    metadataLookup: (id) => serverMetadata.get(id) ?? null,
  });
  const winOnly = await linuxService.performAction({ appId: desktopId, action: 'open', confirmed: false });
  assert.equal(winOnly.code, 'WINDOWS_ONLY');
});
