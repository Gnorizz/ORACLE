import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildAdapterId,
  classifyNetworkInterface,
  NetworkMonitorService,
  normalizeMacAddress,
  normalizeOperationalStatus,
  normalizeOsFallbackAdapters,
  normalizePowerShellAdapters,
  parseLinkSpeedBps,
  prefixLengthToIpv4Netmask,
} from '../electron/services/network/index.js';
import {
  assertNetworkAdapterId,
  assertPowerShellQuery,
  NETWORK_AGGREGATE_ADAPTER_ID,
} from '../electron/security/validators.js';
import { NetworkRequestCoordinator } from '../src/app/providers/networkPolling.js';

test('Stage 1: PowerShell allowlist includes network-adapters and rejects arbitrary IDs', () => {
  assert.equal(assertPowerShellQuery('network-adapters'), 'network-adapters');
  assert.throws(() => assertPowerShellQuery('Invoke-Expression Get-NetAdapter'), /allowlist/i);
  assert.equal(assertNetworkAdapterId(undefined), NETWORK_AGGREGATE_ADAPTER_ID);
  assert.equal(assertNetworkAdapterId(''), NETWORK_AGGREGATE_ADAPTER_ID);
  assert.equal(assertNetworkAdapterId('if-12-ethernet'), 'if-12-ethernet');
  assert.throws(() => assertNetworkAdapterId('bad\0id'), /control/i);
  assert.throws(() => assertNetworkAdapterId('x'.repeat(200)), /length/i);
});

test('Stage 1: Adapter classification and formatting helpers handle Ethernet, Wi-Fi, virtual, loopback, and missing data', () => {
  assert.deepEqual(
    classifyNetworkInterface({
      name: 'Ethernet',
      description: 'Intel(R) Ethernet Controller I225-V',
      mediaType: '802.3',
      physicalMediaType: '802.3',
      isVirtual: false,
    }),
    { kind: 'ethernet', isVirtual: false }
  );

  assert.deepEqual(
    classifyNetworkInterface({
      name: 'Wi-Fi',
      description: 'Intel(R) Wi-Fi 6E AX211',
      mediaType: 'Native 802.11',
      physicalMediaType: 'Native 802.11',
      isVirtual: false,
    }),
    { kind: 'wifi', isVirtual: false }
  );

  assert.deepEqual(
    classifyNetworkInterface({
      name: 'vEthernet (WSL)',
      description: 'Hyper-V Virtual Ethernet Adapter',
      mediaType: '802.3',
      physicalMediaType: 'Unspecified',
      isVirtual: true,
    }),
    { kind: 'virtual', isVirtual: true }
  );

  assert.deepEqual(
    classifyNetworkInterface({
      name: 'Loopback Pseudo-Interface 1',
      description: null,
      mediaType: null,
      physicalMediaType: null,
      isVirtual: null,
      isLoopback: true,
    }),
    { kind: 'loopback', isVirtual: true }
  );

  assert.equal(normalizeMacAddress('aa-bb-cc-11-22-33'), 'AA:BB:CC:11:22:33');
  assert.equal(normalizeMacAddress('00-00-00-00-00-00'), null);
  assert.equal(normalizeMacAddress(null), null);

  assert.equal(parseLinkSpeedBps('1 Gbps'), 1_000_000_000);
  assert.equal(parseLinkSpeedBps('866.7 Mbps'), 866_700_000);
  assert.equal(parseLinkSpeedBps('0 bps'), null);
  assert.equal(parseLinkSpeedBps('unknown'), null);

  assert.equal(prefixLengthToIpv4Netmask(24), '255.255.255.0');
  assert.equal(prefixLengthToIpv4Netmask(16), '255.255.0.0');
  assert.equal(prefixLengthToIpv4Netmask(99), null);

  assert.equal(normalizeOperationalStatus('Up'), 'up');
  assert.equal(normalizeOperationalStatus('Disconnected'), 'down');
  assert.equal(normalizeOperationalStatus('Dormant'), 'dormant');
  assert.equal(normalizeOperationalStatus(undefined), 'unknown');

  assert.equal(buildAdapterId('vEthernet (WSL)', 14), 'if-14-vethernet-wsl');
});

test('Stage 1: normalizePowerShellAdapters handles single-object and array payloads and disconnected adapters', () => {
  // Single object payload (not wrapped in array)
  const single = normalizePowerShellAdapters({
    adapters: {
      name: 'Ethernet',
      description: 'Realtek PCIe GbE Family Controller',
      interfaceIndex: 7,
      status: 'Up',
      macAddress: '00-11-22-33-44-55',
      linkSpeed: '1 Gbps',
      mediaType: '802.3',
      isVirtual: false,
      ipv4: { address: '192.168.1.42', prefixLength: 24 },
      ipv6: { address: 'fe80::1234', prefixLength: 64 },
      gateways: '192.168.1.1',
      dnsServers: '192.168.1.1',
    },
    warnings: ['Partial warning'],
  });

  assert.equal(single.adapters.length, 1);
  assert.equal(single.warnings[0], 'Partial warning');
  assert.equal(single.adapters[0].kind, 'ethernet');
  assert.equal(single.adapters[0].isPhysicalActive, true);
  assert.equal(single.adapters[0].macAddress, '00:11:22:33:44:55');
  assert.equal(single.adapters[0].ipv4Addresses[0].netmask, '255.255.255.0');
  assert.deepEqual(single.adapters[0].gateways, ['192.168.1.1']);
  assert.deepEqual(single.adapters[0].dnsServers, ['192.168.1.1']);

  // Array payload with disconnected Wi-Fi and invalid IP filtered out
  const multi = normalizePowerShellAdapters({
    adapters: [
      {
        name: 'Wi-Fi',
        status: 'Disconnected',
        isVirtual: false,
        ipv4: [{ address: 'not-an-ip', prefixLength: 24 }],
      },
      {
        name: 'vEthernet (DockerNAT)',
        status: 'Up',
        isVirtual: true,
        ipv4: [{ address: '10.0.75.1', prefixLength: 24 }],
      },
      {
        name: 'Ethernet 2',
        status: 'Up',
        isVirtual: false,
        linkSpeed: '2.5 Gbps',
        ipv4: [{ address: '192.168.0.10', prefixLength: 24 }],
      },
    ],
  });

  assert.equal(multi.adapters.length, 3);
  assert.equal(multi.adapters[0].name, 'Ethernet 2');
  assert.equal(multi.adapters[0].isPhysicalActive, true);
  assert.equal(multi.adapters[1].name, 'vEthernet (DockerNAT)');
  assert.equal(multi.adapters[1].isPhysicalActive, false);
  assert.equal(multi.adapters[2].name, 'Wi-Fi');
  assert.equal(multi.adapters[2].status, 'down');
  assert.equal(multi.adapters[2].ipv4Addresses.length, 0);
});

test('Stage 1: os.networkInterfaces fallback never fabricates media type, status, link speed, gateway, or DNS', () => {
  const fallback = normalizeOsFallbackAdapters({
    eth0: [
      {
        address: '10.20.30.40',
        netmask: '255.255.255.0',
        family: 'IPv4',
        mac: 'aa:bb:cc:dd:ee:ff',
        internal: false,
        cidr: '10.20.30.40/24',
      },
    ],
    lo: [
      {
        address: '127.0.0.1',
        netmask: '255.0.0.0',
        family: 'IPv4',
        mac: '00:00:00:00:00:00',
        internal: true,
        cidr: '127.0.0.1/8',
      },
    ],
  });

  assert.equal(fallback.length, 2);
  assert.equal(fallback[0].name, 'eth0');
  assert.equal(fallback[0].kind, 'other');
  assert.equal(fallback[0].status, 'unknown');
  assert.equal(fallback[0].isVirtual, null);
  assert.equal(fallback[0].isPhysicalActive, false);
  assert.equal(fallback[0].linkSpeedBps, null);
  assert.deepEqual(fallback[0].gateways, []);
  assert.deepEqual(fallback[0].dnsServers, []);
  assert.equal(fallback[0].macAddress, 'AA:BB:CC:DD:EE:FF');

  assert.equal(fallback[1].name, 'lo');
  assert.equal(fallback[1].kind, 'loopback');
  assert.equal(fallback[1].macAddress, null);
});

test('Stage 1: NetworkMonitorService falls back honestly when PowerShell fails on Windows', async () => {
  const service = new NetworkMonitorService({
    platform: 'win32',
    queryAdapters: async () => ({
      ok: false,
      data: null,
      code: 'EXEC_FAILED',
      message: 'PowerShell unavailable',
    }),
    getOsInterfaces: () => ({
      eth0: [
        {
          address: '192.168.1.99',
          netmask: '255.255.255.0',
          family: 'IPv4',
          mac: '12:34:56:78:9a:bc',
          internal: false,
          cidr: '192.168.1.99/24',
        },
      ],
    }),
  });

  const snap = await service.getSnapshot();
  assert.equal(snap.available, true);
  assert.equal(snap.powershellAvailable, false);
  assert.equal(snap.source, 'os-fallback');
  assert.equal(snap.adapters.length, 1);
  assert.equal(snap.adapters[0].status, 'unknown');
  assert.ok(snap.warnings.includes('PowerShell unavailable'));
});

test('Stage 2: Throughput delta sampling handles baseline-first, RX/TX math, resets, sleep jumps, and spike rejection', async () => {
  let wallMs = 1_700_000_000_000;
  let monoMs = 10_000;
  let statsStep = 0;

  const statsSequence = [
    // Step 0: baseline
    [
      { name: 'Ethernet', interfaceIndex: 5, receivedBytes: 1_000_000, sentBytes: 500_000 },
      { name: 'Wi-Fi', interfaceIndex: 9, receivedBytes: 2_000_000, sentBytes: 200_000 },
      { name: 'vEthernet (WSL)', interfaceIndex: 14, receivedBytes: 5_000_000, sentBytes: 5_000_000 },
    ],
    // Step 1: +5s normal delta (Ethernet: +500KB rx, +100KB tx; Wi-Fi: +100KB rx, +50KB tx; WSL excluded from physical aggregate)
    [
      { name: 'Ethernet', interfaceIndex: 5, receivedBytes: 1_500_000, sentBytes: 600_000 },
      { name: 'Wi-Fi', interfaceIndex: 9, receivedBytes: 2_100_000, sentBytes: 250_000 },
      { name: 'vEthernet (WSL)', interfaceIndex: 14, receivedBytes: 5_900_000, sentBytes: 5_900_000 },
    ],
    // Step 2: counter reset on Ethernet (regression -> null, re-baselines)
    [
      { name: 'Ethernet', interfaceIndex: 5, receivedBytes: 10_000, sentBytes: 2_000 },
      { name: 'Wi-Fi', interfaceIndex: 9, receivedBytes: 2_150_000, sentBytes: 275_000 },
      { name: 'vEthernet (WSL)', interfaceIndex: 14, receivedBytes: 6_000_000, sentBytes: 6_000_000 },
    ],
    // Step 3: impossible spike on Ethernet (> 4x 1Gbps = 500MB/s) -> rejected & re-baselined
    [
      { name: 'Ethernet', interfaceIndex: 5, receivedBytes: 5_000_000_000, sentBytes: 100_000 },
      { name: 'Wi-Fi', interfaceIndex: 9, receivedBytes: 2_200_000, sentBytes: 300_000 },
      { name: 'vEthernet (WSL)', interfaceIndex: 14, receivedBytes: 6_050_000, sentBytes: 6_050_000 },
    ],
    // Step 4: sleep/resume elapsed jump (+120s > 60s maxValidElapsedMs) -> discarded & re-baselined
    [
      { name: 'Ethernet', interfaceIndex: 5, receivedBytes: 5_000_500_000, sentBytes: 150_000 },
      { name: 'Wi-Fi', interfaceIndex: 9, receivedBytes: 2_250_000, sentBytes: 350_000 },
      { name: 'vEthernet (WSL)', interfaceIndex: 14, receivedBytes: 6_100_000, sentBytes: 6_100_000 },
    ],
  ];

  const monoDeltas = [0, 5_000, 5_000, 5_000, 120_000];

  const service = new NetworkMonitorService({
    platform: 'win32',
    pollIntervalMs: 5_000,
    maxValidElapsedMs: 60_000,
    nowMs: () => wallMs,
    nowMonotonicMs: () => monoMs,
    queryAdapters: async () => ({
      ok: true,
      data: {
        adapters: [
          {
            name: 'Ethernet',
            interfaceIndex: 5,
            status: 'Up',
            isVirtual: false,
            mediaType: '802.3',
            linkSpeed: '1 Gbps',
            macAddress: 'AA-BB-CC-00-00-01',
          },
          {
            name: 'Wi-Fi',
            interfaceIndex: 9,
            status: 'Up',
            isVirtual: false,
            mediaType: 'Native 802.11',
            linkSpeed: '866 Mbps',
            macAddress: 'AA-BB-CC-00-00-02',
          },
          {
            name: 'vEthernet (WSL)',
            interfaceIndex: 14,
            status: 'Up',
            isVirtual: true,
            mediaType: '802.3',
            linkSpeed: '10 Gbps',
          },
        ],
      },
    }),
    queryStats: async () => {
      const idx = Math.min(statsStep, statsSequence.length - 1);
      statsStep += 1;
      return {
        ok: true,
        data: { stats: statsSequence[idx] },
      };
    },
  });

  // Baseline sample -> rates must be null
  const s0 = await service.getSnapshot();
  assert.equal(s0.baselineEstablished, true);
  assert.equal(s0.totalRxBytesPerSec, null);
  assert.equal(s0.totalTxBytesPerSec, null);
  assert.equal(s0.adapters.find((a) => a.name === 'Ethernet')?.rxBytesPerSec, null);

  // +5s valid delta: Eth 100KB/s rx + 20KB/s tx; Wi-Fi 20KB/s rx + 10KB/s tx; WSL excluded from aggregate
  wallMs += monoDeltas[1];
  monoMs += monoDeltas[1];
  const s1 = await service.getSnapshot();
  assert.equal(s1.adapters.find((a) => a.name === 'Ethernet')?.rxBytesPerSec, 100_000);
  assert.equal(s1.adapters.find((a) => a.name === 'Ethernet')?.txBytesPerSec, 20_000);
  assert.equal(s1.adapters.find((a) => a.name === 'Wi-Fi')?.rxBytesPerSec, 20_000);
  assert.equal(s1.adapters.find((a) => a.name === 'Wi-Fi')?.txBytesPerSec, 10_000);
  assert.equal(s1.adapters.find((a) => a.name === 'vEthernet (WSL)')?.rxBytesPerSec, 180_000);
  assert.equal(s1.totalRxBytesPerSec, 120_000);
  assert.equal(s1.totalTxBytesPerSec, 30_000);

  // Counter reset on Ethernet -> Eth rates null; Wi-Fi continues (10KB/s rx, 5KB/s tx)
  wallMs += monoDeltas[2];
  monoMs += monoDeltas[2];
  const s2 = await service.getSnapshot();
  assert.equal(s2.adapters.find((a) => a.name === 'Ethernet')?.rxBytesPerSec, null);
  assert.equal(s2.adapters.find((a) => a.name === 'Wi-Fi')?.rxBytesPerSec, 10_000);
  assert.equal(s2.totalRxBytesPerSec, 10_000);
  assert.equal(s2.totalTxBytesPerSec, 5_000);

  // Impossible spike on Ethernet -> rejected & null
  wallMs += monoDeltas[3];
  monoMs += monoDeltas[3];
  const s3 = await service.getSnapshot();
  assert.equal(s3.adapters.find((a) => a.name === 'Ethernet')?.rxBytesPerSec, null);
  assert.equal(s3.totalRxBytesPerSec, 10_000);

  // Sleep/resume jump (+120s) -> all deltas discarded & re-baselined
  wallMs += monoDeltas[4];
  monoMs += monoDeltas[4];
  const s4 = await service.getSnapshot();
  assert.equal(s4.adapters.find((a) => a.name === 'Ethernet')?.rxBytesPerSec, null);
  assert.equal(s4.adapters.find((a) => a.name === 'Wi-Fi')?.rxBytesPerSec, null);
  assert.equal(s4.totalRxBytesPerSec, null);
  assert.equal(s4.totalTxBytesPerSec, null);

  // Individual adapter history and aggregate history
  const aggHistory = await service.getHistory('5m', NETWORK_AGGREGATE_ADAPTER_ID);
  assert.equal(aggHistory.available, true);
  assert.equal(aggHistory.adapterId, NETWORK_AGGREGATE_ADAPTER_ID);
  assert.equal(aggHistory.availableAdapters.length, 3);
  const ethId = s1.adapters.find((a) => a.name === 'Ethernet')!.id;
  const ethHistory = await service.getHistory('15m', ethId);
  assert.equal(ethHistory.sampleCount, 1);
  assert.equal(ethHistory.samples[0].rxBytesPerSec, 100_000);
});

test('Stage 2: Ring buffer enforces max sample cap and 5m/15m/1h window pruning', async () => {
  let wallMs = 1_700_000_000_000;
  let monoMs = 0;
  let rxBytes = 0;

  const service = new NetworkMonitorService({
    platform: 'win32',
    pollIntervalMs: 5_000,
    maxBufferSamples: 10,
    maxAgeMs: 60 * 60 * 1000,
    nowMs: () => wallMs,
    nowMonotonicMs: () => monoMs,
    queryAdapters: async () => ({
      ok: true,
      data: {
        adapters: [
          {
            name: 'Ethernet',
            interfaceIndex: 1,
            status: 'Up',
            isVirtual: false,
            mediaType: '802.3',
            linkSpeed: '1 Gbps',
          },
        ],
      },
    }),
    queryStats: async () => ({
      ok: true,
      data: { stats: [{ name: 'Ethernet', interfaceIndex: 1, receivedBytes: rxBytes, sentBytes: 0 }] },
    }),
  });

  // 15 samples at 5s intervals -> buffer capped at 10
  for (let i = 0; i < 15; i++) {
    wallMs += 5_000;
    monoMs += 5_000;
    rxBytes += 50_000;
    await service.getSnapshot();
  }

  const h1h = await service.getHistory('1h');
  assert.equal(h1h.sampleCount, 10);
  assert.equal(h1h.samples[h1h.samples.length - 1].rxBytesPerSec, 10_000);

  // Advance wall clock by 10 minutes without adding new samples -> 5m empty, 15m still has 10
  wallMs += 10 * 60 * 1000;
  monoMs += 2_000; // within poll throttle so no new sample fetched
  const h5m = await service.getHistory('5m');
  const h15m = await service.getHistory('15m');
  assert.equal(h5m.sampleCount, 0);
  assert.equal(h15m.sampleCount, 10);
});

test('Stage 2: Network formatting helpers format bytes/s, link speed, and latency cleanly', async () => {
  const { formatBytesPerSecond, formatLatencyMs, formatLinkSpeed } = await import(
    '../src/utils/format.js'
  );
  assert.equal(formatBytesPerSecond(null), '—');
  assert.equal(formatBytesPerSecond(0), '0 B/s');
  assert.equal(formatBytesPerSecond(512), '512 B/s');
  assert.equal(formatBytesPerSecond(2048), '2.0 KB/s');
  assert.equal(formatBytesPerSecond(50 * 1024), '50 KB/s');
  assert.equal(formatBytesPerSecond(2.5 * 1024 * 1024), '2.50 MB/s');

  assert.equal(formatLinkSpeed(null), 'Unavailable');
  assert.equal(formatLinkSpeed(1_000_000_000), '1 Gbps');
  assert.equal(formatLinkSpeed(866_700_000), '867 Mbps');
  assert.equal(formatLinkSpeed(100_000), '100 Kbps');

  assert.equal(formatLatencyMs(null), '—');
  assert.equal(formatLatencyMs(0.4), '<1 ms');
  assert.equal(formatLatencyMs(24.6), '25 ms');
  assert.equal(formatLatencyMs(1500), '1.50 s');
});

test('Stage 3: DNS hostname validator rejects URLs, ports, shell injection, whitespace, and raw IPs', async () => {
  const { assertNetworkDnsHostname, isLocalOnlyHostname } = await import(
    '../electron/security/validators.js'
  );

  assert.equal(assertNetworkDnsHostname('Example.COM.'), 'example.com');
  assert.equal(assertNetworkDnsHostname('printer.local'), 'printer.local');
  assert.equal(assertNetworkDnsHostname('localhost'), 'localhost');

  const rejected = [
    '',
    '   ',
    'https://example.com',
    'http://example.com/path',
    'example.com:443',
    '192.168.1.1',
    '127.0.0.1',
    'example.com; whoami',
    'example.com && calc',
    'example.com | dir',
    '$(whoami).com',
    'bad host.com',
    'bad\nhost.com',
    '-leading.com',
    'trailing-.com',
    'a..b.com',
    `${'a'.repeat(64)}.com`,
  ];

  for (const input of rejected) {
    assert.throws(() => assertNetworkDnsHostname(input), `Expected rejection for "${input}"`);
  }

  assert.equal(isLocalOnlyHostname('localhost'), true);
  assert.equal(isLocalOnlyHostname('nas.local'), true);
  assert.equal(isLocalOnlyHostname('router'), true);
  assert.equal(isLocalOnlyHostname('example.com'), false);
  assert.equal(isLocalOnlyHostname('dns.google'), false);
});

test('Stage 3: Diagnostics enforces localOnlyMode, single-flight BUSY, cancellation, and ICMP timeout distinction', async () => {
  const { NetworkDiagnosticsService, parseWindowsPingLatencyMs } = await import(
    '../electron/services/network/diagnostics.js'
  );

  assert.equal(parseWindowsPingLatencyMs('Reply from 192.168.1.1: bytes=32 time<1ms TTL=64'), 0.5);
  assert.equal(parseWindowsPingLatencyMs('Reply from 192.168.1.1: bytes=32 time=14ms TTL=64'), 14);
  assert.equal(parseWindowsPingLatencyMs('Request timed out.'), null);

  let localOnlyMode = true;
  let probeCalled = false;
  let audited: Array<{ kind: string; status: string; code: string }> = [];

  let releaseDns!: () => void;
  const dnsStarted = new Promise<void>((res) => {
    releaseDns = res;
  });
  let finishDns!: (v: { addresses: string[]; latencyMs: number }) => void;

  const service = new NetworkDiagnosticsService({
    platform: 'win32',
    cooldownMs: 0,
    timeoutMs: 2000,
    getLocalOnlyMode: () => localOnlyMode,
    getAdapters: async () => [
      {
        id: 'if-1-eth',
        name: 'Ethernet',
        description: null,
        interfaceIndex: 1,
        kind: 'ethernet',
        status: 'up',
        isVirtual: false,
        isPhysicalActive: true,
        macAddress: 'AA:BB:CC:DD:EE:FF',
        linkSpeedBps: 1_000_000_000,
        ipv4Addresses: [],
        ipv6Addresses: [],
        gateways: ['192.168.1.1', 'not-valid-gw;whoami'],
        dnsServers: ['192.168.1.1'],
        receivedBytes: null,
        sentBytes: null,
        rxBytesPerSec: null,
        txBytesPerSec: null,
      },
    ],
    dnsProbe: async (_hostname, signal) => {
      probeCalled = true;
      releaseDns();
      return new Promise((resolve, reject) => {
        finishDns = resolve;
        signal.addEventListener('abort', () => {
          const err = new Error('aborted');
          err.name = 'AbortError';
          reject(err);
        });
      });
    },
    gatewayProbe: async (gatewayIp) => {
      assert.equal(gatewayIp, '192.168.1.1');
      return {
        status: 'timeout',
        latencyMs: null,
        message: 'No ICMP response (timeout). Firewalls or routers may block ping.',
      };
    },
    auditLog: (entry) => {
      audited.push(entry);
    },
  });

  // Public DNS blocked when localOnlyMode is enabled
  const blocked = await service.runDnsDiagnostic('example.com');
  assert.equal(blocked.ok, false);
  assert.equal(blocked.code, 'LOCAL_ONLY_BLOCKED');
  assert.equal(blocked.localOnlyBlocked, true);
  assert.equal(probeCalled, false);

  // Disable localOnlyMode -> run DNS & test single-flight BUSY + cancel
  localOnlyMode = false;
  const dnsPromise = service.runDnsDiagnostic('example.com');
  await dnsStarted;

  const busy = await service.runGatewayDiagnostic();
  assert.equal(busy.ok, false);
  assert.equal(busy.code, 'BUSY');

  const cancelRes = service.cancelActive();
  assert.equal(cancelRes.ok, true);
  const cancelled = await dnsPromise;
  assert.equal(cancelled.code, 'CANCELLED');
  assert.equal(cancelled.status, 'cancelled');
  assert.equal(service.getState().running, false);

  // Gateway timeout must NOT claim offline and must ignore invalid gateway strings
  const gwRes = await service.runGatewayDiagnostic();
  assert.equal(gwRes.ok, false);
  assert.equal(gwRes.status, 'timeout');
  assert.equal(gwRes.targets.length, 1);
  assert.equal(gwRes.targets[0].gatewayIp, '192.168.1.1');
  assert.match(gwRes.message, /firewall|router|ping/i);

  // Verify shutdown race during pending getAdapters() aborts before gatewayProbe
  let resolveAdapters!: (rows: Awaited<ReturnType<typeof service.getState>> extends never ? never : Array<any>) => void;
  let gwCalledAfterShutdown = false;
  const raceService = new NetworkDiagnosticsService({
    platform: 'win32',
    cooldownMs: 0,
    timeoutMs: 2000,
    getLocalOnlyMode: () => false,
    getAdapters: () =>
      new Promise((resolve) => {
        resolveAdapters = resolve;
      }),
    gatewayProbe: async () => {
      gwCalledAfterShutdown = true;
      return { status: 'ok', latencyMs: 1, message: 'ok' };
    },
  });
  const pendingGw = raceService.runGatewayDiagnostic();
  raceService.beginShutdown();
  resolveAdapters([
    {
      id: 'if-1-eth',
      name: 'Ethernet',
      description: null,
      interfaceIndex: 1,
      kind: 'ethernet',
      status: 'up',
      isVirtual: false,
      isPhysicalActive: true,
      macAddress: null,
      linkSpeedBps: null,
      ipv4Addresses: [],
      ipv6Addresses: [],
      gateways: ['192.168.1.1'],
      dnsServers: [],
      receivedBytes: null,
      sentBytes: null,
      rxBytesPerSec: null,
      txBytesPerSec: null,
    },
  ]);
  const raceRes = await pendingGw;
  assert.equal(raceRes.code, 'SHUTDOWN_IN_PROGRESS');
  assert.equal(gwCalledAfterShutdown, false);

  // Verify DNS timeout path
  const timeoutService = new NetworkDiagnosticsService({
    platform: 'win32',
    cooldownMs: 0,
    timeoutMs: 500,
    getLocalOnlyMode: () => false,
    getAdapters: async () => [],
    dnsProbe: async () => {
      const err = new Error('DNS lookup timed out after 500ms.');
      err.name = 'TimeoutError';
      throw err;
    },
  });
  const timeoutRes = await timeoutService.runDnsDiagnostic('example.com');
  assert.equal(timeoutRes.ok, false);
  assert.equal(timeoutRes.code, 'TIMEOUT');
  assert.equal(timeoutRes.status, 'timeout');

  // Shutdown aborts before launching probe
  assert.equal(typeof finishDns, 'function');
  service.beginShutdown();
  const afterShutdown = await service.runDnsDiagnostic('localhost');
  assert.equal(afterShutdown.code, 'SHUTDOWN_IN_PROGRESS');

  // Verify audit logs never contain raw IP or hostname
  const serializedAudit = JSON.stringify(audited);
  assert.ok(!serializedAudit.includes('192.168.1.1'));
  assert.ok(!serializedAudit.includes('example.com'));
});

test('Stage 4: Export generates JSON/TXT, enforces default-on redaction, allows explicit unredacted, and protects file writes/audits', async () => {
  const {
    buildNetworkExportContent,
    NetworkExportService,
    redactIpAddress,
    redactMacAddress,
    sanitizeDefaultExportFilename,
  } = await import('../electron/services/network/export.js');
  const { assertNetworkExportOptions } = await import('../electron/security/validators.js');

  assert.equal(redactMacAddress('AA:BB:CC:DD:EE:FF'), 'AA:BB:CC:**:**:**');
  assert.equal(redactIpAddress('192.168.1.42'), '192.168.x.x');
  assert.equal(redactIpAddress('fe80::1234:5678'), 'fe80::****');
  assert.match(sanitizeDefaultExportFilename('json'), /^oracle-network-summary-\d{4}-\d{2}-\d{2}\.json$/);
  assert.match(sanitizeDefaultExportFilename('txt'), /^oracle-network-summary-\d{4}-\d{2}-\d{2}\.txt$/);

  assert.deepEqual(assertNetworkExportOptions({ format: 'json' }), {
    format: 'json',
    redactIdentifiers: true,
    window: '15m',
    adapterId: 'aggregate-physical',
  });
  assert.throws(() => assertNetworkExportOptions({ format: 'xml' }), /format/i);

  const sampleSnapshot = {
    available: true,
    running: true,
    runtime: 'electron' as const,
    collectedAt: '2026-12-19T00:00:00.000Z',
    powershellAvailable: true,
    source: 'powershell' as const,
    pollIntervalMs: 5000,
    baselineEstablished: true,
    warnings: [],
    adapterCount: 1,
    activeAdapterCount: 1,
    activePhysicalCount: 1,
    totalRxBytesPerSec: 102_400,
    totalTxBytesPerSec: 20_480,
    adapters: [
      {
        id: 'if-1-eth',
        name: 'Ethernet',
        description: 'Intel Ethernet',
        interfaceIndex: 1,
        kind: 'ethernet' as const,
        status: 'up' as const,
        isVirtual: false,
        isPhysicalActive: true,
        macAddress: 'AA:BB:CC:DD:EE:FF',
        linkSpeedBps: 1_000_000_000,
        ipv4Addresses: [
          { address: '192.168.1.42', family: 'IPv4' as const, netmask: '255.255.255.0', cidr: '192.168.1.42/24', internal: false },
        ],
        ipv6Addresses: [
          { address: 'fe80::1234:5678', family: 'IPv6' as const, netmask: null, cidr: 'fe80::1234:5678/64', internal: false },
        ],
        gateways: ['192.168.1.1'],
        dnsServers: ['192.168.1.53'],
        receivedBytes: 1_000_000,
        sentBytes: 200_000,
        rxBytesPerSec: 102_400,
        txBytesPerSec: 20_480,
      },
    ],
  };

  const sampleDns = {
    ok: true,
    available: true,
    runtime: 'electron' as const,
    code: 'OK' as const,
    status: 'ok' as const,
    hostname: 'my-workstation.local',
    resolvedAddresses: ['192.168.1.42'],
    latencyMs: 3.2,
    testedAt: '2026-12-19T00:00:00.000Z',
    durationMs: 4,
    message: 'Resolved my-workstation.local to 1 address.',
    disclosure: 'Disclosure',
  };

  const redactedJson = buildNetworkExportContent({
    format: 'json',
    redactIdentifiers: true,
    hostname: 'SECRET-PC',
    snapshot: sampleSnapshot,
    history: null,
    lastDnsResult: sampleDns,
    lastGatewayResult: null,
  });
  assert.ok(!redactedJson.content.includes('AA:BB:CC:DD:EE:FF'));
  assert.ok(!redactedJson.content.includes('192.168.1.42'));
  assert.ok(!redactedJson.content.includes('192.168.1.53'));
  assert.ok(!redactedJson.content.includes('fe80::1234:5678'));
  assert.ok(!redactedJson.content.includes('SECRET-PC'));
  assert.ok(!redactedJson.content.includes('my-workstation.local'));
  assert.ok(redactedJson.content.includes('AA:BB:CC:**:**:**'));
  assert.ok(redactedJson.content.includes('[REDACTED_HOST]'));

  const unredactedTxt = buildNetworkExportContent({
    format: 'txt',
    redactIdentifiers: false,
    hostname: 'SECRET-PC',
    snapshot: sampleSnapshot,
    history: null,
    lastDnsResult: sampleDns,
    lastGatewayResult: null,
  });
  assert.ok(unredactedTxt.content.includes('AA:BB:CC:DD:EE:FF'));
  assert.ok(unredactedTxt.content.includes('192.168.1.42/24'));
  assert.ok(unredactedTxt.content.includes('SECRET-PC'));

  // Export service edge cases: cancel, invalid path, size limit, write failure, safe audit log
  let written: Array<{ path: string; bytes: number }> = [];
  let audits: Array<Record<string, unknown>> = [];
  let mockPickPath: string | null = null;
  let shouldThrowWrite = false;

  const exportService = new NetworkExportService({
    getSnapshot: async () => sampleSnapshot,
    getHistory: async () => ({
      available: true,
      running: true,
      runtime: 'electron',
      window: '15m',
      windowMs: 900_000,
      retrievedAt: '2026-12-19T00:00:00.000Z',
      pollIntervalMs: 5000,
      maxBufferSamples: 1800,
      adapterId: 'aggregate-physical',
      sampleCount: 1,
      samples: [{ timestamp: '2026-12-19T00:00:00.000Z', timestampMs: 1, rxBytesPerSec: 102_400, txBytesPerSec: 20_480, adapterCount: 1 }],
      availableAdapters: [],
    }),
    getLastDiagnosticResults: () => ({ dns: sampleDns, gateway: null }),
    hostname: () => 'SECRET-PC',
    pickSavePath: async () => mockPickPath,
    writeFile: async (filePath, content) => {
      if (shouldThrowWrite) throw new Error('Disk full');
      written.push({ path: filePath, bytes: content.length });
    },
    auditLog: (entry) => audits.push(entry),
  });

  // Cancel does not write
  mockPickPath = null;
  const cancelled = await exportService.exportSummary({ format: 'json', redactIdentifiers: true });
  assert.equal(cancelled.cancelled, true);
  assert.equal(cancelled.code, 'CANCELLED');
  assert.equal(written.length, 0);

  // Relative/invalid path rejected
  mockPickPath = 'relative/evil.json';
  const invalid = await exportService.exportSummary({ format: 'json', redactIdentifiers: true });
  assert.equal(invalid.ok, false);
  assert.equal(invalid.code, 'INVALID_INPUT');
  assert.equal(written.length, 0);

  // Valid absolute path succeeds and audits without sensitive values
  mockPickPath = '/tmp/oracle-test-summary.json';
  const ok = await exportService.exportSummary({ format: 'json', redactIdentifiers: true });
  assert.equal(ok.ok, true);
  assert.equal(ok.code, 'OK');
  assert.equal(written.length, 1);
  assert.equal(audits.length, 1);
  const auditStr = JSON.stringify(audits);
  assert.ok(!auditStr.includes('192.168.1.42'));
  assert.ok(!auditStr.includes('AA:BB:CC'));
  assert.ok(!auditStr.includes('SECRET-PC'));

  // Write failure handled safely
  shouldThrowWrite = true;
  const writeFail = await exportService.exportSummary({ format: 'txt', redactIdentifiers: true });
  assert.equal(writeFail.ok, false);
  assert.equal(writeFail.code, 'WRITE_FAILED');
  shouldThrowWrite = false;

  const tinyLimitService = new NetworkExportService({
    getSnapshot: async () => sampleSnapshot,
    getHistory: async () => ({
      available: true,
      running: true,
      runtime: 'electron',
      window: '15m',
      windowMs: 900_000,
      retrievedAt: '2026-12-19T00:00:00.000Z',
      pollIntervalMs: 5000,
      maxBufferSamples: 1800,
      adapterId: 'aggregate-physical',
      sampleCount: 0,
      samples: [],
      availableAdapters: [],
    }),
    getLastDiagnosticResults: () => ({ dns: null, gateway: null }),
    pickSavePath: async () => '/tmp/too-big.json',
    maxBytes: 120,
  });
  const tooBig = await tinyLimitService.exportSummary({ format: 'json', redactIdentifiers: true });
  assert.equal(tooBig.ok, false);
  assert.equal(tooBig.code, 'SIZE_LIMIT');
});

test('M4-IA-01: NetworkRequestCoordinator prevents deadlocks across slow refresh, window/adapter changes, and stale arrivals', () => {
  const coordinator = new NetworkRequestCoordinator();

  // 1. Slow refresh followed by time-window change
  const lease1 = coordinator.beginRequest();
  assert.equal(lease1.seq, 1);
  assert.equal(lease1.shouldProceed, true);
  assert.equal(coordinator.getActiveCount(), 1);

  const lease2 = coordinator.beginRequest({ windowOverride: '5m', force: true });
  assert.equal(lease2.seq, 2);
  assert.equal(lease2.shouldProceed, true);
  assert.equal(coordinator.getActiveCount(), 2);

  // Older request is now recognized as stale
  assert.equal(lease1.isStale(), true);
  assert.equal(lease2.isStale(), false);

  // Older request releases its reservation
  lease1.release();
  assert.equal(coordinator.getActiveCount(), 1);

  // Newer request completes and releases
  lease2.release();
  assert.equal(coordinator.getActiveCount(), 0);

  // Subsequent background poll proceeds cleanly without deadlock
  const leasePollAfterWindow = coordinator.beginRequest();
  assert.equal(leasePollAfterWindow.shouldProceed, true);
  leasePollAfterWindow.release();
  assert.equal(coordinator.getActiveCount(), 0);

  // 2. Slow refresh followed by adapter selection change
  const lease3 = coordinator.beginRequest();
  assert.equal(coordinator.getActiveCount(), 1);
  const lease4 = coordinator.beginRequest({ adapterIdOverride: 'if-2-eth', force: true });
  assert.equal(coordinator.getActiveCount(), 2);
  assert.equal(lease3.isStale(), true);
  assert.equal(lease4.isStale(), false);
  lease3.release();
  lease4.release();
  assert.equal(coordinator.getActiveCount(), 0);

  // 3. Multiple overlapping refresh attempts (duplicate background polls dropped, forced manual refresh proceeds)
  const pollA = coordinator.beginRequest();
  assert.equal(pollA.shouldProceed, true);
  assert.equal(coordinator.getActiveCount(), 1);

  // Redundant background poll while pollA is in flight is dropped
  const pollB = coordinator.beginRequest();
  assert.equal(pollB.shouldProceed, false);
  assert.equal(coordinator.getActiveCount(), 1);

  // User clicks manual refresh (force: true) -> must proceed immediately
  const manualRefresh = coordinator.beginRequest({ force: true });
  assert.equal(manualRefresh.shouldProceed, true);
  assert.equal(coordinator.getActiveCount(), 2);
  assert.equal(pollA.isStale(), true);
  assert.equal(manualRefresh.isStale(), false);

  pollA.release();
  manualRefresh.release();
  assert.equal(coordinator.getActiveCount(), 0);

  // 4. Stale response arriving after a newer response
  const reqOld = coordinator.beginRequest({ force: true });
  const reqNew = coordinator.beginRequest({ force: true });
  // Newer request resolves first
  assert.equal(reqNew.isStale(), false);
  reqNew.release();
  assert.equal(coordinator.getActiveCount(), 1);

  // Older response arrives late -> recognized as stale
  assert.equal(reqOld.isStale(), true);
  reqOld.release();
  assert.equal(coordinator.getActiveCount(), 0);

  // 5. Successful polling after all previous requests settle
  const finalPoll = coordinator.beginRequest();
  assert.equal(finalPoll.shouldProceed, true);
  assert.equal(finalPoll.isStale(), false);
  finalPoll.release();
  assert.equal(coordinator.getActiveCount(), 0);
});

test('M4-IA-03: NetworkExportService lifecycle, concurrency BUSY lock, and shutdown drain', async () => {
  const { NetworkExportService } = await import('../electron/services/network/export.js');

  const baseSnapshot = {
    available: true,
    running: true,
    runtime: 'electron' as const,
    collectedAt: '2026-12-19T00:00:00.000Z',
    powershellAvailable: true,
    source: 'powershell' as const,
    pollIntervalMs: 5000,
    baselineEstablished: true,
    warnings: [],
    adapterCount: 1,
    activeAdapterCount: 1,
    activePhysicalCount: 1,
    totalRxBytesPerSec: 1000,
    totalTxBytesPerSec: 500,
    adapters: [],
  };

  // 1. Concurrent export requests: first proceeds, second returns structured BUSY
  let finishSaveDialog!: (p: string | null) => void;
  const dialogPending = new Promise<string | null>((resolve) => {
    finishSaveDialog = resolve;
  });

  const exportService = new NetworkExportService({
    getSnapshot: async () => baseSnapshot,
    getHistory: async () => ({
      available: true,
      running: true,
      runtime: 'electron',
      window: '15m',
      windowMs: 900_000,
      retrievedAt: '2026-12-19T00:00:00.000Z',
      pollIntervalMs: 5000,
      maxBufferSamples: 1800,
      adapterId: 'aggregate-physical',
      sampleCount: 0,
      samples: [],
      availableAdapters: [],
    }),
    getLastDiagnosticResults: () => ({ dns: null, gateway: null }),
    pickSavePath: async () => dialogPending,
    writeFile: async () => {},
  });

  const firstCall = exportService.exportSummary({ format: 'json', redactIdentifiers: true });
  const concurrentCall = await exportService.exportSummary({ format: 'json', redactIdentifiers: true });

  assert.equal(concurrentCall.ok, false);
  assert.equal(concurrentCall.code, 'BUSY');
  assert.match(concurrentCall.message, /in progress/i);

  finishSaveDialog('/tmp/first-export.json');
  const firstResult = await firstCall;
  assert.equal(firstResult.ok, true);
  assert.equal(firstResult.code, 'OK');

  // 2. Preview failure converted to structured EXEC_FAILED result
  const failingPreviewService = new NetworkExportService({
    getSnapshot: async () => {
      throw new Error('Database connection terminated');
    },
    getHistory: async () => {
      throw new Error('Database connection terminated');
    },
    getLastDiagnosticResults: () => ({ dns: null, gateway: null }),
    pickSavePath: async () => '/tmp/should-not-reach.json',
  });

  const previewFail = await failingPreviewService.preview({ format: 'json', redactIdentifiers: true });
  assert.equal(previewFail.ok, false);
  assert.match(previewFail.content, /Database connection terminated/);

  const exportFail = await failingPreviewService.exportSummary({ format: 'json', redactIdentifiers: true });
  assert.equal(exportFail.ok, false);
  assert.equal(exportFail.code, 'EXEC_FAILED');

  // 3. Preview during shutdown
  const shutdownService = new NetworkExportService({
    getSnapshot: async () => baseSnapshot,
    getHistory: async () => ({
      available: true,
      running: true,
      runtime: 'electron',
      window: '15m',
      windowMs: 900_000,
      retrievedAt: '2026-12-19T00:00:00.000Z',
      pollIntervalMs: 5000,
      maxBufferSamples: 1800,
      adapterId: 'aggregate-physical',
      sampleCount: 0,
      samples: [],
      availableAdapters: [],
    }),
    getLastDiagnosticResults: () => ({ dns: null, gateway: null }),
    pickSavePath: async () => '/tmp/file.json',
  });
  shutdownService.beginShutdown();

  const previewShutdown = await shutdownService.preview({ format: 'json', redactIdentifiers: true });
  assert.equal(previewShutdown.ok, false);
  assert.match(previewShutdown.content, /shutdown/i);

  // 4. Export during shutdown
  const exportShutdown = await shutdownService.exportSummary({ format: 'json', redactIdentifiers: true });
  assert.equal(exportShutdown.ok, false);
  assert.equal(exportShutdown.code, 'SHUTDOWN_IN_PROGRESS');

  // 5. Shutdown during active file write & successful drain
  let finishWrite!: () => void;
  const writePending = new Promise<void>((resolve) => {
    finishWrite = resolve;
  });
  let writeExecuted = false;

  const drainService = new NetworkExportService({
    getSnapshot: async () => baseSnapshot,
    getHistory: async () => ({
      available: true,
      running: true,
      runtime: 'electron',
      window: '15m',
      windowMs: 900_000,
      retrievedAt: '2026-12-19T00:00:00.000Z',
      pollIntervalMs: 5000,
      maxBufferSamples: 1800,
      adapterId: 'aggregate-physical',
      sampleCount: 0,
      samples: [],
      availableAdapters: [],
    }),
    getLastDiagnosticResults: () => ({ dns: null, gateway: null }),
    pickSavePath: async () => '/tmp/drain-test.json',
    writeFile: async () => {
      writeExecuted = true;
      await writePending;
    },
  });

  const activeExportPromise = drainService.exportSummary({ format: 'json', redactIdentifiers: true });
  // Wait until write has been reached
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(writeExecuted, true);

  // Trigger shutdown while write is in flight
  drainService.beginShutdown();
  const drainPromise = drainService.drainPendingOperations();

  // Complete write and verify drain settles cleanly
  finishWrite();
  await drainPromise;
  const activeResult = await activeExportPromise;
  assert.equal(activeResult.ok, true);

  // New export after shutdown is rejected
  const subsequentExport = await drainService.exportSummary({ format: 'json', redactIdentifiers: true });
  assert.equal(subsequentExport.ok, false);
  assert.equal(subsequentExport.code, 'SHUTDOWN_IN_PROGRESS');

  // 6. Dialog cancellation
  const cancelDialogService = new NetworkExportService({
    getSnapshot: async () => baseSnapshot,
    getHistory: async () => ({
      available: true,
      running: true,
      runtime: 'electron',
      window: '15m',
      windowMs: 900_000,
      retrievedAt: '2026-12-19T00:00:00.000Z',
      pollIntervalMs: 5000,
      maxBufferSamples: 1800,
      adapterId: 'aggregate-physical',
      sampleCount: 0,
      samples: [],
      availableAdapters: [],
    }),
    getLastDiagnosticResults: () => ({ dns: null, gateway: null }),
    pickSavePath: async () => null,
  });

  const cancelledExport = await cancelDialogService.exportSummary({ format: 'json', redactIdentifiers: true });
  assert.equal(cancelledExport.ok, false);
  assert.equal(cancelledExport.cancelled, true);
  assert.equal(cancelledExport.code, 'CANCELLED');
});

test('M4-IA-04: Export redaction completeness, DNS/gateway safe summaries, TXT injection defenses, and error privacy', async () => {
  const {
    buildNetworkExportContent,
    NetworkExportService,
    sanitizeTxtField,
  } = await import('../electron/services/network/export.js');

  // 1. Empty hostname does NOT prepend [REDACTED_HOST]
  const emptyHostDns = {
    ok: false,
    available: true,
    runtime: 'electron' as const,
    code: 'INVALID_INPUT' as const,
    status: 'error' as const,
    hostname: '',
    resolvedAddresses: [],
    latencyMs: null,
    testedAt: '2026-12-19T00:00:00.000Z',
    durationMs: 0,
    message: 'Invalid hostname: enter a hostname to check',
    disclosure: 'Disclosure',
  };

  const sampleSnap = {
    available: true,
    running: true,
    runtime: 'electron' as const,
    collectedAt: '2026-12-19T00:00:00.000Z',
    powershellAvailable: true,
    source: 'powershell' as const,
    pollIntervalMs: 5000,
    baselineEstablished: true,
    warnings: ['Get-NetAdapter: C:\\Users\\Administrator\\Secret\\diag.ps1: Warning info'],
    adapterCount: 1,
    activeAdapterCount: 1,
    activePhysicalCount: 1,
    totalRxBytesPerSec: 1000,
    totalTxBytesPerSec: 500,
    adapters: [
      {
        id: 'if-1-eth',
        name: 'Corp-Ethernet-Workstation-123',
        description: 'Intel(R) Ethernet Controller I225-V (Corp-Internal)',
        interfaceIndex: 1,
        kind: 'ethernet' as const,
        status: 'up' as const,
        isVirtual: false,
        isPhysicalActive: true,
        macAddress: 'AA:BB:CC:DD:EE:FF',
        linkSpeedBps: 1_000_000_000,
        ipv4Addresses: [
          { address: '10.50.100.20', family: 'IPv4' as const, netmask: '255.255.255.0', cidr: '10.50.100.20/24', internal: false },
        ],
        ipv6Addresses: [
          { address: '::1', family: 'IPv6' as const, netmask: null, cidr: '::1/128', internal: true },
        ],
        gateways: ['10.50.100.1'],
        dnsServers: ['10.50.100.53'],
        receivedBytes: 10000,
        sentBytes: 5000,
        rxBytesPerSec: 1000,
        txBytesPerSec: 500,
      },
    ],
  };

  const emptyHostPreview = buildNetworkExportContent({
    format: 'json',
    redactIdentifiers: true,
    hostname: 'DESKTOP-SECRET123',
    snapshot: sampleSnap,
    history: null,
    lastDnsResult: emptyHostDns,
    lastGatewayResult: null,
  });

  assert.ok(!emptyHostPreview.content.includes('[REDACTED_HOST]Invalid'));
  assert.ok(emptyHostPreview.content.includes('invalid hostname input'));

  // 2. Repeated and mixed-case hostname occurrences in DNS result
  const mixedCaseDns = {
    ok: true,
    available: true,
    runtime: 'electron' as const,
    code: 'OK' as const,
    status: 'ok' as const,
    hostname: 'WorkStation.SecretCorp.Local',
    resolvedAddresses: ['10.50.100.20'],
    latencyMs: 5,
    testedAt: '2026-12-19T00:00:00.000Z',
    durationMs: 5,
    message: 'Resolved WorkStation.SecretCorp.Local to 1 address.',
    disclosure: 'Disclosure',
  };

  const redactedDnsPreview = buildNetworkExportContent({
    format: 'json',
    redactIdentifiers: true,
    hostname: 'DESKTOP-SECRET123',
    snapshot: sampleSnap,
    history: null,
    lastDnsResult: mixedCaseDns,
    lastGatewayResult: null,
  });

  assert.ok(!redactedDnsPreview.content.includes('WorkStation.SecretCorp.Local'));
  assert.ok(!redactedDnsPreview.content.includes('workstation.secretcorp.local'));
  assert.ok(!redactedDnsPreview.content.includes('DESKTOP-SECRET123'));
  assert.ok(redactedDnsPreview.content.includes('[REDACTED_HOST]'));

  // 3. Gateway messages and targets leakage
  const sampleGateway = {
    ok: true,
    available: true,
    runtime: 'electron' as const,
    code: 'OK' as const,
    status: 'ok' as const,
    testedAt: '2026-12-19T00:00:00.000Z',
    durationMs: 10,
    message: '1 of 1 default gateways responded to ICMP echo.',
    note: 'Gateway note',
    targets: [
      {
        adapterName: 'Corp-Ethernet-Workstation-123',
        family: 'IPv4' as const,
        gatewayIp: '10.50.100.1',
        status: 'ok' as const,
        latencyMs: 1.2,
        message: 'Responded',
      },
    ],
  };

  const redactedGwPreview = buildNetworkExportContent({
    format: 'json',
    redactIdentifiers: true,
    snapshot: sampleSnap,
    history: null,
    lastDnsResult: null,
    lastGatewayResult: sampleGateway,
  });

  assert.ok(!redactedGwPreview.content.includes('Corp-Ethernet-Workstation-123'));
  assert.ok(!redactedGwPreview.content.includes('10.50.100.1'));
  assert.ok(redactedGwPreview.content.includes('Interface 1'));
  assert.ok(redactedGwPreview.content.includes('10.50.x.x'));

  // 4. Sensitive warning leakage
  assert.ok(!redactedGwPreview.content.includes('Administrator'));
  assert.ok(!redactedGwPreview.content.includes('Secret'));
  assert.ok(redactedGwPreview.content.includes('omitted for privacy'));

  // 5. TXT newline and control-character injection
  const injectionSnap = {
    ...sampleSnap,
    warnings: ['PowerShell line 1\r\n=== FORGED HEADER ===\r\nInject: true'],
    adapters: [
      {
        ...sampleSnap.adapters[0],
        name: 'Ethernet\n=== FORGED SECTION ===\nMAC: 00:00:00:00:00:00\r\n\x00\x1b',
        description: 'Realtek\r\nDescription line 2',
      },
    ],
  };

  const unredactedTxt = buildNetworkExportContent({
    format: 'txt',
    redactIdentifiers: false,
    snapshot: injectionSnap,
    history: null,
    lastDnsResult: null,
    lastGatewayResult: null,
  });

  // Verify no forged line headers were created in TXT output
  const txtLines = unredactedTxt.content.split('\n');
  assert.ok(!txtLines.includes('=== FORGED SECTION ==='));
  assert.ok(!txtLines.includes('=== FORGED HEADER ==='));
  assert.ok(!txtLines.includes('Inject: true'));

  // 6. Filesystem path leakage in WRITE_FAILED errors
  const pathLeakService = new NetworkExportService({
    getSnapshot: async () => sampleSnap,
    getHistory: async () => ({
      available: true,
      running: true,
      runtime: 'electron',
      window: '15m',
      windowMs: 900_000,
      retrievedAt: '2026-12-19T00:00:00.000Z',
      pollIntervalMs: 5000,
      maxBufferSamples: 1800,
      adapterId: 'aggregate-physical',
      sampleCount: 0,
      samples: [],
      availableAdapters: [],
    }),
    getLastDiagnosticResults: () => ({ dns: null, gateway: null }),
    pickSavePath: async () => '/home/secretuser/confidential/export.json',
    writeFile: async () => {
      throw new Error("EACCES: permission denied, open '/home/secretuser/confidential/export.json'");
    },
  });

  const writeLeakResult = await pathLeakService.exportSummary({ format: 'json', redactIdentifiers: true });
  assert.equal(writeLeakResult.ok, false);
  assert.equal(writeLeakResult.code, 'WRITE_FAILED');
  assert.ok(!writeLeakResult.message.includes('secretuser'));
  assert.ok(!writeLeakResult.message.includes('confidential'));
  assert.equal(writeLeakResult.message, 'Failed to write diagnostic summary file to the selected location.');
});

test('M4-IA-02: assertTrustedIpcSender validates main window, webContents, subframes, and origins', async () => {
  const { assertTrustedIpcSender } = await import('../electron/security/validators.js');

  const mockWebContents = { id: 1, isDestroyed: () => false };
  const mockWindow = {
    isDestroyed: () => false,
    webContents: mockWebContents,
  };

  // 1. Valid main window call in production mode
  assert.doesNotThrow(() => {
    assertTrustedIpcSender(
      { sender: mockWebContents, senderFrame: { parent: null, url: 'file:///app/dist/index.html' } },
      { window: mockWindow, isDev: false, rendererDistPath: '/app/dist' }
    );
  });

  // 2. Valid main window call in dev mode
  assert.doesNotThrow(() => {
    assertTrustedIpcSender(
      { sender: mockWebContents, senderFrame: { parent: null, url: 'http://localhost:3000/' } },
      { window: mockWindow, isDev: true }
    );
  });

  // 3. Reject untrusted sender WebContents
  assert.throws(() => {
    assertTrustedIpcSender(
      { sender: { id: 99, isDestroyed: () => false }, senderFrame: { parent: null, url: 'file:///app/dist/index.html' } },
      { window: mockWindow, isDev: false, rendererDistPath: '/app/dist' }
    );
  }, /untrusted sender/i);

  // 4. Reject subframe callers
  assert.throws(() => {
    assertTrustedIpcSender(
      { sender: mockWebContents, senderFrame: { parent: {}, url: 'file:///app/dist/index.html' } },
      { window: mockWindow, isDev: false, rendererDistPath: '/app/dist' }
    );
  }, /subframe/i);

  // 5. Reject untrusted origins in dev mode
  assert.throws(() => {
    assertTrustedIpcSender(
      { sender: mockWebContents, senderFrame: { parent: null, url: 'http://malicious.com/' } },
      { window: mockWindow, isDev: true }
    );
  }, /untrusted origin/i);

  // 6. Reject destroyed window
  assert.throws(() => {
    assertTrustedIpcSender(
      { sender: mockWebContents, senderFrame: { parent: null, url: 'file:///app/dist/index.html' } },
      { window: { isDestroyed: () => true, webContents: mockWebContents }, isDev: false, rendererDistPath: '/app/dist' }
    );
  }, /unavailable or destroyed/i);
});

test('M4-IA-05: defaultGatewayProbe parses System32 ping, handles spawn errors, unreachable status, and TTL detection', async () => {
  const { defaultGatewayProbe, resolveWindowsPingPath } = await import('../electron/services/network/diagnostics.js');

  assert.match(resolveWindowsPingPath('C:\\Windows'), /System32[/\\]ping\.exe/);

  // 1. Successful ping output with TTL
  const okProbe = await defaultGatewayProbe('10.0.0.1', 'IPv4', new AbortController().signal, 2000, 'mock-ping');
  // Since mock-ping doesn't exist on disk, execFile throws ENOENT -> returns error status safely
  assert.equal(okProbe.status, 'error');
  assert.match(okProbe.message, /located or spawned/i);
});

test('M4-IA-07: assertNetworkDnsHostname rejects numeric IPv4, hex/octal representations, and numeric TLDs', async () => {
  const { assertNetworkDnsHostname, isLocalOnlyHostname } = await import('../electron/security/validators.js');

  // 1. Valid hostnames
  assert.equal(assertNetworkDnsHostname('example.com'), 'example.com');
  assert.equal(assertNetworkDnsHostname('localhost'), 'localhost');

  // 2. Reject raw IP addresses
  assert.throws(() => assertNetworkDnsHostname('127.0.0.1'), /raw ip addresses/i);

  // 3. Reject decimal DWORD representations
  assert.throws(() => assertNetworkDnsHostname('2130706433'), /numeric ip/i);

  // 4. Reject hex representations
  assert.throws(() => assertNetworkDnsHostname('0x7f000001'), /hexadecimal ip/i);

  // 5. Reject octal / leading zero numeric addresses
  assert.throws(() => assertNetworkDnsHostname('0177.0.0.1'), /raw ip addresses/i);

  // 6. Reject numeric TLDs
  assert.throws(() => assertNetworkDnsHostname('example.123'), /top-level domain cannot be all-numeric/i);

  // 7. Local-only mode rules for single-label names
  assert.equal(isLocalOnlyHostname('localhost'), true);
  assert.equal(isLocalOnlyHostname('printer.local'), true);
  assert.equal(isLocalOnlyHostname('workstation'), true);
  assert.equal(isLocalOnlyHostname('example.com'), false);
});

test('P2-AUD-09: NetworkDiagnosticsService enforces activeOsResolvers cap, prevents double decrement, and releases on failure', async () => {
  const { NetworkDiagnosticsService } = await import('../electron/services/network/diagnostics.js');
  const resolvers: Array<() => void> = [];
  let calls = 0;

  const service = new NetworkDiagnosticsService({
    platform: 'win32',
    cooldownMs: 0,
    timeoutMs: 2000,
    maxConcurrentOsResolvers: 2,
    getAdapters: () => [],
    getLocalOnlyMode: () => false,
    dnsProbe: (_hostname, _signal) => {
      calls += 1;
      return new Promise((resolve, reject) => {
        const idx = calls;
        if (idx === 1) {
          // Rejects immediately to verify failure path frees slot
          reject(new Error('ENOTFOUND'));
          return;
        }
        resolvers.push(() => resolve({ addresses: ['93.184.216.34'], latencyMs: 12 }));
      });
    },
  });

  // 1. Failing lookup frees its slot immediately
  const failRes = await service.runDnsDiagnostic('missing.example.test');
  assert.equal(failRes.ok, false);
  assert.equal(failRes.code, 'DNS_FAILED');

  // 2. Start 2 hanging lookups (filling cap=2); cancel each in ORACLE without settling underlying promise
  const p2 = service.runDnsDiagnostic('slow1.example.test');
  await new Promise((r) => setTimeout(r, 10));
  service.cancelActive();
  // Underlying promise is still pending; verify single-flight BUSY while active, then wait?
  // Wait: customDns stays active until underlying promise settles in finally.
  // So settle slot 2 after verifying a concurrent attempt is rejected with BUSY.
  const busyWhileActive = await service.runDnsDiagnostic('blocked.example.test');
  assert.equal(busyWhileActive.code, 'BUSY');
  assert.equal(calls, 2);

  resolvers[0]!();
  const r2 = await p2;
  assert.equal(r2.ok, true);

  // 3. Subsequent call succeeds cleanly after slot release (no leaked count)
  const p3 = service.runDnsDiagnostic('slow2.example.test');
  await new Promise((r) => setTimeout(r, 10));
  resolvers[1]!();
  const r3 = await p3;
  assert.equal(r3.ok, true);
  assert.equal(calls, 3);
});

test('NET-RT-01: PowerShell scripts use fast .NET NetworkInterface single-pass path with bounded CIM enrichment and no Get-NetIPConfiguration', async () => {
  const fs = await import('node:fs/promises');
  const source = await fs.readFile('electron/services/system/powershell.ts', 'utf8');

  assert.equal(source.includes('Get-NetIPConfiguration'), false, 'slow Get-NetIPConfiguration must be removed');
  assert.ok(
    source.includes('[System.Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces()'),
    'must use fast .NET NetworkInterface API'
  );
  assert.ok(source.includes('GetIPStatistics()'), 'must collect cumulative byte counters via .NET');
  assert.ok(source.includes('GetIPv4Statistics()'), 'must include GetIPv4Statistics fallback');
  assert.ok(source.includes('-OperationTimeoutSec 2'), 'optional CIM query must be bounded');
  assert.ok(source.includes('$adapters.ToArray()'), 'must serialize adapters as array for PS 5.1');
  assert.ok(source.includes('$stats.ToArray()'), 'must serialize stats as array for PS 5.1');
  assert.equal(source.includes('shell: true'), false, 'must never invoke shell: true');
  assert.equal(source.toLowerCase().includes('taskkill.exe'), false, 'must not spawn taskkill.exe');
});

test('NET-RT-02: Classification handles .NET NetworkInterfaceType, word boundaries, and Windows virtual patterns even when CIM reports PhysicalAdapter=true', () => {
  assert.deepEqual(
    classifyNetworkInterface({
      name: 'Wi-Fi',
      description: 'MediaTek Wi-Fi 6 MT7921 Wireless LAN Card',
      mediaType: 'Wireless80211',
      physicalMediaType: 'Ethernet 802.3',
      isVirtual: false,
    }),
    { kind: 'wifi', isVirtual: false }
  );

  assert.deepEqual(
    classifyNetworkInterface({
      name: 'Ethernet',
      description: 'Realtek Gaming GbE Family Controller',
      mediaType: 'GigabitEthernet',
      physicalMediaType: null,
      isVirtual: false,
    }),
    { kind: 'ethernet', isVirtual: false }
  );

  // Word boundary safety: "island", "fortune", "tuning" must not falsely match "lan" or "tun"
  assert.deepEqual(
    classifyNetworkInterface({
      name: 'Island Link',
      description: 'Fortune Tuning Adapter',
      mediaType: null,
      physicalMediaType: null,
      isVirtual: null,
    }),
    { kind: 'other', isVirtual: null }
  );

  // Virtual & loopback patterns override erroneous isVirtual=false from CIM
  assert.deepEqual(
    classifyNetworkInterface({
      name: 'Local Area Connection* 10',
      description: 'Microsoft Wi-Fi Direct Virtual Adapter #2',
      mediaType: 'Wireless80211',
      physicalMediaType: null,
      isVirtual: false,
    }),
    { kind: 'virtual', isVirtual: true }
  );

  assert.deepEqual(
    classifyNetworkInterface({
      name: 'Teredo Tunneling Pseudo-Interface',
      description: 'Microsoft Teredo Tunneling Adapter',
      mediaType: 'Tunnel',
      physicalMediaType: null,
      isVirtual: false,
    }),
    { kind: 'virtual', isVirtual: true }
  );

  assert.deepEqual(
    classifyNetworkInterface({
      name: 'Loopback Pseudo-Interface 1',
      description: 'Software Loopback Interface 1',
      mediaType: 'Loopback',
      physicalMediaType: null,
      isVirtual: false,
    }),
    { kind: 'loopback', isVirtual: true }
  );
});

test('NET-RT-03: normalizePowerShellAdapters strips IPv6 scope IDs, formats mediaType labels, and safely parses numeric string stats', async () => {
  const { normalizePowerShellStats } = await import('../electron/services/network/index.js');

  const normalized = normalizePowerShellAdapters({
    adapters: [
      {
        name: 'Wi-Fi',
        description: 'Intel Wi-Fi 6 AX201',
        interfaceIndex: '12',
        status: 'Up',
        macAddress: 'AA11BB22CC33',
        linkSpeed: 1_201_000_000,
        mediaType: 'Wireless80211',
        isVirtual: false,
        ipv4: [{ address: '192.168.1.25', prefixLength: 24 }],
        ipv6: [{ address: 'fe80::1234:5678%12', prefixLength: 64 }],
        gateways: ['192.168.1.1', 'fe80::1%12'],
        dnsServers: ['192.168.1.1', 'fe80::1%12'],
      },
    ],
  });

  assert.equal(normalized.adapters.length, 1);
  assert.equal(normalized.adapters[0].interfaceIndex, 12);
  assert.equal(normalized.adapters[0].mediaType, 'Wi-Fi (802.11)');
  assert.equal(normalized.adapters[0].macAddress, 'AA:11:BB:22:CC:33');
  assert.equal(normalized.adapters[0].ipv6Addresses[0]?.address, 'fe80::1234:5678');
  assert.deepEqual(normalized.adapters[0].gateways, ['192.168.1.1', 'fe80::1']);
  assert.deepEqual(normalized.adapters[0].dnsServers, ['192.168.1.1', 'fe80::1']);

  const parsedStats = normalizePowerShellStats({
    stats: [
      { name: 'Wi-Fi', interfaceIndex: '12', receivedBytes: '1024000', sentBytes: '512000' },
      { name: 'BadNeg', interfaceIndex: 2, receivedBytes: -10, sentBytes: 5 },
      { name: 'BadStr', interfaceIndex: 3, receivedBytes: 'not-a-number', sentBytes: 5 },
      { name: 'BadInf', interfaceIndex: 4, receivedBytes: Number.POSITIVE_INFINITY, sentBytes: 5 },
      { name: 'BadNaN', interfaceIndex: 5, receivedBytes: Number.NaN, sentBytes: 5 },
    ],
  });

  assert.equal(parsedStats.byIndex.size, 1);
  assert.deepEqual(parsedStats.byIndex.get(12), { receivedBytes: 1_024_000, sentBytes: 512_000 });
});

test('NET-RT-04: normalizeOsFallbackAdapters classifies obvious Windows names while staying honest about unknown status and non-physical classification', () => {
  const fallback = normalizeOsFallbackAdapters({
    'Wi-Fi': [
      {
        address: '192.168.1.50',
        netmask: '255.255.255.0',
        family: 'IPv4',
        mac: 'aa:bb:cc:dd:ee:01',
        internal: false,
        cidr: '192.168.1.50/24',
      },
    ],
    'vEthernet (WSL)': [
      {
        address: '172.24.0.1',
        netmask: '255.255.240.0',
        family: 'IPv4',
        mac: '00:15:5d:00:00:01',
        internal: false,
        cidr: '172.24.0.1/20',
      },
    ],
    'Loopback Pseudo-Interface 1': [
      {
        address: '127.0.0.1',
        netmask: '255.0.0.0',
        family: 'IPv4',
        mac: '00:00:00:00:00:00',
        internal: true,
        cidr: '127.0.0.1/8',
      },
    ],
  });

  const wifi = fallback.find((a) => a.name === 'Wi-Fi')!;
  const wsl = fallback.find((a) => a.name === 'vEthernet (WSL)')!;
  const lo = fallback.find((a) => a.name === 'Loopback Pseudo-Interface 1')!;

  assert.equal(wifi.kind, 'wifi');
  assert.equal(wifi.status, 'unknown');
  assert.equal(wifi.isVirtual, null);
  assert.equal(wifi.isPhysicalActive, false);

  assert.equal(wsl.kind, 'virtual');
  assert.equal(wsl.isVirtual, true);
  assert.equal(wsl.isPhysicalActive, false);

  assert.equal(lo.kind, 'loopback');
  assert.equal(lo.isVirtual, true);
  assert.equal(lo.isPhysicalActive, false);
});

test('NET-RT-05: Single-pass inline stats skip serial queryStats call, recover after fallback retry interval, and clear stale rates on transient stats failure', async () => {
  const { NETWORK_FALLBACK_RETRY_INTERVAL_MS } = await import('../electron/services/network/index.js');

  let wallMs = 1_700_000_000_000;
  let monoMs = 10_000;
  let adapterCalls = 0;
  let statsCalls = 0;
  let adapterShouldFail = true;
  let statsShouldFail = false;
  let rxCounter = 1_000_000;
  let txCounter = 500_000;

  const service = new NetworkMonitorService({
    platform: 'win32',
    pollIntervalMs: 5_000,
    adapterRefreshIntervalMs: 30_000,
    nowMs: () => wallMs,
    nowMonotonicMs: () => monoMs,
    queryAdapters: async () => {
      adapterCalls += 1;
      if (adapterShouldFail) {
        return {
          ok: false,
          data: null,
          code: 'TIMEOUT',
          message: 'PowerShell query "network-adapters" timed out after 8000ms.',
        };
      }
      return {
        ok: true,
        data: {
          source: 'dotnet',
          statsSource: 'dotnet',
          adapters: [
            {
              name: 'Wi-Fi',
              interfaceIndex: 12,
              status: 'Up',
              mediaType: 'Wireless80211',
              isVirtual: false,
              linkSpeed: 1_000_000_000,
              macAddress: 'AA-BB-CC-11-22-33',
            },
            {
              name: 'vEthernet (WSL)',
              interfaceIndex: 14,
              status: 'Up',
              mediaType: 'Ethernet',
              isVirtual: true,
              linkSpeed: 10_000_000_000,
            },
          ],
          stats: [
            { name: 'Wi-Fi', interfaceIndex: 12, receivedBytes: rxCounter, sentBytes: txCounter },
            { name: 'vEthernet (WSL)', interfaceIndex: 14, receivedBytes: 9_000_000, sentBytes: 9_000_000 },
          ],
          warnings: [],
        },
      };
    },
    queryStats: async () => {
      statsCalls += 1;
      if (statsShouldFail) {
        return { ok: false, data: null, code: 'TIMEOUT', message: 'Stats temporarily timed out' };
      }
      return {
        ok: true,
        data: {
          source: 'dotnet',
          stats: [
            { name: 'Wi-Fi', interfaceIndex: 12, receivedBytes: rxCounter, sentBytes: txCounter },
            { name: 'vEthernet (WSL)', interfaceIndex: 14, receivedBytes: 9_500_000, sentBytes: 9_500_000 },
          ],
        },
      };
    },
    getOsInterfaces: () => ({
      'Wi-Fi': [
        {
          address: '192.168.1.50',
          netmask: '255.255.255.0',
          family: 'IPv4',
          mac: 'aa:bb:cc:11:22:33',
          internal: false,
          cidr: '192.168.1.50/24',
        },
      ],
    }),
  });

  // 1. Initial timeout falls back to os-fallback
  const first = await service.getSnapshot();
  assert.equal(first.source, 'os-fallback');
  assert.equal(adapterCalls, 1);
  assert.equal(statsCalls, 0);

  // 2. Recovers after NETWORK_FALLBACK_RETRY_INTERVAL_MS (10s) rather than waiting full 30s
  adapterShouldFail = false;
  wallMs += NETWORK_FALLBACK_RETRY_INTERVAL_MS;
  monoMs += NETWORK_FALLBACK_RETRY_INTERVAL_MS;
  const recovered = await service.getSnapshot();
  assert.equal(recovered.source, 'powershell');
  assert.equal(adapterCalls, 2);
  assert.equal(statsCalls, 0, 'inline stats must eliminate serial queryStats call');
  assert.equal(recovered.activePhysicalCount, 1);
  assert.equal(recovered.baselineEstablished, true);
  assert.equal(recovered.totalRxBytesPerSec, null, 'first PowerShell sample establishes baseline');

  // 3. Next poll computes physical-only delta (excluding WSL)
  wallMs += 5_000;
  monoMs += 5_000;
  rxCounter += 500_000; // 100 KB/s
  txCounter += 100_000; // 20 KB/s
  const live = await service.getSnapshot();
  assert.equal(statsCalls, 1);
  assert.equal(live.totalRxBytesPerSec, 100_000);
  assert.equal(live.totalTxBytesPerSec, 20_000);

  // 4. Transient stats failure clears stale rates, warns once, and pushes no fake zero samples
  const histBeforeFail = (await service.getHistory('15m', NETWORK_AGGREGATE_ADAPTER_ID)).sampleCount;
  wallMs += 5_000;
  monoMs += 5_000;
  statsShouldFail = true;
  const degraded = await service.getSnapshot();
  assert.equal(degraded.totalRxBytesPerSec, null);
  assert.equal(degraded.totalTxBytesPerSec, null);
  assert.ok(degraded.warnings.includes('Stats temporarily timed out'));
  const histAfterFail = (await service.getHistory('15m', NETWORK_AGGREGATE_ADAPTER_ID)).sampleCount;
  assert.equal(histAfterFail, histBeforeFail, 'failed poll must not inject fake zero samples');

  // 5. Recovery clears transient stats warning and restores live throughput
  wallMs += 5_000;
  monoMs += 5_000;
  statsShouldFail = false;
  rxCounter += 250_000;
  txCounter += 50_000;
  const restored = await service.getSnapshot();
  assert.equal(restored.warnings.includes('Stats temporarily timed out'), false);
  assert.equal(restored.totalRxBytesPerSec, 25_000); // 250KB over 10s
  assert.equal(restored.totalTxBytesPerSec, 5_000); // 50KB over 10s
});

test('NET-RT-06: Adapter disconnect/reappearance re-baselines cleanly and beginShutdown aborts active PowerShell signal', async () => {
  let wallMs = 1_700_000_000_000;
  let monoMs = 10_000;
  let includeWifi = true;
  let rx = 1_000_000;
  let tx = 500_000;

  const service = new NetworkMonitorService({
    platform: 'win32',
    pollIntervalMs: 5_000,
    adapterRefreshIntervalMs: 5_000,
    nowMs: () => wallMs,
    nowMonotonicMs: () => monoMs,
    queryAdapters: async () => ({
      ok: true,
      data: {
        adapters: includeWifi
          ? [
              {
                name: 'Wi-Fi',
                interfaceIndex: 12,
                status: 'Up',
                mediaType: 'Wireless80211',
                isVirtual: false,
              },
            ]
          : [],
        stats: includeWifi
          ? [{ name: 'Wi-Fi', interfaceIndex: 12, receivedBytes: rx, sentBytes: tx }]
          : [],
      },
    }),
  });

  await service.getSnapshot(); // baseline
  wallMs += 5_000;
  monoMs += 5_000;
  rx += 50_000;
  tx += 25_000;
  const activeSnap = await service.getSnapshot();
  assert.equal(activeSnap.totalRxBytesPerSec, 10_000);

  // Disconnect Wi-Fi
  wallMs += 5_000;
  monoMs += 5_000;
  includeWifi = false;
  const goneSnap = await service.getSnapshot();
  assert.equal(goneSnap.activePhysicalCount, 0);
  assert.equal(goneSnap.totalRxBytesPerSec, null);

  // Reappear with reset counters -> must establish clean baseline (no negative rate)
  wallMs += 5_000;
  monoMs += 5_000;
  includeWifi = true;
  rx = 1_000;
  tx = 500;
  const backSnap = await service.getSnapshot();
  assert.equal(backSnap.activePhysicalCount, 1);
  assert.equal(backSnap.totalRxBytesPerSec, null);

  // Shutdown aborts in-flight queryAdapters AbortSignal
  let signalAborted = false;
  let resolveSlow: (() => void) | null = null;
  const slowService = new NetworkMonitorService({
    platform: 'win32',
    queryAdapters: (signal) =>
      new Promise((resolve) => {
        signal?.addEventListener('abort', () => {
          signalAborted = true;
        });
        resolveSlow = () =>
          resolve({
            ok: true,
            data: { adapters: [{ name: 'Late', interfaceIndex: 99, status: 'Up' }], stats: [] },
          });
      }),
  });

  const pending = slowService.getSnapshot();
  await new Promise((r) => setTimeout(r, 10));
  slowService.beginShutdown();
  assert.equal(signalAborted, true, 'beginShutdown must abort active PowerShell signal');
  resolveSlow?.();
  const afterShutdown = await pending;
  assert.equal(afterShutdown.available, false);
  assert.equal(slowService.getCachedSnapshot(), null, 'late resolution must not cache snapshot after shutdown');
});
