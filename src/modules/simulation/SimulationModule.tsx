import React, { useState, useEffect, useCallback } from 'react';
import {
  BookmarkCheck,
  CheckSquare,
  Clock,
  Layers,
  RefreshCw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Square,
  Trash2,
} from 'lucide-react';
import { useOracle } from '../../app/providers/OracleProvider';
import { oracleClient } from '../../services/oracleClient';
import type {
  SimulationBaselineSnapshot,
  SimulationComparisonResult,
  SimulationModelOutputs,
  SimulationScenarioInputs,
  SimulationScenarioRecord,
  SimulationScenarioType,
} from '../../types/oracle';
import { SimulationOverviewPanel } from './SimulationOverviewPanel';
import { SimulationBuilderPanel } from './SimulationBuilderPanel';
import { SimulationResultsPanel } from './SimulationResultsPanel';
import { SimulationCompareModal } from './SimulationCompareModal';
import { formatBytes, formatPercent, getScenarioTypeMeta } from './simulationUtils';

type ActiveTab = 'studio' | 'saved';

export function SimulationModule(): React.ReactElement {
  const { simulationNavContext, clearSimulationNavContext, navigate, showToast } = useOracle();

  const [activeTab, setActiveTab] = useState<ActiveTab>('studio');
  const [studioSubView, setStudioSubView] = useState<'overview' | 'builder' | 'results'>('overview');

  const [baseline, setBaseline] = useState<SimulationBaselineSnapshot | null>(null);
  const [baselineLoading, setBaselineLoading] = useState(true);
  const [baselineError, setBaselineError] = useState<string | null>(null);

  const [savedScenarios, setSavedScenarios] = useState<SimulationScenarioRecord[]>([]);
  const [savedLoading, setSavedLoading] = useState(false);

  // Active Simulation Studio State
  const [activeScenarioId, setActiveScenarioId] = useState<string | null>(null);
  const [activeScenarioTitle, setActiveScenarioTitle] = useState('Startup Simulation');
  const [activeScenarioDesc, setActiveScenarioDesc] = useState('');
  const [activeScenarioType, setActiveScenarioType] = useState<SimulationScenarioType>('startup');
  const [builderInputs, setBuilderInputs] = useState<SimulationScenarioInputs | null>(null);
  const [currentOutputs, setCurrentOutputs] = useState<SimulationModelOutputs | null>(null);
  const [isSimulating, setIsSimulating] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  // Saved Scenarios Search & Selection for Comparison
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedScenarioIds, setSelectedScenarioIds] = useState<string[]>([]);
  const [comparisonModalResult, setComparisonModalResult] = useState<SimulationComparisonResult | null>(null);

  const loadBaseline = useCallback(async (forceRefresh = false) => {
    setBaselineLoading(true);
    setBaselineError(null);
    try {
      const snap = await oracleClient.simulationChamber.getBaseline(forceRefresh);
      setBaseline(snap);
    } catch (err) {
      setBaselineError(err instanceof Error ? err.message : 'Failed to load system baseline.');
    } finally {
      setBaselineLoading(false);
    }
  }, []);

  const loadSavedScenarios = useCallback(async () => {
    setSavedLoading(true);
    try {
      const list = await oracleClient.simulationChamber.listScenarios(100);
      setSavedScenarios(list);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to load saved scenarios.', 'error');
    } finally {
      setSavedLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    void loadBaseline();
    void loadSavedScenarios();
  }, [loadBaseline, loadSavedScenarios]);

  useEffect(() => {
    if (!simulationNavContext) return;

    const nextType = simulationNavContext.scenarioType ?? 'startup';
    setActiveScenarioType(nextType);
    setActiveScenarioId(null);

    const inputs: SimulationScenarioInputs = {
      scenarioType: nextType,
      startup: simulationNavContext.startup,
      process: simulationNavContext.process,
      storage: simulationNavContext.storage,
      hardware: simulationNavContext.hardware,
    };
    setBuilderInputs(inputs);

    const title =
      simulationNavContext.presetScenarioName ??
      `${getScenarioTypeMeta(nextType).shortLabel} Simulation`;
    setActiveScenarioTitle(title);

    const shouldAutoRun = Boolean(
      simulationNavContext.startup?.disableEntryIds?.length ||
        simulationNavContext.process?.targetPids?.length ||
        (simulationNavContext.storage &&
          (simulationNavContext.storage.freeBytes !== undefined ||
            simulationNavContext.storage.moveBytes !== undefined))
    );

    if (shouldAutoRun) {
      void (async () => {
        setIsSimulating(true);
        try {
          const res = await oracleClient.simulationChamber.runSimulation(inputs);
          setCurrentOutputs(res);
          setStudioSubView('results');
        } catch (err) {
          showToast(err instanceof Error ? err.message : 'Simulation failed.', 'error');
          setStudioSubView('builder');
        } finally {
          setIsSimulating(false);
        }
      })();
    } else {
      setStudioSubView('builder');
    }

    clearSimulationNavContext();
  }, [simulationNavContext, clearSimulationNavContext, showToast]);

  const handleRunSimulation = async (
    title: string,
    desc: string,
    inputs: SimulationScenarioInputs
  ) => {
    setIsSimulating(true);
    setActiveScenarioId(null);
    setActiveScenarioTitle(title);
    setActiveScenarioDesc(desc);
    setActiveScenarioType(inputs.scenarioType);
    setBuilderInputs(inputs);
    try {
      const outputs = await oracleClient.simulationChamber.runSimulation(inputs);
      setCurrentOutputs(outputs);
      setStudioSubView('results');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Simulation failed.', 'error');
    } finally {
      setIsSimulating(false);
    }
  };

  const handleSaveScenario = async (
    title: string,
    description: string
  ): Promise<SimulationScenarioRecord> => {
    if (!builderInputs) throw new Error('No active simulation inputs to save.');
    setIsSaving(true);
    try {
      const saved = await oracleClient.simulationChamber.saveScenario({
        title,
        description: description || undefined,
        inputs: builderInputs,
      });
      setActiveScenarioId(saved.id);
      setActiveScenarioTitle(saved.title);
      setActiveScenarioDesc(saved.description);
      await loadSavedScenarios();
      showToast('Scenario saved.', 'success');
      return saved;
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteScenario = async (id: string) => {
    try {
      await oracleClient.simulationChamber.deleteScenario(id);
      setSelectedScenarioIds((prev) => prev.filter((i) => i !== id));
      if (activeScenarioId === id) setActiveScenarioId(null);
      await loadSavedScenarios();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to delete scenario.', 'error');
    }
  };

  const handleSelectPreset = (type: SimulationScenarioType) => {
    setActiveScenarioType(type);
    setBuilderInputs({ scenarioType: type });
    setStudioSubView('builder');
  };

  const handleLoadSavedScenario = (sc: SimulationScenarioRecord) => {
    setActiveScenarioId(sc.id);
    setActiveScenarioTitle(sc.title);
    setActiveScenarioDesc(sc.description);
    setActiveScenarioType(sc.scenarioType);
    setBuilderInputs(sc.inputs);
    setCurrentOutputs(sc.results);
    setActiveTab('studio');
    setStudioSubView('results');
  };

  const handleCompare = async (ids: string[]) => {
    if (ids.length < 2) return;
    try {
      const res = await oracleClient.simulationChamber.compareScenarios({
        scenarioIds: ids,
      });
      setComparisonModalResult(res);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Comparison failed.', 'error');
    }
  };

  const handleToggleSelectScenario = (id: string) => {
    setSelectedScenarioIds((prev) =>
      prev.includes(id) ? prev.filter((i) => i !== id) : prev.length < 4 ? [...prev, id] : prev
    );
  };

  const handleRequestAiExplanation = async (scenarioId: string) => {
    return oracleClient.simulationChamber.explainWithAi({
      scenarioId,
    });
  };

  const filteredSaved = savedScenarios.filter((sc) => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    return sc.title.toLowerCase().includes(q) || sc.scenarioType.toLowerCase().includes(q);
  });

  return (
    <div className="mx-auto w-full max-w-[1360px] space-y-6 p-6 lg:p-8">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-xl font-bold tracking-tight text-[var(--text-primary)]">
              Simulation Chamber
            </h1>
            <span className="inline-flex items-center gap-1.5 rounded border border-[var(--status-success)]/30 bg-[var(--status-success)]/10 px-2 py-0.5 text-[11px] font-medium text-[var(--status-success)]">
              <ShieldCheck className="h-3.5 w-3.5" />
              Non-Executing
            </span>
          </div>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            Explore what-if scenarios without modifying Windows processes, startup entries, or disks.
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => void loadBaseline(true)}
            disabled={baselineLoading}
            className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--border-default)] bg-[var(--bg-elevated)] px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${baselineLoading ? 'animate-spin' : ''}`} />
            <span>Refresh Baseline</span>
          </button>
        </div>
      </div>

      {/* Main Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-2">
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('studio')}
            className={`flex cursor-pointer items-center gap-2 border-b-2 px-3.5 py-2 text-xs font-semibold transition-colors ${
              activeTab === 'studio'
                ? 'border-[var(--accent)] text-[var(--accent)]'
                : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <SlidersHorizontal className="h-4 w-4" />
            <span>Simulation Studio</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('saved')}
            className={`flex cursor-pointer items-center gap-2 border-b-2 px-3.5 py-2 text-xs font-semibold transition-colors ${
              activeTab === 'saved'
                ? 'border-[var(--accent)] text-[var(--accent)]'
                : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <BookmarkCheck className="h-4 w-4" />
            <span>Saved Scenarios ({savedScenarios.length})</span>
          </button>
        </div>

        {activeTab === 'studio' && (
          <div className="flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] p-1 text-xs">
            <button
              type="button"
              onClick={() => setStudioSubView('overview')}
              className={`cursor-pointer rounded px-2.5 py-1 text-[11px] font-medium transition-colors ${
                studioSubView === 'overview'
                  ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              Overview
            </button>
            <button
              type="button"
              onClick={() => setStudioSubView('builder')}
              className={`cursor-pointer rounded px-2.5 py-1 text-[11px] font-medium transition-colors ${
                studioSubView === 'builder'
                  ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              Builder
            </button>
            {currentOutputs && (
              <button
                type="button"
                onClick={() => setStudioSubView('results')}
                className={`cursor-pointer rounded px-2.5 py-1 text-[11px] font-medium transition-colors ${
                  studioSubView === 'results'
                    ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                Results
              </button>
            )}
          </div>
        )}
      </div>

      {baselineError && (
        <div className="rounded-lg border border-[var(--status-error)]/35 bg-[var(--status-error)]/10 p-3.5 text-xs text-[var(--status-error)]">
          Baseline Error: {baselineError}
        </div>
      )}

      {/* TAB 1: STUDIO */}
      {activeTab === 'studio' && (
        <>
          {studioSubView === 'overview' && (
            <SimulationOverviewPanel
              baseline={baseline}
              savedScenarios={savedScenarios}
              onSelectPreset={handleSelectPreset}
              onOpenBuilder={() => setStudioSubView('builder')}
              onLoadScenario={handleLoadSavedScenario}
            />
          )}

          {studioSubView === 'builder' && (
            <SimulationBuilderPanel
              baseline={baseline}
              initialType={activeScenarioType}
              initialInputs={builderInputs}
              onRunSimulation={handleRunSimulation}
              isLoading={isSimulating}
            />
          )}

          {studioSubView === 'results' && currentOutputs && (
            <SimulationResultsPanel
              outputs={currentOutputs}
              scenarioType={activeScenarioType}
              scenarioTitle={activeScenarioTitle}
              scenarioDescription={activeScenarioDesc}
              savedScenarioId={activeScenarioId}
              onSaveScenario={handleSaveScenario}
              onHandOffToCommandArchitect={() => {
                navigate('oracle-ai');
              }}
              onRequestAiExplanation={handleRequestAiExplanation}
              onBackToBuilder={() => setStudioSubView('builder')}
              isSaving={isSaving}
            />
          )}
        </>
      )}

      {/* TAB 2: SAVED SCENARIOS */}
      {activeTab === 'saved' && (
        <div className="space-y-4">
          <div className="flex flex-col justify-between gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 sm:flex-row sm:items-center">
            <div className="relative max-w-sm flex-1">
              <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-[var(--text-muted)]" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search saved scenarios..."
                className="w-full rounded-md border border-[var(--border-default)] bg-[var(--bg-elevated)] py-1.5 pl-9 pr-3 text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
              />
            </div>

            <div className="flex items-center gap-2">
              <span className="text-xs text-[var(--text-muted)]">
                Selected: {selectedScenarioIds.length} / 4
              </span>
              <button
                type="button"
                onClick={() => void handleCompare(selectedScenarioIds)}
                disabled={selectedScenarioIds.length < 2}
                className="flex cursor-pointer items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3 py-1.5 text-xs font-semibold text-[var(--accent-contrast)] disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Layers className="h-3.5 w-3.5" />
                <span>Compare Matrix</span>
              </button>
            </div>
          </div>

          {filteredSaved.length === 0 ? (
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-12 text-center text-xs text-[var(--text-muted)]">
              {savedLoading
                ? 'Loading scenarios...'
                : 'No saved scenarios found. Run a simulation in the Studio and click "Save Scenario".'}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {filteredSaved.map((sc) => {
                const isSelected = selectedScenarioIds.includes(sc.id);
                const mem = sc.results.metrics.memory;
                return (
                  <div
                    key={sc.id}
                    className={`rounded-xl border p-5 transition-colors ${
                      isSelected
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-card)] hover:border-[var(--border-default)]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex min-w-0 flex-1 items-start gap-2.5">
                        <button
                          type="button"
                          onClick={() => handleToggleSelectScenario(sc.id)}
                          aria-label={isSelected ? 'Deselect scenario' : 'Select scenario for comparison'}
                          className="mt-0.5 cursor-pointer text-[var(--text-muted)] hover:text-[var(--accent)]"
                        >
                          {isSelected ? (
                            <CheckSquare className="h-4 w-4 text-[var(--accent)]" />
                          ) : (
                            <Square className="h-4 w-4" />
                          )}
                        </button>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="truncate text-sm font-bold text-[var(--text-primary)]">
                              {sc.title}
                            </span>
                            <span className="rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10px] uppercase text-[var(--text-secondary)]">
                              {sc.scenarioType}
                            </span>
                          </div>
                          {sc.description && (
                            <p className="mt-1 line-clamp-2 text-xs text-[var(--text-muted)]">
                              {sc.description}
                            </p>
                          )}
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => void handleDeleteScenario(sc.id)}
                        aria-label="Delete scenario"
                        className="cursor-pointer rounded p-1 text-[var(--text-muted)] hover:bg-[var(--status-error)]/10 hover:text-[var(--status-error)]"
                        title="Delete scenario"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    <div className="mt-4 grid grid-cols-3 gap-2 border-t border-[var(--border-subtle)] pt-3 text-xs">
                      <div>
                        <span className="block text-[10px] text-[var(--text-muted)]">Projected RAM</span>
                        <span className="font-mono-tabular font-bold text-[var(--text-primary)]">
                          {formatPercent(mem.proposedUsagePercent)}
                        </span>
                      </div>
                      <div>
                        <span className="block text-[10px] text-[var(--text-muted)]">Reclaim Band</span>
                        <span className="font-mono-tabular font-bold text-[var(--status-success)]">
                          {mem.estimatedReclaimableBytesMax > 0
                            ? `${formatBytes(mem.estimatedReclaimableBytesMax)}`
                            : '—'}
                        </span>
                      </div>
                      <div>
                        <span className="block text-[10px] text-[var(--text-muted)]">Confidence</span>
                        <span className="font-mono-tabular font-bold text-[var(--text-primary)]">
                          {sc.results.confidence.scorePercent}%
                        </span>
                      </div>
                    </div>

                    <div className="mt-4 flex items-center justify-between border-t border-[var(--border-subtle)] pt-2 text-[11px]">
                      <span className="flex items-center gap-1 text-[var(--text-muted)]">
                        <Clock className="h-3 w-3" />
                        {new Date(sc.createdAt).toLocaleDateString()}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleLoadSavedScenario(sc)}
                        className="cursor-pointer font-semibold text-[var(--accent)] hover:underline"
                      >
                        Open &rarr;
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Comparison Modal */}
      {comparisonModalResult && (
        <SimulationCompareModal
          comparisonResult={comparisonModalResult}
          onClose={() => setComparisonModalResult(null)}
          onSelectScenario={(sc) => {
            handleLoadSavedScenario(sc);
            setComparisonModalResult(null);
          }}
        />
      )}
    </div>
  );
}
