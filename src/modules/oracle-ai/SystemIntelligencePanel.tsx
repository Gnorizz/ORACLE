import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Cpu,
  History,
  RefreshCw,
  Sparkles,
  TerminalSquare,
} from 'lucide-react';
import { useOracle } from '../../app/providers/OracleProvider';
import { oracleClient } from '../../services/oracleClient';
import type { SystemIntelligenceReport } from '../../types/oracle';
import { formatTimestamp } from '../../utils/format';

export function SystemIntelligencePanel() {
  const { isElectron, settings, navigate, openOracleAiWithContext, openBlackBoxWithContext, showToast } =
    useOracle();
  const [report, setReport] = useState<SystemIntelligenceReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [includeAi, setIncludeAi] = useState(false);

  const aiAllowed =
    isElectron &&
    settings.ai.provider !== 'none' &&
    !(settings.privacy.localOnlyMode && settings.ai.provider === 'gemini');

  const runAnalysis = useCallback(
    async (withAi: boolean) => {
      setLoading(true);
      try {
        const result = await oracleClient.systemIntelligence.analyze({
          includeAiSynthesis: withAi,
        });
        setReport(result);
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Diagnostics run failed.', 'error');
      } finally {
        setLoading(false);
      }
    },
    [showToast]
  );

  useEffect(() => {
    void runAnalysis(false);
  }, [runAnalysis]);

  const statusTone =
    report?.healthStatus === 'constrained'
      ? 'text-[var(--status-error)] border-[var(--status-error)]/40 bg-[var(--status-error)]/10'
      : report?.healthStatus === 'attention'
      ? 'text-[var(--status-warning)] border-[var(--status-warning)]/40 bg-[var(--status-warning)]/10'
      : report?.healthStatus === 'nominal'
      ? 'text-[var(--status-success)] border-[var(--status-success)]/40 bg-[var(--status-success)]/10'
      : 'text-[var(--text-secondary)] border-[var(--border-subtle)] bg-[var(--bg-secondary)]';

  return (
    <div className="space-y-6">
      {/* Header & Controls */}
      <div className="flex flex-col gap-3 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
            <Cpu className="h-4 w-4 text-[var(--accent)]" />
            <span>ORACLE System Intelligence</span>
          </h2>
          <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
            Evidence-based diagnostics across live telemetry, alerts, processes, storage, network, startup &amp; Time Machine.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
            <input
              type="checkbox"
              disabled={!aiAllowed || loading}
              checked={includeAi && aiAllowed}
              onChange={(e) => setIncludeAi(e.target.checked)}
              className="h-3.5 w-3.5 accent-[var(--accent)]"
            />
            <span>Include AI summary</span>
          </label>
          <button
            type="button"
            disabled={loading}
            onClick={() => void runAnalysis(includeAi && aiAllowed)}
            className="inline-flex items-center gap-1.5 rounded bg-[var(--accent)] px-3.5 py-2 text-xs font-medium text-[var(--accent-contrast)] hover:bg-[var(--accent-secondary)] disabled:opacity-45"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{loading ? 'Analyzing...' : 'Run diagnostics'}</span>
          </button>
        </div>
      </div>

      {/* Health Summary */}
      {report && (
        <div className={`rounded-md border p-4 ${statusTone}`}>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2">
              {report.healthStatus === 'nominal' ? (
                <CheckCircle2 className="h-4 w-4 shrink-0" />
              ) : report.healthStatus === 'insufficient-data' ? (
                <Activity className="h-4 w-4 shrink-0" />
              ) : (
                <AlertTriangle className="h-4 w-4 shrink-0" />
              )}
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">{report.headline}</h3>
            </div>
            <span className="font-mono-tabular text-[11px] opacity-85">
              Generated {formatTimestamp(report.generatedAt)}
            </span>
          </div>

          {report.overviewFacts.length > 0 && (
            <ul className="mt-3 grid grid-cols-1 gap-1.5 text-xs text-[var(--text-primary)] sm:grid-cols-2">
              {report.overviewFacts.map((fact, idx) => (
                <li key={idx} className="font-mono-tabular text-[11px]">
                  • {fact}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* Optional AI Synthesis Card */}
      {report?.aiSynthesis && (report.aiSynthesis.used || report.aiSynthesis.note) && (
        <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
              <Sparkles className="h-3.5 w-3.5 text-[var(--accent)]" />
              <span>AI Diagnostic Synthesis</span>
            </p>
            <span className="font-mono-tabular text-[11px] text-[var(--text-muted)]">
              {report.aiSynthesis.used ? `Provider: ${report.aiSynthesis.provider}` : 'Deterministic baseline'}
            </span>
          </div>
          <p className="mt-2 whitespace-pre-wrap text-xs leading-relaxed text-[var(--text-secondary)]">
            {report.aiSynthesis.text ?? report.aiSynthesis.note}
          </p>
        </div>
      )}

      {/* Findings List: Observed Facts vs Hypotheses vs Recommendations */}
      {report && report.findings.length === 0 ? (
        <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] p-8 text-center">
          <p className="text-xs font-medium text-[var(--text-primary)]">
            {report.healthStatus === 'insufficient-data'
              ? 'Insufficient live telemetry to form diagnostic findings'
              : 'No anomalies or resource bottlenecks detected across monitored subsystems'}
          </p>
          <p className="mt-1 text-[11px] text-[var(--text-secondary)]">
            {report.healthStatus === 'insufficient-data'
              ? 'Launch the Windows Electron build to evaluate live CPU, memory, storage, network, and startup signals.'
              : 'Re-run diagnostics anytime after workload changes or review historical metrics in Time Machine.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {report?.findings.map((finding) => (
            <article
              key={finding.id}
              className="flex flex-col justify-between rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] p-5"
            >
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span
                      className={`font-mono-tabular text-[10px] font-semibold uppercase ${
                        finding.severity === 'critical'
                          ? 'text-[var(--status-error)]'
                          : finding.severity === 'warning'
                          ? 'text-[var(--status-warning)]'
                          : 'text-[var(--status-success)]'
                      }`}
                    >
                      {finding.severity} · {finding.category}
                    </span>
                    <h3 className="mt-0.5 text-sm font-semibold text-[var(--text-primary)]">
                      {finding.title}
                    </h3>
                  </div>
                </div>

                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                    Observed facts
                  </p>
                  <ul className="mt-1 space-y-1 text-xs text-[var(--text-primary)]">
                    {finding.observedFacts.map((f, idx) => (
                      <li key={idx}>• {f}</li>
                    ))}
                  </ul>
                </div>

                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                    Plausible causes / hypotheses
                  </p>
                  <ul className="mt-1 space-y-1 text-xs text-[var(--text-secondary)]">
                    {finding.hypotheses.map((h, idx) => (
                      <li key={idx}>— {h}</li>
                    ))}
                  </ul>
                </div>

                <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)] p-3">
                  <p className="text-[11px] font-semibold text-[var(--accent)]">Recommendation</p>
                  <p className="mt-1 text-xs leading-relaxed text-[var(--text-primary)]">
                    {finding.recommendation}
                  </p>
                </div>
              </div>

              <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-[var(--border-subtle)] pt-3">
                <button
                  type="button"
                  onClick={() => navigate(finding.targetRoute)}
                  className="inline-flex items-center gap-1 rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--border-strong)]"
                >
                  <span>Inspect {finding.targetRoute}</span>
                  <ArrowUpRight className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const catMap: Record<
                      string,
                      Array<
                        | 'performance'
                        | 'alert'
                        | 'network'
                        | 'storage'
                        | 'startup'
                        | 'applications'
                        | 'system'
                        | 'oracle'
                      >
                    > = {
                      cpu: ['performance', 'alert'],
                      memory: ['performance', 'alert'],
                      storage: ['storage', 'alert'],
                      network: ['network'],
                      startup: ['startup'],
                      applications: ['applications'],
                      alerts: ['alert'],
                      stability: ['system', 'oracle'],
                    };
                    openBlackBoxWithContext({
                      categories: catMap[finding.category],
                      sourceRoute: 'oracle-ai',
                    });
                  }}
                  className="inline-flex items-center gap-1 rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--accent)]/60"
                >
                  <History className="h-3.5 w-3.5 text-[var(--accent)]" />
                  <span>Inspect in Black Box</span>
                </button>
                {finding.suggestedCommandPrompt && (
                  <button
                    type="button"
                    onClick={() =>
                      openOracleAiWithContext({
                        tab: 'architect',
                        prefillPrompt: finding.suggestedCommandPrompt ?? '',
                        sourceRoute: 'oracle-ai',
                      })
                    }
                    className="inline-flex items-center gap-1 rounded border border-[var(--accent)]/40 bg-[var(--accent-soft)] px-3 py-1.5 text-xs font-medium text-[var(--accent)] hover:border-[var(--accent)]"
                  >
                    <TerminalSquare className="h-3.5 w-3.5" />
                    <span>Plan in Command Architect</span>
                  </button>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
