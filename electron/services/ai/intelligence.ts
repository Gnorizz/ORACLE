import type {
  AIProviderId,
  NetworkSnapshot,
  ProcessDiscoverySnapshot,
  StartupDiscoverySnapshot,
  StorageVolumesSnapshot,
  SystemAlertSummary,
  SystemIntelligenceFinding,
  SystemIntelligenceReport,
  SystemTelemetryState,
  TimeMachinePeriodComparison,
  TimeMachineQueryResult,
} from '../../../src/types/oracle';

export interface SystemIntelligenceDependencies {
  getTelemetryState: () => SystemTelemetryState;
  getAlertsState: () => SystemAlertSummary;
  getProcessSnapshot: () => Promise<ProcessDiscoverySnapshot>;
  getStorageVolumes: () => Promise<StorageVolumesSnapshot>;
  getNetworkSnapshot: () => Promise<NetworkSnapshot>;
  getStartupSnapshot: () => Promise<StartupDiscoverySnapshot>;
  getTimeMachine24h: () => TimeMachineQueryResult;
  compareTimeMachine24h: () => TimeMachinePeriodComparison;
  getAiConfig: () => {
    provider: AIProviderId;
    localOnlyMode: boolean;
    hasConfiguredProvider: boolean;
  };
  synthesizeWithAi?: (prompt: string, systemInstruction: string) => Promise<{ ok: boolean; text: string | null; message: string }>;
}

function formatGb(bytes: number): string {
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}

export class SystemIntelligenceService {
  private readonly deps: SystemIntelligenceDependencies;

  constructor(deps: SystemIntelligenceDependencies) {
    this.deps = deps;
  }

  async analyze(options?: { includeAiSynthesis?: boolean }): Promise<SystemIntelligenceReport> {
    const generatedAt = new Date().toISOString();
    const telemetry = this.deps.getTelemetryState();
    const alerts = this.deps.getAlertsState();
    const tm24 = this.deps.getTimeMachine24h();
    const tmCompare = this.deps.compareTimeMachine24h();

    const [procRes, storageRes, networkRes, startupRes] = await Promise.allSettled([
      this.deps.getProcessSnapshot(),
      this.deps.getStorageVolumes(),
      this.deps.getNetworkSnapshot(),
      this.deps.getStartupSnapshot(),
    ]);

    const procSnap = procRes.status === 'fulfilled' ? procRes.value : null;
    const storageSnap = storageRes.status === 'fulfilled' ? storageRes.value : null;
    const networkSnap = networkRes.status === 'fulfilled' ? networkRes.value : null;
    const startupSnap = startupRes.status === 'fulfilled' ? startupRes.value : null;

    const latest = telemetry.latest;
    const findings: SystemIntelligenceFinding[] = [];
    const overviewFacts: string[] = [];

    if (!telemetry.available && !latest) {
      return {
        generatedAt,
        runtime: 'electron',
        healthStatus: 'insufficient-data',
        headline: 'Telemetry unavailable — unable to assemble full system diagnostics yet.',
        overviewFacts: [
          telemetry.reason ?? 'Live OS telemetry has not produced an initial baseline sample yet.',
        ],
        findings: [],
        aiSynthesis: {
          used: false,
          provider: this.deps.getAiConfig().provider,
          text: null,
          note: 'Diagnostics require active system telemetry samples first.',
        },
      };
    }

    if (latest) {
      if (latest.cpuUsagePercent !== null) {
        overviewFacts.push(`Live CPU usage: ${latest.cpuUsagePercent.toFixed(1)}%`);
      } else {
        overviewFacts.push('Live CPU usage: unavailable on current sample.');
      }
      if (latest.memoryUsagePercent !== null && latest.memoryUsedBytes !== null && latest.memoryTotalBytes !== null) {
        overviewFacts.push(
          `Live memory: ${latest.memoryUsagePercent.toFixed(1)}% (${formatGb(latest.memoryUsedBytes)} / ${formatGb(latest.memoryTotalBytes)})`
        );
      }
      if (latest.storageUsagePercent !== null && latest.storageVolume) {
        overviewFacts.push(
          `Primary volume ${latest.storageVolume}: ${latest.storageUsagePercent.toFixed(1)}% used`
        );
      }
    }
    overviewFacts.push(`Active system alerts: ${alerts.activeCount}`);
    overviewFacts.push(`Time Machine (24h): ${tm24.summary.sampleCount} snapshots stored`);

    // 1. CPU & Process CPU attribution
    const cpuPct = latest?.cpuUsagePercent ?? null;
    const topCpuProcs =
      procSnap?.available
        ? [...procSnap.processes]
            .filter((p) => typeof p.cpuUsagePercent === 'number' && p.cpuUsagePercent > 0)
            .sort((a, b) => (b.cpuUsagePercent ?? 0) - (a.cpuUsagePercent ?? 0))
            .slice(0, 3)
        : [];

    if (cpuPct !== null && (cpuPct >= 75 || (tm24.summary.avgCpuPercent !== null && tm24.summary.avgCpuPercent >= 65))) {
      const facts = [`Measured live CPU load is ${cpuPct.toFixed(1)}%.`];
      if (tm24.summary.avgCpuPercent !== null) {
        facts.push(
          `24h Time Machine average CPU is ${tm24.summary.avgCpuPercent.toFixed(1)}% (peak ${tm24.summary.maxCpuPercent?.toFixed(1) ?? 'n/a'}%).`
        );
      }
      if (topCpuProcs.length > 0) {
        facts.push(
          `Top active CPU processes: ${topCpuProcs
            .map((p) => `${p.name} (${p.cpuUsagePercent?.toFixed(1)}%, PID ${p.pid})`)
            .join(', ')}.`
        );
      }
      findings.push({
        id: 'cpu-pressure',
        category: 'cpu',
        severity: cpuPct >= alerts.thresholds.cpuWarningThreshold ? 'critical' : 'warning',
        title: 'Elevated CPU utilization detected',
        observedFacts: facts,
        hypotheses: [
          'Sustained CPU load may indicate active builds, background OS indexing/updates, or a busy foreground application.',
        ],
        recommendation:
          'Inspect the top CPU consumers in Processes before closing any unfamiliar tasks.',
        targetRoute: 'processes',
        suggestedCommandPrompt: 'Inspect system health and top resource consumers safely',
      });
    }

    // 2. Memory & Process RAM attribution
    const memPct = latest?.memoryUsagePercent ?? null;
    const topMemProcs =
      procSnap?.available
        ? [...procSnap.processes]
            .filter((p) => typeof p.workingSetBytes === 'number' && p.workingSetBytes > 0)
            .sort((a, b) => (b.workingSetBytes ?? 0) - (a.workingSetBytes ?? 0))
            .slice(0, 3)
        : [];

    if (memPct !== null && memPct >= 75) {
      const facts = [
        `Memory utilization is ${memPct.toFixed(1)}%${
          latest?.memoryUsedBytes && latest?.memoryTotalBytes
            ? ` (${formatGb(latest.memoryUsedBytes)} of ${formatGb(latest.memoryTotalBytes)})`
            : ''
        }.`,
      ];
      if (tmCompare.deltas.memoryPercentDelta !== null) {
        facts.push(
          `24h average memory delta vs previous 24h: ${tmCompare.deltas.memoryPercentDelta > 0 ? '+' : ''}${tmCompare.deltas.memoryPercentDelta}%.`
        );
      }
      if (topMemProcs.length > 0) {
        facts.push(
          `Highest working-set processes: ${topMemProcs
            .map((p) => `${p.name} (${formatGb(p.workingSetBytes ?? 0)})`)
            .join(', ')}.`
        );
      }
      findings.push({
        id: 'memory-pressure',
        category: 'memory',
        severity: memPct >= alerts.thresholds.memoryWarningThreshold ? 'critical' : 'warning',
        title: 'High physical memory usage',
        observedFacts: facts,
        hypotheses: [
          'High memory allocation can cause paging delays when multiple heavy desktop apps or browser tabs remain open.',
        ],
        recommendation:
          'Review highest working-set applications in Processes and trim unused startup items in Startup.',
        targetRoute: 'processes',
        suggestedCommandPrompt: 'Create a task to review high-memory apps and inspect startup entries',
      });
    }

    // 3. Storage inspection
    if (storageSnap?.available) {
      const constrainedVolumes = storageSnap.volumes.filter(
        (v) => v.status === 'warning' || v.status === 'critical'
      );
      if (constrainedVolumes.length > 0) {
        findings.push({
          id: 'storage-capacity',
          category: 'storage',
          severity: constrainedVolumes.some((v) => v.status === 'critical') ? 'critical' : 'warning',
          title: 'Low free disk space on mounted volume(s)',
          observedFacts: constrainedVolumes.map(
            (v) =>
              `Volume ${v.mount} (${v.label || 'Unnamed'}) is at ${v.usagePercent?.toFixed(1) ?? '?'}% used (${
                v.freeBytes !== null ? formatGb(v.freeBytes) : 'n/a'
              } free).`
          ),
          hypotheses: [
            'Accumulated temporary files, browser caches, installers, or Recycle Bin items may be consuming recoverable space.',
          ],
          recommendation:
            'Inspect largest folders in Storage and run a Maintenance inspection before reviewing cleanup.',
          targetRoute: 'maintenance',
          suggestedCommandPrompt: 'Inspect safe maintenance cleanup categories',
        });
      }
    }

    // 4. Startup review
    if (startupSnap?.available && (startupSnap.enabledCount >= 8 || startupSnap.missingTargetCount > 0)) {
      const facts = [
        `${startupSnap.enabledCount} enabled startup entries detected (${startupSnap.totalCount} total discovered).`,
      ];
      if (startupSnap.missingTargetCount > 0) {
        facts.push(
          `${startupSnap.missingTargetCount} startup entr${startupSnap.missingTargetCount === 1 ? 'y points' : 'ies point'} to missing target executables.`
        );
      }
      findings.push({
        id: 'startup-hygiene',
        category: 'startup',
        severity: startupSnap.missingTargetCount > 0 ? 'warning' : 'info',
        title: 'Startup item footprint warrants review',
        observedFacts: facts,
        hypotheses: [
          'Numerous active startup items or stale missing-target entries can slow Windows sign-in and background readiness.',
        ],
        recommendation:
          'Review non-essential or broken-target entries in Startup (reversible disable preserves backups in SQLite).',
        targetRoute: 'startup',
        suggestedCommandPrompt: null,
      });
    }

    // 5. Network state
    if (networkSnap?.available) {
      if (networkSnap.activePhysicalCount === 0) {
        findings.push({
          id: 'network-no-physical',
          category: 'network',
          severity: 'warning',
          title: 'No active physical network adapter detected',
          observedFacts: [
            `Active physical adapters: ${networkSnap.activePhysicalCount} (total adapters observed: ${networkSnap.adapterCount}).`,
          ],
          hypotheses: [
            'Wi-Fi or Ethernet may be disconnected, disabled, or operating exclusively behind a virtual/VPN interface.',
          ],
          recommendation:
            'Open Network to inspect adapter link states and run a local gateway check.',
          targetRoute: 'network',
          suggestedCommandPrompt: 'Check gateway connectivity diagnostics',
        });
      }
    }

    // 6. Active alerts summary
    if (alerts.activeCount > 0) {
      findings.push({
        id: 'active-alerts',
        category: 'alerts',
        severity: alerts.activeAlerts.some((a) => a.severity === 'critical') ? 'critical' : 'warning',
        title: `${alerts.activeCount} active system alert${alerts.activeCount === 1 ? '' : 's'} require attention`,
        observedFacts: alerts.activeAlerts
          .slice(0, 4)
          .map((a) => `${a.title}: ${a.description}`),
        hypotheses: [
          'Consecutive telemetry samples crossed your configured warning thresholds in Settings > Notifications.',
        ],
        recommendation:
          'Inspect System alerts and acknowledge resolved conditions after checking resource consumers.',
        targetRoute: 'system',
        suggestedCommandPrompt: null,
      });
    }

    // Baseline nominal finding if no warnings triggered
    if (findings.length === 0) {
      findings.push({
        id: 'system-nominal',
        category: 'stability',
        severity: 'info',
        title: 'System metrics are within normal operating headroom',
        observedFacts: overviewFacts,
        hypotheses: [
          'Current CPU, memory, disk, startup, and network measurements show no immediate threshold breaches.',
        ],
        recommendation:
          'Continue periodic Time Machine tracking or run a routine read-only Maintenance check whenever convenient.',
        targetRoute: 'system',
        suggestedCommandPrompt: 'Inspect safe maintenance cleanup categories',
      });
    }

    const hasCritical = findings.some((f) => f.severity === 'critical');
    const hasWarning = findings.some((f) => f.severity === 'warning');
    const healthStatus = hasCritical ? 'constrained' : hasWarning ? 'attention' : 'nominal';
    const headline =
      healthStatus === 'constrained'
        ? 'System constraints detected — review prioritized findings below.'
        : healthStatus === 'attention'
        ? 'Minor optimization or capacity items worth reviewing.'
        : 'System health looks balanced across monitored metrics.';

    const aiConfig = this.deps.getAiConfig();
    let aiSynthesis: SystemIntelligenceReport['aiSynthesis'] = {
      used: false,
      provider: aiConfig.provider,
      text: null,
      note: 'Deterministic diagnostics active. Enable optional AI synthesis if you want an AI narrative summary.',
    };

    if (options?.includeAiSynthesis) {
      if (aiConfig.provider === 'none' || !aiConfig.hasConfiguredProvider) {
        aiSynthesis = {
          used: false,
          provider: aiConfig.provider,
          text: null,
          note: 'No AI provider is configured in Settings > AI; showing verified deterministic diagnostics.',
        };
      } else if (aiConfig.localOnlyMode && aiConfig.provider === 'gemini') {
        aiSynthesis = {
          used: false,
          provider: aiConfig.provider,
          text: null,
          note: 'Blocked external AI synthesis because Local-only privacy mode is active.',
        };
      } else if (this.deps.synthesizeWithAi) {
        const digestPrompt = [
          'Synthesize a brief 3-bullet operational briefing strictly from these measured ORACLE facts. Do not invent any metrics:',
          `Headline: ${headline}`,
          `Overview facts: ${overviewFacts.join(' | ')}`,
          `Findings: ${findings
            .map((f) => `[${f.severity}] ${f.title} — Facts: ${f.observedFacts.join('; ')}`)
            .join('\n')}`,
        ].join('\n');
        const res = await this.deps.synthesizeWithAi(
          digestPrompt,
          'You are ORACLE Intelligence. Summarize observed system findings concisely without inventing metrics or claiming actions already ran.'
        );
        aiSynthesis = {
          used: res.ok && Boolean(res.text),
          provider: aiConfig.provider,
          text: res.text,
          note: res.ok ? 'AI summary generated from verified diagnostic facts.' : res.message,
        };
      }
    }

    return {
      generatedAt,
      runtime: 'electron',
      healthStatus,
      headline,
      overviewFacts,
      findings,
      aiSynthesis,
    };
  }
}
