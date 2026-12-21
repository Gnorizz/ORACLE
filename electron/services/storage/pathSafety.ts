import fs from 'node:fs/promises';
import type { Stats } from 'node:fs';
import path from 'node:path';
import type { StorageOperationCode } from '../../../src/types/oracle';
import {
  isFilesystemRootPath,
  isPathWithinBase,
  isProtectedSystemPath,
  isWindowsUncPath,
  normalizePathForComparison,
} from '../../security/validators.js';

export class StoragePathSafetyError extends Error {
  readonly code: StorageOperationCode;

  constructor(code: StorageOperationCode, message: string) {
    super(message);
    this.name = 'StoragePathSafetyError';
    this.code = code;
  }
}

export interface SafePathResolutionOptions {
  platform?: NodeJS.Platform;
  /** Reject paths classified as protected OS/system locations. Defaults to true. */
  rejectProtected?: boolean;
}

export interface EntrySafetyCheck {
  allowed: boolean;
  isSymlinkOrReparse: boolean;
  isProtected: boolean;
  isDirectory: boolean;
  isFile: boolean;
  stat: Stats | null;
  errorCode?: string;
}

function getPathModule(platform: NodeJS.Platform): typeof path.posix | typeof path.win32 {
  return platform === 'win32' ? path.win32 : path.posix;
}

export function isApprovedRootPath(
  candidatePath: string,
  approvedRoots: string[],
  platform: NodeJS.Platform = process.platform
): boolean {
  const normCandidate = normalizePathForComparison(candidatePath, platform);
  return approvedRoots.some((root) => normalizePathForComparison(root, platform) === normCandidate);
}

/**
 * Checks whether an individual entry is a symlink, Windows junction/reparse point,
 * or protected OS path without following links.
 */
export async function inspectEntrySafety(
  entryPath: string,
  options?: {
    platform?: NodeJS.Platform;
    parentCanonicalPath?: string;
    knownIsSymlink?: boolean;
  }
): Promise<EntrySafetyCheck> {
  const platform = options?.platform ?? process.platform;
  if (isProtectedSystemPath(entryPath, platform)) {
    return {
      allowed: false,
      isSymlinkOrReparse: false,
      isProtected: true,
      isDirectory: false,
      isFile: false,
      stat: null,
    };
  }

  if (options?.knownIsSymlink) {
    return {
      allowed: false,
      isSymlinkOrReparse: true,
      isProtected: false,
      isDirectory: false,
      isFile: false,
      stat: null,
    };
  }

  let stat: Stats;
  try {
    stat = await fs.lstat(entryPath);
  } catch (err) {
    return {
      allowed: false,
      isSymlinkOrReparse: false,
      isProtected: false,
      isDirectory: false,
      isFile: false,
      stat: null,
      errorCode: (err as NodeJS.ErrnoException)?.code ?? 'UNKNOWN',
    };
  }

  if (stat.isSymbolicLink()) {
    return {
      allowed: false,
      isSymlinkOrReparse: true,
      isProtected: false,
      isDirectory: false,
      isFile: false,
      stat,
    };
  }

  // On Windows, NTFS directory junctions / mount points are reparse points that
  // may not always report identically via Dirent. Confirm via realpath comparison
  // for directories when a canonical parent is available.
  if (platform === 'win32' && stat.isDirectory() && options?.parentCanonicalPath) {
    try {
      const realEntry = await fs.realpath(entryPath);
      const expectedPath = path.win32.join(options.parentCanonicalPath, path.win32.basename(entryPath));
      if (
        normalizePathForComparison(realEntry, platform) !==
        normalizePathForComparison(expectedPath, platform)
      ) {
        return {
          allowed: false,
          isSymlinkOrReparse: true,
          isProtected: false,
          isDirectory: true,
          isFile: false,
          stat,
        };
      }
    } catch (err) {
      return {
        allowed: false,
        isSymlinkOrReparse: false,
        isProtected: false,
        isDirectory: true,
        isFile: false,
        stat,
        errorCode: (err as NodeJS.ErrnoException)?.code ?? 'UNKNOWN',
      };
    }
  }

  return {
    allowed: true,
    isSymlinkOrReparse: false,
    isProtected: false,
    isDirectory: stat.isDirectory(),
    isFile: stat.isFile(),
    stat,
  };
}

/**
 * Resolves a candidate path strictly inside an approved base directory,
 * rejecting symlinks, Windows NTFS junctions/reparse points, protected OS paths,
 * UNC paths, and case-variation escapes.
 */
export async function resolveCanonicalStoragePath(
  candidatePath: string,
  allowedBaseDir: string,
  options?: SafePathResolutionOptions
): Promise<string> {
  const platform = options?.platform ?? process.platform;
  const rejectProtected = options?.rejectProtected ?? true;
  const p = getPathModule(platform);

  if (!candidatePath || candidatePath.includes('\0')) {
    throw new StoragePathSafetyError('PATH_ESCAPE', 'Invalid storage path.');
  }
  if (!allowedBaseDir || allowedBaseDir.includes('\0')) {
    throw new StoragePathSafetyError('INVALID_ROOT', 'Invalid approved base directory.');
  }
  if (platform === 'win32' && (isWindowsUncPath(candidatePath) || isWindowsUncPath(allowedBaseDir))) {
    throw new StoragePathSafetyError('INVALID_ROOT', 'Network (UNC) paths are not permitted.');
  }

  const resolvedBase = p.resolve(allowedBaseDir);
  const resolvedCandidate = p.resolve(resolvedBase, candidatePath);

  if (!isPathWithinBase(resolvedCandidate, resolvedBase, platform)) {
    throw new StoragePathSafetyError(
      'PATH_ESCAPE',
      'Requested path falls outside the approved directory boundary.'
    );
  }

  if (rejectProtected && isProtectedSystemPath(resolvedCandidate, platform)) {
    throw new StoragePathSafetyError(
      'PROTECTED_PATH',
      'Access to protected operating system directories is denied.'
    );
  }

  let canonicalBase: string;
  try {
    const baseStat = await fs.lstat(resolvedBase);
    if (baseStat.isSymbolicLink()) {
      throw new StoragePathSafetyError(
        'SYMLINK_BLOCKED',
        'Approved root directory cannot be a symbolic link or junction.'
      );
    }
    if (!baseStat.isDirectory()) {
      throw new StoragePathSafetyError('INVALID_ROOT', 'Approved root path is not a directory.');
    }
    canonicalBase = await fs.realpath(resolvedBase);
    if (
      normalizePathForComparison(canonicalBase, platform) !==
      normalizePathForComparison(resolvedBase, platform)
    ) {
      throw new StoragePathSafetyError(
        'SYMLINK_BLOCKED',
        'Approved root resolves through a symbolic link or reparse point.'
      );
    }
  } catch (err) {
    if (err instanceof StoragePathSafetyError) throw err;
    const code = (err as NodeJS.ErrnoException)?.code;
    throw new StoragePathSafetyError(
      code === 'EACCES' || code === 'EPERM' ? 'ACCESS_DENIED' : 'INVALID_ROOT',
      `Approved root directory is inaccessible (${code ?? 'unknown error'}).`
    );
  }

  // Walk every intermediate segment inside the approved base via lstat to reject links.
  const rel = p.relative(resolvedBase, resolvedCandidate);
  if (rel.length > 0) {
    const parts = rel.split(p.sep).filter(Boolean);
    let current = resolvedBase;
    let currentReal = canonicalBase;
    for (const part of parts) {
      current = p.join(current, part);
      const check = await inspectEntrySafety(current, {
        platform,
        parentCanonicalPath: currentReal,
      });
      if (check.isProtected && rejectProtected) {
        throw new StoragePathSafetyError(
          'PROTECTED_PATH',
          'Access to protected operating system directories is denied.'
        );
      }
      if (check.isSymlinkOrReparse) {
        throw new StoragePathSafetyError(
          'SYMLINK_BLOCKED',
          'Symbolic links, junctions, and reparse points are not traversed.'
        );
      }
      if (!check.allowed) {
        throw new StoragePathSafetyError(
          check.errorCode === 'EACCES' || check.errorCode === 'EPERM'
            ? 'ACCESS_DENIED'
            : 'PATH_ESCAPE',
          `Path could not be safely inspected (${check.errorCode ?? 'blocked'}).`
        );
      }
      currentReal = await fs.realpath(current);
      if (!isPathWithinBase(currentReal, canonicalBase, platform)) {
        throw new StoragePathSafetyError(
          'PATH_ESCAPE',
          'Canonical path resolved outside the approved directory boundary.'
        );
      }
    }
  }

  const canonicalCandidate = await fs.realpath(resolvedCandidate);
  if (!isPathWithinBase(canonicalCandidate, canonicalBase, platform)) {
    throw new StoragePathSafetyError(
      'PATH_ESCAPE',
      'Canonical path escaped the approved directory boundary.'
    );
  }
  if (rejectProtected && isProtectedSystemPath(canonicalCandidate, platform)) {
    throw new StoragePathSafetyError(
      'PROTECTED_PATH',
      'Canonical path points to a protected operating system location.'
    );
  }

  return canonicalCandidate;
}

/**
 * Validates a user-chosen custom directory root before adding it to the session
 * allowlist. Rejects filesystem roots, UNC/network paths, symlinks/junctions,
 * and protected OS locations.
 */
export async function validateCustomRootDirectory(
  selectedPath: string,
  platform: NodeJS.Platform = process.platform
): Promise<{
  ok: boolean;
  canonicalPath?: string;
  code: StorageOperationCode;
  message: string;
}> {
  if (!selectedPath || selectedPath.trim().length === 0 || selectedPath.includes('\0')) {
    return {
      ok: false,
      code: 'INVALID_ROOT',
      message: 'Selected directory path is invalid.',
    };
  }
  if (platform === 'win32' && isWindowsUncPath(selectedPath)) {
    return {
      ok: false,
      code: 'INVALID_ROOT',
      message: 'Network (UNC) directories are excluded from Storage analysis.',
    };
  }

  const p = getPathModule(platform);
  const resolved = p.resolve(selectedPath);

  if (isFilesystemRootPath(resolved, platform)) {
    return {
      ok: false,
      code: 'INVALID_ROOT',
      message:
        'Scanning an entire drive root is blocked for safety. Choose a specific folder instead.',
    };
  }

  if (isProtectedSystemPath(resolved, platform)) {
    return {
      ok: false,
      code: 'PROTECTED_PATH',
      message: 'Protected operating system directories cannot be added as scan roots.',
    };
  }

  try {
    const stat = await fs.lstat(resolved);
    if (stat.isSymbolicLink()) {
      return {
        ok: false,
        code: 'SYMLINK_BLOCKED',
        message: 'Symbolic links and junctions cannot be added as scan roots.',
      };
    }
    if (!stat.isDirectory()) {
      return {
        ok: false,
        code: 'INVALID_ROOT',
        message: 'Selected path is not a directory.',
      };
    }
    const real = await fs.realpath(resolved);
    if (
      normalizePathForComparison(real, platform) !==
      normalizePathForComparison(resolved, platform)
    ) {
      return {
        ok: false,
        code: 'SYMLINK_BLOCKED',
        message: 'Selected directory resolves through a symbolic link or reparse point.',
      };
    }
    if (isFilesystemRootPath(real, platform)) {
      return {
        ok: false,
        code: 'INVALID_ROOT',
        message: 'Selected directory resolves to a filesystem root and cannot be scanned.',
      };
    }
    if (isProtectedSystemPath(real, platform)) {
      return {
        ok: false,
        code: 'PROTECTED_PATH',
        message: 'Selected directory resolves to a protected operating system path.',
      };
    }
    return {
      ok: true,
      canonicalPath: real,
      code: 'OK',
      message: 'Approved custom folder added for Storage analysis.',
    };
  } catch (err) {
    const errCode = (err as NodeJS.ErrnoException)?.code;
    return {
      ok: false,
      code: errCode === 'EACCES' || errCode === 'EPERM' ? 'ACCESS_DENIED' : 'INVALID_ROOT',
      message: `Selected directory could not be accessed (${errCode ?? 'unknown error'}).`,
    };
  }
}
