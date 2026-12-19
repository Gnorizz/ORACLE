import { useEffect, useState } from 'react';
import {
  ArrowUpRight,
  MessageSquarePlus,
  Send,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { useOracle } from '../../app/providers/OracleProvider';
import { ConfirmDialog } from '../../components/common/ConfirmDialog';
import { oracleClient, VALIDATED_AI_ACTIONS } from '../../services/oracleClient';
import type { ConversationMessage, ConversationRecord } from '../../types/oracle';
import { formatTimeOnly, formatTimestamp } from '../../utils/format';

export function OracleAIModule() {
  const { settings, navigate, refreshActivity, showToast } = useOracle();
  const [conversations, setConversations] = useState<ConversationRecord[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ConversationMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<ConversationRecord | null>(null);

  const densityPadding = settings.appearance.density === 'compact' ? 'p-4 lg:p-5' : 'p-6 lg:p-8';
  const configured = settings.ai.provider !== 'none';

  useEffect(() => {
    void (async () => {
      const list = await oracleClient.conversations.list();
      setConversations(list);
      if (list.length > 0) {
        setActiveId(list[0].id);
        const msgs = await oracleClient.conversations.getMessages(list[0].id);
        setMessages(msgs);
      }
    })();
  }, []);

  const selectConversation = async (convId: string) => {
    setActiveId(convId);
    setErrorText(null);
    const msgs = await oracleClient.conversations.getMessages(convId);
    setMessages(msgs);
  };

  const handleNewConversation = async () => {
    const conv = await oracleClient.conversations.create('New conversation');
    setConversations((prev) => [conv, ...prev]);
    setActiveId(conv.id);
    setMessages([]);
    setErrorText(null);
  };

  const handleSend = async (event: React.FormEvent) => {
    event.preventDefault();
    const prompt = draft.trim();
    if (!prompt) return;
    setSending(true);
    setErrorText(null);

    try {
      let targetId = activeId;
      if (!targetId) {
        const created = await oracleClient.conversations.create(prompt.slice(0, 48));
        setConversations((prev) => [created, ...prev]);
        setActiveId(created.id);
        targetId = created.id;
      }

      const userMsg = await oracleClient.conversations.addMessage({
        conversationId: targetId,
        role: 'user',
        content: prompt,
      });
      setMessages((prev) => [...prev, userMsg]);
      setDraft('');

      const result = await oracleClient.ai.sendMessage(targetId, prompt);
      const refreshedMsgs = await oracleClient.conversations.getMessages(targetId);
      setMessages(refreshedMsgs);
      const refreshedConvs = await oracleClient.conversations.list();
      setConversations(refreshedConvs);
      await refreshActivity();

      if (!result.ok) {
        setErrorText(result.message);
      }
    } catch (error) {
      setErrorText(error instanceof Error ? error.message : 'Could not send message.');
    } finally {
      setSending(false);
    }
  };

  const handleClearMessages = async () => {
    if (!activeId) return;
    await oracleClient.conversations.clearMessages(activeId);
    setMessages([]);
    setErrorText(null);
    setConfirmClear(false);
    showToast('Conversation cleared.', 'info');
  };

  const handleDeleteConversation = async () => {
    if (!confirmDelete) return;
    await oracleClient.conversations.remove(confirmDelete.id);
    const remaining = conversations.filter((c) => c.id !== confirmDelete.id);
    setConversations(remaining);
    if (activeId === confirmDelete.id) {
      if (remaining[0]) {
        await selectConversation(remaining[0].id);
      } else {
        setActiveId(null);
        setMessages([]);
      }
    }
    setConfirmDelete(null);
    showToast('Conversation deleted.', 'info');
  };

  const activeConversation = conversations.find((c) => c.id === activeId) ?? null;

  return (
    <div className={`mx-auto flex h-full w-full max-w-[1320px] flex-col ${densityPadding}`}>
      <div className="flex flex-col gap-3 border-b border-[var(--border-subtle)] pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
            ORACLE AI
          </h1>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            {configured
              ? `Provider selected: ${settings.ai.provider} · Model: ${settings.ai.model || 'Not set'}`
              : 'No AI provider configured · Operating in local safe mode'}
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => navigate('settings')}
            className="inline-flex items-center gap-1.5 rounded border border-[var(--border-default)] bg-[var(--bg-card)] px-3.5 py-2 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)]"
          >
            <span>Configure provider</span>
            <ArrowUpRight className="h-3.5 w-3.5 text-[var(--text-muted)]" />
          </button>
          <button
            type="button"
            onClick={() => void handleNewConversation()}
            className="inline-flex items-center gap-1.5 rounded bg-[var(--accent)] px-3.5 py-2 text-xs font-medium text-[var(--accent-contrast)] transition-colors hover:bg-[var(--accent-secondary)]"
          >
            <MessageSquarePlus className="h-3.5 w-3.5" />
            <span>New conversation</span>
          </button>
        </div>
      </div>

      <div className="mt-6 grid min-h-0 flex-1 grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Conversation History Rail */}
        <aside className="flex flex-col overflow-hidden rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] lg:col-span-3">
          <div className="border-b border-[var(--border-subtle)] px-4 py-3">
            <h2 className="text-xs font-semibold text-[var(--text-primary)]">Conversations</h2>
          </div>
          <div className="oracle-scroll flex-1 overflow-y-auto">
            {conversations.length === 0 ? (
              <p className="px-4 py-8 text-center text-[11px] text-[var(--text-secondary)]">
                No conversation history yet.
              </p>
            ) : (
              <ul className="divide-y divide-[var(--border-subtle)]">
                {conversations.map((conv) => (
                  <li
                    key={conv.id}
                    className={`flex items-start justify-between gap-2 px-3 py-2.5 transition-colors ${
                      conv.id === activeId
                        ? 'bg-[var(--accent-soft)]'
                        : 'hover:bg-[var(--bg-elevated)]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => void selectConversation(conv.id)}
                      className="min-w-0 flex-1 text-left"
                    >
                      <p className="truncate text-xs font-medium text-[var(--text-primary)]">
                        {conv.title}
                      </p>
                      <p className="mt-0.5 font-mono-tabular text-[10px] text-[var(--text-muted)]">
                        {formatTimestamp(conv.updatedAt)}
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(conv)}
                      aria-label="Delete conversation"
                      className="shrink-0 rounded p-1 text-[var(--text-muted)] hover:text-[var(--status-error)]"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </aside>

        {/* Active Conversation Workspace */}
        <section className="flex flex-col overflow-hidden rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] lg:col-span-6">
          <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-5 py-3">
            <div className="min-w-0">
              <h2 className="truncate text-xs font-semibold text-[var(--text-primary)]">
                {activeConversation ? activeConversation.title : 'Assistant session'}
              </h2>
              <p className="text-[11px] text-[var(--text-muted)]">
                {configured ? 'Action approval guard active' : 'Credentials not required to browse ORACLE'}
              </p>
            </div>
            {activeConversation && messages.length > 0 && (
              <button
                type="button"
                onClick={() => setConfirmClear(true)}
                className="text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--status-error)]"
              >
                Clear messages
              </button>
            )}
          </div>

          <div className="oracle-scroll flex-1 space-y-4 overflow-y-auto p-5">
            {messages.length === 0 ? (
              <div className="flex h-full flex-col justify-center">
                <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-secondary)] p-5">
                  <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)]">
                    <ShieldCheck className="h-4 w-4 text-[var(--accent)]" />
                    <span>
                      {configured
                        ? 'Provider selected — Phase 1 safety guard active'
                        : 'Configure an AI provider when ready'}
                    </span>
                  </div>
                  <p className="mt-2 text-xs leading-relaxed text-[var(--text-secondary)]">
                    {configured
                      ? 'API keys are managed exclusively by the Electron main process OS vault. Live external AI requests are not dispatched automatically during Phase 1.'
                      : 'ORACLE AI operates with a provider abstraction for Gemini or local models. No subscription is required to use the command centre, and no requests are sent until you deliberately configure credentials.'}
                  </p>
                  <button
                    type="button"
                    onClick={() => navigate('settings')}
                    className="mt-4 inline-flex items-center gap-1.5 rounded border border-[var(--border-default)] bg-[var(--bg-card)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--border-strong)]"
                  >
                    <span>Open Settings → AI</span>
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ) : (
              messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex flex-col ${
                    msg.role === 'user' ? 'items-end' : 'items-start'
                  }`}
                >
                  <div
                    className={`max-w-[85%] rounded-md border px-4 py-2.5 text-xs leading-relaxed ${
                      msg.role === 'user'
                        ? 'border-[var(--accent)]/30 bg-[var(--accent-soft)] text-[var(--text-primary)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-secondary)] text-[var(--text-secondary)]'
                    }`}
                  >
                    <p className="whitespace-pre-wrap">{msg.content}</p>
                  </div>
                  <span className="mt-1 font-mono-tabular text-[10px] text-[var(--text-muted)]">
                    {msg.role === 'user' ? 'You' : msg.role === 'system' ? 'ORACLE Guard' : 'ORACLE AI'} ·{' '}
                    {formatTimeOnly(msg.createdAt)}
                  </span>
                </div>
              ))
            )}
          </div>

          {errorText && (
            <div className="border-t border-[var(--border-subtle)] bg-[var(--status-warning)]/10 px-5 py-2.5 text-[11px] text-[var(--status-warning)]">
              {errorText}
            </div>
          )}

          <form onSubmit={(e) => void handleSend(e)} className="border-t border-[var(--border-subtle)] p-4">
            <div className="flex items-end gap-2.5 rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] p-2.5">
              <textarea
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void handleSend(e);
                  }
                }}
                rows={2}
                placeholder="Ask about hardware specs, Windows troubleshooting, or ORACLE features..."
                className="w-full resize-none bg-transparent text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
              />
              <button
                type="submit"
                disabled={sending || !draft.trim()}
                aria-label="Send message"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded bg-[var(--accent)] text-[var(--accent-contrast)] transition-opacity hover:bg-[var(--accent-secondary)] disabled:opacity-40"
              >
                <Send className="h-3.5 w-3.5" />
              </button>
            </div>
            <p className="mt-1.5 text-[10px] text-[var(--text-muted)]">
              Enter to send · Shift+Enter for new line · Arbitrary shell execution is disabled
            </p>
          </form>
        </section>

        {/* Predefined Validated Action Registry */}
        <aside className="flex flex-col overflow-hidden rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] lg:col-span-3">
          <div className="border-b border-[var(--border-subtle)] px-4 py-3">
            <h2 className="text-xs font-semibold text-[var(--text-primary)]">Approved action registry</h2>
            <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
              Strict allowlist for future AI execution
            </p>
          </div>
          <ul className="oracle-scroll flex-1 divide-y divide-[var(--border-subtle)] overflow-y-auto">
            {VALIDATED_AI_ACTIONS.map((action) => (
              <li key={action.id} className="px-4 py-3">
                <p className="text-xs font-medium text-[var(--text-primary)]">{action.label}</p>
                <p className="mt-0.5 text-[11px] leading-snug text-[var(--text-secondary)]">
                  {action.description}
                </p>
                <p className="mt-1.5 font-mono-tabular text-[10px] text-[var(--text-muted)]">
                  <span
                    className={
                      action.tier === 'destructive'
                        ? 'text-[var(--status-error)]'
                        : action.tier === 'approval-required'
                        ? 'text-[var(--status-warning)]'
                        : 'text-[var(--status-success)]'
                    }
                  >
                    {action.tier}
                  </span>
                  <span aria-hidden="true"> · </span>
                  <span>{action.phase}</span>
                </p>
              </li>
            ))}
          </ul>
        </aside>
      </div>

      <ConfirmDialog
        open={confirmClear}
        title="Clear conversation messages?"
        description="All messages in this conversation will be permanently removed from local storage."
        confirmLabel="Clear messages"
        destructive
        onCancel={() => setConfirmClear(false)}
        onConfirm={() => void handleClearMessages()}
      />

      <ConfirmDialog
        open={Boolean(confirmDelete)}
        title="Delete conversation?"
        description={`"${confirmDelete?.title ?? ''}" and its messages will be deleted permanently.`}
        confirmLabel="Delete"
        destructive
        onCancel={() => setConfirmDelete(null)}
        onConfirm={() => void handleDeleteConversation()}
      />
    </div>
  );
}
