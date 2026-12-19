import path from 'node:path';
import { app } from 'electron';
import { assertContainedPath } from '../../security/validators.js';

export function getApprovedFileRoots(): string[] {
  return [
    app.getPath('documents'),
    app.getPath('downloads'),
    app.getPath('desktop'),
  ].map((p) => path.resolve(p));
}

export function resolveSafeUserFilePath(relativePath: string, rootDir: string): string {
  const approved = getApprovedFileRoots();
  const normalizedRoot = path.resolve(rootDir);
  if (!approved.includes(normalizedRoot)) {
    throw new Error('Selected root folder is not authorised');
  }
  return assertContainedPath(relativePath, normalizedRoot);
}
