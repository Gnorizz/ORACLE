import { useEffect, useState } from 'react';
import {
  ArrowUpRight,
  Check,
  Edit3,
  MessageSquarePlus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { ConfirmDialog } from '../../components/common/ConfirmDialog';
import { oracleClient } from '../../services/oracleClient';
import type {
  ConversationMessage,
  ConversationRecord,
  ConversationSearchResult,
} from '../../types/oracle';
import { formatTimeOnly, formatTimestamp } from '../../utils/format';

interface ConversationsPanelProps {
  onOpenOracleAI: () => void;
  showToast: (message: string, level?: 'info' | 'success' | 'warning' | 'error') => void;
}

export function ConversationsPanel({
  onOpenOracleAI,
  showToast,
}: ConversationsPanelProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [results, setResults] = useState<ConversationSearchResult[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ConversationMessage[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(false);

  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');

  const [confirmDelete, setConfirmDelete] = useState<ConversationRecord | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);

  const refreshSearch = async (query: string, preserveActive = true) => {
    setLoadingList(true);
    try {
      const next = await oracleClient.conversations.search(query);
      setResults(next);
      if (!preserveActive || (activeId && !next.some((r) => r.conversation.id === activeId))) {
        const first = next[0]?.conversation.id ?? null;
        setActiveId(first);
      } else if (!activeId && next.length > 0) {
        setActiveId(next[0].conversation.id);
      }
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Unable to load conversations.', 'error');
    } finally {
      setLoadingList(false);
    }
  };

  useEffect(() => {
    const handle = window.setTimeout(() => {
      void refreshSearch(searchQuery);
    }, 120);
    return () => window.clearTimeout(handle);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchQuery]);

  useEffect(() => {
    if (!activeId) {
      setMessages([]);
      return;
    }
    let cancelled = false;
    setLoadingMessages(true);
    void (async () => {
      try {
        const loaded = await oracleClient.conversations.getMessages(activeId);
        if (!cancelled) setMessages(loaded);
      } catch (error) {
        if (!cancelled) {
          showToast(error instanceof Error ? error.message : 'Unable to load messages.', 'error');
        }
      } finally {
        if (!cancelled) setLoadingMessages(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [activeId, showToast]);

  const activeConversation =
    results.find((r) => r.conversation.id === activeId)?.conversation ?? null;

  const handleCreate = async () => {
    try {
      const created = await oracleClient.conversations.create('New conversation');
      setSearchQuery('');
      setResults((prev) => [{ conversation: created, matchSource: 'title', snippet: null }, ...prev]);
      setActiveId(created.id);
      setMessages([]);
      setRenamingId(created.id);
      setRenameDraft(created.title);
      showToast('Conversation created.', 'success');
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Could not create conversation.', 'error');
    }
  };

  const startRename = (conv: ConversationRecord) => {
    setRenamingId(conv.id);
    setRenameDraft(conv.title);
  };

  const saveRename = async () => {
    if (!renamingId) return;
    const trimmed = renameDraft.trim();
    if (!trimmed) {
      showToast('Conversation title cannot be empty.', 'warning');
      return;
    }
    try {
      const updated = await oracleClient.conversations.rename(renamingId, trimmed);
      setResults((prev) =>
        prev.map((item) =>
          item.conversation.id === updated.id ? { ...item, conversation: updated } : item
        )
      );
      setRenamingId(null);
      showToast('Conversation renamed.', 'success');
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Could not rename conversation.', 'error');
    }
  };

  const handleClearMessages = async () => {
    if (!activeId) return;
    try {
      await oracleClient.conversations.clearMessages(activeId);
      setMessages([]);
      setConfirmClear(false);
      showToast('Conversation messages cleared.', 'info');
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Could not clear messages.', 'error');
    }
  };

  const handleDelete = async () => {
    if (!confirmDelete) return;
    try {
      await oracleClient.conversations.remove(confirmDelete.id);
      const remaining = results.filter((r) => r.conversation.id !== confirmDelete.id);
      setResults(remaining);
      if (activeId === confirmDelete.id) {
        setActiveId(remaining[0]?.conversation.id ?? null);
      }
      showToast('Conversation deleted.', 'info');
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Could not delete conversation.', 'error');
    } finally {
      setConfirmDelete(null);
    }
  };

  return (
    <div className="mt-6 grid min-h-0 flex-1 grid-cols-1 gap-5 lg:grid-cols-12">
      {/* Left rail: conversation list & search */}
      <div className="flex flex-col overflow-hidden rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] lg:col-span-4">
        <div className="flex items-center gap-2 border-b border-[var(--border-subtle)] p-3">
          <div className="flex flex-1 items-center gap-2 rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)] px-2.5 py-1.5">
            <Search className="h-3.5 w-3.5 text-[var(--text-muted)]" />
            <input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search titles & messages..."
              className="w-full bg-transparent text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
            />
          </div>
          <button
            type="button"
            onClick={() => void handleCreate()}
            title="New conversation"
            className="inline-flex h-8 shrink-0 items-center gap-1 rounded bg-[var(--accent)] px-3 text-xs font-medium text-[var(--accent-contrast)] hover:bg-[var(--accent-secondary)]"
          >
            <MessageSquarePlus className="h-3.5 w-3.5" />
            <span>New</span>
          </button>
        </div>

        <div className="oracle-scroll flex-1 overflow-y-auto">
          {loadingList ? (
            <p className="px-5 py-10 text-center text-xs text-[var(--text-muted)]">
              Loading conversations…
            </p>
          ) : results.length === 0 ? (
            <div className="px-5 py-12 text-center">
              <p className="text-xs font-medium text-[var(--text-primary)]">
                {searchQuery.trim() ? 'No matching conversations' : 'No saved conversations'}
              </p>
              <p className="mt-1 text-[11px] text-[var(--text-secondary)]">
                {searchQuery.trim()
                  ? 'Try a different keyword across titles or message text.'
                  : 'Conversations created here and in ORACLE AI share the same local history.'}
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-[var(--border-subtle)]">
              {results.map(({ conversation, matchSource, snippet }) => {
                const selected = conversation.id === activeId;
                return (
                  <li key={conversation.id}>
                    <button
                      type="button"
                      onClick={() => setActiveId(conversation.id)}
                      className={`w-full px-4 py-3 text-left transition-colors ${
                        selected ? 'bg-[var(--accent-soft)]' : 'hover:bg-[var(--bg-elevated)]'
                      }`}
                    >
                      <p className="truncate text-xs font-medium text-[var(--text-primary)]">
                        {conversation.title}
                      </p>
                      {matchSource === 'message' && snippet && (
                        <p className="mt-0.5 line-clamp-2 text-[11px] text-[var(--text-secondary)]">
                          {snippet}
                        </p>
                      )}
                      <p className="mt-1 flex items-center justify-between gap-2 font-mono-tabular text-[10px] text-[var(--text-muted)]">
                        <span>{conversation.provider === 'none' ? 'Local' : conversation.provider}</span>
                        <span>{formatTimestamp(conversation.updatedAt)}</span>
                      </p>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>

      {/* Right pane: ordered message reader */}
      <div className="flex flex-col overflow-hidden rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] lg:col-span-8">
        {activeConversation ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-5 py-3">
              <div className="min-w-0 flex-1">
                {renamingId === activeConversation.id ? (
                  <div className="flex items-center gap-2">
                    <input
                      value={renameDraft}
                      onChange={(e) => setRenameDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') void saveRename();
                        if (e.key === 'Escape') setRenamingId(null);
                      }}
                      autoFocus
                      className="min-w-0 flex-1 rounded border border-[var(--accent)] bg-[var(--bg-secondary)] px-2.5 py-1 text-xs text-[var(--text-primary)] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => void saveRename()}
                      aria-label="Save title"
                      className="rounded bg-[var(--accent)] p-1.5 text-[var(--accent-contrast)]"
                    >
                      <Check className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setRenamingId(null)}
                      aria-label="Cancel rename"
                      className="rounded border border-[var(--border-subtle)] p-1.5 text-[var(--text-secondary)]"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ) : (
                  <>
                    <h2 className="truncate text-sm font-semibold text-[var(--text-primary)]">
                      {activeConversation.title}
                    </h2>
                    <p className="mt-0.5 font-mono-tabular text-[10px] text-[var(--text-muted)]">
                      Created {formatTimestamp(activeConversation.createdAt)} · Updated{' '}
                      {formatTimestamp(activeConversation.updatedAt)} · {messages.length} message
                      {messages.length === 1 ? '' : 's'}
                    </p>
                  </>
                )}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onOpenOracleAI}
                  className="inline-flex items-center gap-1 rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-2.5 py-1.5 text-[11px] font-medium text-[var(--text-primary)] hover:border-[var(--accent)]"
                >
                  <span>Open in ORACLE AI</span>
                  <ArrowUpRight className="h-3 w-3 text-[var(--text-muted)]" />
                </button>
                <button
                  type="button"
                  onClick={() => startRename(activeConversation)}
                  title="Rename conversation"
                  aria-label="Rename conversation"
                  className="rounded border border-[var(--border-subtle)] p-1.5 text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                >
                  <Edit3 className="h-3.5 w-3.5" />
                </button>
                {messages.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setConfirmClear(true)}
                    className="rounded border border-[var(--border-subtle)] px-2.5 py-1.5 text-[11px] text-[var(--text-secondary)] hover:border-[var(--status-error)] hover:text-[var(--status-error)]"
                  >
                    Clear
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setConfirmDelete(activeConversation)}
                  title="Delete conversation"
                  aria-label="Delete conversation"
                  className="rounded border border-[var(--border-subtle)] p-1.5 text-[var(--text-secondary)] hover:border-[var(--status-error)] hover:text-[var(--status-error)]"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            <div className="oracle-scroll flex-1 space-y-4 overflow-y-auto p-5">
              {loadingMessages ? (
                <p className="py-12 text-center text-xs text-[var(--text-muted)]">
                  Loading messages…
                </p>
              ) : messages.length === 0 ? (
                <div className="flex h-full flex-col items-center justify-center p-8 text-center">
                  <p className="text-sm font-medium text-[var(--text-primary)]">
                    No messages in this conversation
                  </p>
                  <p className="mt-1 max-w-sm text-xs text-[var(--text-secondary)]">
                    Open ORACLE AI to continue this thread. ORACLE stores only real messages you send or receive.
                  </p>
                  <button
                    type="button"
                    onClick={onOpenOracleAI}
                    className="mt-4 inline-flex items-center gap-1.5 rounded bg-[var(--accent)] px-4 py-2 text-xs font-medium text-[var(--accent-contrast)] hover:bg-[var(--accent-secondary)]"
                  >
                    <span>Go to ORACLE AI</span>
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </button>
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
          </>
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
            <p className="text-sm font-medium text-[var(--text-primary)]">No conversation selected</p>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">
              Create a new conversation or browse existing ORACLE AI history from this shared view.
            </p>
            <button
              type="button"
              onClick={onOpenOracleAI}
              className="mt-4 inline-flex items-center gap-1.5 rounded bg-[var(--accent)] px-4 py-2 text-xs font-medium text-[var(--accent-contrast)] hover:bg-[var(--accent-secondary)]"
            >
              <span>Open ORACLE AI</span>
              <ArrowUpRight className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>

      <ConfirmDialog
        open={confirmClear}
        title="Clear conversation messages?"
        description="All messages in this thread will be permanently deleted from local storage."
        confirmLabel="Clear messages"
        destructive
        onCancel={() => setConfirmClear(false)}
        onConfirm={() => void handleClearMessages()}
      />

      <ConfirmDialog
        open={Boolean(confirmDelete)}
        title="Delete conversation?"
        description={`"${confirmDelete?.title ?? ''}" and all of its messages will be deleted permanently.`}
        confirmLabel="Delete conversation"
        destructive
        onCancel={() => setConfirmDelete(null)}
        onConfirm={() => void handleDelete()}
      />
    </div>
  );
}
