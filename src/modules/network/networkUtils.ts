import type {
  NetworkInterfaceKind,
  NetworkOperationalStatus,
  NetworkThroughputSample,
} from '../../types/oracle';

export const NETWORK_KIND_LABELS: Record<NetworkInterfaceKind, string> = {
  ethernet: 'Ethernet',
  wifi: 'Wi-Fi',
  virtual: 'Virtual',
  loopback: 'Loopback',
  other: 'Other',
};

export const NETWORK_STATUS_LABELS: Record<NetworkOperationalStatus, string> = {
  up: 'Connected',
  down: 'Disconnected',
  dormant: 'Dormant',
  unknown: 'Unknown',
};

export function maskMacAddress(mac: string | null): string {
  if (!mac) return 'Unavailable';
  const parts = mac.split(/[:-]/);
  if (parts.length !== 6) return 'Masked';
  return `${parts[0]}:${parts[1]}:${parts[2]}:**:**:**`;
}

export function summarizeNetworkSamples(samples: NetworkThroughputSample[]) {
  let latestRx: number | null = null;
  let latestTx: number | null = null;
  let rxSum = 0;
  let rxCount = 0;
  let txSum = 0;
  let txCount = 0;
  let peakRx: number | null = null;
  let peakTx: number | null = null;

  for (const sample of samples) {
    if (sample.rxBytesPerSec !== null && Number.isFinite(sample.rxBytesPerSec)) {
      latestRx = sample.rxBytesPerSec;
      rxSum += sample.rxBytesPerSec;
      rxCount += 1;
      if (peakRx === null || sample.rxBytesPerSec > peakRx) peakRx = sample.rxBytesPerSec;
    }
    if (sample.txBytesPerSec !== null && Number.isFinite(sample.txBytesPerSec)) {
      latestTx = sample.txBytesPerSec;
      txSum += sample.txBytesPerSec;
      txCount += 1;
      if (peakTx === null || sample.txBytesPerSec > peakTx) peakTx = sample.txBytesPerSec;
    }
  }

  return {
    latestRx,
    latestTx,
    avgRx: rxCount > 0 ? rxSum / rxCount : null,
    avgTx: txCount > 0 ? txSum / txCount : null,
    peakRx,
    peakTx,
    hasNumericPoints: rxCount > 0 || txCount > 0,
  };
}
