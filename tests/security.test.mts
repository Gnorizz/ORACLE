import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  assertAppSettingsUpdate,
  assertLocalEndpointUrl,
  assertTrustedIpcSender,
  isTrustedNavigationUrl,
} from '../electron/security/validators.js';
import { DEFAULT_APP_SETTINGS } from '../src/services/oracleClient';

test('P2-AUD-01: all registered IPC handlers route through centralized handleTrusted sender validation', () => {
  const ipcSource = fs.readFileSync(
    path.join(process.cwd(), 'electron/main/ipc/index.ts'),
    'utf8'
  );
  const directHandles = ipcSource.match(/ipcMain\.handle\(/g) ?? [];
  assert.equal(
    directHandles.length,
    1,
    'Only the centralized handleTrusted wrapper should call ipcMain.handle directly'
  );
  assert.match(ipcSource, /const handleTrusted =[\s\S]*?assertTrustedIpcSender\(event, windowController\);/);

  const trustedCalls = ipcSource.match(/handleTrusted\(/g) ?? [];
  assert.equal(trustedCalls.length, 148, 'Expected all 148 IPC handlers to use handleTrusted');

  // Ensure oracle:settings-update uses strict assertAppSettingsUpdate validation
  assert.match(ipcSource, /handleTrusted\('oracle:settings-update',[\s\S]*?assertAppSettingsUpdate\(/);
});

test('P2-AUD-05: assertTrustedIpcSender fails closed on missing senderFrame, wrong prod path, subframes, and lookalike origins', () => {
  const mockWebContents = { id: 1, isDestroyed: () => false };
  const mockWindow = {
    isDestroyed: () => false,
    webContents: mockWebContents,
  };

  // Valid dev origins
  assert.doesNotThrow(() => {
    assertTrustedIpcSender(
      { sender: mockWebContents, senderFrame: { parent: null, url: 'http://localhost:3000/' } },
      { window: mockWindow, isDev: true }
    );
  });
  assert.doesNotThrow(() => {
    assertTrustedIpcSender(
      { sender: mockWebContents, senderFrame: { parent: null, url: 'http://localhost:3000/index.html' } },
      { window: mockWindow, isDev: true }
    );
  });

  // Valid POSIX production path
  assert.doesNotThrow(() => {
    assertTrustedIpcSender(
      { sender: mockWebContents, senderFrame: { parent: null, url: 'file:///opt/oracle/dist/index.html' } },
      { window: mockWindow, isDev: false, rendererDistPath: '/opt/oracle/dist' }
    );
  });

  // Valid Windows production path (case-insensitive drive/path normalization)
  assert.doesNotThrow(() => {
    assertTrustedIpcSender(
      {
        sender: mockWebContents,
        senderFrame: { parent: null, url: 'file:///C:/Users/Alice/ORACLE/dist/index.html' },
      },
      { window: mockWindow, isDev: false, rendererDistPath: 'c:\\Users\\Alice\\ORACLE\\dist' }
    );
  });

  // Fail closed when senderFrame is missing or null
  assert.throws(() => {
    assertTrustedIpcSender(
      { sender: mockWebContents, senderFrame: null },
      { window: mockWindow, isDev: true }
    );
  }, /missing senderFrame/i);
  assert.throws(() => {
    assertTrustedIpcSender(
      { sender: mockWebContents },
      { window: mockWindow, isDev: false, rendererDistPath: '/opt/oracle/dist' }
    );
  }, /missing senderFrame/i);

  // Reject subframe
  assert.throws(() => {
    assertTrustedIpcSender(
      {
        sender: mockWebContents,
        senderFrame: { parent: { url: 'http://localhost:3000/' }, url: 'http://localhost:3000/' },
      },
      { window: mockWindow, isDev: true }
    );
  }, /subframe/i);

  // Reject lookalike/wrong dev origins
  for (const badUrl of [
    'http://localhost:3000.evil.com/',
    'http://localhost:3001/',
    'https://localhost:3000/',
    'http://user:pass@localhost:3000/',
    'http://evil.com/',
    'http://localhost:3000/other.html',
  ]) {
    assert.throws(() => {
      assertTrustedIpcSender(
        { sender: mockWebContents, senderFrame: { parent: null, url: badUrl } },
        { window: mockWindow, isDev: true }
      );
    }, `Expected rejection for dev URL: ${badUrl}`);
  }

  // Reject wrong prod file paths (even if ending in /index.html)
  for (const badUrl of [
    'file:///tmp/evil/index.html',
    'file:///opt/oracle/dist/other/index.html',
    'file://evil.com/opt/oracle/dist/index.html',
    'file:///C:/Temp/index.html',
    'https://example.com/index.html',
  ]) {
    assert.throws(() => {
      assertTrustedIpcSender(
        { sender: mockWebContents, senderFrame: { parent: null, url: badUrl } },
        { window: mockWindow, isDev: false, rendererDistPath: '/opt/oracle/dist' }
      );
    }, `Expected rejection for prod URL: ${badUrl}`);
  }

  // Fail closed when prod rendererDistPath is missing
  assert.throws(() => {
    assertTrustedIpcSender(
      { sender: mockWebContents, senderFrame: { parent: null, url: 'file:///opt/oracle/dist/index.html' } },
      { window: mockWindow, isDev: false }
    );
  }, /not configured/i);

  // Reject wrong WebContents
  assert.throws(() => {
    assertTrustedIpcSender(
      { sender: { id: 2, isDestroyed: () => false }, senderFrame: { parent: null, url: 'http://localhost:3000/' } },
      { window: mockWindow, isDev: true }
    );
  }, /untrusted sender/i);
});

test('P2-AUD-06: isTrustedNavigationUrl rejects lookalike origins and arbitrary file URLs', () => {
  // Dev
  assert.equal(isTrustedNavigationUrl('http://localhost:3000/', { isDev: true }), true);
  assert.equal(isTrustedNavigationUrl('http://localhost:3000/index.html', { isDev: true }), true);
  assert.equal(isTrustedNavigationUrl('http://localhost:3000.evil.com/', { isDev: true }), false);
  assert.equal(isTrustedNavigationUrl('http://localhost:3000@evil.com/', { isDev: true }), false);
  assert.equal(isTrustedNavigationUrl('javascript:alert(1)', { isDev: true }), false);
  assert.equal(isTrustedNavigationUrl('file:///etc/passwd', { isDev: true }), false);

  // Prod
  assert.equal(
    isTrustedNavigationUrl('file:///C:/Apps/ORACLE/dist/index.html', {
      isDev: false,
      rendererDistPath: 'C:\\Apps\\ORACLE\\dist',
    }),
    true
  );
  assert.equal(
    isTrustedNavigationUrl('file:///C:/Users/Public/evil.html', {
      isDev: false,
      rendererDistPath: 'C:\\Apps\\ORACLE\\dist',
    }),
    false
  );
  assert.equal(
    isTrustedNavigationUrl('file:///C:/Users/Public/index.html', {
      isDev: false,
      rendererDistPath: 'C:\\Apps\\ORACLE\\dist',
    }),
    false
  );
  assert.equal(
    isTrustedNavigationUrl('https://evil.example', {
      isDev: false,
      rendererDistPath: 'C:\\Apps\\ORACLE\\dist',
    }),
    false
  );

  // Window controller wires isTrustedNavigationUrl rather than startsWith
  const windowSource = fs.readFileSync(
    path.join(process.cwd(), 'electron/main/window.ts'),
    'utf8'
  );
  assert.match(windowSource, /isTrustedNavigationUrl\(/);
  assert.doesNotMatch(windowSource, /targetUrl\.startsWith\(/);
});

test('P2-AUD-02: assertAppSettingsUpdate validates all fields, bounds, enums, unexpected keys, and protected credential state', () => {
  const clone = <T,>(val: T): T => JSON.parse(JSON.stringify(val)) as T;
  const base = clone(DEFAULT_APP_SETTINGS);

  // Valid update with hasStoredApiKey spoofed -> must stay forced to true from main-process secret store
  const valid = clone(base);
  valid.appearance.theme = 'slate';
  valid.application.monitoringIntervalMs = 5000;
  valid.notifications.cpuWarningThreshold = 90;
  valid.privacy.localOnlyMode = false;
  valid.ai.provider = 'local';
  valid.ai.localEndpoint = 'http://127.0.0.1:11434/';
  valid.ai.hasStoredApiKey = false;
  valid.quickActions[0].enabled = false;
  valid.quickActions[0].label = 'Tampered Label';
  valid.quickActions[0].windowsOnly = false;

  const validated = assertAppSettingsUpdate(valid, base, true);
  assert.equal(validated.appearance.theme, 'slate');
  assert.equal(validated.application.monitoringIntervalMs, 5000);
  assert.equal(validated.notifications.cpuWarningThreshold, 90);
  assert.equal(validated.privacy.localOnlyMode, false);
  assert.equal(validated.ai.localEndpoint, 'http://127.0.0.1:11434');
  assert.equal(validated.ai.hasStoredApiKey, true, 'must never trust renderer hasStoredApiKey');
  assert.equal(validated.quickActions[0].enabled, false);
  assert.equal(validated.quickActions[0].label, base.quickActions[0].label, 'must preserve canonical label');
  assert.equal(validated.quickActions[0].windowsOnly, base.quickActions[0].windowsOnly);

  // Reject unexpected top-level field
  const extraTop = { ...clone(base), __protoPollute: true } as unknown;
  assert.throws(() => assertAppSettingsUpdate(extraTop, base, false), /unexpected field/i);

  // Reject unexpected nested field
  const extraNested = clone(base) as unknown as Record<string, Record<string, unknown>>;
  extraNested.privacy.bypassGuard = true;
  assert.throws(() => assertAppSettingsUpdate(extraNested, base, false), /unexpected field/i);

  // Reject invalid localOnlyMode type
  const badLocalOnly = clone(base) as unknown as { privacy: { localOnlyMode: unknown } };
  badLocalOnly.privacy.localOnlyMode = 'false';
  assert.throws(() => assertAppSettingsUpdate(badLocalOnly, base, false), /expected boolean/i);

  // Reject out-of-range monitoring interval & thresholds
  const badInterval = clone(base);
  badInterval.application.monitoringIntervalMs = 50;
  assert.throws(() => assertAppSettingsUpdate(badInterval, base, false), /monitoringIntervalMs/i);

  const badCpu = clone(base);
  badCpu.notifications.cpuWarningThreshold = 150;
  assert.throws(() => assertAppSettingsUpdate(badCpu, base, false), /cpuWarningThreshold/i);

  const badRetention = clone(base);
  badRetention.privacy.activityRetentionDays = 0;
  assert.throws(() => assertAppSettingsUpdate(badRetention, base, false), /activityRetentionDays/i);

  // Reject invalid enum values
  const badTheme = clone(base) as unknown as { appearance: { theme: string } };
  badTheme.appearance.theme = 'neon';
  assert.throws(() => assertAppSettingsUpdate(badTheme, base, false), /appearance\.theme/i);

  const badProvider = clone(base) as unknown as { ai: { provider: string } };
  badProvider.ai.provider = 'arbitrary-exec';
  assert.throws(() => assertAppSettingsUpdate(badProvider, base, false), /ai\.provider/i);

  // Reject non-http/credentialed local endpoints
  assert.throws(() => assertLocalEndpointUrl('file:///etc/passwd'), /http and https/i);
  assert.throws(() => assertLocalEndpointUrl('http://user:pw@127.0.0.1:11434'), /credentials/i);
  assert.throws(() => assertLocalEndpointUrl('http://127.0.0.1:11434\n'), /control characters/i);
  assert.equal(assertLocalEndpointUrl(''), '');

  // Reject duplicate/unapproved quickActions
  const badAction = clone(base) as unknown as { quickActions: Array<Record<string, unknown>> };
  badAction.quickActions = [{ id: 'run-cmd', enabled: true }];
  assert.throws(() => assertAppSettingsUpdate(badAction, base, false), /allowlist/i);

  const dupAction = clone(base);
  dupAction.quickActions = [base.quickActions[0], base.quickActions[0]];
  assert.throws(() => assertAppSettingsUpdate(dupAction, base, false), /duplicate action/i);
});

test('P2-AUD-03 & P2-AUD-07: PowerShell allowlist, System32 pinning, .ToArray() serialization, safe JSON parsing, cancellation, and ENOENT handling', async () => {
  const {
    ALLOWLISTED_SCRIPTS,
    parseSafeJsonPayload,
    resolveWindowsPowerShellPath,
    runAllowlistedPowerShellQuery,
  } = await import('../electron/services/system/powershell.js');
  const { ALLOWED_POWERSHELL_QUERIES, assertPowerShellQuery } = await import(
    '../electron/security/validators.js'
  );

  // Allowlist includes applications-list and rejects arbitrary queries
  assert.equal(ALLOWED_POWERSHELL_QUERIES.has('applications-list'), true);
  assert.equal(assertPowerShellQuery('applications-list'), 'applications-list');
  assert.throws(() => assertPowerShellQuery('arbitrary-script' as any), /allowlist/i);

  // System32 pinning and bad SystemRoot sanitization
  assert.equal(
    resolveWindowsPowerShellPath('D:\\WinDir'),
    'D:\\WinDir\\System32\\WindowsPowerShell\\v1.0\\powershell.exe'
  );
  assert.equal(
    resolveWindowsPowerShellPath('C:\\Evil;whoami'),
    'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe'
  );
  assert.equal(
    resolveWindowsPowerShellPath(''),
    'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe'
  );

  // Every script with Generic.List must serialize via .ToArray() instead of @($warnings)
  for (const [id, script] of Object.entries(ALLOWLISTED_SCRIPTS)) {
    if (script.includes('Generic.List')) {
      assert.doesNotMatch(
        script,
        /warnings\s*=\s*@\(\$warnings\)/,
        `Script "${id}" must use $warnings.ToArray()`
      );
      assert.match(script, /\$warnings\.ToArray\(\)/, `Script "${id}" missing $warnings.ToArray()`);
    }
  }
  assert.match(ALLOWLISTED_SCRIPTS['applications-list'], /\$apps\.ToArray\(\)/);
  assert.match(ALLOWLISTED_SCRIPTS['applications-list'], /OrdinalIgnoreCase/);

  // parseSafeJsonPayload handles noise and rejects non-JSON
  assert.deepEqual(parseSafeJsonPayload<{ ok: boolean }>('WARNING: line\n{"ok":true}\ntrailing'), {
    ok: true,
  });
  assert.equal(parseSafeJsonPayload('   '), null);
  assert.equal(parseSafeJsonPayload('no braces here'), null);
  assert.throws(() => parseSafeJsonPayload('{bad json}'));

  // Pre-aborted signal returns CANCELLED immediately
  const abortController = new AbortController();
  abortController.abort();
  const cancelledRes = await runAllowlistedPowerShellQuery('applications-list', 2000, 512 * 1024, {
    signal: abortController.signal,
    powershellPath: 'nonexistent-powershell-mock',
  });
  assert.equal(cancelledRes.ok, false);
  assert.equal(cancelledRes.code, 'CANCELLED');

  // Missing executable fails gracefully with EXEC_FAILED
  const enoentRes = await runAllowlistedPowerShellQuery('applications-list', 2000, 512 * 1024, {
    powershellPath: 'definitely-nonexistent-oracle-ps-binary',
  });
  assert.equal(enoentRes.ok, false);
  assert.equal(enoentRes.code, 'EXEC_FAILED');

  // Static contract: no direct execFile('powershell.exe' in applications or powershell service
  const appsSource = fs.readFileSync(
    path.join(process.cwd(), 'electron/services/applications/index.ts'),
    'utf8'
  );
  const psSource = fs.readFileSync(
    path.join(process.cwd(), 'electron/services/system/powershell.ts'),
    'utf8'
  );
  assert.doesNotMatch(appsSource, /execFile\s*\(/);
  assert.doesNotMatch(appsSource, /'powershell\.exe'/i);
  assert.doesNotMatch(psSource, /execFile\(\s*['"]powershell\.exe['"]/i);
});

test('Phase 3 security: allowlists, pinned System32 resolution, settings URIs, and strict validators', async () => {
  const {
    ALLOWED_POWERSHELL_QUERIES,
    ALLOWED_SYSTEM_CONTROLS,
    ALLOWED_MAINTENANCE_CATEGORIES,
    ALLOWED_MAINTENANCE_TOOLS,
    ALLOWED_APPLICATION_ACTIONS,
    assertPowerShellQuery,
    assertSystemControlRequest,
    assertStartupToggleRequest,
    assertQuickActionPreferenceUpdate,
    assertQuickActionReorderRequest,
    assertMaintenanceCleanupRequest,
    assertMaintenanceToolId,
    assertFileBrowseRequest,
    assertFileMkdirRequest,
    assertFileRenameRequest,
    assertFileTransferRequest,
    assertFileDeleteRequest,
    assertApplicationActionRequest,
  } = await import('../electron/security/validators.js');
  const {
    assertAllowedSettingsUri,
    resolveSystem32Executable,
    resolveWindowsRootExecutable,
  } = await import('../electron/services/system/windowsPaths.js');

  // New Phase 3 PowerShell queries are allowlisted
  for (const q of ['startup-list', 'maintenance-inspect', 'disk-health'] as const) {
    assert.equal(ALLOWED_POWERSHELL_QUERIES.has(q), true);
    assert.equal(assertPowerShellQuery(q), q);
  }

  // Pinned executables reject traversal or injected names and sanitize SystemRoot
  assert.equal(resolveSystem32Executable('reg.exe', 'D:\\Win'), 'D:\\Win\\System32\\reg.exe');
  assert.equal(resolveSystem32Executable('reg.exe', 'C:\\Bad;cmd'), 'C:\\Windows\\System32\\reg.exe');
  assert.equal(resolveWindowsRootExecutable('explorer.exe', 'C:\\Windows'), 'C:\\Windows\\explorer.exe');
  assert.throws(() => resolveSystem32Executable('..\\evil.exe'), /Invalid System32/);
  assert.throws(() => resolveSystem32Executable('cmd.bat'), /Invalid System32/);

  // Settings URI allowlist blocks arbitrary protocols/pages
  assert.equal(assertAllowedSettingsUri('ms-settings:appsfeatures'), 'ms-settings:appsfeatures');
  assert.throws(() => assertAllowedSettingsUri('javascript:alert(1)'), /allowlist/i);
  assert.throws(() => assertAllowedSettingsUri('ms-settings:unknown-page'), /allowlist/i);

  // Startup toggle validation
  assert.deepEqual(
    assertStartupToggleRequest({ entryId: 'su-0123456789abcdef', enabled: false, confirmed: true }),
    { entryId: 'su-0123456789abcdef', enabled: false, confirmed: true }
  );
  assert.throws(() => assertStartupToggleRequest({ entryId: 'bad id; rm', enabled: false }), /entryId/i);

  // System control validation
  assert.equal(ALLOWED_SYSTEM_CONTROLS.has('lock-workstation'), true);
  assert.deepEqual(
    assertSystemControlRequest({ controlId: 'restart', confirmed: false }),
    { controlId: 'restart', confirmed: false }
  );
  assert.throws(() => assertSystemControlRequest({ controlId: 'format-c', confirmed: true }), /Invalid systemControl\.controlId/i);

  // Quick action preferences & reorder validation
  assert.deepEqual(
    assertQuickActionPreferenceUpdate({ actionId: 'open-task-manager', isFavorite: true, sortOrder: 2 }),
    { actionId: 'open-task-manager', isFavorite: true, sortOrder: 2 }
  );
  assert.throws(() => assertQuickActionReorderRequest(['open-task-manager', 'open-task-manager']), /duplicate/i);

  // Maintenance validators
  assert.equal(ALLOWED_MAINTENANCE_CATEGORIES.has('user-temp'), true);
  assert.equal(ALLOWED_MAINTENANCE_TOOLS.has('open-disk-cleanup'), true);
  assert.deepEqual(
    assertMaintenanceCleanupRequest({ categoryIds: ['user-temp', 'user-temp'], confirmed: true }),
    { categoryIds: ['user-temp'], confirmed: true }
  );
  assert.throws(() => assertMaintenanceCleanupRequest({ categoryIds: [], confirmed: true }), /at least one/i);
  assert.throws(() => assertMaintenanceToolId('evil-tool'), /Invalid maintenanceToolId/i);

  // File manager validators
  assert.equal(
    assertFileBrowseRequest({ rootPath: '/tmp/docs', showHidden: false }).rootPath,
    '/tmp/docs'
  );
  assert.throws(() => assertFileMkdirRequest({ parentPath: '/tmp', name: '../escape' }), /invalid|forbidden/i);
  assert.throws(() => assertFileRenameRequest({ targetPath: '/tmp/a', newName: 'CON' }), /reserved|invalid/i);
  assert.throws(
    () =>
      assertFileTransferRequest(
        {
          sourcePaths: ['/tmp/a'],
          destinationDir: '/tmp/b',
          conflictStrategy: 'nuke',
        },
        'copy'
      ),
    /conflictStrategy/i
  );
  assert.throws(
    () => assertFileDeleteRequest({ targetPaths: [], confirmed: true }),
    /targetPaths/i
  );

  // Application action validator
  assert.equal(ALLOWED_APPLICATION_ACTIONS.has('uninstall'), true);
  assert.deepEqual(
    assertApplicationActionRequest({ appId: 'app-vs-code', action: 'uninstall', confirmed: false }),
    { appId: 'app-vs-code', action: 'uninstall', confirmed: false }
  );
  assert.throws(
    () => assertApplicationActionRequest({ appId: 'app-vs-code', action: 'shell-exec', confirmed: true }),
    /Invalid applicationAction\.action/i
  );
});

test('Phase 4 security: strict Workspace validators reject unexpected keys, bad dates, invalid timestamps, and unsafe preset fields', async () => {
  const {
    assertTaskPriority,
    assertTaskStatus,
    assertOptionalIsoDateKey,
    assertWorkspaceCategory,
    assertConversationSearchQuery,
    assertFocusSessionInput,
    assertWorkspacePresetConfig,
    assertWorkspacePresetInput,
    assertWorkspacePresetUpdateInput,
  } = await import('../electron/security/validators.js');

  assert.equal(assertTaskPriority('urgent'), 'urgent');
  assert.throws(() => assertTaskPriority('critical'), /Invalid/i);
  assert.equal(assertTaskStatus('in-progress'), 'in-progress');
  assert.throws(() => assertTaskStatus('blocked'), /Invalid task status/i);

  assert.equal(assertOptionalIsoDateKey('2026-12-20'), '2026-12-20');
  assert.equal(assertOptionalIsoDateKey(''), null);
  assert.equal(assertOptionalIsoDateKey(null), null);
  assert.throws(() => assertOptionalIsoDateKey('2026-02-30'), /does not exist/i);
  assert.throws(() => assertOptionalIsoDateKey('12/20/2026'), /YYYY-MM-DD/i);

  assert.equal(assertWorkspaceCategory(''), 'General');
  assert.equal(assertWorkspaceCategory('  System  '), 'System');
  assert.throws(() => assertWorkspaceCategory('Bad\nCat'), /control characters/i);

  assert.equal(assertConversationSearchQuery('  hello  '), 'hello');
  assert.throws(() => assertConversationSearchQuery('bad\x00query'), /control characters/i);

  const validSession = assertFocusSessionInput({
    mode: 'focus',
    status: 'completed',
    targetDurationSec: 1500,
    actualDurationSec: 1500,
    label: 'Deep work',
    startedAt: '2026-12-20T09:00:00.000Z',
    completedAt: '2026-12-20T09:25:00.000Z',
  });
  assert.equal(validSession.mode, 'focus');
  assert.throws(
    () =>
      assertFocusSessionInput({
        mode: 'focus',
        status: 'completed',
        targetDurationSec: 1500,
        actualDurationSec: 1500,
        startedAt: '2026-12-20T10:00:00.000Z',
        completedAt: '2026-12-20T09:00:00.000Z',
      }),
    /precedes startedAt/i
  );
  assert.throws(
    () =>
      assertFocusSessionInput({
        mode: 'focus',
        status: 'completed',
        targetDurationSec: 10,
        actualDurationSec: 10,
        startedAt: '2026-12-20T09:00:00.000Z',
        completedAt: '2026-12-20T09:00:10.000Z',
      }),
    /targetDurationSec/i
  );

  const basePresetConfig = {
    theme: 'obsidian',
    accent: 'gold',
    density: 'comfortable',
    sidebarCollapsed: false,
    defaultRoute: 'overview',
    preferredWorkspaceTab: 'notes',
    dashboardWidgets: {
      showSystemSummary: true,
      showPerformanceCharts: true,
      showQuickActions: true,
      showRecentActivity: true,
    },
  };
  assert.deepEqual(assertWorkspacePresetConfig(basePresetConfig), basePresetConfig);

  // Reject attempts to sneak AI keys, privacy flags, or arbitrary fields into preset config
  assert.throws(
    () => assertWorkspacePresetConfig({ ...basePresetConfig, ai: { apiKey: 'sk-secret' } }),
    /unexpected field/i
  );
  assert.throws(
    () => assertWorkspacePresetConfig({ ...basePresetConfig, privacy: { localOnlyMode: false } }),
    /unexpected field/i
  );
  assert.throws(
    () => assertWorkspacePresetInput({ name: 'A'.repeat(65), description: '', config: basePresetConfig }),
    /length|exceeds/i
  );
  const validPreset = assertWorkspacePresetUpdateInput({
    id: 'preset-1',
    name: 'Focus Mode',
    description: 'Compact layout',
    config: basePresetConfig,
    isDefault: true,
  });
  assert.equal(validPreset.isDefault, true);
});

test('Phase 5 security: AI validators, Command Architect allowlist rejection, Automation validation, and localOnlyMode isolation', async () => {
  const {
    assertAiDispatchRequest,
    assertAiProbeInput,
    assertTimeMachineConfigPatch,
    assertCommandPlanRequest,
    assertCommandPlanExecuteRequest,
    assertAutomationWorkflowInput,
    assertAutomationRunNowRequest,
    assertAutomationConfirmPendingRequest,
  } = await import('../electron/security/validators.js');
  const { validateActionBinding } = await import('../electron/services/ai/commandRegistry.js');
  const { AIProviderService } = await import('../electron/services/ai/provider.js');

  // AI dispatch validator
  const validDispatch = assertAiDispatchRequest({
    requestId: 'req-1',
    conversationId: 'conv-1',
    prompt: 'Explain current CPU load',
    stream: true,
    systemContext: { moduleRoute: 'system', summaryText: 'CPU 34%' },
  });
  assert.equal(validDispatch.systemContext?.moduleRoute, 'system');

  assert.throws(
    () =>
      assertAiDispatchRequest({
        requestId: 'req-1',
        conversationId: 'conv-1',
        prompt: 'Hi',
        systemContext: { moduleRoute: 'arbitrary-route', summaryText: 'x' },
      }),
    /moduleRoute/i
  );
  assert.throws(
    () =>
      assertAiDispatchRequest({
        requestId: 'req-1',
        conversationId: 'conv-1',
        prompt: '   ',
      }),
    /empty|aiDispatch\.prompt/i
  );
  assert.throws(
    () =>
      assertAiProbeInput({
        localEndpoint: 'ftp://evil.example/api',
      }),
    /http and https/i
  );

  // Time Machine config bounds
  assert.deepEqual(assertTimeMachineConfigPatch({ sampleIntervalMs: 60_000, maxAgeDays: 14 }), {
    sampleIntervalMs: 60_000,
    maxAgeDays: 14,
  });
  assert.throws(() => assertTimeMachineConfigPatch({ sampleIntervalMs: 500 }), /sampleIntervalMs/i);
  assert.throws(() => assertTimeMachineConfigPatch({ unknownKey: true }), /unexpected field/i);

  // Command Architect validators & allowlist
  assert.throws(() => assertCommandPlanRequest({ intention: 'A'.repeat(2001) }), /length|exceeds/i);
  assert.throws(() => assertCommandPlanExecuteRequest({ planId: 'plan-1', confirmed: 'yes' }), /boolean/i);

  assert.throws(() => validateActionBinding('powershell.run', { script: 'Remove-Item C:\\' }), /not permitted/i);
  assert.throws(() => validateActionBinding('cmd.exec', {}), /not permitted/i);
  assert.throws(() => validateActionBinding('app.navigate', { route: '../../etc/passwd' }), /Invalid route/i);
  assert.throws(() => validateActionBinding('maintenance.cleanup', { categoryIds: ['system32'] }), /Unsupported/i);
  assert.throws(() => validateActionBinding('system.control', { controlId: 'format-disk' }), /controlId/i);

  // Disruptive system controls escalate to destructive tier
  const restartBinding = validateActionBinding('system.control', { controlId: 'restart' });
  assert.equal(restartBinding.riskTier, 'destructive');

  // Automation validators reject invalid triggers/cooldowns
  const validWf = assertAutomationWorkflowInput({
    name: 'Routine health check',
    description: 'Snapshot telemetry',
    enabled: true,
    triggerType: 'in-app-interval',
    triggerConfig: { intervalMinutes: 30 },
    actions: [{ actionId: 'system.get_summary', params: {} }],
  });
  assert.equal(validWf.triggerType, 'in-app-interval');
  assert.throws(
    () =>
      assertAutomationWorkflowInput({
        name: 'Bad wf',
        triggerType: 'background-daemon',
        actions: [{ actionId: 'system.get_summary', params: {} }],
      }),
    /triggerType/i
  );
  assert.throws(
    () => assertAutomationRunNowRequest({ workflowId: 'wf-1', extra: 1 }),
    /unexpected field/i
  );
  assert.throws(
    () => assertAutomationConfirmPendingRequest({ runId: 'run-1' }),
    /boolean/i
  );

  // Local-only mode blocks external cloud Gemini and non-loopback endpoints cleanly
  const cloudProvider = new AIProviderService({
    secretStore: { hasKey: () => true, readKey: () => 'AIza-dummy-test-key' },
    getSettings: () => ({
      provider: 'gemini',
      model: 'gemini-2.5-flash',
      localEndpoint: '',
      localOnlyMode: true,
    }),
  });
  const cloudTest = await cloudProvider.testConnection();
  assert.equal(cloudTest.ok, false);
  assert.equal(cloudTest.code, 'LOCAL_ONLY_BLOCKED');

  const remoteOllama = new AIProviderService({
    secretStore: { hasKey: () => false, readKey: () => null },
    getSettings: () => ({
      provider: 'local',
      model: 'llama3.2',
      localEndpoint: 'http://192.168.1.50:11434',
      localOnlyMode: true,
    }),
  });
  const remoteTest = await remoteOllama.testConnection();
  assert.equal(remoteTest.ok, false);
  assert.equal(remoteTest.code, 'LOCAL_ONLY_BLOCKED');
});

test('Phase 5 Extension security: Black Box route, query, session, AI investigation, and clear confirmation validators', async () => {
  const {
    ALLOWED_ROUTES,
    assertBlackBoxQueryRequest,
    assertBlackBoxWindowMinutes,
    assertBlackBoxSessionInput,
    assertBlackBoxSessionUpdateInput,
    assertBlackBoxAiInvestigationRequest,
    assertBlackBoxClearRequest,
  } = await import('../electron/security/validators.js');

  assert.equal(ALLOWED_ROUTES.has('black-box'), true);

  // Query validation
  const validQuery = assertBlackBoxQueryRequest({
    startAt: '2026-12-20T00:00:00.000Z',
    endAt: '2026-12-20T01:00:00.000Z',
    categories: ['performance', 'alert'],
    severities: ['warning', 'critical'],
    search: 'cpu spike',
    limit: 40,
    offset: 0,
    includeSnapshots: true,
  });
  assert.equal(validQuery.limit, 40);
  assert.deepEqual(validQuery.categories, ['performance', 'alert']);

  assert.throws(
    () =>
      assertBlackBoxQueryRequest({
        startAt: '2026-12-20T05:00:00.000Z',
        endAt: '2026-12-20T01:00:00.000Z',
      }),
    /exceeds endAt/i
  );
  assert.throws(
    () => assertBlackBoxQueryRequest({ search: 'a'.repeat(121) }),
    /exceeds|length/i
  );
  assert.throws(
    () => assertBlackBoxQueryRequest({ search: 'bad\x00query' }),
    /control characters/i
  );
  assert.throws(
    () => assertBlackBoxQueryRequest({ unexpectedProp: true }),
    /unexpected field/i
  );

  // Window minutes bounds
  assert.equal(assertBlackBoxWindowMinutes(undefined), 15);
  assert.equal(assertBlackBoxWindowMinutes(60), 60);
  assert.throws(() => assertBlackBoxWindowMinutes(500), /between 1 and 180/i);

  // Session create & update validation
  const validSession = assertBlackBoxSessionInput({
    title: 'Disk spike triage',
    notes: 'Observed elevated CPU during cleanup.',
    startAt: '2026-12-20T00:00:00.000Z',
    endAt: '2026-12-20T01:00:00.000Z',
    eventIds: ['evt-1'],
    filters: { categories: ['storage'], severities: ['warning'] },
  });
  assert.equal(validSession.title, 'Disk spike triage');

  assert.throws(
    () =>
      assertBlackBoxSessionInput({
        title: 'Inverted window',
        notes: '',
        startAt: '2026-12-20T02:00:00.000Z',
        endAt: '2026-12-20T01:00:00.000Z',
        eventIds: [],
      }),
    /exceeds endAt/i
  );
  assert.throws(
    () =>
      assertBlackBoxSessionUpdateInput({
        id: 'sess-1',
        title: 'Bad\nTitle',
      }),
    /control characters/i
  );

  // Forensic Q&A validation
  const validAi = assertBlackBoxAiInvestigationRequest({
    question: 'What changed before the alert?',
    startAt: '2026-12-20T00:00:00.000Z',
    endAt: '2026-12-20T01:00:00.000Z',
    selectedEventId: 'evt-1',
    categories: ['alert'],
    useAi: false,
  });
  assert.equal(validAi.selectedEventId, 'evt-1');
  assert.throws(
    () => assertBlackBoxAiInvestigationRequest({ question: 'bad\x00question' }),
    /control characters/i
  );
  assert.throws(
    () => assertBlackBoxAiInvestigationRequest({ question: 'ok', extra: true }),
    /unexpected field/i
  );

  // Clear history validation requires boolean confirmed
  assert.deepEqual(assertBlackBoxClearRequest({ confirmed: true }), {
    confirmed: true,
    preserveSessions: true,
  });
  assert.throws(() => assertBlackBoxClearRequest({ confirmed: 'true' }), /boolean/i);
  assert.throws(() => assertBlackBoxClearRequest({ preserveSessions: false }), /boolean/i);
});
