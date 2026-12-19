import fs from 'node:fs';
import path from 'node:path';

export type LogLevel = 'info' | 'warn' | 'error';

export class OracleLogger {
  private readonly logFile: string;

  constructor(userDataDir: string) {
    const logsDir = path.join(userDataDir, 'logs');
    fs.mkdirSync(logsDir, { recursive: true });
    this.logFile = path.join(logsDir, 'oracle.log');
  }

  private write(level: LogLevel, scope: string, message: string, meta?: unknown): void {
    const entry = {
      timestamp: new Date().toISOString(),
      level,
      scope,
      message,
      ...(meta !== undefined ? { meta: String(meta) } : {}),
    };
    const line = JSON.stringify(entry) + '\n';
    try {
      fs.appendFileSync(this.logFile, line, 'utf8');
    } catch {
      // Avoid crashing main process if disk logging is unavailable
    }
    if (process.env.NODE_ENV !== 'production') {
      console[level === 'warn' ? 'warn' : level === 'error' ? 'error' : 'log'](
        `[ORACLE:${scope}] ${message}`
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
