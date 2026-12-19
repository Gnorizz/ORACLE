# Changelog

## 0.1.0 — Phase 1 Foundation

### Added
- Complete Electron desktop project structure (`electron/main`, `electron/preload`, `electron/security`, `electron/services`, `database/schema`, `database/migrations`, `scripts/dev-electron.mjs`, `electron-builder.yml`).
- Secure frameless Windows window chrome with custom title bar, drag region, Minimise / Maximise-Restore / Close controls, and close-to-tray behaviour.
- Windows system tray integration with menu (`Open ORACLE`, `Show Overview`, `Status`, `Settings`, `Exit ORACLE`) and click-to-restore.
- Optional Start with Windows preference (disabled by default) using `app.setLoginItemSettings`.
- Versioned SQLite schema (`001_initial.sql`) and parameterised repository layer (`database/migrations/index.ts`), paired with a unified client bridge (`src/services/oracleClient.ts`).
- Strict Content Security Policy, IPC input validators, allowlisted Windows quick actions, safe external URL handling, and path-containment helper.
- Structured local file logger (`userData/logs/oracle.log`).
- Luxury dark desktop design system (`Obsidian` default, `Slate`, `Paper` light option) with `Manrope`, `IBM Plex Mono`, and sparingly used champagne gold (`#C5A66A`).
- Collapsible persistent navigation sidebar covering all 11 permanent routes.
- **Overview**: greeting, date, system identity, notifications access, honest CPU/Memory/Storage/GPU summary panels, clearly labelled demonstration performance chart (`Recharts`), configurable allowlisted quick actions, and persisted recent activity feed.
- **Workspace**: functional local Notes (create, edit, search, timestamps, delete with confirmation), Tasks (create, edit, complete, priority, due dates, filters, delete with confirmation), Dashboard widget visibility toggles, and Phase 2 notes for Reminders & Saved Links.
- **ORACLE AI**: conversation history rail, composer, timestamps, clear/delete confirmation, reusable contextual assistant drawer (`Ctrl+J`), provider configuration guard (no unsolicited requests or required API key), and predefined validated action catalog.
- **Settings**: Appearance, Application, Notifications, AI, Privacy (including full local data reset with confirmation), and About categories persisted across launches.
- Dedicated honest introductory views for Phase 2/3 modules: **Applications**, **Storage**, **Processes**, **Network**, **Files**, **Startup**, and **System**.
- Keyboard command palette (`Ctrl+K`) and React ErrorBoundary.

### Deferred to Phase 2 / Phase 3
- Live Windows hardware polling for Storage volumes, GPU adapter metadata, active processes, installed applications, startup entries, and network interfaces.
- Live Gemini / local LLM network dispatch (credentials vault and provider abstraction are already wired in Electron main process).
- Reminders, saved links, and authorised folder file exploration.
- Multi-resolution Windows `.ico` artwork (`build/icon.ico`).
