import { useEffect, useRef, useState } from 'react';
import {
  ArrowUpRight,
  Check,
  Clock,
  Cpu,
  Edit3,
  MessageSquare,
  MessageSquarePlus,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  Square,
  TerminalSquare,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import { useOracle } from '../../app/providers/OracleProvider';
import { ConfirmDialog } from '../../components/common/ConfirmDialog';
import { oracleClient } from '../../services/oracleClient';
import type {
  CommandActionDefinition,
  ConversationMessage,
  ConversationRecord,
  OracleAiSubTab,
} from '../../types/oracle';
import { formatTimeOnly, formatTimestamp } from '../../utils/format';
import { AutomationPanel } from './AutomationPanel';
import { CommandArchitectPanel } from './CommandArchitectPanel';
import { SystemIntelligencePanel } from './SystemIntelligencePanel';
import { TimeMachinePanel } from './TimeMachinePanel';

const TABS: Array<{ id: OracleAiSubTab; label: string; icon: typeof MessageSquare }> = [
  { id: 'assistant', label: 'Assistant', icon: MessageSquare },
  { id: 'time-machine', label: 'Time Machine', icon: Clock },
  { id: 'intelligence', label: 'System Intelligence', icon: Cpu },
  { id: 'architect', label: 'Command Architect', icon: TerminalSquare },
  { id: 'automation', label: 'Controlled Automation', icon: Zap },
];

export function OracleAIModule() {
  const {
    settings,
    isElectron,
    navigate,
    oracleAiNavContext,
    clearOracleAiNavContext,
    refreshActivity,
    showToast,
  } = useOracle();

  const [activeTab, setActiveTab] = useState<OracleAiSubTab>('assistant');
  const [architectPrefill, setArchitectPrefill] = useState<string | null>(null);

  // Assistant state
  const [conversations, setConversations] = useState<ConversationRecord[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ConversationMessage[]>([]);
  const [registry, setRegistry] = useState<CommandActionDefinition[]>([]);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [activeRequestId, setActiveRequestId] = useState<string | null>(null);
  const [streamingDraft, setStreamingDraft] = useState('');
  const [errorText, setErrorText] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<ConversationRecord | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');

  const activeRequestIdRef = useRef<string | null>(null);
  activeRequestIdRef.current = activeRequestId;

  const densityPadding = settings.appearance.density === 'compact' ? 'p-4 lg:p-5' : 'p-6 lg:p-8';
  const configured = settings.ai.provider !== 'none';
  const isLocalOnlyCloudBlock = settings.privacy.localOnlyMode && settings.ai.provider === 'gemini';

  useEffect(() => {
    if (!oracleAiNavContext) return;
    setActiveTab(oracleAiNavContext.tab);
    if (oracleAiNavContext.prefillPrompt) {
      if (oracleAiNavContext.tab === 'architect') {
        setArchitectPrefill(oracleAiNavContext.prefillPrompt);
      } else if (oracleAiNavContext.tab === 'assistant') {
        setDraft(oracleAiNavContext.prefillPrompt);
      }
    }
    clearOracleAiNavContext();
  }, [oracleAiNavContext, clearOracleAiNavContext]);

  useEffect(() => {
    void (async () => {
      const [list, reg] = await Promise.all([
        oracleClient.conversations.list(),
        oracleClient.commandArchitect.getRegistry(),
      ]);
      setConversations(list);
      setRegistry(reg);
      if (list.length > 0) {
        setActiveId(list[0].id);
        const msgs = await oracleClient.conversations.getMessages(list[0].id);
        setMessages(msgs);
      }
    })();
  }, []);

  useEffect(() => {
    const unsub = oracleClient.ai.onStreamEvent((evt) => {
      if (!activeRequestIdRef.current || evt.requestId !== activeRequestIdRef.current) return;
      if (evt.status === 'delta' && evt.delta) {
        setStreamingDraft((prev) => prev + evt.delta);
      } else if (evt.status === 'completed' || evt.status === 'error' || evt.status === 'aborted') {
        setStreamingDraft('');
      }
    });
    return unsub;
  }, []);

  useEffect(() => {
    const q = searchQuery.trim();
    const timer = window.setTimeout(() => {
      void (async () => {
        if (!q) {
          const all = await oracleClient.conversations.list();
          setConversations(all);
          return;
        }
        const hits = await oracleClient.conversations.search(q);
        setConversations(hits.map((h) => h.conversation));
      })();
    }, 120);
    return () => window.clearTimeout(timer);
  }, [searchQuery]);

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

  const handleStopStream = async () => {
    if (!activeRequestId) return;
    await oracleClient.ai.abortStream(activeRequestId);
    setActiveRequestId(null);
    setStreamingDraft('');
    setSending(false);
    showToast('Stopped AI response stream.', 'info');
  };

  const handleSend = async (event: React.FormEvent) => {
    event.preventDefault();
    const prompt = draft.trim();
    if (!prompt || sending) return;
    setSending(true);
    setErrorText(null);
    setStreamingDraft('');

    const reqId =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `req-${Date.now()}`;
    setActiveRequestId(reqId);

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

      const result = await oracleClient.ai.dispatchStream({
        requestId: reqId,
        conversationId: targetId,
        prompt,
        stream: true,
      });

      const refreshedMsgs = await oracleClient.conversations.getMessages(targetId);
      setMessages(refreshedMsgs);
      const refreshedConvs = await oracleClient.conversations.list();
      setConversations(refreshedConvs);
      await refreshActivity();

      if (!result.ok && !result.aborted) {
        setErrorText(result.message);
      }
    } catch (error) {
      setErrorText(error instanceof Error ? error.message : 'Could not send message.');
    } finally {
      setActiveRequestId(null);
      setStreamingDraft('');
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

  const saveRename = async () => {
    if (!renamingId) return;
    const trimmed = renameDraft.trim();
    if (!trimmed) return;
    const updated = await oracleClient.conversations.rename(renamingId, trimmed);
    setConversations((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
    setRenamingId(null);
    showToast('Conversation renamed.', 'success');
  };

  const activeConversation = conversations.find((c) => c.id === activeId) ?? null;

  return (
    <div className={`mx-auto flex h-full w-full max-w-[1380px] flex-col ${densityPadding}`}>
      <div className="flex flex-col gap-3 border-b border-[var(--border-subtle)] pb-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
            ORACLE AI &amp; Automation
          </h1>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            {isLocalOnlyCloudBlock
              ? `Provider: ${settings.ai.provider} · Blocked by Local-only privacy mode`
              : configured
              ? `Provider: ${settings.ai.provider} · Model: ${settings.ai.model || 'Not set'} · ${isElectron ? 'Main-process vault active' : 'Browser preview'}`
              : 'No AI provider configured · Deterministic diagnostics & allowlisted plans active'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => navigate('settings')}
            className="inline-flex items-center gap-1.5 rounded border border-[var(--border-default)] bg-[var(--bg-card)] px-3.5 py-2 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)]"
          >
            <span>Configure provider</span>
            <ArrowUpRight className="h-3.5 w-3.5 text-[var(--text-muted)]" />
          </button>
          {activeTab === 'assistant' && (
            <button
              type="button"
              onClick={() => void handleNewConversation()}
              className="inline-flex items-center gap-1.5 rounded bg-[var(--accent)] px-3.5 py-2 text-xs font-medium text-[var(--accent-contrast)] transition-colors hover:bg-[var(--accent-secondary)]"
            >
              <MessageSquarePlus className="h-3.5 w-3.5" />
              <span>New conversation</span>
            </button>
          )}
        </div>
      </div>

      {/* Phase 5 Sub-Tabs */}
      <nav aria-label="AI and Automation sections" className="mt-4 flex gap-1.5 overflow-x-auto border-b border-[var(--border-subtle)] pb-3">
        {TABS.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded border px-3 py-1.5 text-xs font-medium transition-colors ${
                active
                  ? 'border-[var(--accent)]/50 bg-[var(--accent-soft)] text-[var(--accent)]'
                  : 'border-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Active Sub-Tab Content */}
      {activeTab === 'time-machine' && (
        <div className="oracle-scroll mt-5 min-h-0 flex-1 overflow-y-auto pr-1">
          <TimeMachinePanel />
        </div>
      )}

      {activeTab === 'intelligence' && (
        <div className="oracle-scroll mt-5 min-h-0 flex-1 overflow-y-auto pr-1">
          <SystemIntelligencePanel />
        </div>
      )}

      {activeTab === 'architect' && (
        <div className="oracle-scroll mt-5 min-h-0 flex-1 overflow-y-auto pr-1">
          <CommandArchitectPanel initialPrompt={architectPrefill} />
        </div>
      )}

      {activeTab === 'automation' && (
        <div className="oracle-scroll mt-5 min-h-0 flex-1 overflow-y-auto pr-1">
          <AutomationPanel />
        </div>
      )}

      {activeTab === 'assistant' && (
        <div className="mt-5 grid min-h-0 flex-1 grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Conversation History Rail */}
          <aside className="flex flex-col overflow-hidden rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] lg:col-span-3">
            <div className="space-y-2 border-b border-[var(--border-subtle)] px-3 py-3">
              <h2 className="px-1 text-xs font-semibold text-[var(--text-primary)]">Conversations</h2>
              <div className="flex items-center gap-1.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)] px-2 py-1">
                <Search className="h-3 w-3 text-[var(--text-muted)]" />
                <input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search history..."
                  className="w-full bg-transparent text-[11px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
                />
              </div>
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
            <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-5 py-3">
              <div className="min-w-0 flex-1">
                {activeConversation && renamingId === activeConversation.id ? (
                  <div className="flex items-center gap-1.5">
                    <input
                      value={renameDraft}
                      onChange={(e) => setRenameDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') void saveRename();
                        if (e.key === 'Escape') setRenamingId(null);
                      }}
                      autoFocus
                      className="min-w-0 flex-1 rounded border border-[var(--accent)] bg-[var(--bg-secondary)] px-2 py-1 text-xs text-[var(--text-primary)] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => void saveRename()}
                      aria-label="Save title"
                      className="rounded bg-[var(--accent)] p-1 text-[var(--accent-contrast)]"
                    >
                      <Check className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setRenamingId(null)}
                      aria-label="Cancel rename"
                      className="rounded border border-[var(--border-subtle)] p-1 text-[var(--text-secondary)]"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                ) : (
                  <>
                    <h2 className="truncate text-xs font-semibold text-[var(--text-primary)]">
                      {activeConversation ? activeConversation.title : 'Assistant session'}
                    </h2>
                    <p className="text-[11px] text-[var(--text-muted)]">
                      {configured
                        ? `Streaming enabled · Bounded context history · Provider: ${settings.ai.provider}`
                        : 'Configure Gemini or Ollama under Settings → AI'}
                    </p>
                  </>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {activeConversation && renamingId !== activeConversation.id && (
                  <button
                    type="button"
                    onClick={() => {
                      setRenamingId(activeConversation.id);
                      setRenameDraft(activeConversation.title);
                    }}
                    aria-label="Rename conversation"
                    title="Rename conversation"
                    className="rounded border border-[var(--border-subtle)] p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  >
                    <Edit3 className="h-3 w-3" />
                  </button>
                )}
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
            </div>

            {isLocalOnlyCloudBlock && (
              <div className="flex items-center gap-2 border-b border-[var(--status-warning)]/30 bg-[var(--status-warning)]/10 px-5 py-2 text-[11px] text-[var(--status-warning)]">
                <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
                <span>Local-only privacy mode blocks cloud Gemini prompts. Disable Local-only mode in Settings → Privacy or select local Ollama.</span>
              </div>
            )}

            <div className="oracle-scroll flex-1 space-y-4 overflow-y-auto p-5">
              {messages.length === 0 && !streamingDraft ? (
                <div className="flex h-full flex-col justify-center">
                  <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-secondary)] p-5">
                    <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)]">
                      <ShieldCheck className="h-4 w-4 text-[var(--accent)]" />
                      <span>
                        {configured
                          ? 'Ready for live streaming assistance'
                          : 'Configure an AI provider when ready'}
                      </span>
                    </div>
                    <p className="mt-2 text-xs leading-relaxed text-[var(--text-secondary)]">
                      {configured
                        ? 'API keys stay strictly inside the main process encrypted vault. When running in Electron desktop, ORACLE dispatches prompts directly to your chosen provider.'
                        : 'Choose Google Gemini or local Ollama in Settings → AI. All diagnostic and allowlisted Command Architect plans remain available offline.'}
                    </p>
                    <div className="mt-4 flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => navigate('settings')}
                        className="inline-flex items-center gap-1.5 rounded border border-[var(--border-default)] bg-[var(--bg-card)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--border-strong)]"
                      >
                        <span>Open Settings → AI</span>
                        <ArrowUpRight className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveTab('architect')}
                        className="inline-flex items-center gap-1.5 rounded border border-[var(--border-default)] bg-[var(--bg-card)] px-3 py-1.5 text-xs font-medium text-[var(--accent)] hover:border-[var(--border-strong)]"
                      >
                        <span>Open Command Architect</span>
                        <ArrowUpRight className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <>
                  {messages.map((msg) => (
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
                  ))}
                  {streamingDraft && (
                    <div className="flex flex-col items-start">
                      <div className="max-w-[85%] rounded-md border border-[var(--accent)]/35 bg-[var(--bg-secondary)] px-4 py-2.5 text-xs leading-relaxed text-[var(--text-primary)]">
                        <p className="whitespace-pre-wrap">{streamingDraft}</p>
                      </div>
                      <span className="mt-1 font-mono-tabular text-[10px] text-[var(--accent)]">
                        Streaming response...
                      </span>
                    </div>
                  )}
                </>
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
                  placeholder="Ask about hardware metrics, troubleshooting, or next administrative steps..."
                  className="w-full resize-none bg-transparent text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
                />
                {sending ? (
                  <button
                    type="button"
                    onClick={() => void handleStopStream()}
                    aria-label="Stop stream"
                    title="Stop response"
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded border border-[var(--status-error)]/50 bg-[var(--status-error)]/15 text-[var(--status-error)]"
                  >
                    <Square className="h-3.5 w-3.5" />
                  </button>
                ) : (
                  <button
                    type="submit"
                    disabled={!draft.trim()}
                    aria-label="Send message"
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded bg-[var(--accent)] text-[var(--accent-contrast)] transition-opacity hover:bg-[var(--accent-secondary)] disabled:opacity-40"
                  >
                    <Send className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
              <p className="mt-1.5 text-[10px] text-[var(--text-muted)]">
                Enter to send · Shift+Enter for new line · Unapproved shell commands are never executed
              </p>
            </form>
          </section>

          {/* Predefined Validated Action Registry */}
          <aside className="flex flex-col overflow-hidden rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] lg:col-span-3">
            <div className="border-b border-[var(--border-subtle)] px-4 py-3">
              <h2 className="text-xs font-semibold text-[var(--text-primary)]">Approved action registry</h2>
              <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                Executed exclusively via Command Architect &amp; Automation
              </p>
            </div>
            <ul className="oracle-scroll flex-1 divide-y divide-[var(--border-subtle)] overflow-y-auto">
              {registry.map((action) => (
                <li key={action.id} className="px-4 py-3">
                  <p className="text-xs font-medium text-[var(--text-primary)]">{action.label}</p>
                  <p className="mt-0.5 text-[11px] leading-snug text-[var(--text-secondary)]">
                    {action.description}
                  </p>
                  <p className="mt-1.5 font-mono-tabular text-[10px] text-[var(--text-muted)]">
                    <span
                      className={
                        action.riskTier === 'destructive'
                          ? 'text-[var(--status-error)]'
                          : action.riskTier === 'sensitive'
                          ? 'text-[var(--status-warning)]'
                          : action.riskTier === 'low-risk'
                          ? 'text-[var(--accent)]'
                          : 'text-[var(--status-success)]'
                      }
                    >
                      {action.riskTier}
                    </span>
                    <span aria-hidden="true"> · </span>
                    <span>{action.category}</span>
                  </p>
                </li>
              ))}
            </ul>
          </aside>
        </div>
      )}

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
