import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { initOracleDatabase } from '../database/migrations/index.js';
import { MaintenanceService } from '../electron/services/maintenance/index.js';

test('MaintenanceService: inspects and cleans temp & isolated browser cache while preserving sensitive browser data and skipping symlinks', async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'oracle-maint-'));
  const dbDir = path.join(tmpRoot, 'db');
  const tempDir = path.join(tmpRoot, 'user-temp');
  const chromeProfile = path.join(tmpRoot, 'chrome-default');
  const chromeCache = path.join(chromeProfile, 'Cache', 'Cache_Data');
  const outsideFile = path.join(tmpRoot, 'do-not-delete.txt');
  const cookiesFile = path.join(chromeProfile, 'Cookies');
  const loginsFile = path.join(chromeProfile, 'Login Data');
  const historyFile = path.join(chromeProfile, 'History');

  fs.mkdirSync(tempDir, { recursive: true });
  fs.mkdirSync(chromeCache, { recursive: true });
  fs.writeFileSync(path.join(tempDir, 'stale.tmp'), 'a'.repeat(1024));
  fs.writeFileSync(path.join(chromeCache, 'chunk.bin'), 'b'.repeat(2048));
  fs.writeFileSync(outsideFile, 'important outside data');
  fs.writeFileSync(cookiesFile, 'cookies');
  fs.writeFileSync(loginsFile, 'passwords');
  fs.writeFileSync(historyFile, 'history');

  // Create symlink inside tempDir pointing to outsideFile — must NEVER be followed or deleted
  fs.symlinkSync(outsideFile, path.join(tempDir, 'escape-link.tmp'));

  const db = initOracleDatabase(dbDir, path.join(process.cwd(), 'database', 'schema'));
  try {
    const service = new MaintenanceService({
      platform: process.platform,
      historyStore: db.maintenanceHistory,
      runner: {
        inspectRecycleBin: async () => ({ ok: false, data: null, code: 'WINDOWS_ONLY', message: 'Windows only' }),
        queryDiskHealth: async () => ({ ok: false, data: null, code: 'WINDOWS_ONLY', message: 'Windows only' }),
        emptyRecycleBin: async () => ({ ok: false, message: 'Windows only' }),
        getTargetDirs: async () => ({
          userTemp: [tempDir],
          chromeCache: [chromeCache],
          edgeCache: [],
          firefoxCache: [],
        }),
        execPinned: async () => ({ ok: true }),
        openSettingsUri: async () => ({ ok: true }),
      },
    });

    const inspect = await service.inspect();
    assert.equal(inspect.available, true);
    const tempCat = inspect.categories.find((c) => c.id === 'user-temp')!;
    const chromeCat = inspect.categories.find((c) => c.id === 'browser-cache-chrome')!;
    assert.equal(tempCat.itemCount, 1);
    assert.equal(tempCat.estimatedBytes, 1024);
    assert.equal(tempCat.lockedOrSkippedCount, 1); // symlink skipped
    assert.equal(chromeCat.itemCount, 1);
    assert.equal(chromeCat.estimatedBytes, 2048);

    // Unconfirmed cleanup must be refused
    const unconf = await service.cleanup({
      categoryIds: ['user-temp', 'browser-cache-chrome'],
      confirmed: false,
    });
    assert.equal(unconf.ok, false);
    assert.equal(unconf.code, 'CONFIRMATION_REQUIRED');
    assert.equal(fs.existsSync(path.join(tempDir, 'stale.tmp')), true);

    // Confirmed cleanup deletes disposable files, skips symlink, and records before/after DB history
    const clean = await service.cleanup({
      categoryIds: ['user-temp', 'browser-cache-chrome'],
      confirmed: true,
    });
    assert.equal(clean.ok, true);
    assert.equal(clean.status, 'partial'); // symlink skipped
    assert.equal(clean.itemsRemoved, 2);
    assert.equal(clean.itemsSkipped, 1);
    assert.equal(clean.bytesBefore, 3072);
    assert.equal(clean.bytesAfter, 0);
    assert.equal(clean.bytesReclaimed, 3072);
    assert.ok(clean.historyEntry);

    // Verify outside target and sensitive browser profile files remain untouched
    assert.equal(fs.existsSync(outsideFile), true);
    assert.equal(fs.existsSync(cookiesFile), true);
    assert.equal(fs.existsSync(loginsFile), true);
    assert.equal(fs.existsSync(historyFile), true);

    const history = service.getHistory();
    assert.equal(history.length, 1);
    assert.equal(history[0].bytesReclaimed, 3072);

// Platform-specific tool launch behaviour
const toolRes = await service.openTool('open-disk-cleanup');

    if (process.platform === 'win32') {
      assert.equal(toolRes.ok, true);
      assert.equal(toolRes.message, 'Opened Windows Disk Cleanup.');
    } else {
      assert.equal(toolRes.ok, false);
      assert.equal(toolRes.code, 'WINDOWS_ONLY');
    }
  } finally {
    db.close();
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});