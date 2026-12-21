import path from 'node:path';

/**
 * Resolves a Windows System32 executable using a sanitized SystemRoot so
 * callers never depend on mutable PATH lookup or renderer-supplied paths.
 */
export function resolveSystem32Executable(
  executableName: string,
  systemRoot = process.env.SystemRoot
): string {
  const safeName = executableName.trim();
  if (!/^[a-zA-Z0-9._-]+\.exe$/i.test(safeName)) {
    throw new Error(`Invalid System32 executable name: ${executableName}`);
  }
  const root = (systemRoot && systemRoot.trim()) || 'C:\\Windows';
  const safeRoot = /^[a-zA-Z]:\\(?:[a-zA-Z0-9._() -]+\\?)*$/.test(root)
    ? root
    : 'C:\\Windows';
  return path.win32.join(safeRoot, 'System32', safeName);
}

export function resolveWindowsRootExecutable(
  executableName: string,
  systemRoot = process.env.SystemRoot
): string {
  const safeName = executableName.trim();
  if (!/^[a-zA-Z0-9._-]+\.exe$/i.test(safeName)) {
    throw new Error(`Invalid Windows root executable name: ${executableName}`);
  }
  const root = (systemRoot && systemRoot.trim()) || 'C:\\Windows';
  const safeRoot = /^[a-zA-Z]:\\(?:[a-zA-Z0-9._() -]+\\?)*$/.test(root)
    ? root
    : 'C:\\Windows';
  return path.win32.join(safeRoot, safeName);
}

/**
 * Helper to validate Windows `ms-settings:` URIs against a strict allowlist.
 */
const ALLOWED_MS_SETTINGS_URIS = new Set([
  'ms-settings:',
  'ms-settings:appsfeatures',
  'ms-settings:powersleep',
  'ms-settings:display',
  'ms-settings:sound',
  'ms-settings:bluetooth',
  'ms-settings:windowsupdate',
  'ms-settings:storagesense',
  'ms-settings:network-status',
]);

export function assertAllowedSettingsUri(uri: string): string {
  if (!ALLOWED_MS_SETTINGS_URIS.has(uri)) {
    throw new Error(`Settings URI is not on the approved allowlist: ${uri}`);
  }
  return uri;
}
