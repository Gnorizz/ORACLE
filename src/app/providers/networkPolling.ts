import type { TelemetryWindow } from '../../types/oracle';

export interface NetworkPollingRequestOptions {
  windowOverride?: TelemetryWindow;
  adapterIdOverride?: string;
  includeHistory?: boolean;
  force?: boolean;
}

export interface NetworkRequestLease {
  seq: number;
  shouldProceed: boolean;
  isStale: () => boolean;
  release: () => void;
}

/**
 * Coordinates Network requests to ensure that:
 * 1. Background polling drops redundant ticks if an operation is already in flight.
 * 2. Window/adapter changes and manual refreshes always proceed immediately.
 * 3. Older responses arriving after a newer request are rejected as stale.
 * 4. Every request releases its own in-flight reservation unconditionally, preventing deadlocks.
 */
export class NetworkRequestCoordinator {
  private currentSeq = 0;
  private activeCount = 0;

  beginRequest(opts?: NetworkPollingRequestOptions): NetworkRequestLease {
    const isBackgroundPoll = !opts?.force && !opts?.windowOverride && !opts?.adapterIdOverride;
    if (isBackgroundPoll && this.activeCount > 0) {
      const current = this.currentSeq;
      return {
        seq: current,
        shouldProceed: false,
        isStale: () => true,
        release: () => {},
      };
    }

    const seq = ++this.currentSeq;
    this.activeCount += 1;
    let released = false;

    return {
      seq,
      shouldProceed: true,
      isStale: () => seq !== this.currentSeq,
      release: () => {
        if (!released) {
          released = true;
          this.activeCount = Math.max(0, this.activeCount - 1);
        }
      },
    };
  }

  invalidateEarlierRequests(): number {
    return ++this.currentSeq;
  }

  getActiveCount(): number {
    return this.activeCount;
  }

  getCurrentSeq(): number {
    return this.currentSeq;
  }

  reset(): void {
    this.currentSeq = 0;
    this.activeCount = 0;
  }
}
