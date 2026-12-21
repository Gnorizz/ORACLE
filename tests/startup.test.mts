import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildStartupEntryId,
  extractExecutablePath,
  inferStartupCategory,
  inferStartupPublisher,
  StartupManagerService,
  type StartupBackupStore,
} from '../electron/services/startup/index.js';
import type { StartupBackupRecord } from '../src/types/oracle';

function createMemoryBackupStore(): StartupBackupStore {
  const map = new Map<string, StartupBackupRecord>();
  return {
    list: () => Array.from(map.values()),
    get: (id) => map.get(id) ?? null,
    upsert: (input) => {
      const rec: StartupBackupRecord = { ...input, updatedAt: new Date().toISOString() };
      map.set(input.entryId, rec);
      return rec;
    },
    remove: (id) => {
      map.delete(id);
    },
  };
}

test('Startup helpers: executable path extraction, category/publisher inference, and deterministic IDs', () => {
  assert.equal(
    extractExecutablePath('"C:\\Program Files\\Microsoft OneDrive\\OneDrive.exe" /background'),
    'C:\\Program Files\\Microsoft OneDrive\\OneDrive.exe'
  );
  assert.equal(
    extractExecutablePath('C:\\Tools\\helper.exe --tray'),
    'C:\\Tools\\helper.exe'
  );
  assert.equal(extractExecutablePath('   '), null);

  assert.equal(inferStartupCategory('OneDrive', 'C:\\Users\\Alice\\OneDrive.exe'), 'Productivity');
  assert.equal(inferStartupCategory('Steam Client', 'C:\\Steam\\steam.exe'), 'Media & Gaming');
  assert.equal(inferStartupCategory('Windows Security', 'SecurityHealthSystray.exe'), 'Security');
  assert.equal(inferStartupCategory('Discord', 'C:\\Discord\\Update.exe'), 'Communication');
  assert.equal(inferStartupCategory('Docker Desktop', 'C:\\Docker\\Docker Desktop.exe'), 'Development');

  assert.equal(inferStartupPublisher('OneDrive', 'C:\\Microsoft\\OneDrive.exe'), 'Microsoft');
  assert.equal(inferStartupPublisher('Steam', 'C:\\Valve\\steam.exe'), 'Valve');
  assert.equal(inferStartupPublisher('CustomApp', 'C:\\Custom\\app.exe'), null);

  const idA = buildStartupEntryId('user', 'registry-run', 'HKCU\\Run', 'OneDrive');
  const idB = buildStartupEntryId('user', 'registry-run', 'hkcu\\run', 'onedrive');
  assert.equal(idA, idB);
  assert.match(idA, /^su-[0-9a-f]{16}$/);
});

test('StartupManagerService: discovers entries, warns on missing targets, preserves backups on disable, and requires confirmation for system scope', async () => {
  const backups = createMemoryBackupStore();
  const toggleCalls: Array<{ id: string; enabled: boolean }> = [];

  const service = new StartupManagerService({
    platform: 'win32',
    backupStore: backups,
    runner: {
      queryEntries: async () => ({
        ok: true,
        data: {
          capturedAt: '2026-12-20T00:00:00Z',
          entries: [
            {
              name: 'OneDrive',
              command: '"C:\\Program Files\\Microsoft OneDrive\\OneDrive.exe" /background',
              location: 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run',
              scope: 'user',
              sourceKind: 'registry-run',
              enabled: true,
            },
            {
              name: 'MissingAgent',
              command: 'C:\\Old\\missing.exe',
              location: 'HKLM\\Software\\Microsoft\\Windows\\CurrentVersion\\Run',
              scope: 'system',
              sourceKind: 'registry-run',
              enabled: true,
            },
          ],
          warnings: [],
        },
      }),
      setStartupApprovedState: async (entry, enabled) => {
        toggleCalls.push({ id: entry.id, enabled });
        return { ok: true };
      },
      checkFileExists: (p) => p.includes('OneDrive.exe'),
    },
  });

  const snap = await service.getSnapshot(true);
  assert.equal(snap.available, true);
  assert.equal(snap.totalCount, 2);
  assert.equal(snap.enabledCount, 2);
  assert.equal(snap.missingTargetCount, 1);

  const oneDrive = snap.entries.find((e) => e.name === 'OneDrive')!;
  const missingAgent = snap.entries.find((e) => e.name === 'MissingAgent')!;
  assert.equal(oneDrive.executableExists, true);
  assert.equal(missingAgent.executableExists, false);
  assert.match(missingAgent.warning ?? '', /could not be found/i);
  assert.match(oneDrive.impactNote, /Not measured/i);

  // Disabling user entry succeeds and records backup without deleting the entry
  const disableUser = await service.toggleEntry({
    entryId: oneDrive.id,
    enabled: false,
    confirmed: false,
  });
  assert.equal(disableUser.ok, true);
  assert.equal(disableUser.enabled, false);
  assert.equal(backups.get(oneDrive.id)?.originalValue, oneDrive.command);

  // Re-enabling removes backup and restores enabled state
  const enableUser = await service.toggleEntry({
    entryId: oneDrive.id,
    enabled: true,
    confirmed: false,
  });
  assert.equal(enableUser.ok, true);
  assert.equal(backups.get(oneDrive.id), null);

  // System-wide entry requires explicit confirmation
  const blockedSystem = await service.toggleEntry({
    entryId: missingAgent.id,
    enabled: false,
    confirmed: false,
  });
  assert.equal(blockedSystem.ok, false);
  assert.equal(blockedSystem.code, 'CONFIRMATION_REQUIRED');

  const allowedSystem = await service.toggleEntry({
    entryId: missingAgent.id,
    enabled: false,
    confirmed: true,
  });
  assert.equal(allowedSystem.ok, true);
  assert.equal(toggleCalls.length, 3);
});

test('StartupManagerService: fails gracefully on non-Windows runtimes', async () => {
  const service = new StartupManagerService({ platform: 'linux' });
  const snap = await service.getSnapshot(true);
  assert.equal(snap.available, false);
  assert.equal(snap.entries.length, 0);

  const toggle = await service.toggleEntry({
    entryId: 'su-0123456789abcdef',
    enabled: false,
    confirmed: true,
  });
  assert.equal(toggle.ok, false);
  assert.equal(toggle.code, 'WINDOWS_ONLY');
});
