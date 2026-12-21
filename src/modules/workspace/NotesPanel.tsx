import { useMemo, useState } from 'react';
import {
  Archive,
  ArchiveRestore,
  Folder,
  Pin,
  PinOff,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import { ConfirmDialog } from '../../components/common/ConfirmDialog';
import { oracleClient } from '../../services/oracleClient';
import type { NoteRecord } from '../../types/oracle';
import { formatTimestamp } from '../../utils/format';

type NoteViewFilter = 'active' | 'pinned' | 'archived' | 'all';
type NoteSortMode = 'updated' | 'created' | 'title';

const DEFAULT_CATEGORIES = ['General', 'System', 'Checklist', 'Reference', 'Ideas'];

interface NotesPanelProps {
  notes: NoteRecord[];
  onNotesChange: (next: NoteRecord[]) => void;
  onRefreshActivity: () => Promise<void>;
  showToast: (message: string, level?: 'info' | 'success' | 'warning' | 'error') => void;
}

export function NotesPanel({
  notes,
  onNotesChange,
  onRefreshActivity,
  showToast,
}: NotesPanelProps) {
  const [viewFilter, setViewFilter] = useState<NoteViewFilter>('active');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortMode, setSortMode] = useState<NoteSortMode>('updated');

  const [activeNoteId, setActiveNoteId] = useState<string | null>(() => notes[0]?.id ?? null);
  const initialNote = notes.find((n) => n.id === activeNoteId) ?? null;
  const [draftTitle, setDraftTitle] = useState(initialNote?.title ?? '');
  const [draftContent, setDraftContent] = useState(initialNote?.content ?? '');
  const [draftCategory, setDraftCategory] = useState(initialNote?.category ?? 'General');
  const [isDirty, setIsDirty] = useState(false);

  const [pendingAction, setPendingAction] = useState<
    | { kind: 'select'; note: NoteRecord }
    | { kind: 'create' }
    | null
  >(null);
  const [noteToDelete, setNoteToDelete] = useState<NoteRecord | null>(null);
  const [saving, setSaving] = useState(false);

  const activeNote = notes.find((n) => n.id === activeNoteId) ?? null;

  const categories = useMemo(() => {
    const set = new Set<string>(DEFAULT_CATEGORIES);
    for (const n of notes) {
      if (n.category && n.category.trim()) set.add(n.category.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [notes]);

  const usedCategories = useMemo(() => {
    const set = new Set<string>();
    for (const n of notes) {
      if (n.category && n.category.trim()) set.add(n.category.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [notes]);

  const counts = useMemo(() => {
    let active = 0;
    let pinned = 0;
    let archived = 0;
    for (const n of notes) {
      if (n.archived) archived += 1;
      else {
        active += 1;
        if (n.pinned) pinned += 1;
      }
    }
    return { active, pinned, archived, all: notes.length };
  }, [notes]);

  const filteredNotes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = notes.filter((n) => {
      if (viewFilter === 'active' && n.archived) return false;
      if (viewFilter === 'pinned' && (n.archived || !n.pinned)) return false;
      if (viewFilter === 'archived' && !n.archived) return false;
      if (categoryFilter !== 'all' && n.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        n.title.toLowerCase().includes(q) ||
        n.content.toLowerCase().includes(q) ||
        n.category.toLowerCase().includes(q)
      );
    });

    return [...list].sort((a, b) => {
      if (a.pinned !== b.pinned && viewFilter !== 'archived') {
        return a.pinned ? -1 : 1;
      }
      if (sortMode === 'title') return a.title.localeCompare(b.title);
      if (sortMode === 'created') return b.createdAt.localeCompare(a.createdAt);
      return b.updatedAt.localeCompare(a.updatedAt);
    });
  }, [notes, viewFilter, categoryFilter, searchQuery, sortMode]);

  const recentlyModified = useMemo(() => {
    return [...notes]
      .filter((n) => !n.archived)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .slice(0, 3);
  }, [notes]);

  const applySelectedNote = (note: NoteRecord | null) => {
    if (!note) {
      setActiveNoteId(null);
      setDraftTitle('');
      setDraftContent('');
      setDraftCategory('General');
      setIsDirty(false);
      return;
    }
    setActiveNoteId(note.id);
    setDraftTitle(note.title);
    setDraftContent(note.content);
    setDraftCategory(note.category || 'General');
    setIsDirty(false);
  };

  const requestSelectNote = (note: NoteRecord) => {
    if (note.id === activeNoteId) return;
    if (isDirty) {
      setPendingAction({ kind: 'select', note });
      return;
    }
    applySelectedNote(note);
  };

  const createNoteImmediate = async () => {
    const initialCategory = categoryFilter !== 'all' ? categoryFilter : 'General';
    const created = await oracleClient.notes.create({
      title: 'Untitled note',
      content: '',
      category: initialCategory,
      pinned: false,
      archived: false,
    });
    const next = [created, ...notes];
    onNotesChange(next);
    if (viewFilter === 'archived') setViewFilter('active');
    applySelectedNote(created);
    await onRefreshActivity();
    showToast('New note created.', 'success');
  };

  const requestCreateNote = () => {
    if (isDirty) {
      setPendingAction({ kind: 'create' });
      return;
    }
    void createNoteImmediate();
  };

  const confirmDiscardAndProceed = () => {
    const action = pendingAction;
    setPendingAction(null);
    if (!action) return;
    if (action.kind === 'select') {
      applySelectedNote(action.note);
    } else {
      void createNoteImmediate();
    }
  };

  const handleSaveNote = async () => {
    if (!activeNote || saving) return;
    setSaving(true);
    try {
      const updated = await oracleClient.notes.update({
        id: activeNote.id,
        title: draftTitle.trim() || 'Untitled note',
        content: draftContent,
        category: draftCategory.trim() || 'General',
      });
      onNotesChange(
        notes
          .map((n) => (n.id === updated.id ? updated : n))
          .sort((a, b) => {
            if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
            return b.updatedAt.localeCompare(a.updatedAt);
          })
      );
      setDraftTitle(updated.title);
      setDraftCategory(updated.category);
      setIsDirty(false);
      showToast('Note saved.', 'success');
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Unable to save note.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleTogglePin = async (note: NoteRecord) => {
    try {
      const updated = await oracleClient.notes.update({
        id: note.id,
        pinned: !note.pinned,
      });
      onNotesChange(notes.map((n) => (n.id === updated.id ? updated : n)));
      showToast(updated.pinned ? 'Note pinned.' : 'Note unpinned.', 'info');
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Could not update pin state.', 'error');
    }
  };

  const handleToggleArchive = async (note: NoteRecord) => {
    try {
      const updated = await oracleClient.notes.update({
        id: note.id,
        archived: !note.archived,
        pinned: note.archived ? note.pinned : false,
      });
      onNotesChange(notes.map((n) => (n.id === updated.id ? updated : n)));
      if (activeNoteId === note.id && viewFilter === 'active' && updated.archived) {
        setIsDirty(false);
      }
      await onRefreshActivity();
      showToast(updated.archived ? 'Note archived.' : 'Note restored.', 'info');
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Could not update archive state.', 'error');
    }
  };

  const confirmDeleteNote = async () => {
    if (!noteToDelete) return;
    try {
      await oracleClient.notes.remove(noteToDelete.id);
      const remaining = notes.filter((n) => n.id !== noteToDelete.id);
      onNotesChange(remaining);
      if (activeNoteId === noteToDelete.id) {
        applySelectedNote(remaining[0] ?? null);
      }
      await onRefreshActivity();
      showToast('Note deleted.', 'info');
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Could not delete note.', 'error');
    } finally {
      setNoteToDelete(null);
    }
  };

  return (
    <div className="mt-6 grid min-h-0 flex-1 grid-cols-1 gap-5 lg:grid-cols-12">
      {/* Sidebar Rail */}
      <div className="flex flex-col overflow-hidden rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] lg:col-span-4">
        <div className="flex items-center gap-2 border-b border-[var(--border-subtle)] p-3">
          <div className="flex flex-1 items-center gap-2 rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)] px-2.5 py-1.5">
            <Search className="h-3.5 w-3.5 text-[var(--text-muted)]" />
            <input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search titles, text, category..."
              className="w-full bg-transparent text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
            />
          </div>
          <button
            type="button"
            onClick={requestCreateNote}
            className="inline-flex h-8 shrink-0 items-center gap-1 rounded bg-[var(--accent)] px-3 text-xs font-medium text-[var(--accent-contrast)] hover:bg-[var(--accent-secondary)]"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>New</span>
          </button>
        </div>

        {/* View tabs */}
        <div className="flex flex-wrap items-center gap-1 border-b border-[var(--border-subtle)] px-3 py-2">
          {(
            [
              { id: 'active', label: `Active (${counts.active})` },
              { id: 'pinned', label: `Pinned (${counts.pinned})` },
              { id: 'archived', label: `Archived (${counts.archived})` },
              { id: 'all', label: `All (${counts.all})` },
            ] as Array<{ id: NoteViewFilter; label: string }>
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setViewFilter(item.id)}
              className={`rounded px-2 py-1 text-[11px] transition-colors ${
                viewFilter === item.id
                  ? 'bg-[var(--accent-soft)] font-medium text-[var(--accent)]'
                  : 'text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {/* Category + Sort row */}
        <div className="flex items-center gap-2 border-b border-[var(--border-subtle)] px-3 py-2">
          <Folder className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            aria-label="Filter by category"
            className="min-w-0 flex-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)] px-2 py-1 text-[11px] text-[var(--text-primary)] focus:outline-none"
          >
            <option value="all">All categories</option>
            {usedCategories.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>
          <select
            value={sortMode}
            onChange={(e) => setSortMode(e.target.value as NoteSortMode)}
            aria-label="Sort notes"
            className="rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)] px-2 py-1 text-[11px] text-[var(--text-primary)] focus:outline-none"
          >
            <option value="updated">Updated</option>
            <option value="created">Created</option>
            <option value="title">Title</option>
          </select>
        </div>

        {/* Note List */}
        <div className="oracle-scroll flex-1 overflow-y-auto">
          {filteredNotes.length === 0 ? (
            <div className="px-5 py-12 text-center">
              <p className="text-xs font-medium text-[var(--text-primary)]">
                {searchQuery || categoryFilter !== 'all'
                  ? 'No matching notes'
                  : viewFilter === 'archived'
                    ? 'No archived notes'
                    : viewFilter === 'pinned'
                      ? 'No pinned notes'
                      : 'No notes yet'}
              </p>
              <p className="mt-1 text-[11px] text-[var(--text-secondary)]">
                {searchQuery || categoryFilter !== 'all'
                  ? 'Try adjusting your search or category filter.'
                  : 'Create a note to keep checklists, specs, or reference notes stored locally.'}
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-[var(--border-subtle)]">
              {filteredNotes.map((note) => {
                const selected = note.id === activeNoteId;
                return (
                  <li key={note.id}>
                    <button
                      type="button"
                      onClick={() => requestSelectNote(note)}
                      className={`w-full px-4 py-3 text-left transition-colors ${
                        selected
                          ? 'bg-[var(--accent-soft)]'
                          : 'hover:bg-[var(--bg-elevated)]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <p className="truncate text-xs font-medium text-[var(--text-primary)]">
                          {note.title}
                        </p>
                        <div className="flex shrink-0 items-center gap-1">
                          {note.pinned && (
                            <Pin className="h-3 w-3 text-[var(--accent)]" aria-label="Pinned" />
                          )}
                          {note.archived && (
                            <Archive className="h-3 w-3 text-[var(--text-muted)]" aria-label="Archived" />
                          )}
                        </div>
                      </div>
                      <p className="mt-0.5 truncate text-[11px] text-[var(--text-secondary)]">
                        {note.content.trim() || 'Empty note'}
                      </p>
                      <p className="mt-1 flex items-center justify-between gap-2 font-mono-tabular text-[10px] text-[var(--text-muted)]">
                        <span className="truncate">{note.category || 'General'}</span>
                        <span className="shrink-0">{formatTimestamp(note.updatedAt)}</span>
                      </p>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {/* Recently modified quick strip */}
        {recentlyModified.length > 0 && (
          <div className="border-t border-[var(--border-subtle)] bg-[var(--bg-secondary)]/60 px-3 py-2">
            <p className="text-[10px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
              Recently modified
            </p>
            <div className="mt-1 flex flex-wrap gap-1.5">
              {recentlyModified.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => requestSelectNote(item)}
                  className="max-w-full truncate rounded border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2 py-0.5 text-[10px] text-[var(--text-secondary)] hover:border-[var(--accent)] hover:text-[var(--text-primary)]"
                >
                  {item.title}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Editor */}
      <div className="flex flex-col overflow-hidden rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] lg:col-span-8">
        {activeNote ? (
          <>
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--border-subtle)] px-5 py-3">
              <div className="min-w-[220px] flex-1">
                <input
                  value={draftTitle}
                  onChange={(e) => {
                    setDraftTitle(e.target.value);
                    setIsDirty(true);
                  }}
                  placeholder="Note title"
                  className="w-full bg-transparent text-base font-semibold text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
                />
                <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-[var(--text-muted)]">
                  <span className="font-mono-tabular">
                    Created {formatTimestamp(activeNote.createdAt)}
                  </span>
                  <span className="font-mono-tabular">
                    Updated {formatTimestamp(activeNote.updatedAt)}
                  </span>
                  {isDirty && (
                    <span className="font-medium text-[var(--status-warning)]">
                      Unsaved changes
                    </span>
                  )}
                  {activeNote.archived && (
                    <span className="font-medium text-[var(--text-secondary)]">
                      Archived
                    </span>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <input
                  list="oracle-note-categories"
                  value={draftCategory}
                  onChange={(e) => {
                    setDraftCategory(e.target.value);
                    setIsDirty(true);
                  }}
                  aria-label="Note category"
                  placeholder="Category"
                  className="w-28 rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)] px-2 py-1 text-[11px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
                />
                <datalist id="oracle-note-categories">
                  {categories.map((cat) => (
                    <option key={cat} value={cat} />
                  ))}
                </datalist>

                <button
                  type="button"
                  onClick={() => void handleSaveNote()}
                  disabled={!isDirty || saving}
                  className="rounded bg-[var(--accent)] px-3.5 py-1.5 text-xs font-medium text-[var(--accent-contrast)] transition-opacity hover:bg-[var(--accent-secondary)] disabled:opacity-40"
                >
                  {saving ? 'Saving…' : isDirty ? 'Save' : 'Saved'}
                </button>

                <button
                  type="button"
                  onClick={() => void handleTogglePin(activeNote)}
                  disabled={activeNote.archived}
                  title={activeNote.pinned ? 'Unpin note' : 'Pin note'}
                  aria-label={activeNote.pinned ? 'Unpin note' : 'Pin note'}
                  className={`rounded border p-1.5 transition-colors disabled:opacity-40 ${
                    activeNote.pinned
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                      : 'border-[var(--border-subtle)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {activeNote.pinned ? <PinOff className="h-3.5 w-3.5" /> : <Pin className="h-3.5 w-3.5" />}
                </button>

                <button
                  type="button"
                  onClick={() => void handleToggleArchive(activeNote)}
                  title={activeNote.archived ? 'Restore note' : 'Archive note'}
                  aria-label={activeNote.archived ? 'Restore note' : 'Archive note'}
                  className="rounded border border-[var(--border-subtle)] p-1.5 text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                >
                  {activeNote.archived ? (
                    <ArchiveRestore className="h-3.5 w-3.5" />
                  ) : (
                    <Archive className="h-3.5 w-3.5" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => setNoteToDelete(activeNote)}
                  aria-label="Delete note"
                  title="Delete note"
                  className="rounded border border-[var(--border-subtle)] p-1.5 text-[var(--text-secondary)] transition-colors hover:border-[var(--status-error)] hover:text-[var(--status-error)]"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            <textarea
              value={draftContent}
              onChange={(e) => {
                setDraftContent(e.target.value);
                setIsDirty(true);
              }}
              placeholder="Write your plain-text note here. Content stays stored locally."
              className="oracle-scroll flex-1 resize-none bg-transparent p-5 text-sm leading-relaxed text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
            />
          </>
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
            <p className="text-sm font-medium text-[var(--text-primary)]">No note selected</p>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">
              Select a note from the list or create a new local note.
            </p>
            <button
              type="button"
              onClick={requestCreateNote}
              className="mt-4 rounded bg-[var(--accent)] px-4 py-2 text-xs font-medium text-[var(--accent-contrast)] hover:bg-[var(--accent-secondary)]"
            >
              Create note
            </button>
          </div>
        )}
      </div>

      <ConfirmDialog
        open={Boolean(pendingAction)}
        title="Discard unsaved changes?"
        description="Your current note has unsaved edits. Continuing will discard them."
        confirmLabel="Discard changes"
        destructive
        onCancel={() => setPendingAction(null)}
        onConfirm={confirmDiscardAndProceed}
      />

      <ConfirmDialog
        open={Boolean(noteToDelete)}
        title="Delete note?"
        description={`"${noteToDelete?.title ?? ''}" will be permanently removed from local storage.`}
        confirmLabel="Delete note"
        destructive
        onCancel={() => setNoteToDelete(null)}
        onConfirm={() => void confirmDeleteNote()}
      />
    </div>
  );
}
