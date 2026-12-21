import fs from 'node:fs';
import path from 'node:path';
import { redactSecrets } from '../security/redact.js';

export type LogLevel = 'info' | 'warn' | 'error';

const MAX_LOG_FILE_BYTES = 2 * 1024 * 1024; // 2 MB
const MAX_MESSAGE_CHARS = 800;
const MAX_META_CHARS = 1200;

export class OracleLogger {
  private readonly logFile: string;
  private readonly backupLogFile: string;
  private readonly maxBytes: number;

  constructor(userDataDir: string, maxBytes = MAX_LOG_FILE_BYTES) {
    const logsDir = path.join(userDataDir, 'logs');
    fs.mkdirSync(logsDir, { recursive: true });
    this.logFile = path.join(logsDir, 'oracle.log');
    this.backupLogFile = path.join(logsDir, 'oracle.log.1');
    this.maxBytes = Math.max(1024, maxBytes);
  }

  private rotateIfNeeded(): void {
    try {
      const stat = fs.statSync(this.logFile);
      if (stat.size >= this.maxBytes) {
        if (fs.existsSync(this.backupLogFile)) {
          fs.unlinkSync(this.backupLogFile);
        }
        fs.renameSync(this.logFile, this.backupLogFile);
      }
    } catch {
      // File may not exist yet or disk may be unavailable
    }
  }

  private write(level: LogLevel, scope: string, message: string, meta?: unknown): void {
    const safeMessage = redactSecrets(String(message), MAX_MESSAGE_CHARS);
    const safeMeta =
      meta !== undefined ? redactSecrets(String(meta), MAX_META_CHARS) : undefined;
    const entry = {
      timestamp: new Date().toISOString(),
      level,
      scope: redactSecrets(String(scope), 64),
      message: safeMessage,
      ...(safeMeta !== undefined ? { meta: safeMeta } : {}),
    };
    const line = JSON.stringify(entry) + '\n';
    try {
      this.rotateIfNeeded();
      fs.appendFileSync(this.logFile, line, 'utf8');
    } catch {
      // Avoid crashing main process if disk logging is unavailable
    }
    if (process.env.NODE_ENV !== 'production') {
      console[level === 'warn' ? 'warn' : level === 'error' ? 'error' : 'log'](
        `[ORACLE:${entry.scope}] ${safeMessage}`
      );
    }
  }

  info(scope: string, message: string, meta?: unknown): void {
    this.write('info', scope, message, meta);
  }

  warn(scope: string, message: string, meta?: unknown): void {
    this.write('warn', scope, message, meta);
  }

  error(scope: string, message: string, meta?: unknown): void {
    this.write('error', scope, message, meta);
  }
}
