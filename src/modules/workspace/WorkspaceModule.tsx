import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Edit3,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import { useOracle } from '../../app/providers/OracleProvider';
import { ConfirmDialog } from '../../components/common/ConfirmDialog';
import { oracleClient } from '../../services/oracleClient';
import type { NoteRecord, TaskPriority, TaskRecord } from '../../types/oracle';
import { formatDueDate, formatTimestamp, isTaskOverdue } from '../../utils/format';

type WorkspaceTab = 'notes' | 'tasks' | 'widgets' | 'upcoming';
type TaskFilter = 'all' | 'active' | 'completed' | 'overdue';

export function WorkspaceModule() {
  const { settings, updateSettings, refreshActivity, showToast } = useOracle();
  const [tab, setTab] = useState<WorkspaceTab>('notes');

  // Notes state
  const [notes, setNotes] = useState<NoteRecord[]>([]);
  const [noteSearch, setNoteSearch] = useState('');
  const [activeNoteId, setActiveNoteId] = useState<string | null>(null);
  const [noteTitle, setNoteTitle] = useState('');
  const [noteContent, setNoteContent] = useState('');
  const [noteDirty, setNoteDirty] = useState(false);
  const [noteToDelete, setNoteToDelete] = useState<NoteRecord | null>(null);

  // Tasks state
  const [tasks, setTasks] = useState<TaskRecord[]>([]);
  const [taskFilter, setTaskFilter] = useState<TaskFilter>('all');
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [newTaskDue, setNewTaskDue] = useState('');
  const [newTaskPriority, setNewTaskPriority] = useState<TaskPriority>('normal');
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [editTaskTitle, setEditTaskTitle] = useState('');
  const [editTaskDue, setEditTaskDue] = useState('');
  const [editTaskPriority, setEditTaskPriority] = useState<TaskPriority>('normal');
  const [taskToDelete, setTaskToDelete] = useState<TaskRecord | null>(null);

  const densityPadding = settings.appearance.density === 'compact' ? 'p-4 lg:p-5' : 'p-6 lg:p-8';

  useEffect(() => {
    void (async () => {
      const [loadedNotes, loadedTasks] = await Promise.all([
        oracleClient.notes.list(),
        oracleClient.tasks.list(),
      ]);
      setNotes(loadedNotes);
      setTasks(loadedTasks);
      if (loadedNotes.length > 0) {
        setActiveNoteId(loadedNotes[0].id);
        setNoteTitle(loadedNotes[0].title);
        setNoteContent(loadedNotes[0].content);
      }
    })();
  }, []);

  const filteredNotes = useMemo(() => {
    const q = noteSearch.trim().toLowerCase();
    if (!q) return notes;
    return notes.filter(
      (n) => n.title.toLowerCase().includes(q) || n.content.toLowerCase().includes(q)
    );
  }, [notes, noteSearch]);

  const activeNote = notes.find((n) => n.id === activeNoteId) ?? null;

  const selectNote = (note: NoteRecord) => {
    setActiveNoteId(note.id);
    setNoteTitle(note.title);
    setNoteContent(note.content);
    setNoteDirty(false);
  };

  const handleCreateNote = async () => {
    const created = await oracleClient.notes.create({
      title: 'Untitled note',
      content: '',
    });
    const next = [created, ...notes];
    setNotes(next);
    selectNote(created);
    await refreshActivity();
    showToast('New note created.', 'success');
  };

  const handleSaveNote = async () => {
    if (!activeNote) return;
    const safeTitle = noteTitle.trim() || 'Untitled note';
    const updated = await oracleClient.notes.update({
      id: activeNote.id,
      title: safeTitle,
      content: noteContent,
    });
    setNotes((prev) =>
      prev
        .map((n) => (n.id === updated.id ? updated : n))
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    );
    setNoteTitle(updated.title);
    setNoteDirty(false);
    showToast('Note saved locally.', 'success');
  };

  const confirmDeleteNote = async () => {
    if (!noteToDelete) return;
    await oracleClient.notes.remove(noteToDelete.id);
    const remaining = notes.filter((n) => n.id !== noteToDelete.id);
    setNotes(remaining);
    if (activeNoteId === noteToDelete.id) {
      if (remaining[0]) {
        selectNote(remaining[0]);
      } else {
        setActiveNoteId(null);
        setNoteTitle('');
        setNoteContent('');
        setNoteDirty(false);
      }
    }
    setNoteToDelete(null);
    await refreshActivity();
    showToast('Note deleted.', 'info');
  };

  const filteredTasks = useMemo(() => {
    return tasks.filter((task) => {
      if (taskFilter === 'active') return !task.completed;
      if (taskFilter === 'completed') return task.completed;
      if (taskFilter === 'overdue') return isTaskOverdue(task.dueDate, task.completed);
      return true;
    });
  }, [tasks, taskFilter]);

  const handleCreateTask = async (event: React.FormEvent) => {
    event.preventDefault();
    const title = newTaskTitle.trim();
    if (!title) return;
    const created = await oracleClient.tasks.create({
      title,
      notes: '',
      dueDate: newTaskDue || null,
      priority: newTaskPriority,
    });
    setTasks((prev) => [created, ...prev]);
    setNewTaskTitle('');
    setNewTaskDue('');
    setNewTaskPriority('normal');
    await refreshActivity();
  };

  const toggleTask = async (task: TaskRecord) => {
    const updated = await oracleClient.tasks.update({
      id: task.id,
      completed: !task.completed,
    });
    setTasks((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
    await refreshActivity();
  };

  const startEditTask = (task: TaskRecord) => {
    setEditingTaskId(task.id);
    setEditTaskTitle(task.title);
    setEditTaskDue(task.dueDate ?? '');
    setEditTaskPriority(task.priority);
  };

  const saveEditTask = async () => {
    if (!editingTaskId || !editTaskTitle.trim()) return;
    const updated = await oracleClient.tasks.update({
      id: editingTaskId,
      title: editTaskTitle.trim(),
      dueDate: editTaskDue || null,
      priority: editTaskPriority,
    });
    setTasks((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
    setEditingTaskId(null);
    showToast('Task updated.', 'success');
  };

  const confirmDeleteTask = async () => {
    if (!taskToDelete) return;
    await oracleClient.tasks.remove(taskToDelete.id);
    setTasks((prev) => prev.filter((t) => t.id !== taskToDelete.id));
    setTaskToDelete(null);
    await refreshActivity();
    showToast('Task deleted.', 'info');
  };

  const activeCount = tasks.filter((t) => !t.completed).length;

  return (
    <div className={`mx-auto flex h-full w-full max-w-[1320px] flex-col ${densityPadding}`}>
      <div className="flex flex-col gap-4 border-b border-[var(--border-subtle)] pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
            Workspace
          </h1>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            Local-first personal notes, tasks, and Overview widget preferences.
          </p>
        </div>

        <div className="flex items-center rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)] p-0.5">
          {(
            [
              { id: 'notes', label: `Notes (${notes.length})` },
              { id: 'tasks', label: `Tasks (${activeCount})` },
              { id: 'widgets', label: 'Widgets' },
              { id: 'upcoming', label: 'Planned' },
            ] as Array<{ id: WorkspaceTab; label: string }>
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`whitespace-nowrap rounded-sm px-3 py-1.5 text-xs font-medium transition-colors ${
                tab === item.id
                  ? 'bg-[var(--bg-elevated)] text-[var(--accent)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {/* NOTES TAB */}
      {tab === 'notes' && (
        <div className="mt-6 grid min-h-0 flex-1 grid-cols-1 gap-5 lg:grid-cols-12">
          <div className="flex flex-col overflow-hidden rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] lg:col-span-4">
            <div className="flex items-center gap-2 border-b border-[var(--border-subtle)] p-3">
              <div className="flex flex-1 items-center gap-2 rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)] px-2.5 py-1.5">
                <Search className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                <input
                  value={noteSearch}
                  onChange={(e) => setNoteSearch(e.target.value)}
                  placeholder="Search notes..."
                  className="w-full bg-transparent text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
                />
              </div>
              <button
                type="button"
                onClick={() => void handleCreateNote()}
                className="inline-flex h-8 shrink-0 items-center gap-1 rounded bg-[var(--accent)] px-3 text-xs font-medium text-[var(--accent-contrast)] hover:bg-[var(--accent-secondary)]"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>New</span>
              </button>
            </div>

            <div className="oracle-scroll flex-1 overflow-y-auto">
              {filteredNotes.length === 0 ? (
                <div className="px-5 py-12 text-center">
                  <p className="text-xs font-medium text-[var(--text-primary)]">
                    {noteSearch ? 'No matching notes' : 'No notes yet'}
                  </p>
                  <p className="mt-1 text-[11px] text-[var(--text-secondary)]">
                    {noteSearch
                      ? 'Try a different keyword.'
                      : 'Create a note to store reference steps, checklists, or system observations.'}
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
                          onClick={() => selectNote(note)}
                          className={`w-full px-4 py-3 text-left transition-colors ${
                            selected
                              ? 'bg-[var(--accent-soft)]'
                              : 'hover:bg-[var(--bg-elevated)]'
                          }`}
                        >
                          <p className="truncate text-xs font-medium text-[var(--text-primary)]">
                            {note.title}
                          </p>
                          <p className="mt-0.5 truncate text-[11px] text-[var(--text-secondary)]">
                            {note.content.trim() || 'Empty note'}
                          </p>
                          <p className="mt-1 font-mono-tabular text-[10px] text-[var(--text-muted)]">
                            Updated {formatTimestamp(note.updatedAt)}
                          </p>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>

          <div className="flex flex-col overflow-hidden rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] lg:col-span-8">
            {activeNote ? (
              <>
                <div className="flex items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-5 py-3">
                  <div className="min-w-0 flex-1">
                    <input
                      value={noteTitle}
                      onChange={(e) => {
                        setNoteTitle(e.target.value);
                        setNoteDirty(true);
                      }}
                      placeholder="Note title"
                      className="w-full bg-transparent text-base font-semibold text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
                    />
                    <p className="mt-0.5 font-mono-tabular text-[10px] text-[var(--text-muted)]">
                      Created {formatTimestamp(activeNote.createdAt)} · Updated{' '}
                      {formatTimestamp(activeNote.updatedAt)}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleSaveNote()}
                      disabled={!noteDirty}
                      className="rounded bg-[var(--accent)] px-3.5 py-1.5 text-xs font-medium text-[var(--accent-contrast)] transition-opacity hover:bg-[var(--accent-secondary)] disabled:opacity-40"
                    >
                      {noteDirty ? 'Save' : 'Saved'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setNoteToDelete(activeNote)}
                      aria-label="Delete note"
                      className="rounded border border-[var(--border-subtle)] p-1.5 text-[var(--text-secondary)] transition-colors hover:border-[var(--status-error)] hover:text-[var(--status-error)]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
                <textarea
                  value={noteContent}
                  onChange={(e) => {
                    setNoteContent(e.target.value);
                    setNoteDirty(true);
                  }}
                  placeholder="Write your note here. Changes stay stored locally."
                  className="oracle-scroll flex-1 resize-none bg-transparent p-5 text-sm leading-relaxed text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
                />
              </>
            ) : (
              <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
                <p className="text-sm font-medium text-[var(--text-primary)]">No note selected</p>
                <p className="mt-1 text-xs text-[var(--text-secondary)]">
                  Select an existing note or create a new local note.
                </p>
                <button
                  type="button"
                  onClick={() => void handleCreateNote()}
                  className="mt-4 rounded bg-[var(--accent)] px-4 py-2 text-xs font-medium text-[var(--accent-contrast)] hover:bg-[var(--accent-secondary)]"
                >
                  Create first note
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TASKS TAB */}
      {tab === 'tasks' && (
        <div className="mt-6 flex min-h-0 flex-1 flex-col gap-5">
          <form
            onSubmit={(e) => void handleCreateTask(e)}
            className="grid grid-cols-1 gap-3 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 md:grid-cols-12"
          >
            <input
              value={newTaskTitle}
              onChange={(e) => setNewTaskTitle(e.target.value)}
              placeholder="Add a task..."
              className="rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-3 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none md:col-span-6"
            />
            <input
              type="date"
              value={newTaskDue}
              onChange={(e) => setNewTaskDue(e.target.value)}
              aria-label="Due date"
              className="rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-3 py-2 font-mono-tabular text-xs text-[var(--text-primary)] focus:outline-none md:col-span-2"
            />
            <select
              value={newTaskPriority}
              onChange={(e) => setNewTaskPriority(e.target.value as TaskPriority)}
              aria-label="Priority"
              className="rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-3 py-2 text-xs text-[var(--text-primary)] focus:outline-none md:col-span-2"
            >
              <option value="low">Low priority</option>
              <option value="normal">Normal priority</option>
              <option value="high">High priority</option>
            </select>
            <button
              type="submit"
              disabled={!newTaskTitle.trim()}
              className="inline-flex items-center justify-center gap-1.5 rounded bg-[var(--accent)] px-4 py-2 text-xs font-medium text-[var(--accent-contrast)] transition-opacity hover:bg-[var(--accent-secondary)] disabled:opacity-40 md:col-span-2"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add task</span>
            </button>
          </form>

          <div className="flex flex-1 flex-col overflow-hidden rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)]">
            <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-4 py-3">
              <div className="flex items-center gap-1">
                {(['all', 'active', 'completed', 'overdue'] as TaskFilter[]).map((key) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setTaskFilter(key)}
                    className={`rounded px-2.5 py-1 text-xs capitalize transition-colors ${
                      taskFilter === key
                        ? 'bg-[var(--accent-soft)] font-medium text-[var(--accent)]'
                        : 'text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {key}
                  </button>
                ))}
              </div>
              <span className="font-mono-tabular text-[11px] text-[var(--text-muted)]">
                {filteredTasks.length} shown
              </span>
            </div>

            <div className="oracle-scroll flex-1 overflow-y-auto">
              {filteredTasks.length === 0 ? (
                <div className="px-6 py-12 text-center">
                  <p className="text-xs font-medium text-[var(--text-primary)]">No tasks in this view</p>
                  <p className="mt-1 text-[11px] text-[var(--text-secondary)]">
                    Add a maintenance reminder, upgrade checklist, or daily task above.
                  </p>
                </div>
              ) : (
                <ul className="divide-y divide-[var(--border-subtle)]">
                  {filteredTasks.map((task) => {
                    const overdue = isTaskOverdue(task.dueDate, task.completed);
                    const isEditing = editingTaskId === task.id;

                    return (
                      <li key={task.id} className="px-4 py-3 transition-colors hover:bg-[var(--bg-elevated)]/45">
                        {isEditing ? (
                          <div className="flex flex-wrap items-center gap-2">
                            <input
                              value={editTaskTitle}
                              onChange={(e) => setEditTaskTitle(e.target.value)}
                              className="min-w-[200px] flex-1 rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
                            />
                            <input
                              type="date"
                              value={editTaskDue}
                              onChange={(e) => setEditTaskDue(e.target.value)}
                              className="rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-2.5 py-1.5 font-mono-tabular text-xs text-[var(--text-primary)]"
                            />
                            <select
                              value={editTaskPriority}
                              onChange={(e) => setEditTaskPriority(e.target.value as TaskPriority)}
                              className="rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
                            >
                              <option value="low">Low</option>
                              <option value="normal">Normal</option>
                              <option value="high">High</option>
                            </select>
                            <button
                              type="button"
                              onClick={() => void saveEditTask()}
                              className="rounded bg-[var(--accent)] px-3 py-1.5 text-xs font-medium text-[var(--accent-contrast)]"
                            >
                              Save
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingTaskId(null)}
                              className="rounded border border-[var(--border-default)] px-3 py-1.5 text-xs text-[var(--text-secondary)]"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <div className="flex items-center gap-3">
                            <button
                              type="button"
                              onClick={() => void toggleTask(task)}
                              aria-label={task.completed ? 'Mark task incomplete' : 'Mark task complete'}
                              className={`flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded-sm border transition-colors ${
                                task.completed
                                  ? 'border-[var(--status-success)] bg-[var(--status-success)] text-[#101114]'
                                  : 'border-[var(--border-strong)] bg-transparent hover:border-[var(--accent)]'
                              }`}
                            >
                              {task.completed && <Check className="h-3 w-3" strokeWidth={2.5} />}
                            </button>
                            <div className="min-w-0 flex-1">
                              <p
                                className={`truncate text-xs font-medium ${
                                  task.completed
                                    ? 'text-[var(--text-muted)] line-through'
                                    : 'text-[var(--text-primary)]'
                                }`}
                              >
                                {task.title}
                              </p>
                              <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                                <span
                                  className={
                                    task.priority === 'high' && !task.completed
                                      ? 'text-[var(--status-warning)]'
                                      : ''
                                  }
                                >
                                  {task.priority} priority
                                </span>
                                <span aria-hidden="true"> · </span>
                                <span className={overdue ? 'text-[var(--status-error)]' : 'font-mono-tabular'}>
                                  {overdue ? `Overdue (${formatDueDate(task.dueDate)})` : formatDueDate(task.dueDate)}
                                </span>
                              </p>
                            </div>
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => startEditTask(task)}
                                aria-label="Edit task"
                                className="rounded p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                              >
                                <Edit3 className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setTaskToDelete(task)}
                                aria-label="Delete task"
                                className="rounded p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--status-error)]"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>
        </div>
      )}

      {/* DASHBOARD WIDGETS TAB */}
      {tab === 'widgets' && (
        <div className="mt-6 max-w-2xl rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] p-6">
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">Overview dashboard widgets</h2>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            Choose which sections appear on the Overview landing page. Changes persist locally.
          </p>
          <ul className="mt-5 divide-y divide-[var(--border-subtle)]">
            {(
              [
                {
                  key: 'showSystemSummary',
                  label: 'System summary panels',
                  desc: 'CPU, Memory, Storage, and GPU tiles at the top of Overview.',
                },
                {
                  key: 'showPerformanceCharts',
                  label: 'Performance history charts',
                  desc: 'Recharts time-series view for CPU, Memory, and Network.',
                },
                {
                  key: 'showQuickActions',
                  label: 'Quick actions panel',
                  desc: 'Allowlisted Windows utilities and Downloads folder shortcut.',
                },
                {
                  key: 'showRecentActivity',
                  label: 'Recent activity feed',
                  desc: 'Local history of workspace actions and quick-action invocations.',
                },
              ] as const
            ).map((item) => (
              <li key={item.key} className="flex items-center justify-between gap-4 py-4">
                <div>
                  <p className="text-xs font-medium text-[var(--text-primary)]">{item.label}</p>
                  <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">{item.desc}</p>
                </div>
                <input
                  type="checkbox"
                  checked={settings.dashboardWidgets[item.key]}
                  onChange={() =>
                    void updateSettings((prev) => ({
                      ...prev,
                      dashboardWidgets: {
                        ...prev.dashboardWidgets,
                        [item.key]: !prev.dashboardWidgets[item.key],
                      },
                    }))
                  }
                  className="h-4 w-4 shrink-0 accent-[var(--accent)]"
                />
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* PLANNED WORKSPACE FEATURES TAB */}
      {tab === 'upcoming' && (
        <div className="mt-6 grid max-w-4xl grid-cols-1 gap-4 md:grid-cols-2">
          <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] p-5">
            <p className="text-[11px] font-medium text-[var(--text-muted)]">Scheduled · Phase 2</p>
            <h2 className="mt-1 text-sm font-semibold text-[var(--text-primary)]">Reminders</h2>
            <p className="mt-2 text-xs leading-relaxed text-[var(--text-secondary)]">
              Time-based desktop notifications delivered through Windows toast integration for recurring maintenance tasks and backups.
            </p>
          </div>
          <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] p-5">
            <p className="text-[11px] font-medium text-[var(--text-muted)]">Scheduled · Phase 2</p>
            <h2 className="mt-1 text-sm font-semibold text-[var(--text-primary)]">Saved links</h2>
            <p className="mt-2 text-xs leading-relaxed text-[var(--text-secondary)]">
              Curated local bookmarks opened through validated external-link guards (`https:` and `http:` only) so unsafe schemes are always blocked.
            </p>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(noteToDelete)}
        title="Delete note?"
        description={`"${noteToDelete?.title ?? ''}" will be permanently removed from local storage.`}
        confirmLabel="Delete note"
        destructive
        onCancel={() => setNoteToDelete(null)}
        onConfirm={() => void confirmDeleteNote()}
      />

      <ConfirmDialog
        open={Boolean(taskToDelete)}
        title="Delete task?"
        description={`"${taskToDelete?.title ?? ''}" will be permanently removed from local storage.`}
        confirmLabel="Delete task"
        destructive
        onCancel={() => setTaskToDelete(null)}
        onConfirm={() => void confirmDeleteTask()}
      />
    </div>
  );
}
