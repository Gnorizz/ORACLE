'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { validatePeAmd64Header } = require('./pe-validation.cjs');

/**
 * electron-builder beforePack hook ensuring the native x64 Windows process-control
 * addon exists, is non-empty, and is a valid Windows PE32+ AMD64 (0x8664) DLL.
 *
 * Note: PE structure validation does NOT prove Electron 45.8.2 ABI load compatibility;
 * live loading inside Electron on Windows remains mandatory.
 */
module.exports = async function beforePack(context) {
  const projectDir = context && context.packager && context.packager.projectDir
    ? context.packager.projectDir
    : path.resolve(__dirname, '..');

  const platformName = context && context.electronPlatformName
    ? context.electronPlatformName
    : process.platform;

  if (platformName !== 'win32') {
    return;
  }

  const addonPath = path.join(
    projectDir,
    'electron',
    'native',
    'win-process-control',
    'build',
    'Release',
    'oracle_win_process_control.node'
  );

  if (!fs.existsSync(addonPath)) {
    throw new Error(
      `Packaging aborted: missing required native addon binary at ${addonPath}. Run "npm run electron:rebuild:native" on Windows (x64) first.`
    );
  }

  const stat = fs.statSync(addonPath);
  if (!stat.isFile() || stat.size <= 0) {
    throw new Error(
      `Packaging aborted: native addon binary at ${addonPath} is invalid or empty.`
    );
  }

  const buffer = fs.readFileSync(addonPath);
  validatePeAmd64Header(buffer, addonPath);
};
