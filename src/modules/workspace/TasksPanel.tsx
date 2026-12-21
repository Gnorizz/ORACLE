import { useMemo, useState } from 'react';
import {
  Check,
  Edit3,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import { ConfirmDialog } from '../../components/common/ConfirmDialog';
import { oracleClient } from '../../services/oracleClient';
import type { TaskPriority, TaskRecord, TaskStatus } from '../../types/oracle';
import { formatDueDate } from '../../utils/format';
import {
  isTaskOverdueLocal,
  isTaskTodayLocal,
  isTaskUpcomingLocal,
} from '../../utils/productivity';

type TaskViewFilter = 'all' | 'today' | 'upcoming' | 'overdue' | 'completed';
type TaskSortMode = 'due' | 'priority' | 'updated' | 'title';

const PRIORITY_RANK: Record<TaskPriority, number> = {
  urgent: 0,
  high: 1,
  normal: 2,
  low: 3,
};

const DEFAULT_TASK_CATEGORIES = ['General', 'System', 'Work', 'Personal', 'Maintenance'];

const STATUS_LABELS: Record<TaskStatus, string> = {
  todo: 'To do',
  'in-progress': 'In progress',
  done: 'Done',
};

interface TasksPanelProps {
  tasks: TaskRecord[];
  onTasksChange: (next: TaskRecord[]) => void;
  onRefreshActivity: () => Promise<void>;
  showToast: (message: string, level?: 'info' | 'success' | 'warning' | 'error') => void;
}

export function TasksPanel({
  tasks,
  onTasksChange,
  onRefreshActivity,
  showToast,
}: TasksPanelProps) {
  const [viewFilter, setViewFilter] = useState<TaskViewFilter>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortMode, setSortMode] = useState<TaskSortMode>('due');

  // Create form
  const [newTitle, setNewTitle] = useState('');
  const [newNotes, setNewNotes] = useState('');
  const [newDue, setNewDue] = useState('');
  const [newPriority, setNewPriority] = useState<TaskPriority>('normal');
  const [newStatus, setNewStatus] = useState<TaskStatus>('todo');
  const [newCategory, setNewCategory] = useState('General');
  const [showCreateNotes, setShowCreateNotes] = useState(false);

  // Edit form
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [editDue, setEditDue] = useState('');
  const [editPriority, setEditPriority] = useState<TaskPriority>('normal');
  const [editStatus, setEditStatus] = useState<TaskStatus>('todo');
  const [editCategory, setEditCategory] = useState('General');

  const [taskToDelete, setTaskToDelete] = useState<TaskRecord | null>(null);

  const categories = useMemo(() => {
    const set = new Set<string>(DEFAULT_TASK_CATEGORIES);
    for (const t of tasks) {
      if (t.category && t.category.trim()) set.add(t.category.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [tasks]);

  const usedCategories = useMemo(() => {
    const set = new Set<string>();
    for (const t of tasks) {
      if (t.category && t.category.trim()) set.add(t.category.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [tasks]);

  const stats = useMemo(() => {
    let active = 0;
    let completed = 0;
    let overdue = 0;
    let dueToday = 0;
    for (const t of tasks) {
      const done = t.completed || t.status === 'done';
      if (done) completed += 1;
      else {
        active += 1;
        if (isTaskOverdueLocal(t.dueDate, done)) overdue += 1;
        if (isTaskTodayLocal(t.dueDate)) dueToday += 1;
      }
    }
    return { total: tasks.length, active, completed, overdue, dueToday };
  }, [tasks]);

  const filteredTasks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = tasks.filter((task) => {
      const done = task.completed || task.status === 'done';
      if (viewFilter === 'today' && (done || !isTaskTodayLocal(task.dueDate))) return false;
      if (viewFilter === 'upcoming' && !isTaskUpcomingLocal(task.dueDate, done)) return false;
      if (viewFilter === 'overdue' && !isTaskOverdueLocal(task.dueDate, done)) return false;
      if (viewFilter === 'completed' && !done) return false;
      if (categoryFilter !== 'all' && task.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        task.title.toLowerCase().includes(q) ||
        task.notes.toLowerCase().includes(q) ||
        task.category.toLowerCase().includes(q)
      );
    });

    return [...list].sort((a, b) => {
      const aDone = a.completed || a.status === 'done';
      const bDone = b.completed || b.status === 'done';
      if (aDone !== bDone && viewFilter !== 'completed') return aDone ? 1 : -1;
      if (sortMode === 'priority') {
        const diff = (PRIORITY_RANK[a.priority] ?? 2) - (PRIORITY_RANK[b.priority] ?? 2);
        if (diff !== 0) return diff;
      }
      if (sortMode === 'title') return a.title.localeCompare(b.title);
      if (sortMode === 'updated') return b.updatedAt.localeCompare(a.updatedAt);
      const aDue = a.dueDate ?? '9999-12-31';
      const bDue = b.dueDate ?? '9999-12-31';
      if (aDue !== bDue) return aDue.localeCompare(bDue);
      return b.updatedAt.localeCompare(a.updatedAt);
    });
  }, [tasks, viewFilter, categoryFilter, searchQuery, sortMode]);

  const handleCreateTask = async (event: React.FormEvent) => {
    event.preventDefault();
    const title = newTitle.trim();
    if (!title) return;
    try {
      const created = await oracleClient.tasks.create({
        title,
        notes: newNotes.trim(),
        dueDate: newDue || null,
        priority: newPriority,
        status: newStatus,
        category: newCategory.trim() || 'General',
      });
      onTasksChange([created, ...tasks]);
      setNewTitle('');
      setNewNotes('');
      setNewDue('');
      setNewPriority('normal');
      setNewStatus('todo');
      setShowCreateNotes(false);
      await onRefreshActivity();
      showToast('Task added.', 'success');
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Unable to add task.', 'error');
    }
  };

  const toggleComplete = async (task: TaskRecord) => {
    const nextDone = !(task.completed || task.status === 'done');
    try {
      const updated = await oracleClient.tasks.update({
        id: task.id,
        completed: nextDone,
        status: nextDone ? 'done' : 'todo',
      });
      onTasksChange(tasks.map((t) => (t.id === updated.id ? updated : t)));
      await onRefreshActivity();
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Could not update task.', 'error');
    }
  };

  const startEdit = (task: TaskRecord) => {
    setEditingId(task.id);
    setEditTitle(task.title);
    setEditNotes(task.notes);
    setEditDue(task.dueDate ?? '');
    setEditPriority(task.priority);
    setEditStatus(task.status);
    setEditCategory(task.category || 'General');
  };

  const saveEdit = async () => {
    if (!editingId || !editTitle.trim()) return;
    try {
      const updated = await oracleClient.tasks.update({
        id: editingId,
        title: editTitle.trim(),
        notes: editNotes.trim(),
        dueDate: editDue || null,
        priority: editPriority,
        status: editStatus,
        completed: editStatus === 'done',
        category: editCategory.trim() || 'General',
      });
      onTasksChange(tasks.map((t) => (t.id === updated.id ? updated : t)));
      setEditingId(null);
      await onRefreshActivity();
      showToast('Task updated.', 'success');
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Could not update task.', 'error');
    }
  };

  const confirmDelete = async () => {
    if (!taskToDelete) return;
    try {
      await oracleClient.tasks.remove(taskToDelete.id);
      onTasksChange(tasks.filter((t) => t.id !== taskToDelete.id));
      await onRefreshActivity();
      showToast('Task deleted.', 'info');
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Could not delete task.', 'error');
    } finally {
      setTaskToDelete(null);
    }
  };

  const priorityTone = (priority: TaskPriority, done: boolean): string => {
    if (done) return 'text-[var(--text-muted)]';
    if (priority === 'urgent') return 'text-[var(--status-error)] font-medium';
    if (priority === 'high') return 'text-[var(--status-warning)]';
    return 'text-[var(--text-muted)]';
  };

  return (
    <div className="mt-6 flex min-h-0 flex-1 flex-col gap-4">
      {/* Stats Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        {[
          { label: 'Total', value: stats.total, tone: 'text-[var(--text-primary)]' },
          { label: 'Active', value: stats.active, tone: 'text-[var(--text-primary)]' },
          { label: 'Due Today', value: stats.dueToday, tone: stats.dueToday > 0 ? 'text-[var(--accent)]' : 'text-[var(--text-primary)]' },
          { label: 'Overdue', value: stats.overdue, tone: stats.overdue > 0 ? 'text-[var(--status-error)]' : 'text-[var(--text-primary)]' },
          { label: 'Completed', value: stats.completed, tone: 'text-[var(--status-success)]' },
        ].map((stat) => (
          <div
            key={stat.label}
            className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] px-4 py-3"
          >
            <p className="text-[11px] text-[var(--text-secondary)]">{stat.label}</p>
            <p className={`mt-1 font-mono-tabular text-lg font-semibold ${stat.tone}`}>
              {stat.value}
            </p>
          </div>
        ))}
      </div>

      {/* Add Task Form */}
      <form
        onSubmit={(e) => void handleCreateTask(e)}
        className="space-y-3 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4"
      >
        <div className="grid grid-cols-1 gap-2.5 md:grid-cols-12">
          <input
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            placeholder="Add a task..."
            className="rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-3 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none md:col-span-4"
          />
          <input
            list="oracle-task-categories"
            value={newCategory}
            onChange={(e) => setNewCategory(e.target.value)}
            aria-label="Category"
            placeholder="Category"
            className="rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-3 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none md:col-span-2"
          />
          <datalist id="oracle-task-categories">
            {categories.map((cat) => (
              <option key={cat} value={cat} />
            ))}
          </datalist>
          <input
            type="date"
            value={newDue}
            onChange={(e) => setNewDue(e.target.value)}
            aria-label="Due date"
            className="rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-2.5 py-2 font-mono-tabular text-xs text-[var(--text-primary)] focus:outline-none md:col-span-2"
          />
          <select
            value={newPriority}
            onChange={(e) => setNewPriority(e.target.value as TaskPriority)}
            aria-label="Priority"
            className="rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-2.5 py-2 text-xs text-[var(--text-primary)] focus:outline-none md:col-span-1"
          >
            <option value="low">Low</option>
            <option value="normal">Normal</option>
            <option value="high">High</option>
            <option value="urgent">Urgent</option>
          </select>
          <select
            value={newStatus}
            onChange={(e) => setNewStatus(e.target.value as TaskStatus)}
            aria-label="Status"
            className="rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-2.5 py-2 text-xs text-[var(--text-primary)] focus:outline-none md:col-span-1"
          >
            <option value="todo">To do</option>
            <option value="in-progress">In progress</option>
            <option value="done">Done</option>
          </select>
          <button
            type="submit"
            disabled={!newTitle.trim()}
            className="inline-flex items-center justify-center gap-1.5 rounded bg-[var(--accent)] px-3 py-2 text-xs font-medium text-[var(--accent-contrast)] transition-opacity hover:bg-[var(--accent-secondary)] disabled:opacity-40 md:col-span-2"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add task</span>
          </button>
        </div>

        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => setShowCreateNotes((v) => !v)}
            className="text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            {showCreateNotes ? 'Hide description' : '+ Add description / notes'}
          </button>
        </div>

        {showCreateNotes && (
          <textarea
            value={newNotes}
            onChange={(e) => setNewNotes(e.target.value)}
            rows={2}
            placeholder="Optional details or context for this task..."
            className="w-full resize-none rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-3 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
          />
        )}
      </form>

      {/* Task List Card */}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-4 py-3">
          <div className="flex flex-wrap items-center gap-1">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'today', label: 'Today' },
                { id: 'upcoming', label: 'Upcoming' },
                { id: 'overdue', label: 'Overdue' },
                { id: 'completed', label: 'Completed' },
              ] as Array<{ id: TaskViewFilter; label: string }>
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setViewFilter(item.id)}
                className={`rounded px-2.5 py-1 text-xs transition-colors ${
                  viewFilter === item.id
                    ? 'bg-[var(--accent-soft)] font-medium text-[var(--accent)]'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)] px-2.5 py-1">
              <Search className="h-3.5 w-3.5 text-[var(--text-muted)]" />
              <input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search tasks..."
                className="w-36 bg-transparent text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
              />
            </div>

            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              aria-label="Filter by category"
              className="rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)] px-2 py-1 text-xs text-[var(--text-primary)] focus:outline-none"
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
              onChange={(e) => setSortMode(e.target.value as TaskSortMode)}
              aria-label="Sort tasks"
              className="rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)] px-2 py-1 text-xs text-[var(--text-primary)] focus:outline-none"
            >
              <option value="due">Due date</option>
              <option value="priority">Priority</option>
              <option value="updated">Updated</option>
              <option value="title">Title</option>
            </select>

            <span className="font-mono-tabular text-[11px] text-[var(--text-muted)]">
              {filteredTasks.length} shown
            </span>
          </div>
        </div>

        <div className="oracle-scroll flex-1 overflow-y-auto">
          {filteredTasks.length === 0 ? (
            <div className="px-6 py-12 text-center">
              <p className="text-xs font-medium text-[var(--text-primary)]">No tasks in this view</p>
              <p className="mt-1 text-[11px] text-[var(--text-secondary)]">
                {searchQuery || categoryFilter !== 'all'
                  ? 'Adjust your search or category filter to see more tasks.'
                  : 'Add a maintenance reminder, upgrade checklist, or daily task above.'}
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-[var(--border-subtle)]">
              {filteredTasks.map((task) => {
                const done = task.completed || task.status === 'done';
                const overdue = isTaskOverdueLocal(task.dueDate, done);
                const isToday = !done && isTaskTodayLocal(task.dueDate);
                const isEditing = editingId === task.id;

                return (
                  <li key={task.id} className="px-4 py-3 transition-colors hover:bg-[var(--bg-elevated)]/40">
                    {isEditing ? (
                      <div className="space-y-2.5">
                        <div className="grid grid-cols-1 gap-2 md:grid-cols-12">
                          <input
                            value={editTitle}
                            onChange={(e) => setEditTitle(e.target.value)}
                            className="rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] md:col-span-4"
                          />
                          <input
                            list="oracle-task-categories"
                            value={editCategory}
                            onChange={(e) => setEditCategory(e.target.value)}
                            placeholder="Category"
                            className="rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] md:col-span-2"
                          />
                          <input
                            type="date"
                            value={editDue}
                            onChange={(e) => setEditDue(e.target.value)}
                            className="rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-2.5 py-1.5 font-mono-tabular text-xs text-[var(--text-primary)] md:col-span-2"
                          />
                          <select
                            value={editPriority}
                            onChange={(e) => setEditPriority(e.target.value as TaskPriority)}
                            className="rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] md:col-span-2"
                          >
                            <option value="low">Low</option>
                            <option value="normal">Normal</option>
                            <option value="high">High</option>
                            <option value="urgent">Urgent</option>
                          </select>
                          <select
                            value={editStatus}
                            onChange={(e) => setEditStatus(e.target.value as TaskStatus)}
                            className="rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] md:col-span-2"
                          >
                            <option value="todo">To do</option>
                            <option value="in-progress">In progress</option>
                            <option value="done">Done</option>
                          </select>
                        </div>
                        <textarea
                          value={editNotes}
                          onChange={(e) => setEditNotes(e.target.value)}
                          rows={2}
                          placeholder="Optional task description..."
                          className="w-full resize-none rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
                        />
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => void saveEdit()}
                            className="rounded bg-[var(--accent)] px-3 py-1.5 text-xs font-medium text-[var(--accent-contrast)]"
                          >
                            Save changes
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingId(null)}
                            className="rounded border border-[var(--border-default)] px-3 py-1.5 text-xs text-[var(--text-secondary)]"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-start gap-3">
                        <button
                          type="button"
                          onClick={() => void toggleComplete(task)}
                          aria-label={done ? 'Mark task incomplete' : 'Mark task complete'}
                          className={`mt-0.5 flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded-sm border transition-colors ${
                            done
                              ? 'border-[var(--status-success)] bg-[var(--status-success)] text-[#101114]'
                              : 'border-[var(--border-strong)] bg-transparent hover:border-[var(--accent)]'
                          }`}
                        >
                          {done && <Check className="h-3 w-3" strokeWidth={2.5} />}
                        </button>
                        <div className="min-w-0 flex-1">
                          <p
                            className={`text-xs font-medium ${
                              done
                                ? 'text-[var(--text-muted)] line-through'
                                : 'text-[var(--text-primary)]'
                            }`}
                          >
                            {task.title}
                          </p>
                          {task.notes.trim() && (
                            <p className="mt-0.5 whitespace-pre-wrap text-[11px] leading-relaxed text-[var(--text-secondary)]">
                              {task.notes}
                            </p>
                          )}
                          <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[var(--text-muted)]">
                            <span className={priorityTone(task.priority, done)}>
                              {task.priority} priority
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>{STATUS_LABELS[task.status]}</span>
                            <span aria-hidden="true">·</span>
                            <span>{task.category || 'General'}</span>
                            <span aria-hidden="true">·</span>
                            <span
                              className={
                                overdue
                                  ? 'text-[var(--status-error)]'
                                  : isToday
                                    ? 'text-[var(--accent)]'
                                    : 'font-mono-tabular'
                              }
                            >
                              {overdue
                                ? `Overdue (${formatDueDate(task.dueDate)})`
                                : isToday
                                  ? 'Due today'
                                  : formatDueDate(task.dueDate)}
                            </span>
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            onClick={() => startEdit(task)}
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

      <ConfirmDialog
        open={Boolean(taskToDelete)}
        title="Delete task?"
        description={`"${taskToDelete?.title ?? ''}" will be permanently removed from local storage.`}
        confirmLabel="Delete task"
        destructive
        onCancel={() => setTaskToDelete(null)}
        onConfirm={() => void confirmDelete()}
      />
    </div>
  );
}
