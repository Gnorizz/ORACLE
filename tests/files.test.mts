import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { FileManagerService } from '../electron/services/files/index.js';

test('FileManagerService: browse, search, properties, mkdir, rename, copy/move conflicts, delete confirmation, and traversal/symlink safety', async () => {
  const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'oracle-fm-'));
  const rootA = path.join(sandbox, 'Docs');
  const rootB = path.join(sandbox, 'Archive');
  const outside = path.join(sandbox, 'outside.txt');
  fs.mkdirSync(rootA, { recursive: true });
  fs.mkdirSync(rootB, { recursive: true });
  fs.writeFileSync(path.join(rootA, 'alpha.txt'), 'hello world');
  fs.writeFileSync(path.join(rootA, 'beta.md'), '# Notes');
  fs.writeFileSync(outside, 'secret outside root');
  fs.symlinkSync(outside, path.join(rootA, 'escape.txt'));

  try {
    const fm = new FileManagerService({
      platform: process.platform,
      baseRootsProvider: async () => [
        { id: 'docs', label: 'Docs', path: rootA, kind: 'user-directory', available: true },
        { id: 'archive', label: 'Archive', path: rootB, kind: 'user-directory', available: true },
      ],
    });

    const roots = await fm.getRoots();
    assert.equal(roots.length, 2);

    // Browse lists files & flags symlinks
    const browse = await fm.browse({ rootPath: rootA, sortBy: 'name', sortDir: 'asc' });
    assert.equal(browse.ok, true);
    assert.ok(browse.entries.some((e) => e.name === 'alpha.txt'));
    const symlinkEntry = browse.entries.find((e) => e.name === 'escape.txt')!;
    assert.equal(symlinkEntry.type, 'symlink');

    // Traversal outside approved roots is blocked
    const escapeBrowse = await fm.browse({ rootPath: rootA, directoryPath: path.join(rootA, '..') });
    assert.equal(escapeBrowse.ok, false);

    // Search finds matching entry
    const search = await fm.search({ rootPath: rootA, query: 'alpha' });
    assert.equal(search.ok, true);
    assert.equal(search.entries.length, 1);
    assert.equal(search.entries[0].name, 'alpha.txt');

    // Properties returns real metadata
    const props = await fm.getProperties(path.join(rootA, 'alpha.txt'));
    assert.equal(props.ok, true);
    assert.equal(props.entry?.sizeBytes, 11);

    // Create directory & rename
    const mk = await fm.createDirectory({ parentPath: rootA, name: 'SubFolder' });
    assert.equal(mk.ok, true);
    const createdDir = path.join(rootA, 'SubFolder');
    assert.equal(fs.existsSync(createdDir), true);

    const ren = await fm.renameEntry({ targetPath: createdDir, newName: 'Projects' });
    assert.equal(ren.ok, true);
    assert.equal(fs.existsSync(path.join(rootA, 'Projects')), true);

    // Root folder cannot be renamed or deleted
    const rootRename = await fm.renameEntry({ targetPath: rootA, newName: 'Hacked' });
    assert.equal(rootRename.ok, false);
    assert.equal(rootRename.code, 'PROTECTED_PATH');

    const rootDelete = await fm.deleteEntries({ targetPaths: [rootA], confirmed: true });
    assert.equal(rootDelete.ok, false);
    assert.equal(rootDelete.errors[0]?.code, 'PROTECTED_PATH');

    // Copy with conflict strategies: rename & skip
    const copy1 = await fm.transferEntries({
      operation: 'copy',
      sourcePaths: [path.join(rootA, 'alpha.txt')],
      destinationDir: rootB,
      conflictStrategy: 'rename',
    });
    assert.equal(copy1.ok, true);
    assert.equal(copy1.succeededCount, 1);
    assert.equal(fs.existsSync(path.join(rootB, 'alpha.txt')), true);

    const copySkip = await fm.transferEntries({
      operation: 'copy',
      sourcePaths: [path.join(rootA, 'alpha.txt')],
      destinationDir: rootB,
      conflictStrategy: 'skip',
    });
    assert.equal(copySkip.ok, true);
    assert.equal(copySkip.skippedCount, 1);

    const copyRename = await fm.transferEntries({
      operation: 'copy',
      sourcePaths: [path.join(rootA, 'alpha.txt')],
      destinationDir: rootB,
      conflictStrategy: 'rename',
    });
    assert.equal(copyRename.ok, true);
    assert.equal(fs.existsSync(path.join(rootB, 'alpha (1).txt')), true);

    // Move beta.md across approved roots
    const moved = await fm.transferEntries({
      operation: 'move',
      sourcePaths: [path.join(rootA, 'beta.md')],
      destinationDir: rootB,
      conflictStrategy: 'overwrite',
    });
    assert.equal(moved.ok, true);
    assert.equal(fs.existsSync(path.join(rootA, 'beta.md')), false);
    assert.equal(fs.existsSync(path.join(rootB, 'beta.md')), true);

    // Unconfirmed delete rejected
    const unconfDel = await fm.deleteEntries({
      targetPaths: [path.join(rootB, 'alpha (1).txt')],
      confirmed: false,
    });
    assert.equal(unconfDel.ok, false);
    assert.equal(unconfDel.code, 'CONFIRMATION_REQUIRED');
    assert.equal(fs.existsSync(path.join(rootB, 'alpha (1).txt')), true);

    // Symlink deletion refused; outside file remains untouched
    const symDel = await fm.deleteEntries({
      targetPaths: [path.join(rootA, 'escape.txt')],
      confirmed: true,
    });
    assert.equal(symDel.ok, false);
    assert.equal(fs.existsSync(outside), true);

    // Confirmed delete removes target file cleanly
    const delOk = await fm.deleteEntries({
      targetPaths: [path.join(rootB, 'alpha (1).txt')],
      confirmed: true,
    });
    assert.equal(delOk.ok, true);
    assert.equal(fs.existsSync(path.join(rootB, 'alpha (1).txt')), false);
  } finally {
    fs.rmSync(sandbox, { recursive: true, force: true });
  }
});
