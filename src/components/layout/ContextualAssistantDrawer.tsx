import { useEffect, useRef, useState } from 'react';
import {
  ArrowUpRight,
  ChevronDown,
  ChevronRight,
  Send,
  ShieldAlert,
  Sparkles,
  Square,
  TerminalSquare,
  X,
} from 'lucide-react';
import { useOracle } from '../../app/providers/OracleProvider';
import { oracleClient } from '../../services/oracleClient';
import type { ConversationMessage } from '../../types/oracle';
import { formatTimeOnly } from '../../utils/format';

export function ContextualAssistantDrawer() {
  const {
    assistantOpen,
    setAssistantOpen,
    activeRoute,
    settings,
    openOracleAiWithContext,
    navigate,
    buildModuleContextSnapshot,
    refreshActivity,
    showToast,
  } = useOracle();

  const [prompt, setPrompt] = useState('');
  const [includeContext, setIncludeContext] = useState(true);
  const [showContextPreview, setShowContextPreview] = useState(false);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ConversationMessage[]>([]);
  const [streamingText, setStreamingText] = useState('');
  const [activeRequestId, setActiveRequestId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);
  const activeReqRef = useRef<string | null>(null);
  activeReqRef.current = activeRequestId;

  const contextSnapshot = buildModuleContextSnapshot();
  const configured = settings.ai.provider !== 'none';
  const isLocalOnlyCloudBlock = settings.privacy.localOnlyMode && settings.ai.provider === 'gemini';

  useEffect(() => {
    const unsub = oracleClient.ai.onStreamEvent((evt) => {
      if (!activeReqRef.current || evt.requestId !== activeReqRef.current) return;
      if (evt.status === 'delta' && evt.delta) {
        setStreamingText((prev) => prev + evt.delta);
      } else if (evt.status === 'completed' || evt.status === 'error' || evt.status === 'aborted') {
        setStreamingText('');
      }
    });
    return unsub;
  }, []);

  if (!assistantOpen) return null;

  const handleStop = async () => {
    if (!activeRequestId) return;
    await oracleClient.ai.abortStream(activeRequestId);
    setActiveRequestId(null);
    setStreamingText('');
    setSubmitting(false);
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    const trimmed = prompt.trim();
    if (!trimmed || submitting) return;
    setSubmitting(true);
    setErrorText(null);
    setStreamingText('');

    const reqId =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `ctx-${Date.now()}`;
    setActiveRequestId(reqId);

    try {
      let targetConvId = conversationId;
      if (!targetConvId) {
        const created = await oracleClient.conversations.create(
          `${contextSnapshot.moduleLabel}: ${trimmed.slice(0, 32)}`
        );
        targetConvId = created.id;
        setConversationId(created.id);
      }

      const userMsg = await oracleClient.conversations.addMessage({
        conversationId: targetConvId,
        role: 'user',
        content: trimmed,
      });
      setMessages((prev) => [...prev, userMsg]);
      setPrompt('');

      const res = await oracleClient.ai.dispatchStream({
        requestId: reqId,
        conversationId: targetConvId,
        prompt: trimmed,
        stream: true,
        systemContext: includeContext
          ? {
              moduleRoute: activeRoute,
              summaryText: contextSnapshot.summaryLines.join('\n'),
            }
          : null,
      });

      const refreshed = await oracleClient.conversations.getMessages(targetConvId);
      setMessages(refreshed);
      await refreshActivity();

      if (!res.ok && !res.aborted) {
        setErrorText(res.message);
      }
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : 'Unable to complete assistant request.');
    } finally {
      setActiveRequestId(null);
      setStreamingText('');
      setSubmitting(false);
    }
  };

  return (
    <aside
      aria-label="Contextual ORACLE AI assistant"
      className="flex w-[360px] shrink-0 flex-col border-l border-[var(--border-subtle)] bg-[var(--bg-sidebar)]"
    >
      <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-4 py-3">
        <div>
          <h2 className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
            <Sparkles className="h-3.5 w-3.5 text-[var(--accent)]" />
            <span>ORACLE Assistant</span>
          </h2>
          <p className="text-[11px] text-[var(--text-muted)]">
            View: {contextSnapshot.moduleLabel}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setAssistantOpen(false)}
          aria-label="Close assistant panel"
          className="rounded p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Explicit user-controlled module context & external data disclosure */}
      <div className="border-b border-[var(--border-subtle)] bg-[var(--bg-secondary)]/70 px-4 py-2.5 text-[11px]">
        <label className="flex cursor-pointer items-center justify-between gap-2 text-[var(--text-primary)]">
          <span className="font-medium">Include {contextSnapshot.moduleLabel} context</span>
          <input
            type="checkbox"
            checked={includeContext}
            onChange={(e) => setIncludeContext(e.target.checked)}
            className="h-3.5 w-3.5 accent-[var(--accent)]"
          />
        </label>

        {includeContext && (
          <div className="mt-1.5">
            <button
              type="button"
              onClick={() => setShowContextPreview((v) => !v)}
              className="inline-flex items-center gap-1 text-[10px] text-[var(--accent)] hover:underline"
            >
              {showContextPreview ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
              <span>{showContextPreview ? 'Hide context sent to model' : 'Inspect exact context summary'}</span>
            </button>
            {showContextPreview && (
              <div className="mt-1.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-card)] p-2 font-mono-tabular text-[10px] leading-relaxed text-[var(--text-secondary)]">
                {contextSnapshot.summaryLines.map((line, i) => (
                  <p key={i}>{line}</p>
                ))}
                <p className="mt-1 text-[var(--text-muted)]">{contextSnapshot.redactionsNote}</p>
              </div>
            )}
          </div>
        )}

        {isLocalOnlyCloudBlock && (
          <div className="mt-2 flex items-start gap-1.5 rounded border border-[var(--status-warning)]/40 bg-[var(--status-warning)]/10 p-2 text-[10px] text-[var(--status-warning)]">
            <ShieldAlert className="mt-0.5 h-3 w-3 shrink-0" />
            <span>Local-only privacy mode is active. Cloud Gemini requests are blocked.</span>
          </div>
        )}

        {!isLocalOnlyCloudBlock && settings.ai.provider === 'gemini' && includeContext && (
          <p className="mt-1.5 text-[10px] text-[var(--text-muted)]">
            Approved summary text above will be sent to Google Gemini ({settings.ai.model}).
          </p>
        )}
      </div>

      {/* Live Thread / Helper Body */}
      <div className="oracle-scroll flex-1 space-y-3 overflow-y-auto p-4 text-xs">
        {messages.length === 0 && !streamingText ? (
          <div className="space-y-3">
            <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)] p-3.5">
              <p className="font-medium text-[var(--text-primary)]">
                {configured ? `Provider: ${settings.ai.provider} (${settings.ai.model})` : 'Provider not configured'}
              </p>
              <p className="mt-1.5 leading-relaxed text-[var(--text-secondary)]">
                {configured
                  ? 'Ask about metrics on this screen, diagnostics, or next troubleshooting steps. System modifications always go through Command Architect approval.'
                  : 'Configure Google Gemini or a local Ollama endpoint in Settings → AI to start contextual analysis.'}
              </p>
              {!configured && (
                <button
                  type="button"
                  onClick={() => {
                    setAssistantOpen(false);
                    navigate('settings');
                  }}
                  className="mt-2.5 inline-flex items-center gap-1 font-medium text-[var(--accent)] hover:underline"
                >
                  Open AI settings
                  <ArrowUpRight className="h-3 w-3" />
                </button>
              )}
            </div>

            <div className="space-y-1.5">
              <p className="text-[11px] font-medium text-[var(--text-muted)]">Deep actions</p>
              <button
                type="button"
                onClick={() => {
                  setAssistantOpen(false);
                  openOracleAiWithContext({ tab: 'intelligence', sourceRoute: activeRoute });
                }}
                className="flex w-full items-center justify-between rounded border border-[var(--border-subtle)] bg-[var(--bg-card)] px-3 py-2 text-left text-xs text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)]"
              >
                <span>Run System Intelligence diagnostics</span>
                <ArrowUpRight className="h-3.5 w-3.5 text-[var(--text-muted)]" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setAssistantOpen(false);
                  openOracleAiWithContext({
                    tab: 'architect',
                    sourceRoute: activeRoute,
                    prefillPrompt: prompt.trim() || `Inspect ${contextSnapshot.moduleLabel.toLowerCase()} status`,
                  });
                }}
                className="flex w-full items-center justify-between rounded border border-[var(--border-subtle)] bg-[var(--bg-card)] px-3 py-2 text-left text-xs text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)]"
              >
                <span className="flex items-center gap-1.5">
                  <TerminalSquare className="h-3.5 w-3.5 text-[var(--accent)]" />
                  <span>Open in Command Architect</span>
                </span>
                <ArrowUpRight className="h-3.5 w-3.5 text-[var(--text-muted)]" />
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            {messages.map((msg) => (
              <div key={msg.id} className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}>
                <div
                  className={`max-w-[92%] rounded border px-3 py-2 text-[11px] leading-relaxed ${
                    msg.role === 'user'
                      ? 'border-[var(--accent)]/30 bg-[var(--accent-soft)] text-[var(--text-primary)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-secondary)] text-[var(--text-secondary)]'
                  }`}
                >
                  <p className="whitespace-pre-wrap">{msg.content}</p>
                </div>
                <span className="mt-0.5 font-mono-tabular text-[10px] text-[var(--text-muted)]">
                  {msg.role === 'user' ? 'You' : msg.role === 'system' ? 'Guard' : 'ORACLE'} · {formatTimeOnly(msg.createdAt)}
                </span>
              </div>
            ))}
            {streamingText && (
              <div className="flex flex-col items-start">
                <div className="max-w-[92%] rounded border border-[var(--accent)]/30 bg-[var(--bg-secondary)] px-3 py-2 text-[11px] leading-relaxed text-[var(--text-primary)]">
                  <p className="whitespace-pre-wrap">{streamingText}</p>
                </div>
                <span className="mt-0.5 font-mono-tabular text-[10px] text-[var(--accent)]">Streaming...</span>
              </div>
            )}
          </div>
        )}
      </div>

      {errorText && (
        <div className="border-t border-[var(--border-subtle)] bg-[var(--status-warning)]/10 px-4 py-2 text-[11px] text-[var(--status-warning)]">
          {errorText}
        </div>
      )}

      {messages.length > 0 && (
        <div className="flex items-center justify-between border-t border-[var(--border-subtle)] px-4 py-2 text-[11px]">
          <button
            type="button"
            onClick={() => {
              setAssistantOpen(false);
              openOracleAiWithContext({ tab: 'assistant', sourceRoute: activeRoute });
              showToast('Opened full ORACLE AI workspace.', 'info');
            }}
            className="text-[var(--accent)] hover:underline"
          >
            Open in ORACLE AI
          </button>
          <button
            type="button"
            onClick={() => {
              setAssistantOpen(false);
              openOracleAiWithContext({
                tab: 'architect',
                sourceRoute: activeRoute,
                prefillPrompt: messages.filter((m) => m.role === 'user').slice(-1)[0]?.content ?? '',
              });
            }}
            className="text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            Turn into action plan →
          </button>
        </div>
      )}

      <form onSubmit={(e) => void handleSubmit(e)} className="border-t border-[var(--border-subtle)] p-3">
        <div className="flex items-end gap-2 rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] p-2">
          <textarea
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void handleSubmit(e);
              }
            }}
            rows={2}
            placeholder={`Ask about ${contextSnapshot.moduleLabel}...`}
            className="w-full resize-none bg-transparent text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
          />
          {submitting ? (
            <button
              type="button"
              onClick={() => void handleStop()}
              aria-label="Stop response"
              title="Stop response"
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded border border-[var(--status-error)]/50 bg-[var(--status-error)]/15 text-[var(--status-error)]"
            >
              <Square className="h-3 w-3" />
            </button>
          ) : (
            <button
              type="submit"
              disabled={!prompt.trim()}
              aria-label="Send to ORACLE AI"
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded bg-[var(--accent)] text-[var(--accent-contrast)] transition-opacity disabled:opacity-40"
            >
              <Send className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
        <p className="mt-1.5 text-[10px] text-[var(--text-muted)]">
          Ctrl+J to toggle · Context explicit above
        </p>
      </form>
    </aside>
  );
}
