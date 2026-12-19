# ORACLE — Personal Windows Desktop Command Centre (Phase 1)

ORACLE is a modular, local-first Windows 10/11 desktop command centre built with **Electron**, **React**, **TypeScript**, **Vite**, **Tailwind CSS**, **Recharts**, and **SQLite**.

## Browser Preview vs. Windows Desktop Runtime

Google AI Studio renders the React renderer inside a sandboxed web preview (`npm run dev`). Because a browser tab cannot access Windows OS APIs directly:

- **In browser preview**: Notes, tasks, conversations, settings, activity logs, and notifications persist in `localStorage` using the exact same repository contract. Hardware summary panels honestly display **Unavailable**, quick actions report that the desktop runtime is required, and API keys are never persisted in browser storage.
- **On Windows (Electron desktop)**: SQLite stores persistent data in `app.getPath('userData')/data/oracle.db`, OS credentials are encrypted via Electron `safeStorage`, the frameless window controls operate the native `BrowserWindow`, the system tray supports hide/restore/exit, Windows login-item startup is supported (disabled by default), and allowlisted quick actions launch native tools.

## Local Windows Setup

1. Install project dependencies:
   ```powershell
   npm install
   ```
2. Install Electron desktop & SQLite packages (kept out of the browser sandbox):
   ```powershell
   npm install -D electron electron-builder @types/better-sqlite3
   npm install better-sqlite3
   npx electron-builder install-app-deps
   ```
3. Optional: convert `public/assets/oracle-icon.svg` to `build/icon.ico` (256x256 multi-size `.ico`) before packaging.
4. Type-check Electron main/preload/SQLite code:
   ```powershell
   npm run typecheck:electron
   ```
5. Run ORACLE in development mode:
   ```powershell
   npm run electron:dev
   ```
6. Build & package the Windows NSIS installer:
   ```powershell
   npm run electron:pack:win
   ```

## Security Posture

- `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`
- Minimal typed preload bridge (`window.oracleAPI`) via `contextBridge`
- Strict Content Security Policy (`electron/security/csp.ts`)
- Parameterised SQLite prepared statements (`database/migrations/index.ts`)
- Strict IPC input validation and allowlisted quick actions (`electron/security/validators.ts`)
- No arbitrary shell execution or hardcoded API keys
- Safe external-link validation (`http:` / `https:` only)
- Path-containment guard for future file-management modules

## Incomplete / Planned Modules

See `CHANGELOG.md` and in-app introductory views for Phase 2 and Phase 3 modules: **Applications**, **Storage**, **Processes**, **Network**, **Files**, **Startup**, **System**, live telemetry connectors, reminders, saved links, and live AI provider dispatch.
