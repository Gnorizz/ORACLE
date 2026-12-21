export interface ShutdownCoordinatorOptions {
  onBeforeDrain?: () => void;
  drainOperations: () => Promise<void>;
  closeDatabase: () => void;
  requestQuit: () => void;
  onLogComplete?: () => void;
}

export type DatabaseAccessPhase = 'running' | 'draining' | 'completed';
export type DatabaseShutdownErrorCode = 'SHUTDOWN_IN_PROGRESS' | 'DATABASE_CLOSED';

export class DatabaseShutdownError extends Error {
  readonly code: DatabaseShutdownErrorCode;
  readonly phase: DatabaseAccessPhase;

  constructor(code: DatabaseShutdownErrorCode, phase: DatabaseAccessPhase, message: string) {
    super(message);
    this.name = 'DatabaseShutdownError';
    this.code = code;
    this.phase = phase;
  }
}

export interface DatabaseLifecycleGuard {
  canRead: () => boolean;
  canWriteFromIpc: () => boolean;
  canWriteInternal: () => boolean;
  runRead: <T>(operation: () => T) => T;
  runWrite: <T>(operation: () => T) => T;
  runWriteAction: <T extends { ok: boolean; message: string; code?: string }>(
    operation: () => T
  ) => T | { ok: false; message: string; code: DatabaseShutdownErrorCode };
}

/**
 * Coordinates graceful Electron shutdown so in-flight asynchronous process-control
 * operations settle and persist audit entries before SQLite closes, preventing
 * duplicate shutdown sequences, post-close DB writes, and infinite before-quit loops.
 */
export class ShutdownCoordinator {
  private readonly onBeforeDrain?: () => void;
  private readonly drainOperations: () => Promise<void>;
  private readonly closeDatabase: () => void;
  private readonly requestQuit: () => void;
  private readonly onLogComplete?: () => void;

  private phase: DatabaseAccessPhase = 'running';
  private dbClosed = false;
  private drainPromise: Promise<void> | null = null;

  constructor(options: ShutdownCoordinatorOptions) {
    this.onBeforeDrain = options.onBeforeDrain;
    this.drainOperations = options.drainOperations;
    this.closeDatabase = options.closeDatabase;
    this.requestQuit = options.requestQuit;
    this.onLogComplete = options.onLogComplete;
  }

  getPhase(): DatabaseAccessPhase {
    return this.phase;
  }

  isShuttingDown(): boolean {
    return this.phase !== 'running';
  }

  isComplete(): boolean {
    return this.phase === 'completed';
  }

  /**
   * True while SQLite remains open (including during draining so already-running
   * process termination audit writes can complete before closeDatabase runs).
   */
  canWriteToDatabase(): boolean {
    return !this.dbClosed;
  }

  /**
   * True while new read queries against SQLite are permitted.
   */
  canReadDatabase(): boolean {
    return !this.dbClosed && this.phase !== 'completed';
  }

  /**
   * True only during normal operation before shutdown draining begins.
   */
  canAcceptNewDatabaseWrite(): boolean {
    return this.phase === 'running' && !this.dbClosed;
  }

  createDatabaseAccessError(operation: 'read' | 'write'): DatabaseShutdownError {
    if (this.dbClosed || this.phase === 'completed') {
      return new DatabaseShutdownError(
        'DATABASE_CLOSED',
        this.phase,
        `Cannot ${operation} local ORACLE database because shutdown has closed SQLite.`
      );
    }
    return new DatabaseShutdownError(
      'SHUTDOWN_IN_PROGRESS',
      this.phase,
      `Cannot ${operation} local ORACLE database while application shutdown is in progress.`
    );
  }

  createDatabaseGuard(): DatabaseLifecycleGuard {
    return {
      canRead: () => this.canReadDatabase(),
      canWriteFromIpc: () => this.canAcceptNewDatabaseWrite(),
      canWriteInternal: () => this.canWriteToDatabase(),
      runRead: <T>(operation: () => T): T => {
        if (!this.canReadDatabase()) {
          throw this.createDatabaseAccessError('read');
        }
        return operation();
      },
      runWrite: <T>(operation: () => T): T => {
        if (!this.canAcceptNewDatabaseWrite()) {
          throw this.createDatabaseAccessError('write');
        }
        return operation();
      },
      runWriteAction: <T extends { ok: boolean; message: string; code?: string }>(
        operation: () => T
      ): T | { ok: false; message: string; code: DatabaseShutdownErrorCode } => {
        if (!this.canAcceptNewDatabaseWrite()) {
          const err = this.createDatabaseAccessError('write');
          return { ok: false, code: err.code, message: err.message };
        }
        return operation();
      },
    };
  }

  handleBeforeQuit(event: { preventDefault: () => void }): Promise<void> | void {
    if (this.phase === 'completed') {
      // Allow the follow-up quit event to exit cleanly without looping.
      return;
    }

    event.preventDefault();

    if (this.drainPromise) {
      return this.drainPromise;
    }

    this.phase = 'draining';
    try {
      this.onBeforeDrain?.();
    } catch {
      // Always proceed with draining and closing DB safely.
    }

    this.drainPromise = (async () => {
      try {
        await this.drainOperations();
      } catch {
        // Ensure database still closes exactly once even if a drain hook rejects.
      } finally {
        if (!this.dbClosed) {
          this.dbClosed = true;
          try {
            this.closeDatabase();
          } catch {
            // Never prevent app exit if close throws.
          }
        }
        this.phase = 'completed';
        try {
          this.onLogComplete?.();
        } catch {
          // Ignore logger failure during final teardown.
        }
        this.requestQuit();
      }
    })();

    return this.drainPromise;
  }
}
