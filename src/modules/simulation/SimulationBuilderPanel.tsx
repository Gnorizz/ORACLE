import React, { useState, useEffect } from 'react';
import {
  AlertTriangle,
  Cpu,
  HardDrive,
  Layers,
  Play,
  Power,
  RotateCcw,
  ShieldAlert,
} from 'lucide-react';
import type {
  SimulationBaselineSnapshot,
  SimulationScenarioInputs,
  SimulationScenarioType,
} from '../../types/oracle';
import { formatBytes, getScenarioTypeMeta } from './simulationUtils';

interface SimulationBuilderPanelProps {
  baseline: SimulationBaselineSnapshot | null;
  initialType?: SimulationScenarioType;
  initialInputs?: SimulationScenarioInputs | null;
  onRunSimulation: (title: string, description: string, inputs: SimulationScenarioInputs) => void;
  isLoading: boolean;
}

const SCENARIO_TYPES: SimulationScenarioType[] = [
  'startup',
  'process',
  'storage',
  'hardware',
  'custom',
];

export function SimulationBuilderPanel({
  baseline,
  initialType = 'startup',
  initialInputs,
  onRunSimulation,
  isLoading,
}: SimulationBuilderPanelProps): React.ReactElement {
  const [scenarioType, setScenarioType] = useState<SimulationScenarioType>(initialType);
  const [scenarioTitle, setScenarioTitle] = useState('Startup Simulation');
  const [scenarioDescription, setScenarioDescription] = useState('');

  // Startup scenario state
  const [disableEntryIds, setDisableEntryIds] = useState<string[]>([]);

  // Process scenario state
  const [targetPids, setTargetPids] = useState<number[]>([]);

  // Storage scenario state
  const [targetVolume, setTargetVolume] = useState<string>('');
  const [storageOperation, setStorageOperation] = useState<'free-space' | 'move-files'>('free-space');
  const [storageAmountGb, setStorageAmountGb] = useState<number>(20);
  const [destinationVolume, setDestinationVolume] = useState<string>('');

  // Hardware scenario state
  const [targetRamGb, setTargetRamGb] = useState<number>(32);
  const [targetDiskGb, setTargetDiskGb] = useState<number>(1000);

  const startupEntries = baseline?.startup.entries ?? [];
  const topProcesses = baseline?.processes.topProcesses ?? [];
  const storageVolumes = baseline?.storage.volumes ?? [];

  useEffect(() => {
    setScenarioType(initialType);
    const meta = getScenarioTypeMeta(initialType);
    setScenarioTitle(`${meta.shortLabel} Simulation`);

    if (initialInputs) {
      if (initialInputs.startup?.disableEntryIds) {
        setDisableEntryIds(initialInputs.startup.disableEntryIds);
      }
      if (initialInputs.process?.targetPids) {
        setTargetPids(initialInputs.process.targetPids);
      }
      if (initialInputs.storage) {
        setTargetVolume(initialInputs.storage.targetVolume);
        setStorageOperation(initialInputs.storage.operation);
        if (initialInputs.storage.operation === 'free-space' && initialInputs.storage.freeBytes !== undefined) {
          setStorageAmountGb(Math.max(1, Math.round(initialInputs.storage.freeBytes / 1024 ** 3)));
        }
        if (initialInputs.storage.operation === 'move-files') {
          if (initialInputs.storage.destinationVolume) {
            setDestinationVolume(initialInputs.storage.destinationVolume);
          }
          if (initialInputs.storage.moveBytes !== undefined) {
            setStorageAmountGb(Math.max(1, Math.round(initialInputs.storage.moveBytes / 1024 ** 3)));
          }
        }
      }
      if (initialInputs.hardware) {
        if (initialInputs.hardware.targetMemoryBytes) {
          setTargetRamGb(Math.round(initialInputs.hardware.targetMemoryBytes / 1024 ** 3));
        }
        if (initialInputs.hardware.targetPrimaryStorageBytes) {
          setTargetDiskGb(Math.round(initialInputs.hardware.targetPrimaryStorageBytes / 1024 ** 3));
        }
      }
    }
  }, [initialType, initialInputs]);

  useEffect(() => {
    if (storageVolumes.length === 0) return;
    if (!targetVolume || !storageVolumes.some((v) => v.mount === targetVolume)) {
      const primary = storageVolumes.find((v) => v.isSystem) ?? storageVolumes[0];
      setTargetVolume(primary.mount);
    }
    const other = storageVolumes.find((v) => v.mount !== targetVolume);
    if (other && (!destinationVolume || destinationVolume === targetVolume)) {
      setDestinationVolume(other.mount);
    }
  }, [storageVolumes, targetVolume, destinationVolume]);

  const handleToggleStartup = (id: string) => {
    setDisableEntryIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleSelectAllHighImpactStartup = () => {
    const highImpactIds = startupEntries
      .filter((e) => e.enabled && /high/i.test(e.impactNote))
      .map((e) => e.id);
    setDisableEntryIds((prev) => Array.from(new Set([...prev, ...highImpactIds])));
  };

  const handleToggleProcess = (pid: number) => {
    setTargetPids((prev) =>
      prev.includes(pid) ? prev.filter((item) => item !== pid) : [...prev, pid]
    );
  };

  const handleSelectNonProtectedProcesses = () => {
    const safePids = topProcesses.filter((p) => !p.isCritical).map((p) => p.pid);
    setTargetPids((prev) => Array.from(new Set([...prev, ...safePids])));
  };

  const handleReset = () => {
    setDisableEntryIds([]);
    setTargetPids([]);
    setStorageAmountGb(20);
    setTargetRamGb(32);
    setTargetDiskGb(1000);
  };

  const handleRun = () => {
    const inputs: SimulationScenarioInputs = {
      scenarioType,
    };

    if (scenarioType === 'startup' || scenarioType === 'custom') {
      inputs.startup = {
        disableEntryIds,
      };
    }

    if (scenarioType === 'process' || scenarioType === 'custom') {
      inputs.process = {
        targetPids,
      };
    }

    if ((scenarioType === 'storage' || scenarioType === 'custom') && targetVolume) {
      const bytes = Math.max(0, Math.round(storageAmountGb * 1024 ** 3));
      inputs.storage =
        storageOperation === 'free-space'
          ? {
              operation: 'free-space',
              targetVolume,
              freeBytes: bytes,
            }
          : {
              operation: 'move-files',
              targetVolume,
              destinationVolume,
              moveBytes: bytes,
            };
    }

    if (scenarioType === 'hardware' || scenarioType === 'custom') {
      inputs.hardware = {
        targetMemoryBytes: Math.round(targetRamGb * 1024 ** 3),
        targetPrimaryStorageBytes: Math.round(targetDiskGb * 1024 ** 3),
      };
    }

    onRunSimulation(scenarioTitle.trim() || 'Untitled Simulation', scenarioDescription.trim(), inputs);
  };

  const selectedTargetVolume = storageVolumes.find((v) => v.mount === targetVolume);
  const selectedDestVolume = storageVolumes.find((v) => v.mount === destinationVolume);
  const storageAmountBytes = storageAmountGb * 1024 ** 3;
  const moveExceedsDest =
    storageOperation === 'move-files' &&
    Boolean(selectedDestVolume) &&
    selectedDestVolume!.freeBytes < storageAmountBytes;

  return (
    <div className="space-y-6">
      {/* Scenario Type Switcher Tabs */}
      <div className="flex flex-wrap gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-2">
        {SCENARIO_TYPES.map((type) => {
          const meta = getScenarioTypeMeta(type);
          const active = scenarioType === type;
          return (
            <button
              key={type}
              type="button"
              onClick={() => {
                setScenarioType(type);
                setScenarioTitle(`${meta.shortLabel} Simulation`);
              }}
              className={`flex cursor-pointer items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-medium transition-colors ${
                active
                  ? 'bg-[var(--accent)] text-[var(--accent-contrast)]'
                  : 'bg-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]'
              }`}
            >
              {type === 'startup' && <Power className="h-3.5 w-3.5" />}
              {type === 'process' && <Cpu className="h-3.5 w-3.5" />}
              {type === 'storage' && <HardDrive className="h-3.5 w-3.5" />}
              {(type === 'hardware' || type === 'custom') && <Layers className="h-3.5 w-3.5" />}
              <span>{meta.shortLabel}</span>
            </button>
          );
        })}
      </div>

      {/* Scenario Title & Description */}
      <div className="grid grid-cols-1 gap-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 sm:grid-cols-2">
        <div>
          <label htmlFor="sim-title" className="mb-1 block text-xs font-medium text-[var(--text-muted)]">
            Scenario Name
          </label>
          <input
            id="sim-title"
            type="text"
            value={scenarioTitle}
            onChange={(e) => setScenarioTitle(e.target.value)}
            maxLength={120}
            placeholder="e.g., Clean Startup Profile"
            className="w-full rounded-md border border-[var(--border-default)] bg-[var(--bg-elevated)] px-3 py-1.5 text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
          />
        </div>
        <div>
          <label htmlFor="sim-desc" className="mb-1 block text-xs font-medium text-[var(--text-muted)]">
            Notes / Assumptions (Optional)
          </label>
          <input
            id="sim-desc"
            type="text"
            value={scenarioDescription}
            onChange={(e) => setScenarioDescription(e.target.value)}
            maxLength={400}
            placeholder="Describe what change you are evaluating"
            className="w-full rounded-md border border-[var(--border-default)] bg-[var(--bg-elevated)] px-3 py-1.5 text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
          />
        </div>
      </div>

      {/* 1. STARTUP OPTIMISATION */}
      {(scenarioType === 'startup' || scenarioType === 'custom') && (
        <div className="space-y-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-5">
          <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-2">
            <div>
              <h3 className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
                <Power className="h-4 w-4 text-[var(--accent)]" />
                Startup Sign-in Entries to Disable
              </h3>
              <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                Select discovered entries to model disabling at Windows sign-in.
              </p>
            </div>
            <button
              type="button"
              disabled={startupEntries.length === 0}
              onClick={handleSelectAllHighImpactStartup}
              className="cursor-pointer rounded border border-[var(--status-warning)]/35 bg-[var(--status-warning)]/10 px-2.5 py-1 text-xs font-medium text-[var(--status-warning)] transition-colors hover:bg-[var(--status-warning)]/20 disabled:cursor-not-allowed disabled:opacity-40"
            >
              Select High-Impact
            </button>
          </div>

          {startupEntries.length === 0 ? (
            <p className="py-4 text-center text-xs text-[var(--text-muted)]">
              No startup entries available in the current baseline snapshot.
            </p>
          ) : (
            <div className="oracle-scroll max-h-64 space-y-2 overflow-y-auto pr-1">
              {startupEntries.map((entry) => {
                const checked = disableEntryIds.includes(entry.id);
                const isHigh = /high/i.test(entry.impactNote);
                return (
                  <label
                    key={entry.id}
                    className={`flex cursor-pointer items-center justify-between rounded-lg border p-3 transition-colors ${
                      checked
                        ? 'border-[var(--accent)]/60 bg-[var(--accent-soft)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:border-[var(--border-default)]'
                    }`}
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-3">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => handleToggleStartup(entry.id)}
                        className="cursor-pointer rounded border-[var(--border-default)] accent-[var(--accent)]"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="truncate text-xs font-semibold text-[var(--text-primary)]">
                            {entry.name}
                          </span>
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                              isHigh
                                ? 'bg-[var(--status-error)]/15 text-[var(--status-error)]'
                                : 'bg-[var(--bg-card)] text-[var(--text-secondary)]'
                            }`}
                          >
                            {entry.impactNote}
                          </span>
                        </div>
                        <p className="mt-0.5 truncate text-[11px] text-[var(--text-muted)]">
                          {entry.publisher ?? 'Unknown publisher'} &bull; {entry.scope}
                        </p>
                      </div>
                    </div>
                    <div className="shrink-0 pl-3 text-right">
                      <span className="font-mono-tabular text-xs font-medium text-[var(--text-secondary)]">
                        {entry.currentMemoryBytes !== null
                          ? formatBytes(entry.currentMemoryBytes)
                          : 'Unmeasured'}
                      </span>
                    </div>
                  </label>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* 2. PROCESS REDUCTION */}
      {(scenarioType === 'process' || scenarioType === 'custom') && (
        <div className="space-y-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-5">
          <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-2">
            <div>
              <h3 className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
                <Cpu className="h-4 w-4 text-[var(--accent)]" />
                Running Processes to Model Closing
              </h3>
              <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                Models working-set memory reclaim band (65%–90%) without terminating any process.
              </p>
            </div>
            <button
              type="button"
              disabled={topProcesses.length === 0}
              onClick={handleSelectNonProtectedProcesses}
              className="cursor-pointer rounded border border-[var(--border-default)] bg-[var(--bg-elevated)] px-2.5 py-1 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] disabled:cursor-not-allowed disabled:opacity-40"
            >
              Select Non-Protected
            </button>
          </div>

          {topProcesses.length === 0 ? (
            <p className="py-4 text-center text-xs text-[var(--text-muted)]">
              No running processes available in the current baseline snapshot.
            </p>
          ) : (
            <div className="oracle-scroll max-h-64 space-y-2 overflow-y-auto pr-1">
              {topProcesses.map((proc) => {
                const checked = targetPids.includes(proc.pid);
                return (
                  <label
                    key={proc.pid}
                    className={`flex cursor-pointer items-center justify-between rounded-lg border p-3 transition-colors ${
                      checked
                        ? 'border-[var(--accent)]/60 bg-[var(--accent-soft)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:border-[var(--border-default)]'
                    }`}
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-3">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => handleToggleProcess(proc.pid)}
                        className="cursor-pointer rounded border-[var(--border-default)] accent-[var(--accent)]"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="truncate text-xs font-semibold text-[var(--text-primary)]">
                            {proc.name}
                          </span>
                          <span className="font-mono-tabular text-[10px] text-[var(--text-muted)]">
                            PID {proc.pid}
                          </span>
                          {proc.isCritical && (
                            <span className="flex items-center gap-1 rounded bg-[var(--status-error)]/15 px-1.5 py-0.5 text-[10px] font-semibold text-[var(--status-error)]">
                              <ShieldAlert className="h-3 w-3" /> Protected
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 truncate text-[11px] text-[var(--text-muted)]">
                          CPU:{' '}
                          {proc.cpuUsagePercent !== null
                            ? `${proc.cpuUsagePercent.toFixed(1)}%`
                            : 'Unmeasured'}
                        </p>
                      </div>
                    </div>
                    <div className="shrink-0 pl-3 text-right">
                      <span className="font-mono-tabular text-xs font-medium text-[var(--text-secondary)]">
                        {formatBytes(proc.workingSetBytes)} WS
                      </span>
                    </div>
                  </label>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* 3. STORAGE RECLAIM / MOVE */}
      {(scenarioType === 'storage' || scenarioType === 'custom') && (
        <div className="space-y-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-5">
          <div className="border-b border-[var(--border-subtle)] pb-2">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
              <HardDrive className="h-4 w-4 text-[var(--accent)]" />
              Storage Reclaim &amp; Volume Headroom
            </h3>
            <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
              Simulates freeing space or moving data between discovered volumes with 85% threshold checks.
            </p>
          </div>

          {storageVolumes.length === 0 ? (
            <p className="py-4 text-center text-xs text-[var(--text-muted)]">
              No storage volumes available in the current baseline snapshot.
            </p>
          ) : (
            <>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="sim-target-vol" className="mb-1 block text-xs font-medium text-[var(--text-muted)]">
                    Target Volume
                  </label>
                  <select
                    id="sim-target-vol"
                    value={targetVolume}
                    onChange={(e) => setTargetVolume(e.target.value)}
                    className="w-full cursor-pointer rounded-md border border-[var(--border-default)] bg-[var(--bg-elevated)] px-3 py-1.5 text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                  >
                    {storageVolumes.map((vol) => (
                      <option key={vol.mount} value={vol.mount}>
                        {vol.mount} ({vol.label}) — {formatBytes(vol.freeBytes)} free / {formatBytes(vol.totalBytes)} ({vol.usagePercent.toFixed(1)}%)
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="sim-storage-op" className="mb-1 block text-xs font-medium text-[var(--text-muted)]">
                    Simulation Mode
                  </label>
                  <select
                    id="sim-storage-op"
                    value={storageOperation}
                    onChange={(e) =>
                      setStorageOperation(e.target.value as 'free-space' | 'move-files')
                    }
                    className="w-full cursor-pointer rounded-md border border-[var(--border-default)] bg-[var(--bg-elevated)] px-3 py-1.5 text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                  >
                    <option value="free-space">Free Space (Temp / Cache Cleanup)</option>
                    <option value="move-files" disabled={storageVolumes.length < 2}>
                      Move Data to Another Volume
                    </option>
                  </select>
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-[var(--text-secondary)]">
                    Amount to Model Reclaiming / Moving
                  </span>
                  <span className="font-mono-tabular font-bold text-[var(--text-primary)]">
                    {storageAmountGb} GB
                  </span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={Math.max(
                    10,
                    Math.round((selectedTargetVolume?.usedBytes ?? 100 * 1024 ** 3) / 1024 ** 3)
                  )}
                  value={storageAmountGb}
                  onChange={(e) => setStorageAmountGb(Number(e.target.value))}
                  className="w-full cursor-pointer accent-[var(--accent)]"
                />
              </div>

              {storageOperation === 'move-files' && storageVolumes.length >= 2 && (
                <div>
                  <label htmlFor="sim-dest-vol" className="mb-1 block text-xs font-medium text-[var(--text-muted)]">
                    Destination Volume
                  </label>
                  <select
                    id="sim-dest-vol"
                    value={destinationVolume}
                    onChange={(e) => setDestinationVolume(e.target.value)}
                    className="w-full cursor-pointer rounded-md border border-[var(--border-default)] bg-[var(--bg-elevated)] px-3 py-1.5 text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                  >
                    {storageVolumes
                      .filter((v) => v.mount !== targetVolume)
                      .map((vol) => (
                        <option key={vol.mount} value={vol.mount}>
                          {vol.mount} ({vol.label}) — {formatBytes(vol.freeBytes)} free
                        </option>
                      ))}
                  </select>
                  {moveExceedsDest && (
                    <p className="mt-1 flex items-center gap-1 text-[11px] text-[var(--status-error)]">
                      <AlertTriangle className="h-3 w-3" /> Destination volume has insufficient free space.
                    </p>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* 4. HARDWARE CAPACITY EXPANSION */}
      {(scenarioType === 'hardware' || scenarioType === 'custom') && (
        <div className="space-y-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-5">
          <div className="border-b border-[var(--border-subtle)] pb-2">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
              <Layers className="h-4 w-4 text-[var(--accent)]" />
              Hypothetical Hardware Capacity Model
            </h3>
            <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
              Theoretical memory or primary storage expansion. Hardware upgrades require physical installation.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <span className="mb-2 block text-xs font-medium text-[var(--text-muted)]">
                Target System RAM
              </span>
              <div className="flex flex-wrap gap-2">
                {[16, 32, 64, 128].map((ram) => (
                  <button
                    key={ram}
                    type="button"
                    onClick={() => setTargetRamGb(ram)}
                    className={`cursor-pointer rounded-lg px-3 py-1.5 font-mono-tabular text-xs font-medium transition-colors ${
                      targetRamGb === ram
                        ? 'bg-[var(--accent)] text-[var(--accent-contrast)]'
                        : 'border border-[var(--border-default)] bg-[var(--bg-elevated)] text-[var(--text-primary)] hover:border-[var(--border-strong)]'
                    }`}
                  >
                    {ram} GB
                  </button>
                ))}
              </div>
            </div>

            <div>
              <span className="mb-2 block text-xs font-medium text-[var(--text-muted)]">
                Target Primary Volume Capacity
              </span>
              <div className="flex flex-wrap gap-2">
                {[512, 1000, 2000, 4000].map((disk) => (
                  <button
                    key={disk}
                    type="button"
                    onClick={() => setTargetDiskGb(disk)}
                    className={`cursor-pointer rounded-lg px-3 py-1.5 font-mono-tabular text-xs font-medium transition-colors ${
                      targetDiskGb === disk
                        ? 'bg-[var(--accent)] text-[var(--accent-contrast)]'
                        : 'border border-[var(--border-default)] bg-[var(--bg-elevated)] text-[var(--text-primary)] hover:border-[var(--border-strong)]'
                    }`}
                  >
                    {disk >= 1000 ? `${disk / 1000} TB` : `${disk} GB`}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Action Footer */}
      <div className="flex items-center justify-between rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4">
        <button
          type="button"
          onClick={handleReset}
          className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--border-default)] bg-[var(--bg-elevated)] px-3 py-2 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          Reset Parameters
        </button>

        <button
          type="button"
          onClick={handleRun}
          disabled={isLoading}
          className="flex cursor-pointer items-center gap-2 rounded-lg bg-[var(--accent)] px-5 py-2 text-xs font-semibold text-[var(--accent-contrast)] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Play className="h-3.5 w-3.5 fill-current" />
          {isLoading ? 'Running simulation...' : 'Run Simulation'}
        </button>
      </div>
    </div>
  );
}
