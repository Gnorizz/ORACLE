import fs from 'node:fs/promises';
import path from 'node:path';
import type {
  ActionResult,
  FileBrowseRequest,
  FileBrowseResult,
  FileConflictStrategy,
  FileDeleteRequest,
  FileEntryInfo,
  FileMkdirRequest,
  FileOperationItemError,
  FileOperationResult,
  FilePropertiesResult,
  FileRenameRequest,
  FileRootDescriptor,
  FileSearchRequest,
  FileSearchResult,
  FileTransferRequest,
  StorageCustomRootResult,
} from '../../../src/types/oracle';
import {
  assertContainedPath,
  isProtectedSystemPath,
  isWindowsUncPath,
  normalizePathForComparison,
} from '../../security/validators.js';
import {
  inspectEntrySafety,
  isApprovedRootPath,
  resolveCanonicalStoragePath,
  validateCustomRootDirectory,
} from '../storage/pathSafety.js';

const MAX_BROWSE_ENTRIES = 1500;
const MAX_SEARCH_VISITED = 10_000;
const MAX_SEARCH_DEPTH = 8;

function errorCodeMessage(err: unknown): { code: string; message: string } {
  const code = (err as NodeJS.ErrnoException)?.code ?? 'FS_ERROR';
  if (code === 'EBUSY' || code === 'ETXTBSY') {
    return { code: 'LOCKED_FILE', message: 'File is currently in use by another process.' };
  }
  if (code === 'EACCES' || code === 'EPERM') {
    return { code: 'ACCESS_DENIED', message: 'Permission denied by the operating system.' };
  }
  if (code === 'ENOENT') {
    return { code: 'NOT_FOUND', message: 'Item no longer exists.' };
  }
  if (code === 'EEXIST') {
    return { code: 'ALREADY_EXISTS', message: 'An item with that name already exists.' };
  }
  return { code, message: err instanceof Error ? err.message : 'Filesystem operation failed.' };
}

function buildBreadcrumbs(
  currentPath: string,
  rootPath: string,
  rootLabel: string,
  platform: NodeJS.Platform
): Array<{ label: string; path: string }> {
  const p = platform === 'win32' ? path.win32 : path.posix;
  const crumbs: Array<{ label: string; path: string }> = [{ label: rootLabel, path: rootPath }];
  const rel = p.relative(rootPath, currentPath);
  if (!rel || rel === '.') return crumbs;
  const parts = rel.split(p.sep).filter(Boolean);
  let acc = rootPath;
  for (const part of parts) {
    acc = p.join(acc, part);
    crumbs.push({ label: part, path: acc });
  }
  return crumbs;
}

async function resolveUniqueDestination(
  destDir: string,
  baseName: string,
  strategy: FileConflictStrategy
): Promise<{ path: string; skip?: boolean }> {
  const target = path.join(destDir, baseName);
  try {
    await fs.lstat(target);
  } catch {
    return { path: target };
  }

  if (strategy === 'skip') return { path: target, skip: true };
  if (strategy === 'overwrite') return { path: target };

  const ext = path.extname(baseName);
  const stem = ext ? baseName.slice(0, -ext.length) : baseName;
  for (let i = 1; i <= 999; i++) {
    const candidate = path.join(destDir, `${stem} (${i})${ext}`);
    try {
      await fs.lstat(candidate);
    } catch {
      return { path: candidate };
    }
  }
  throw new Error('Could not generate a unique destination filename.');
}

async function getDefaultElectronRoots(): Promise<FileRootDescriptor[]> {
  const { app } = await import('electron');
  const candidates: Array<{ id: string; label: string; key: 'documents' | 'downloads' | 'desktop' }> = [
    { id: 'documents', label: 'Documents', key: 'documents' },
    { id: 'downloads', label: 'Downloads', key: 'downloads' },
    { id: 'desktop', label: 'Desktop', key: 'desktop' },
  ];
  const roots: FileRootDescriptor[] = [];
  for (const c of candidates) {
    try {
      const dir = path.resolve(app.getPath(c.key));
      roots.push({ id: c.id, label: c.label, path: dir, kind: 'user-directory', available: true });
    } catch {
      roots.push({
        id: c.id,
        label: c.label,
        path: '',
        kind: 'user-directory',
        available: false,
        reason: 'Directory could not be resolved.',
      });
    }
  }
  return roots;
}

/** Backward-compatible Phase 1/2 helper */
export function getApprovedFileRoots(): string[] {
  // Use lazy dynamic require fallback only when called in Electron
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { app } = require('electron') as typeof import('electron');
  return [app.getPath('documents'), app.getPath('downloads'), app.getPath('desktop')].map((p) =>
    path.resolve(p)
  );
}

/** Backward-compatible Phase 1/2 helper */
export function resolveSafeUserFilePath(relativePath: string, rootDir: string): string {
  const approved = getApprovedFileRoots();
  const normalizedRoot = path.resolve(rootDir);
  if (!approved.includes(normalizedRoot)) {
    throw new Error('Selected root folder is not authorised');
  }
  return assertContainedPath(relativePath, normalizedRoot);
}

export class FileManagerService {
  private readonly platform: NodeJS.Platform;
  private readonly baseRootsProvider: () => Promise<FileRootDescriptor[]>;
  private readonly customRoots = new Map<string, FileRootDescriptor>();
  private activeController: AbortController | null = null;
  private shuttingDown = false;
  private pendingOps = new Set<Promise<unknown>>();

  constructor(options?: {
    platform?: NodeJS.Platform;
    baseRootsProvider?: () => Promise<FileRootDescriptor[]>;
  }) {
    this.platform = options?.platform ?? process.platform;
    this.baseRootsProvider = options?.baseRootsProvider ?? getDefaultElectronRoots;
  }

  beginShutdown(): void {
    this.shuttingDown = true;
    this.cancelActive();
  }

  cancelActive(): ActionResult {
    if (this.activeController) {
      this.activeController.abort();
      this.activeController = null;
      return { ok: true, message: 'Cancelled active file operation.' };
    }
    return { ok: true, message: 'No active file operation to cancel.' };
  }

  async drainPendingOperations(): Promise<void> {
    if (this.pendingOps.size === 0) return;
    await Promise.allSettled(Array.from(this.pendingOps));
  }

  async getRoots(): Promise<FileRootDescriptor[]> {
    const base = await this.baseRootsProvider();
    const list: FileRootDescriptor[] = [];
    const seen = new Set<string>();
    for (const r of [...base, ...this.customRoots.values()]) {
      if (!r.path) {
        list.push(r);
        continue;
      }
      const key = normalizePathForComparison(r.path, this.platform);
      if (seen.has(key)) continue;
      seen.add(key);
      list.push(r);
    }
    return list;
  }

  async addCustomRootPath(selectedPath: string): Promise<StorageCustomRootResult> {
    const validation = await validateCustomRootDirectory(selectedPath, this.platform);
    if (!validation.ok || !validation.canonicalPath) {
      return {
        ok: false,
        cancelled: false,
        root: null,
        code: validation.code,
        message: validation.message,
      };
    }

    const label = path.basename(validation.canonicalPath) || validation.canonicalPath;
    const key = normalizePathForComparison(validation.canonicalPath, this.platform);
    const descriptor: FileRootDescriptor = {
      id: `custom-${Buffer.from(key).toString('base64url').slice(0, 12)}`,
      label,
      path: validation.canonicalPath,
      kind: 'custom',
      available: true,
    };
    this.customRoots.set(key, descriptor);

    return {
      ok: true,
      cancelled: false,
      root: {
        id: 'custom',
        label: descriptor.label,
        path: descriptor.path,
        kind: 'custom',
        available: true,
      },
      code: 'OK',
      message: `Added "${label}" to approved File Manager folders.`,
    };
  }

  removeCustomRoot(rootPath: string): ActionResult {
    const key = normalizePathForComparison(rootPath, this.platform);
    if (this.customRoots.delete(key)) {
      return { ok: true, message: 'Removed custom folder from approved roots.' };
    }
    return { ok: false, message: 'Custom folder was not found in approved roots.' };
  }

  private async resolveApprovedRoot(rootPath: string): Promise<FileRootDescriptor | null> {
    const roots = await this.getRoots();
    const availablePaths = roots.filter((r) => r.available && r.path).map((r) => r.path);
    if (!isApprovedRootPath(rootPath, availablePaths, this.platform)) {
      return null;
    }
    const norm = normalizePathForComparison(rootPath, this.platform);
    return roots.find((r) => r.path && normalizePathForComparison(r.path, this.platform) === norm) ?? null;
  }

  private async findOwningRoot(targetPath: string): Promise<FileRootDescriptor | null> {
    const roots = await this.getRoots();
    const resolvedTarget = path.resolve(targetPath);
    for (const root of roots) {
      if (!root.available || !root.path) continue;
      try {
        await resolveCanonicalStoragePath(resolvedTarget, root.path, {
          platform: this.platform,
          rejectProtected: true,
        });
        return root;
      } catch {
        // continue checking other approved roots
      }
    }
    return null;
  }

  private async buildEntryInfo(
    fullPath: string,
    rootPath: string,
    name: string,
    isKnownSymlink = false
  ): Promise<FileEntryInfo | null> {
    try {
      const stat = await fs.lstat(fullPath);
      const type: FileEntryInfo['type'] =
        isKnownSymlink || stat.isSymbolicLink()
          ? 'symlink'
          : stat.isDirectory()
            ? 'directory'
            : 'file';
      const ext = type === 'file' ? path.extname(name).replace(/^\./, '').toLowerCase() || null : null;
      return {
        name,
        path: fullPath,
        relativePath: path.relative(rootPath, fullPath),
        parentPath: path.dirname(fullPath),
        type,
        extension: ext,
        sizeBytes: type === 'file' ? stat.size : 0,
        modifiedAt: stat.mtime ? stat.mtime.toISOString() : null,
        createdAt: stat.birthtime ? stat.birthtime.toISOString() : null,
        isHidden: name.startsWith('.'),
        isReadOnly: (stat.mode & 0o200) === 0,
      };
    } catch {
      return null;
    }
  }

  async browse(request: FileBrowseRequest): Promise<FileBrowseResult> {
    if (this.shuttingDown) {
      return {
        ok: false,
        runtime: 'electron',
        rootPath: request.rootPath,
        currentPath: request.directoryPath ?? request.rootPath,
        parentPath: null,
        breadcrumbs: [],
        entries: [],
        truncated: false,
        warnings: [],
        code: 'SHUTDOWN_IN_PROGRESS',
        message: 'Application shutdown is in progress.',
      };
    }

    if (isWindowsUncPath(request.rootPath) || (request.directoryPath && isWindowsUncPath(request.directoryPath))) {
      return {
        ok: false,
        runtime: 'electron',
        rootPath: request.rootPath,
        currentPath: request.rootPath,
        parentPath: null,
        breadcrumbs: [],
        entries: [],
        truncated: false,
        warnings: [],
        code: 'PATH_ESCAPE',
        message: 'Network (UNC) paths are not allowed.',
      };
    }

    const root = await this.resolveApprovedRoot(request.rootPath);
    if (!root) {
      return {
        ok: false,
        runtime: 'electron',
        rootPath: request.rootPath,
        currentPath: request.rootPath,
        parentPath: null,
        breadcrumbs: [],
        entries: [],
        truncated: false,
        warnings: [],
        code: 'INVALID_ROOT',
        message: 'Requested root folder is not authorised.',
      };
    }

    let targetCanonical: string;
    try {
      const candidate = request.directoryPath ?? root.path;
      targetCanonical = await resolveCanonicalStoragePath(candidate, root.path, {
        platform: this.platform,
        rejectProtected: true,
      });
    } catch (err) {
      return {
        ok: false,
        runtime: 'electron',
        rootPath: root.path,
        currentPath: root.path,
        parentPath: null,
        breadcrumbs: buildBreadcrumbs(root.path, root.path, root.label, this.platform),
        entries: [],
        truncated: false,
        warnings: [],
        code: 'PATH_ESCAPE',
        message: err instanceof Error ? err.message : 'Target path is outside the authorised folder.',
      };
    }

    const warnings: string[] = [];
    const entries: FileEntryInfo[] = [];
    let truncated = false;

    try {
      const dirents = await fs.readdir(targetCanonical, { withFileTypes: true });
      for (const d of dirents) {
        if (entries.length >= MAX_BROWSE_ENTRIES) {
          truncated = true;
          warnings.push(`Showing first ${MAX_BROWSE_ENTRIES} entries.`);
          break;
        }
        if (!request.showHidden && d.name.startsWith('.')) continue;
        const fullPath = path.join(targetCanonical, d.name);
        const info = await this.buildEntryInfo(fullPath, root.path, d.name, d.isSymbolicLink());
        if (!info) continue;
        if (request.filterType === 'files' && info.type !== 'file') continue;
        if (request.filterType === 'directories' && info.type !== 'directory') continue;
        entries.push(info);
      }
    } catch (err) {
      const mapped = errorCodeMessage(err);
      return {
        ok: false,
        runtime: 'electron',
        rootPath: root.path,
        currentPath: targetCanonical,
        parentPath: null,
        breadcrumbs: buildBreadcrumbs(targetCanonical, root.path, root.label, this.platform),
        entries: [],
        truncated: false,
        warnings: [mapped.message],
        code: mapped.code,
        message: mapped.message,
      };
    }

    const sortBy = request.sortBy ?? 'name';
    const sortDir = request.sortDir === 'desc' ? -1 : 1;
    entries.sort((a, b) => {
      // Directories first when sorting by name
      if (sortBy === 'name' && a.type !== b.type) {
        if (a.type === 'directory') return -1;
        if (b.type === 'directory') return 1;
      }
      let cmp = 0;
      switch (sortBy) {
        case 'size':
          cmp = a.sizeBytes - b.sizeBytes;
          break;
        case 'modified':
          cmp = (a.modifiedAt ?? '').localeCompare(b.modifiedAt ?? '');
          break;
        case 'type':
          cmp = (a.extension ?? a.type).localeCompare(b.extension ?? b.type);
          break;
        case 'name':
        default:
          cmp = a.name.localeCompare(b.name);
          break;
      }
      return cmp * sortDir || a.name.localeCompare(b.name);
    });

    const isAtRoot =
      normalizePathForComparison(targetCanonical, this.platform) ===
      normalizePathForComparison(root.path, this.platform);

    return {
      ok: true,
      runtime: 'electron',
      rootPath: root.path,
      currentPath: targetCanonical,
      parentPath: isAtRoot ? null : path.dirname(targetCanonical),
      breadcrumbs: buildBreadcrumbs(targetCanonical, root.path, root.label, this.platform),
      entries,
      truncated,
      warnings,
    };
  }

  async search(request: FileSearchRequest): Promise<FileSearchResult> {
    const root = await this.resolveApprovedRoot(request.rootPath);
    if (!root) {
      return {
        ok: false,
        query: request.query,
        rootPath: request.rootPath,
        entries: [],
        scannedCount: 0,
        truncated: false,
        cancelled: false,
        warnings: [],
        code: 'INVALID_ROOT',
        message: 'Requested root folder is not authorised.',
      };
    }

    let startDir: string;
    try {
      startDir = await resolveCanonicalStoragePath(request.directoryPath ?? root.path, root.path, {
        platform: this.platform,
        rejectProtected: true,
      });
    } catch (err) {
      return {
        ok: false,
        query: request.query,
        rootPath: root.path,
        entries: [],
        scannedCount: 0,
        truncated: false,
        cancelled: false,
        warnings: [],
        code: 'PATH_ESCAPE',
        message: err instanceof Error ? err.message : 'Search directory is outside approved root.',
      };
    }

    const controller = new AbortController();
    this.activeController = controller;
    const maxResults = request.maxResults ?? 150;
    const needle = request.caseSensitive ? request.query : request.query.toLowerCase();

    const task = (async (): Promise<FileSearchResult> => {
      const results: FileEntryInfo[] = [];
      const warnings: string[] = [];
      let scannedCount = 0;
      let truncated = false;
      const stack: Array<{ dir: string; depth: number }> = [{ dir: startDir, depth: 0 }];

      try {
        while (stack.length > 0 && !controller.signal.aborted) {
          const current = stack.pop()!;
          let dirents;
          try {
            dirents = await fs.readdir(current.dir, { withFileTypes: true });
          } catch {
            continue;
          }

          for (const d of dirents) {
            if (controller.signal.aborted) break;
            if (scannedCount >= MAX_SEARCH_VISITED || results.length >= maxResults) {
              truncated = true;
              break;
            }
            scannedCount++;
            if (d.isSymbolicLink()) continue;
            const fullPath = path.join(current.dir, d.name);
            const hay = request.caseSensitive ? d.name : d.name.toLowerCase();
            if (hay.includes(needle)) {
              const info = await this.buildEntryInfo(fullPath, root.path, d.name, false);
              if (info) results.push(info);
            }
            if (d.isDirectory() && current.depth < MAX_SEARCH_DEPTH) {
              stack.push({ dir: fullPath, depth: current.depth + 1 });
            }
          }
          if (truncated) break;
        }
        return {
          ok: true,
          query: request.query,
          rootPath: root.path,
          entries: results,
          scannedCount,
          truncated,
          cancelled: controller.signal.aborted,
          warnings,
        };
      } finally {
        if (this.activeController === controller) {
          this.activeController = null;
        }
      }
    })();

    this.pendingOps.add(task);
    task.finally(() => this.pendingOps.delete(task)).catch(() => {});
    return task;
  }

  async getProperties(targetPath: string): Promise<FilePropertiesResult> {
    const root = await this.findOwningRoot(targetPath);
    if (!root) {
      return {
        ok: false,
        entry: null,
        containsCount: null,
        containsBytes: null,
        isSymlink: false,
        code: 'PATH_ESCAPE',
        message: 'Target path is outside authorised folders.',
      };
    }

    try {
      const stat = await fs.lstat(targetPath);
      const isSymlink = stat.isSymbolicLink();
      const entry = await this.buildEntryInfo(targetPath, root.path, path.basename(targetPath), isSymlink);
      let containsCount: number | null = null;
      let containsBytes: number | null = null;

      if (stat.isDirectory() && !isSymlink) {
        containsCount = 0;
        containsBytes = 0;
        const stack = [targetPath];
        let visited = 0;
        while (stack.length > 0 && visited < 4000) {
          const dir = stack.pop()!;
          try {
            const items = await fs.readdir(dir, { withFileTypes: true });
            for (const item of items) {
              if (visited >= 4000) break;
              visited++;
              if (item.isSymbolicLink()) continue;
              const p = path.join(dir, item.name);
              try {
                const st = await fs.lstat(p);
                containsCount++;
                if (st.isFile()) containsBytes += st.size;
                else if (st.isDirectory()) stack.push(p);
              } catch {
                // skip unreadable
              }
            }
          } catch {
            // skip unreadable
          }
        }
      }

      return { ok: true, entry, containsCount, containsBytes, isSymlink };
    } catch (err) {
      const mapped = errorCodeMessage(err);
      return {
        ok: false,
        entry: null,
        containsCount: null,
        containsBytes: null,
        isSymlink: false,
        code: mapped.code,
        message: mapped.message,
      };
    }
  }

  async createDirectory(request: FileMkdirRequest): Promise<FileOperationResult> {
    const root = await this.findOwningRoot(request.parentPath);
    if (!root) {
      return {
        ok: false,
        operation: 'mkdir',
        succeededCount: 0,
        skippedCount: 0,
        failedCount: 1,
        errors: [{ path: request.parentPath, code: 'PATH_ESCAPE', message: 'Parent directory is not authorised.' }],
        message: 'Cannot create folder outside authorised directories.',
        code: 'PATH_ESCAPE',
      };
    }

    try {
      const parentCanonical = await resolveCanonicalStoragePath(request.parentPath, root.path, {
        platform: this.platform,
        rejectProtected: true,
      });
      const target = path.join(parentCanonical, request.name);
      await fs.mkdir(target, { recursive: false });
      return {
        ok: true,
        operation: 'mkdir',
        succeededCount: 1,
        skippedCount: 0,
        failedCount: 0,
        errors: [],
        message: `Created folder "${request.name}".`,
      };
    } catch (err) {
      const mapped = errorCodeMessage(err);
      return {
        ok: false,
        operation: 'mkdir',
        succeededCount: 0,
        skippedCount: 0,
        failedCount: 1,
        errors: [{ path: request.parentPath, code: mapped.code, message: mapped.message }],
        message: mapped.message,
        code: mapped.code,
      };
    }
  }

  async renameEntry(request: FileRenameRequest): Promise<FileOperationResult> {
    const root = await this.findOwningRoot(request.targetPath);
    if (!root) {
      return {
        ok: false,
        operation: 'rename',
        succeededCount: 0,
        skippedCount: 0,
        failedCount: 1,
        errors: [{ path: request.targetPath, code: 'PATH_ESCAPE', message: 'Target is outside authorised folders.' }],
        message: 'Cannot rename item outside authorised folders.',
        code: 'PATH_ESCAPE',
      };
    }

    if (normalizePathForComparison(request.targetPath, this.platform) === normalizePathForComparison(root.path, this.platform)) {
      return {
        ok: false,
        operation: 'rename',
        succeededCount: 0,
        skippedCount: 0,
        failedCount: 1,
        errors: [{ path: request.targetPath, code: 'PROTECTED_PATH', message: 'Approved root folders cannot be renamed.' }],
        message: 'Approved root folders cannot be renamed.',
        code: 'PROTECTED_PATH',
      };
    }

    try {
      const canonical = await resolveCanonicalStoragePath(request.targetPath, root.path, {
        platform: this.platform,
        rejectProtected: true,
      });
      const nextPath = path.join(path.dirname(canonical), request.newName);
      // Avoid overwriting an unrelated existing item during rename
      try {
        await fs.lstat(nextPath);
        if (normalizePathForComparison(nextPath, this.platform) !== normalizePathForComparison(canonical, this.platform)) {
          return {
            ok: false,
            operation: 'rename',
            succeededCount: 0,
            skippedCount: 0,
            failedCount: 1,
            errors: [{ path: request.targetPath, code: 'ALREADY_EXISTS', message: 'An item with that name already exists.' }],
            message: `An item named "${request.newName}" already exists.`,
            code: 'ALREADY_EXISTS',
          };
        }
      } catch {
        // Does not exist — safe to proceed
      }
      await fs.rename(canonical, nextPath);
      return {
        ok: true,
        operation: 'rename',
        succeededCount: 1,
        skippedCount: 0,
        failedCount: 0,
        errors: [],
        message: `Renamed item to "${request.newName}".`,
      };
    } catch (err) {
      const mapped = errorCodeMessage(err);
      return {
        ok: false,
        operation: 'rename',
        succeededCount: 0,
        skippedCount: 0,
        failedCount: 1,
        errors: [{ path: request.targetPath, code: mapped.code, message: mapped.message }],
        message: mapped.message,
        code: mapped.code,
      };
    }
  }

  async transferEntries(request: FileTransferRequest): Promise<FileOperationResult> {
    const destRoot = await this.findOwningRoot(request.destinationDir);
    if (!destRoot) {
      return {
        ok: false,
        operation: request.operation,
        succeededCount: 0,
        skippedCount: 0,
        failedCount: request.sourcePaths.length,
        errors: [{ path: request.destinationDir, code: 'PATH_ESCAPE', message: 'Destination folder is not authorised.' }],
        message: 'Destination folder is outside authorised directories.',
        code: 'PATH_ESCAPE',
      };
    }

    let destCanonical: string;
    try {
      destCanonical = await resolveCanonicalStoragePath(request.destinationDir, destRoot.path, {
        platform: this.platform,
        rejectProtected: true,
      });
    } catch (err) {
      return {
        ok: false,
        operation: request.operation,
        succeededCount: 0,
        skippedCount: 0,
        failedCount: request.sourcePaths.length,
        errors: [{ path: request.destinationDir, code: 'PATH_ESCAPE', message: err instanceof Error ? err.message : 'Invalid destination.' }],
        message: 'Destination path is invalid or blocked.',
        code: 'PATH_ESCAPE',
      };
    }

    const errors: FileOperationItemError[] = [];
    let succeededCount = 0;
    let skippedCount = 0;
    const strategy = request.conflictStrategy ?? 'rename';

    for (const src of request.sourcePaths) {
      const srcRoot = await this.findOwningRoot(src);
      if (!srcRoot) {
        errors.push({ path: src, code: 'PATH_ESCAPE', message: 'Source is outside authorised folders.' });
        continue;
      }

      if (
        request.operation === 'move' &&
        normalizePathForComparison(src, this.platform) === normalizePathForComparison(srcRoot.path, this.platform)
      ) {
        errors.push({ path: src, code: 'PROTECTED_PATH', message: 'Approved root folders cannot be moved.' });
        continue;
      }

      try {
        const srcCanonical = await resolveCanonicalStoragePath(src, srcRoot.path, {
          platform: this.platform,
          rejectProtected: true,
        });
        const safety = await inspectEntrySafety(srcCanonical, { platform: this.platform });
        if (!safety.allowed || !safety.stat) {
          errors.push({ path: src, code: 'SYMLINK_BLOCKED', message: 'Symbolic links and protected items cannot be transferred.' });
          continue;
        }

        // Prevent copying/moving a directory into itself or one of its subdirectories
        const normSrc = normalizePathForComparison(srcCanonical, this.platform);
        const normDest = normalizePathForComparison(destCanonical, this.platform);
        if (safety.isDirectory && (normDest === normSrc || normDest.startsWith(normSrc + path.sep))) {
          errors.push({ path: src, code: 'INVALID_DESTINATION', message: 'Cannot copy or move a folder into itself.' });
          continue;
        }

        const resolvedDest = await resolveUniqueDestination(destCanonical, path.basename(srcCanonical), strategy);
        if (resolvedDest.skip) {
          skippedCount++;
          continue;
        }

        if (request.operation === 'copy') {
          await fs.cp(srcCanonical, resolvedDest.path, {
            recursive: true,
            force: strategy === 'overwrite',
            verbatimSymlinks: true,
            dereference: false,
          });
        } else {
          try {
            await fs.rename(srcCanonical, resolvedDest.path);
          } catch (moveErr) {
            const code = (moveErr as NodeJS.ErrnoException)?.code;
            if (code === 'EXDEV') {
              await fs.cp(srcCanonical, resolvedDest.path, {
                recursive: true,
                force: strategy === 'overwrite',
                verbatimSymlinks: true,
                dereference: false,
              });
              await fs.rm(srcCanonical, { recursive: true, force: false });
            } else {
              throw moveErr;
            }
          }
        }
        succeededCount++;
      } catch (err) {
        const mapped = errorCodeMessage(err);
        errors.push({ path: src, code: mapped.code, message: mapped.message });
      }
    }

    const failedCount = errors.length;
    const verb = request.operation === 'copy' ? 'Copied' : 'Moved';
    return {
      ok: failedCount === 0,
      operation: request.operation,
      succeededCount,
      skippedCount,
      failedCount,
      errors,
      message: `${verb} ${succeededCount} item(s)${skippedCount ? `, skipped ${skippedCount}` : ''}${failedCount ? `, ${failedCount} failed` : ''}.`,
    };
  }

  async deleteEntries(request: FileDeleteRequest): Promise<FileOperationResult> {
    if (!request.confirmed) {
      return {
        ok: false,
        operation: 'delete',
        succeededCount: 0,
        skippedCount: 0,
        failedCount: request.targetPaths.length,
        errors: [],
        code: 'CONFIRMATION_REQUIRED',
        message: 'Explicit confirmation is required before deleting files or folders.',
      };
    }

    const errors: FileOperationItemError[] = [];
    let succeededCount = 0;

    for (const target of request.targetPaths) {
      if (isProtectedSystemPath(target, this.platform)) {
        errors.push({ path: target, code: 'PROTECTED_PATH', message: 'Protected operating system paths cannot be deleted.' });
        continue;
      }

      const root = await this.findOwningRoot(target);
      if (!root) {
        errors.push({ path: target, code: 'PATH_ESCAPE', message: 'Target is outside authorised folders.' });
        continue;
      }

      if (normalizePathForComparison(target, this.platform) === normalizePathForComparison(root.path, this.platform)) {
        errors.push({ path: target, code: 'PROTECTED_PATH', message: 'Approved root folders cannot be deleted.' });
        continue;
      }

      try {
        const canonical = await resolveCanonicalStoragePath(target, root.path, {
          platform: this.platform,
          rejectProtected: true,
        });
        const safety = await inspectEntrySafety(canonical, { platform: this.platform });
        if (!safety.allowed || !safety.stat) {
          errors.push({ path: target, code: 'SYMLINK_BLOCKED', message: 'Refusing to delete symbolic link or protected entry.' });
          continue;
        }
        if (safety.isDirectory) {
          await fs.rm(canonical, { recursive: true, force: false });
        } else {
          await fs.unlink(canonical);
        }
        succeededCount++;
      } catch (err) {
        const mapped = errorCodeMessage(err);
        errors.push({ path: target, code: mapped.code, message: mapped.message });
      }
    }

    const failedCount = errors.length;
    return {
      ok: failedCount === 0,
      operation: 'delete',
      succeededCount,
      skippedCount: 0,
      failedCount,
      errors,
      message: `Deleted ${succeededCount} item(s)${failedCount ? `, ${failedCount} failed` : ''}.`,
    };
  }
}
