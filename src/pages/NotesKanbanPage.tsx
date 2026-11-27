import { useEffect, useState, type FormEvent } from 'react';
import { Bookmark, CheckCircle2, FileText, Plus, Save, Trash2 } from 'lucide-react';
import { api, postJson } from '../lib/api';
import type { Lang } from '../types';

interface NoteRow {
  id: number;
  title: string;
  content: string;
  updated_at: string;
}

interface BookmarkRow {
  id: number;
  name: string;
  url: string;
  category: string;
}

interface TaskRow {
  id: number;
  title: string;
  status: 'todo' | 'doing' | 'done';
  priority: string;
  created_at: string;
}

interface NotesKanbanPageProps {
  lang: Lang;
  onToast: (msg: string, isError?: boolean) => void;
}

export function NotesKanbanPage({ lang, onToast }: NotesKanbanPageProps) {
  const [tab, setTab] = useState<'notes' | 'kanban' | 'bookmarks'>('notes');
  const [notes, setNotes] = useState<NoteRow[]>([]);
  const [selectedNote, setSelectedNote] = useState<NoteRow | null>(null);
  const [noteTitle, setNoteTitle] = useState('');
  const [noteContent, setNoteContent] = useState('');

  const [tasks, setTasks] = useState<TaskRow[]>([]);
  const [taskTitle, setTaskTitle] = useState('');
  const [taskPriority, setTaskPriority] = useState('normal');

  const [bookmarks, setBookmarks] = useState<BookmarkRow[]>([]);
  const [bmName, setBmName] = useState('');
  const [bmUrl, setBmUrl] = useState('');
  const [bmCat, setBmCat] = useState('Dev');

  async function loadAll() {
    const [n, t, b] = await Promise.all([
      api<{ notes: NoteRow[] }>('/api/notes'),
      api<{ tasks: TaskRow[] }>('/api/tasks'),
      api<{ bookmarks: BookmarkRow[] }>('/api/bookmarks'),
    ]);
    setNotes(n.notes || []);
    setTasks(t.tasks || []);
    setBookmarks(b.bookmarks || []);
  }

  useEffect(() => {
    void loadAll();
  }, []);

  async function saveNote() {
    if (!noteTitle.trim()) return;
    const res = await postJson<{ id: number }>('/api/notes', {
      id: selectedNote?.id,
      title: noteTitle.trim(),
      content: noteContent,
    });
    await loadAll();
    setSelectedNote({ id: res.id, title: noteTitle.trim(), content: noteContent, updated_at: new Date().toISOString() });
    onToast('Note saved');
  }

  async function addTask(e: FormEvent) {
    e.preventDefault();
    if (!taskTitle.trim()) return;
    await postJson('/api/tasks', { title: taskTitle.trim(), status: 'todo', priority: taskPriority });
    setTaskTitle('');
    await loadAll();
  }

  async function moveTask(task: TaskRow, nextStatus: 'todo' | 'doing' | 'done') {
    await postJson('/api/tasks', { id: task.id, title: task.title, status: nextStatus, priority: task.priority });
    await loadAll();
  }

  async function addBookmark(e: FormEvent) {
    e.preventDefault();
    if (!bmName.trim() || !bmUrl.trim()) return;
    await postJson('/api/bookmarks', { name: bmName.trim(), url: bmUrl.trim(), category: bmCat.trim() || 'General' });
    setBmName('');
    setBmUrl('');
    await loadAll();
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-white">
            {lang === 'id' ? 'Catatan & Kanban' : 'Notes & Kanban'}
          </h1>
          <p className="text-xs text-zinc-400 mt-0.5">
            Persistent Markdown notes, 3-column Kanban sprint board, and quick bookmarks vault.
          </p>
        </div>

        <div className="inline-flex bg-[#161619] border border-white/[0.08] rounded-xl p-1 gap-1">
          {[
            { id: 'notes', label: 'Markdown Notes', icon: FileText },
            { id: 'kanban', label: 'Kanban Board', icon: CheckCircle2 },
            { id: 'bookmarks', label: 'Bookmarks', icon: Bookmark },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id as typeof tab)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
                  tab === item.id ? 'bg-[#1db954] text-[#06140a] font-bold' : 'text-zinc-400 hover:text-white'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {item.label}
              </button>
            );
          })}
        </div>
      </div>

      {tab === 'notes' && (
        <div className="grid grid-cols-1 lg:grid-cols-4 gap-4">
          <div className="bg-[#161619] border border-white/[0.08] rounded-xl p-4 space-y-2">
            <button
              type="button"
              onClick={() => {
                setSelectedNote(null);
                setNoteTitle('');
                setNoteContent('');
              }}
              className="w-full py-2 rounded-lg bg-[#1db954] text-[#06140a] text-xs font-bold cursor-pointer"
            >
              + New Note
            </button>
            <div className="space-y-1.5 max-h-96 overflow-y-auto pt-1">
              {notes.map((n) => (
                <div key={n.id} className="p-2.5 rounded-lg bg-[#0b0b0d] border border-white/[0.06] flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedNote(n);
                      setNoteTitle(n.title);
                      setNoteContent(n.content);
                    }}
                    className="min-w-0 flex-1 text-left cursor-pointer"
                  >
                    <div className="text-xs font-semibold text-white truncate">{n.title}</div>
                    <div className="text-[11px] font-mono text-zinc-500">{n.updated_at.slice(0, 10)}</div>
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await postJson('/api/notes/delete', { id: n.id });
                      if (selectedNote?.id === n.id) {
                        setSelectedNote(null);
                        setNoteTitle('');
                        setNoteContent('');
                      }
                      await loadAll();
                    }}
                    className="p-1 text-zinc-500 hover:text-red-400 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="lg:col-span-3 bg-[#161619] border border-white/[0.08] rounded-xl p-5 space-y-3">
            <div className="flex gap-2">
              <input
                value={noteTitle}
                onChange={(e) => setNoteTitle(e.target.value)}
                placeholder="Note title..."
                className="flex-1 px-3 py-2 rounded-lg bg-[#0b0b0d] border border-white/[0.08] text-sm font-semibold text-white"
              />
              <button
                type="button"
                onClick={saveNote}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#1db954] text-[#06140a] text-xs font-bold cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" /> Save Note
              </button>
            </div>
            <textarea
              value={noteContent}
              onChange={(e) => setNoteContent(e.target.value)}
              placeholder="Write Markdown notes, runbooks, or checklists..."
              className="w-full h-80 p-3 rounded-lg bg-[#0b0b0d] border border-white/[0.08] font-mono text-xs text-zinc-200"
            />
          </div>
        </div>
      )}

      {tab === 'kanban' && (
        <div className="space-y-4">
          <form onSubmit={addTask} className="bg-[#161619] border border-white/[0.08] rounded-xl p-4 flex flex-wrap gap-2">
            <input
              value={taskTitle}
              onChange={(e) => setTaskTitle(e.target.value)}
              placeholder="Add Kanban task..."
              className="flex-1 min-w-[200px] px-3 py-2 rounded-lg bg-[#0b0b0d] border border-white/[0.08] text-xs text-white"
            />
            <select
              value={taskPriority}
              onChange={(e) => setTaskPriority(e.target.value)}
              className="px-3 py-2 rounded-lg bg-[#0b0b0d] border border-white/[0.08] text-xs text-white"
            >
              <option value="low">Low</option>
              <option value="normal">Normal</option>
              <option value="high">High</option>
            </select>
            <button type="submit" className="inline-flex items-center gap-1 px-4 py-2 rounded-lg bg-[#1db954] text-[#06140a] text-xs font-bold cursor-pointer">
              <Plus className="w-3.5 h-3.5" /> Add Task
            </button>
          </form>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {(['todo', 'doing', 'done'] as const).map((col) => {
              const colTasks = tasks.filter((t) => t.status === col);
              return (
                <div key={col} className="bg-[#161619] border border-white/[0.08] rounded-xl p-4 space-y-3">
                  <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-zinc-400">
                    <span>{col === 'todo' ? 'To Do' : col === 'doing' ? 'In Progress' : 'Done'}</span>
                    <span className="font-mono text-zinc-500">{colTasks.length}</span>
                  </div>
                  <div className="space-y-2">
                    {colTasks.map((t) => (
                      <div key={t.id} className="p-3 rounded-lg bg-[#0b0b0d] border border-white/[0.06] space-y-2">
                        <div className="text-xs font-medium text-white">{t.title}</div>
                        <div className="flex items-center justify-between text-[11px] font-mono text-zinc-500">
                          <span className={t.priority === 'high' ? 'text-amber-400' : ''}>{t.priority}</span>
                          <div className="flex items-center gap-1">
                            {col !== 'todo' && (
                              <button type="button" onClick={() => moveTask(t, 'todo')} className="px-1.5 py-0.5 rounded bg-[#161619] text-zinc-300 cursor-pointer">
                                ToDo
                              </button>
                            )}
                            {col !== 'doing' && (
                              <button type="button" onClick={() => moveTask(t, 'doing')} className="px-1.5 py-0.5 rounded bg-[#161619] text-emerald-400 cursor-pointer">
                                Doing
                              </button>
                            )}
                            {col !== 'done' && (
                              <button type="button" onClick={() => moveTask(t, 'done')} className="px-1.5 py-0.5 rounded bg-[#161619] text-zinc-200 cursor-pointer">
                                Done
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={async () => {
                                await postJson('/api/tasks/delete', { id: t.id });
                                await loadAll();
                              }}
                              className="p-1 text-zinc-500 hover:text-red-400 cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {tab === 'bookmarks' && (
        <div className="bg-[#161619] border border-white/[0.08] rounded-xl p-5 space-y-4">
          <form onSubmit={addBookmark} className="grid grid-cols-1 sm:grid-cols-4 gap-2">
            <input value={bmName} onChange={(e) => setBmName(e.target.value)} placeholder="Bookmark name" className="px-3 py-2 rounded-lg bg-[#0b0b0d] border border-white/[0.08] text-xs text-white" />
            <input value={bmUrl} onChange={(e) => setBmUrl(e.target.value)} placeholder="https://..." className="sm:col-span-2 px-3 py-2 rounded-lg bg-[#0b0b0d] border border-white/[0.08] text-xs font-mono text-white" />
            <div className="flex gap-2">
              <input value={bmCat} onChange={(e) => setBmCat(e.target.value)} placeholder="Category" className="w-24 px-2.5 py-2 rounded-lg bg-[#0b0b0d] border border-white/[0.08] text-xs text-white" />
              <button type="submit" className="flex-1 px-3 py-2 rounded-lg bg-[#1db954] text-[#06140a] text-xs font-bold cursor-pointer">
                Add
              </button>
            </div>
          </form>

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
            {bookmarks.map((b) => (
              <div key={b.id} className="p-3 rounded-lg bg-[#0b0b0d] border border-white/[0.06] flex items-center justify-between gap-2">
                <a href={b.url} target="_blank" rel="noreferrer" className="min-w-0 flex-1">
                  <div className="text-xs font-semibold text-white truncate">{b.name}</div>
                  <div className="text-[11px] font-mono text-emerald-400 truncate">
                    {b.category} · {b.url}
                  </div>
                </a>
                <button
                  type="button"
                  onClick={async () => {
                    await postJson('/api/bookmarks/delete', { id: b.id });
                    await loadAll();
                  }}
                  className="p-1.5 text-zinc-500 hover:text-red-400 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
