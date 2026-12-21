import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..');
const require = createRequire(import.meta.url);

const {
  IMAGE_FILE_MACHINE_AMD64,
  IMAGE_FILE_DLL,
  IMAGE_NT_OPTIONAL_HDR32_MAGIC,
  IMAGE_NT_OPTIONAL_HDR64_MAGIC,
  MIN_PE32_PLUS_OPTIONAL_HEADER_BYTES,
  SECTION_HEADER_BYTES,
  MAX_PE_SECTIONS,
  validatePeAmd64Header,
} = require('./pe-validation.cjs');

export {
  IMAGE_FILE_MACHINE_AMD64,
  IMAGE_FILE_DLL,
  IMAGE_NT_OPTIONAL_HDR32_MAGIC,
  IMAGE_NT_OPTIONAL_HDR64_MAGIC,
  MIN_PE32_PLUS_OPTIONAL_HEADER_BYTES,
  SECTION_HEADER_BYTES,
  MAX_PE_SECTIONS,
  validatePeAmd64Header,
};

export const EXPECTED_NATIVE_ADDON_REL_PATH = path.join(
  'electron',
  'native',
  'win-process-control',
  'build',
  'Release',
  'oracle_win_process_control.node'
);

export function verifyNativeAddonBinary(rootDir = projectRoot) {
  const addonPath = path.join(rootDir, EXPECTED_NATIVE_ADDON_REL_PATH);
  if (!fs.existsSync(addonPath)) {
    throw new Error(
      `Missing required native Windows addon binary: ${addonPath}. Build it on Windows (x64) via "npm run electron:rebuild:native" before packaging.`
    );
  }
  const stat = fs.statSync(addonPath);
  if (!stat.isFile() || stat.size <= 0) {
    throw new Error(
      `Required native Windows addon binary is invalid or empty: ${addonPath}. Rebuild it via "npm run electron:rebuild:native".`
    );
  }

  const headerBuf = fs.readFileSync(addonPath);
  const peInfo = validatePeAmd64Header(headerBuf, addonPath);
  return { addonPath, size: stat.size, peInfo };
}

const isDirectExecution =
  typeof process.argv[1] === 'string' && path.resolve(process.argv[1]) === __filename;

if (isDirectExecution) {
  const rootArgIndex = process.argv.indexOf('--root');
  const rootDir =
    rootArgIndex >= 0 && process.argv[rootArgIndex + 1]
      ? path.resolve(process.argv[rootArgIndex + 1])
      : projectRoot;
  try {
    const result = verifyNativeAddonBinary(rootDir);
    console.log(
      `Verified native addon binary: ${result.addonPath} (${result.size} bytes, PE32+ ${result.peInfo.architecture} DLL / 0x${result.peInfo.machine.toString(16)} / ${result.peInfo.numberOfSections} sections). Note: Electron 45.8.2 ABI load compatibility still requires Windows runtime testing.`
    );
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  }
}
