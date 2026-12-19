import { ArrowUpRight, Send, X } from 'lucide-react';
import { useState } from 'react';
import { useOracle } from '../../app/providers/OracleProvider';
import { getNavItem } from '../../app/router';
import { oracleClient } from '../../services/oracleClient';

export function ContextualAssistantDrawer() {
  const { assistantOpen, setAssistantOpen, activeRoute, navigate, settings, showToast } =
    useOracle();
  const [prompt, setPrompt] = useState('');
  const [submitting, setSubmitting] = useState(false);

  if (!assistantOpen) return null;

  const currentView = getNavItem(activeRoute);
  const configured = settings.ai.provider !== 'none';

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    const trimmed = prompt.trim();
    if (!trimmed) return;
    setSubmitting(true);
    try {
      const conv = await oracleClient.conversations.create(trimmed.slice(0, 48));
      await oracleClient.conversations.addMessage({
        conversationId: conv.id,
        role: 'user',
        content: trimmed,
      });
      await oracleClient.ai.sendMessage(conv.id, trimmed);
      setPrompt('');
      setAssistantOpen(false);
      navigate('oracle-ai');
      showToast('Opened conversation in ORACLE AI.', 'info');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <aside
      aria-label="Contextual ORACLE AI assistant"
      className="flex w-[320px] shrink-0 flex-col border-l border-[var(--border-subtle)] bg-[var(--bg-sidebar)]"
    >
      <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-4 py-3">
        <div>
          <h2 className="text-xs font-semibold text-[var(--text-primary)]">ORACLE Assistant</h2>
          <p className="text-[11px] text-[var(--text-muted)]">
            Context: {currentView.label}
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

      <div className="oracle-scroll flex-1 space-y-4 overflow-y-auto p-4 text-xs">
        <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)] p-3.5">
          <p className="font-medium text-[var(--text-primary)]">
            {configured ? `Provider selected: ${settings.ai.provider}` : 'Provider not configured'}
          </p>
          <p className="mt-1.5 leading-relaxed text-[var(--text-secondary)]">
            {configured
              ? 'API keys remain confined to the desktop main process vault. Unapproved commands can never run.'
              : 'ORACLE operates fully without an AI key. Configure Gemini or a local model endpoint in Settings whenever you are ready.'}
          </p>
          <button
            type="button"
            onClick={() => {
              setAssistantOpen(false);
              navigate('settings');
            }}
            className="mt-3 inline-flex items-center gap-1 font-medium text-[var(--accent)] hover:underline"
          >
            Open AI settings
            <ArrowUpRight className="h-3 w-3" />
          </button>
        </div>

        <div>
          <p className="text-[11px] font-medium text-[var(--text-muted)]">Quick links</p>
          <div className="mt-2 space-y-1.5">
            <button
              type="button"
              onClick={() => {
                setAssistantOpen(false);
                navigate('oracle-ai');
              }}
              className="flex w-full items-center justify-between rounded border border-[var(--border-subtle)] bg-[var(--bg-card)] px-3 py-2 text-left text-xs text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)]"
            >
              <span>Open full workspace</span>
              <ArrowUpRight className="h-3.5 w-3.5 text-[var(--text-muted)]" />
            </button>
            <button
              type="button"
              onClick={() => {
                setAssistantOpen(false);
                navigate('workspace');
              }}
              className="flex w-full items-center justify-between rounded border border-[var(--border-subtle)] bg-[var(--bg-card)] px-3 py-2 text-left text-xs text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)]"
            >
              <span>Review notes &amp; tasks</span>
              <ArrowUpRight className="h-3.5 w-3.5 text-[var(--text-muted)]" />
            </button>
          </div>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="border-t border-[var(--border-subtle)] p-3">
        <div className="flex items-end gap-2 rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] p-2">
          <textarea
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            rows={2}
            placeholder="Draft a prompt for ORACLE AI..."
            className="w-full resize-none bg-transparent text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
          />
          <button
            type="submit"
            disabled={submitting || !prompt.trim()}
            aria-label="Send to ORACLE AI"
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded bg-[var(--accent)] text-[var(--accent-contrast)] transition-opacity disabled:opacity-40"
          >
            <Send className="h-3.5 w-3.5" />
          </button>
        </div>
        <p className="mt-1.5 text-[10px] text-[var(--text-muted)]">
          No unrestricted shell execution · Ctrl+J to toggle
        </p>
      </form>
    </aside>
  );
}
