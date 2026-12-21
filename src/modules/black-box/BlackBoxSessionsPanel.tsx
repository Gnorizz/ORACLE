import { useState } from 'react';
import {
  BookmarkCheck,
  Edit3,
  FolderOpen,
  Plus,
  Trash2,
} from 'lucide-react';
import type { BlackBoxSessionRecord } from '../../types/oracle';
import { formatTimestamp } from '../../utils/format';

interface BlackBoxSessionsPanelProps {
  isElectron: boolean;
  sessions: BlackBoxSessionRecord[];
  pinnedEventIds: string[];
  activeRangeStart: string | null;
  activeRangeEnd: string | null;
  onCreateSession: (title: string, notes: string) => Promise<void>;
  onOpenSession: (session: BlackBoxSessionRecord) => void;
  onUpdateSession: (sessionId: string, title: string, notes: string) => Promise<void>;
  onDeleteSession: (sessionId: string) => Promise<void>;
}

export function BlackBoxSessionsPanel({
  isElectron,
  sessions,
  pinnedEventIds,
  activeRangeStart,
  activeRangeEnd,
  onCreateSession,
  onOpenSession,
  onUpdateSession,
  onDeleteSession,
}: BlackBoxSessionsPanelProps) {
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [titleDraft, setTitleDraft] = useState('');
  const [notesDraft, setNotesDraft] = useState('');
  const [saving, setSaving] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editNotes, setEditNotes] = useState('');

  const handleCreate = async () => {
    if (!titleDraft.trim()) return;
    setSaving(true);
    try {
      await onCreateSession(titleDraft.trim(), notesDraft.trim());
      setTitleDraft('');
      setNotesDraft('');
      setShowCreateForm(false);
    } finally {
      setSaving(false);
    }
  };

  const startEditing = (session: BlackBoxSessionRecord) => {
    setEditingId(session.id);
    setEditTitle(session.title);
    setEditNotes(session.notes);
  };

  const handleSaveEdit = async (sessionId: string) => {
    if (!editTitle.trim()) return;
    setSaving(true);
    try {
      await onUpdateSession(sessionId, editTitle.trim(), editNotes.trim());
      setEditingId(null);
    } finally {
      setSaving(false);
    }
  };

  return (
    <section
      aria-label="Investigation Sessions"
      className="space-y-4 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-1.5 text-sm font-semibold text-[var(--text-primary)]">
            <BookmarkCheck className="h-4 w-4 text-[var(--accent)]" />
            <span>Investigation Sessions ({sessions.length})</span>
          </h2>
          <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
            Save a time window, active filters, and pinned events with notes. Pinned events are protected from automatic retention pruning.
          </p>
        </div>

        <button
          type="button"
          disabled={!isElectron}
          onClick={() => setShowCreateForm((v) => !v)}
          className="inline-flex items-center gap-1.5 rounded border border-[var(--accent)]/50 bg-[var(--accent-soft)] px-3 py-1.5 text-xs font-medium text-[var(--accent)] transition-colors hover:border-[var(--accent)] disabled:opacity-45"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>{showCreateForm ? 'Close form' : 'Save session'}</span>
        </button>
      </div>

      {showCreateForm && (
        <div className="space-y-3 rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
            <span>
              Range: {activeRangeStart ? formatTimestamp(activeRangeStart) : 'Earliest'} →{' '}
              {activeRangeEnd ? formatTimestamp(activeRangeEnd) : 'Latest'}
            </span>
            <span className="font-mono-tabular">{pinnedEventIds.length} pinned event(s)</span>
          </div>
          <input
            type="text"
            value={titleDraft}
            maxLength={120}
            onChange={(e) => setTitleDraft(e.target.value)}
            placeholder="Session title (e.g. Afternoon CPU Spike Triage)"
            className="w-full rounded border border-[var(--border-default)] bg-[var(--bg-card)] px-3 py-1.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
          />
          <textarea
            value={notesDraft}
            maxLength={4000}
            rows={3}
            onChange={(e) => setNotesDraft(e.target.value)}
            placeholder="Investigation observations, findings, or follow-up notes..."
            className="w-full rounded border border-[var(--border-default)] bg-[var(--bg-card)] px-3 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowCreateForm(false)}
              className="rounded border border-[var(--border-subtle)] px-3 py-1.5 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={saving || !titleDraft.trim()}
              onClick={() => void handleCreate()}
              className="rounded bg-[var(--accent)] px-3.5 py-1.5 text-xs font-medium text-[var(--accent-contrast)] hover:bg-[var(--accent-secondary)] disabled:opacity-45"
            >
              {saving ? 'Saving...' : 'Create session'}
            </button>
          </div>
        </div>
      )}

      {sessions.length === 0 ? (
        <p className="rounded border border-dashed border-[var(--border-subtle)] bg-[var(--bg-secondary)]/40 px-4 py-5 text-center text-xs text-[var(--text-secondary)]">
          No saved investigation sessions yet. Pin interesting events and click &ldquo;Save session&rdquo; to bookmark an incident timeline.
        </p>
      ) : (
        <ul className="divide-y divide-[var(--border-subtle)] rounded border border-[var(--border-subtle)]">
          {sessions.map((sess) => {
            const isEditing = editingId === sess.id;
            return (
              <li key={sess.id} className="p-3.5">
                {isEditing ? (
                  <div className="space-y-2.5">
                    <input
                      type="text"
                      value={editTitle}
                      maxLength={120}
                      onChange={(e) => setEditTitle(e.target.value)}
                      className="w-full rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
                    />
                    <textarea
                      value={editNotes}
                      maxLength={4000}
                      rows={2}
                      onChange={(e) => setEditNotes(e.target.value)}
                      className="w-full rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
                    />
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="rounded border border-[var(--border-subtle)] px-2.5 py-1 text-[11px] text-[var(--text-secondary)]"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={saving || !editTitle.trim()}
                        onClick={() => void handleSaveEdit(sess.id)}
                        className="rounded bg-[var(--accent)] px-3 py-1 text-[11px] font-medium text-[var(--accent-contrast)]"
                      >
                        Save
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[var(--text-primary)]">
                        {sess.title}
                      </p>
                      <p className="mt-0.5 font-mono-tabular text-[10px] text-[var(--text-muted)]">
                        {formatTimestamp(sess.startAt)} → {formatTimestamp(sess.endAt)} ·{' '}
                        {sess.eventIds.length} pinned event(s)
                      </p>
                      {sess.notes && (
                        <p className="mt-1.5 whitespace-pre-wrap text-[11px] leading-relaxed text-[var(--text-secondary)]">
                          {sess.notes}
                        </p>
                      )}
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onOpenSession(sess)}
                        className="inline-flex items-center gap-1 rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-primary)] hover:border-[var(--accent)]"
                      >
                        <FolderOpen className="h-3 w-3 text-[var(--accent)]" />
                        <span>Open</span>
                      </button>
                      <button
                        type="button"
                        disabled={!isElectron}
                        onClick={() => startEditing(sess)}
                        aria-label={`Edit ${sess.title}`}
                        className="rounded border border-[var(--border-subtle)] p-1.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-40"
                      >
                        <Edit3 className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        disabled={!isElectron}
                        onClick={() => void onDeleteSession(sess.id)}
                        aria-label={`Delete ${sess.title}`}
                        className="rounded border border-[var(--border-subtle)] p-1.5 text-[var(--text-secondary)] hover:border-[var(--status-error)]/50 hover:text-[var(--status-error)] disabled:opacity-40"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
