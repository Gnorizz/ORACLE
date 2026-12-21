import React from 'react';
import {
  Activity,
  Cpu,
  HardDrive,
  History,
  Power,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
import type {
  SimulationBaselineSnapshot,
  SimulationScenarioRecord,
  SimulationScenarioType,
} from '../../types/oracle';
import { formatBytes, formatPercent, getScenarioTypeMeta, SIMULATION_PRESETS } from './simulationUtils';

interface SimulationOverviewPanelProps {
  baseline: SimulationBaselineSnapshot | null;
  savedScenarios: SimulationScenarioRecord[];
  onSelectPreset: (scenarioType: SimulationScenarioType) => void;
  onOpenBuilder: () => void;
  onLoadScenario: (scenario: SimulationScenarioRecord) => void;
}

export function SimulationOverviewPanel({
  baseline,
  savedScenarios,
  onSelectPreset,
  onOpenBuilder,
  onLoadScenario,
}: SimulationOverviewPanelProps): React.ReactElement {
  const sys = baseline?.system;
  const volumes = baseline?.storage.volumes ?? [];
  const startup = baseline?.startup;
  const processes = baseline?.processes;
  const historyCtx = baseline?.historicalContext;

  const primaryVol = volumes.find((v) => v.isSystem) ?? volumes[0] ?? null;
  const highImpactCount =
    startup?.entries.filter((e) => e.enabled && /high/i.test(e.impactNote)).length ?? 0;
  const hasStartupData = Boolean(startup && startup.totalCount > 0);
  const hasProcessData = Boolean(processes && processes.totalProcesses > 0);
  const nonCriticalCount = processes?.topProcesses.filter((p) => !p.isCritical).length ?? 0;

  return (
    <div className="space-y-6">
      {/* Non-Executing Safety Banner */}
      <div className="flex items-center gap-3 rounded-lg border border-amber-500/25 bg-amber-500/10 px-4 py-3 text-xs text-[var(--text-primary)]">
        <ShieldCheck className="h-4 w-4 shrink-0 text-[var(--status-warning)]" />
        <div className="min-w-0 flex-1">
          <span className="font-semibold text-[var(--status-warning)]">Strictly Non-Executing Sandbox:</span>{' '}
          The Simulation Chamber models hypothetical changes deterministically from captured telemetry. Zero processes are terminated, zero files are altered, and zero startup settings are changed.
        </div>
      </div>

      {/* Baseline KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {/* RAM Metric */}
        <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4">
          <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
            <span className="flex items-center gap-1.5 font-medium">
              <Cpu className="h-3.5 w-3.5 text-[var(--accent)]" />
              Current Memory
            </span>
            <span className="font-mono-tabular text-[11px] text-[var(--text-secondary)]">
              {sys?.memoryUsagePercent !== null && sys?.memoryUsagePercent !== undefined
                ? 'Live'
                : 'Unavailable'}
            </span>
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold font-mono-tabular text-[var(--text-primary)]">
              {formatPercent(sys?.memoryUsagePercent)}
            </span>
            <span className="text-xs text-[var(--text-muted)] font-mono-tabular">
              {sys?.usedMemoryBytes !== null && sys?.usedMemoryBytes !== undefined
                ? `${formatBytes(sys.usedMemoryBytes)} / ${formatBytes(sys.totalMemoryBytes)}`
                : 'Not measured'}
            </span>
          </div>
          <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-elevated)]">
            <div
              className={`h-full transition-all duration-300 ${
                (sys?.memoryUsagePercent ?? 0) > 85 ? 'bg-[var(--status-error)]' : 'bg-[var(--accent)]'
              }`}
              style={{ width: `${Math.min(100, Math.max(0, sys?.memoryUsagePercent ?? 0))}%` }}
            />
          </div>
        </div>

        {/* Primary Storage */}
        <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4">
          <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
            <span className="flex items-center gap-1.5 font-medium">
              <HardDrive className="h-3.5 w-3.5 text-[var(--accent)]" />
              Primary Volume {primaryVol ? `(${primaryVol.mount})` : ''}
            </span>
            <span className="font-mono-tabular text-[11px] text-[var(--text-secondary)]">
              {primaryVol?.fileSystem ?? (primaryVol ? 'Unknown' : 'Unavailable')}
            </span>
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold font-mono-tabular text-[var(--text-primary)]">
              {primaryVol ? formatPercent(primaryVol.usagePercent) : '—'}
            </span>
            <span className="text-xs text-[var(--text-muted)] font-mono-tabular">
              {primaryVol ? `${formatBytes(primaryVol.freeBytes)} free` : 'No volume data'}
            </span>
          </div>
          <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-elevated)]">
            <div
              className={`h-full transition-all duration-300 ${
                (primaryVol?.usagePercent ?? 0) > 85 ? 'bg-[var(--status-warning)]' : 'bg-[var(--accent-secondary)]'
              }`}
              style={{ width: `${Math.min(100, Math.max(0, primaryVol?.usagePercent ?? 0))}%` }}
            />
          </div>
        </div>

        {/* Startup Apps */}
        <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4">
          <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
            <span className="flex items-center gap-1.5 font-medium">
              <Power className="h-3.5 w-3.5 text-[var(--accent)]" />
              Startup Entries
            </span>
            <span className="font-mono-tabular text-[11px] text-[var(--text-secondary)]">
              {hasStartupData ? 'Discovered' : 'Unavailable'}
            </span>
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold font-mono-tabular text-[var(--text-primary)]">
              {hasStartupData ? startup!.enabledCount : '—'}
            </span>
            <span className="text-xs text-[var(--text-muted)]">
              {hasStartupData
                ? `of ${startup!.totalCount} enabled (${highImpactCount} high-impact)`
                : 'No startup entries loaded'}
            </span>
          </div>
          <div className="mt-3 text-[11px] text-[var(--text-secondary)] truncate">
            {!hasStartupData
              ? 'Startup discovery runs inside the Windows desktop app.'
              : highImpactCount > 0
                ? `${highImpactCount} enabled entry(s) carry a high-impact rating.`
                : 'No enabled entries are marked high-impact.'}
          </div>
        </div>

        {/* Candidate Processes */}
        <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4">
          <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
            <span className="flex items-center gap-1.5 font-medium">
              <Activity className="h-3.5 w-3.5 text-[var(--accent)]" />
              Running Processes
            </span>
            <span className="font-mono-tabular text-[11px] text-[var(--text-secondary)]">
              {hasProcessData ? 'Snapshot' : 'Unavailable'}
            </span>
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold font-mono-tabular text-[var(--text-primary)]">
              {hasProcessData ? nonCriticalCount : '—'}
            </span>
            <span className="text-xs text-[var(--text-muted)]">
              {hasProcessData
                ? `non-protected (${processes!.totalProcesses} total)`
                : 'No process snapshot loaded'}
            </span>
          </div>
          <div className="mt-3 text-[11px] text-[var(--text-secondary)] truncate">
            Protected system processes are flagged if included in a scenario.
          </div>
        </div>
      </div>

      {/* Quick Launch Simulation Presets */}
      <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-5">
        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-3">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
              <Sparkles className="h-4 w-4 text-[var(--accent)]" />
              Quick Simulation Presets
            </h3>
            <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
              Open a pre-selected scenario type in the builder.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenBuilder}
            className="flex cursor-pointer items-center gap-1.5 rounded-md border border-[var(--border-default)] bg-[var(--bg-elevated)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-secondary)]"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            Custom Builder
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3 pt-4 sm:grid-cols-2 lg:grid-cols-4">
          {SIMULATION_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => onSelectPreset(preset.scenarioType)}
              className="flex cursor-pointer flex-col justify-between rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-4 text-left transition-colors hover:border-[var(--accent)]/50 hover:bg-[var(--bg-secondary)]"
            >
              <div>
                <div className="mb-2 flex items-center justify-between">
                  <span className="rounded bg-[var(--accent-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--accent)]">
                    {preset.badge}
                  </span>
                </div>
                <h4 className="text-xs font-semibold text-[var(--text-primary)]">{preset.title}</h4>
                <p className="mt-1 text-[11px] leading-relaxed text-[var(--text-secondary)]">
                  {preset.subtitle}
                </p>
              </div>
              <div className="mt-3 flex items-center gap-1 text-[11px] font-medium text-[var(--accent)]">
                Open scenario &rarr;
              </div>
            </button>
          ))}
        </div>
      </div>

      {/* Historical Telemetry & Black Box Correlation */}
      {historyCtx && (
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 text-xs text-[var(--text-secondary)]">
          <div className="mb-2 flex items-center gap-2 font-semibold text-[var(--text-primary)]">
            <History className="h-4 w-4 text-[var(--accent)]" />
            Historical Context (Time Machine &amp; Black Box)
          </div>
          <div className="grid grid-cols-1 gap-3 pt-1 sm:grid-cols-3">
            <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2.5">
              <span className="block text-[11px] text-[var(--text-muted)]">24h Average RAM</span>
              <span className="font-mono-tabular text-sm font-semibold text-[var(--text-primary)]">
                {formatPercent(historyCtx.avgMemory24h)}
              </span>
            </div>
            <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2.5">
              <span className="block text-[11px] text-[var(--text-muted)]">24h Peak Memory</span>
              <span className="font-mono-tabular text-sm font-semibold text-[var(--text-primary)]">
                {formatPercent(historyCtx.peakMemory24h)}
              </span>
            </div>
            <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2.5">
              <span className="block text-[11px] text-[var(--text-muted)]">Black Box Status</span>
              <span className="font-mono-tabular text-sm font-semibold capitalize text-[var(--text-primary)]">
                {historyCtx.blackBoxHealthStatus ?? 'unavailable'}
                {historyCtx.blackBoxEventCount !== null && historyCtx.blackBoxEventCount !== undefined
                  ? ` (${historyCtx.blackBoxEventCount} events)`
                  : ''}
              </span>
            </div>
          </div>
          {historyCtx.storageGrowthNote && (
            <p className="mt-2.5 text-[11px] text-[var(--text-muted)]">{historyCtx.storageGrowthNote}</p>
          )}
        </div>
      )}

      {/* Saved Scenarios Quick List */}
      {savedScenarios.length > 0 && (
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-5">
          <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-3">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
              <History className="h-4 w-4 text-[var(--accent)]" />
              Recently Saved Scenarios ({savedScenarios.length})
            </h3>
          </div>
          <div className="divide-y divide-[var(--border-subtle)] pt-1">
            {savedScenarios.slice(0, 4).map((sc) => {
              const typeMeta = getScenarioTypeMeta(sc.scenarioType);
              return (
                <div key={sc.id} className="flex items-center justify-between py-2.5 text-xs">
                  <div className="min-w-0 flex-1 pr-4">
                    <div className="flex items-center gap-2">
                      <span className="truncate font-semibold text-[var(--text-primary)]">{sc.title}</span>
                      <span className="rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10px] text-[var(--text-secondary)]">
                        {typeMeta.shortLabel}
                      </span>
                    </div>
                    {sc.description && (
                      <p className="mt-0.5 truncate text-[11px] text-[var(--text-muted)]">{sc.description}</p>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-3">
                    <div className="text-right">
                      <div className="font-mono-tabular text-[11px] font-semibold text-[var(--text-primary)]">
                        {sc.results.metrics.memory.proposedUsagePercent !== null
                          ? `${sc.results.metrics.memory.proposedUsagePercent.toFixed(1)}% RAM`
                          : 'RAM n/a'}
                      </div>
                      <div className="font-mono-tabular text-[10px] text-[var(--status-success)]">
                        {sc.results.metrics.memory.estimatedReclaimableBytesMax > 0
                          ? `Up to ${formatBytes(sc.results.metrics.memory.estimatedReclaimableBytesMax)}`
                          : '—'}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onLoadScenario(sc)}
                      className="cursor-pointer rounded border border-[var(--border-default)] bg-[var(--bg-elevated)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-primary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-secondary)]"
                    >
                      View
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
