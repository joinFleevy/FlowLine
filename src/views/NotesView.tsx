import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import TaskList from '@tiptap/extension-task-list';
import TaskItem from '@tiptap/extension-task-item';
import Highlight from '@tiptap/extension-highlight';
import Placeholder from '@tiptap/extension-placeholder';
import TextAlign from '@tiptap/extension-text-align';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Archive,
  ArchiveRestore,
  Bold,
  Check,
  CheckSquare,
  Code,
  Highlighter,
  Italic,
  Link2,
  List,
  ListOrdered,
  Pin,
  Plus,
  Quote,
  Redo2,
  RemoveFormatting,
  Search,
  Star,
  Strikethrough,
  Tag,
  Target,
  Trash2,
  Underline as UnderlineIcon,
  Undo2,
  X,
} from 'lucide-react';
import { localDayKey } from '../lib/format';
import type { NoteItem } from '../types/flowline';

type NoteFilter = 'all' | 'favorites' | 'archive';

interface NotesViewProps {
  onRefresh: () => void;
}

function formatNoteDate(ts: number): string {
  const d = new Date(ts);
  return `${String(d.getDate()).padStart(2, '0')}-${String(d.getMonth() + 1).padStart(2, '0')}-${d.getFullYear()}`;
}

function formatNoteTimestamp(ts: number): string {
  const d = new Date(ts);
  const date = formatNoteDate(ts);
  const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return `${date} ${time}`;
}

function countTasksInHtml(html: string): { done: number; total: number } {
  const matches = html.match(/<li[^>]*data-type="taskItem"[^>]*>/gi) ?? [];
  const done = matches.filter((m) => /data-checked="true"/i.test(m)).length;
  return { done, total: matches.length };
}

function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

function getPreviewLine(note: NoteItem): string {
  const lines = (note.plain_text || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  return lines[0] || 'No content yet';
}

function groupNotes(notes: NoteItem[]): Array<{ label: string; items: NoteItem[] }> {
  const now = Date.now();
  const weekMs = 7 * 86_400_000;
  const twoWeeksMs = 14 * 86_400_000;

  const pinned: NoteItem[] = [];
  const recent: NoteItem[] = [];
  const lastWeek: NoteItem[] = [];
  const older: NoteItem[] = [];

  for (const n of notes) {
    if (n.is_pinned === 1) {
      pinned.push(n);
    } else if (now - n.updated_at <= weekMs) {
      recent.push(n);
    } else if (now - n.updated_at <= twoWeeksMs) {
      lastWeek.push(n);
    } else {
      older.push(n);
    }
  }

  return [
    { label: 'Pinned', items: pinned },
    { label: 'Recent', items: recent },
    { label: 'Last Week', items: lastWeek },
    { label: 'Older', items: older },
  ].filter((g) => g.items.length > 0);
}

export function NotesView({ onRefresh }: NotesViewProps) {
  const [notes, setNotes] = useState<NoteItem[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [filter, setFilter] = useState<NoteFilter>('all');
  const [search, setSearch] = useState('');
  const [titleDraft, setTitleDraft] = useState('');
  const [tagDraft, setTagDraft] = useState('');
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkUrl, setLinkUrl] = useState('');
  const [saveState, setSaveState] = useState<'saved' | 'saving'>('saved');
  const [sentNotice, setSentNotice] = useState<string | null>(null);
  const [editorStats, setEditorStats] = useState({ words: 0, tasksDone: 0, tasksTotal: 0 });
  const [, setToolbarTick] = useState(0);

  const selectedIdRef = useRef<number | null>(null);
  const saveTimerRef = useRef<number | null>(null);
  const pendingPatchRef = useRef<{ id: number; title?: string; content_html?: string; plain_text?: string } | null>(null);
  const hydratingRef = useRef(false);

  const flushPendingSave = useCallback(async () => {
    if (saveTimerRef.current) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    const pending = pendingPatchRef.current;
    if (!pending) return;
    pendingPatchRef.current = null;
    const updated = await window.flowline.updateNote(pending.id, {
      title: pending.title,
      content_html: pending.content_html,
      plain_text: pending.plain_text,
    });
    if (updated) {
      setNotes((prev) =>
        prev.map((n) => (n.id === updated.id ? updated : n)).sort((a, b) => b.is_pinned - a.is_pinned || b.updated_at - a.updated_at),
      );
    }
    setSaveState('saved');
  }, []);

  const scheduleSave = useCallback(
    (patch: { title?: string; content_html?: string; plain_text?: string }) => {
      const id = selectedIdRef.current;
      if (!id) return;
      pendingPatchRef.current = {
        ...(pendingPatchRef.current?.id === id ? pendingPatchRef.current : { id }),
        ...patch,
      };
      setSaveState('saving');
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = window.setTimeout(() => {
        void flushPendingSave();
      }, 320);
    },
    [flushPendingSave],
  );

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3] },
        link: {
          openOnClick: false,
          autolink: true,
          HTMLAttributes: { rel: 'noopener noreferrer', target: '_blank' },
        },
        underline: {},
      }),
      TaskList,
      TaskItem.configure({ nested: true }),
      Highlight.configure({ multicolor: false }),
      TextAlign.configure({ types: ['heading', 'paragraph'] }),
      Placeholder.configure({
        placeholder: 'Write notes, brain dump ideas, or start a checklist...',
      }),
    ],
    content: '',
    onUpdate: ({ editor: ed }) => {
      if (hydratingRef.current) return;
      const html = ed.getHTML();
      const text = ed.getText({ blockSeparator: '\n' });
      const tasks = countTasksInHtml(html);
      setEditorStats({ words: countWords(text), tasksDone: tasks.done, tasksTotal: tasks.total });
      scheduleSave({ content_html: html, plain_text: text });
    },
    onSelectionUpdate: () => {
      setToolbarTick((t) => t + 1);
    },
    onTransaction: () => {
      setToolbarTick((t) => t + 1);
    },
  });

  useEffect(() => {
    window.flowline.getNotes().then((list) => {
      setNotes(list);
      if (list.length > 0) {
        const firstActive = list.find((n) => n.is_archived === 0) ?? list[0];
        setSelectedId(firstActive.id);
      }
    });
    return () => {
      void flushPendingSave();
    };
  }, [flushPendingSave]);

  const selectedNote = useMemo(
    () => notes.find((n) => n.id === selectedId) ?? null,
    [notes, selectedId],
  );

  useEffect(() => {
    selectedIdRef.current = selectedId;
    if (!editor) return;
    if (!selectedNote) {
      hydratingRef.current = true;
      editor.commands.setContent('');
      hydratingRef.current = false;
      setTitleDraft('');
      setEditorStats({ words: 0, tasksDone: 0, tasksTotal: 0 });
      return;
    }
    setTitleDraft(selectedNote.title);
    hydratingRef.current = true;
    editor.commands.setContent(selectedNote.content_html || '');
    hydratingRef.current = false;
    const text = editor.getText({ blockSeparator: '\n' });
    const tasks = countTasksInHtml(selectedNote.content_html || '');
    setEditorStats({ words: countWords(text), tasksDone: tasks.done, tasksTotal: tasks.total });
  }, [selectedId, editor]); // eslint-disable-line react-hooks/exhaustive-deps

  const filteredNotes = useMemo(() => {
    const q = search.trim().toLowerCase();
    return notes.filter((n) => {
      if (filter === 'archive' && n.is_archived === 0) return false;
      if (filter === 'all' && n.is_archived === 1) return false;
      if (filter === 'favorites' && (n.is_archived === 1 || n.is_favorite === 0)) return false;
      if (!q) return true;
      return (
        n.title.toLowerCase().includes(q) ||
        n.plain_text.toLowerCase().includes(q) ||
        n.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [notes, filter, search]);

  const groups = useMemo(() => groupNotes(filteredNotes), [filteredNotes]);

  const handleSelectNote = async (id: number) => {
    if (id === selectedId) return;
    await flushPendingSave();
    setLinkOpen(false);
    setSelectedId(id);
  };

  const handleCreateNote = async () => {
    await flushPendingSave();
    const created = await window.flowline.createNote({
      title: '',
      content_html:
        '<ul data-type="taskList"><li data-type="taskItem" data-checked="false"><label><input type="checkbox"><span></span></label><div><p></p></div></li></ul>',
      plain_text: '',
      is_archived: 0,
    });
    setNotes((prev) => [created, ...prev]);
    if (filter === 'archive') setFilter('all');
    setSelectedId(created.id);
    setTimeout(() => editor?.commands.focus('end'), 50);
  };

  const handleTitleChange = (val: string) => {
    setTitleDraft(val);
    setNotes((prev) => prev.map((n) => (n.id === selectedId ? { ...n, title: val } : n)));
    scheduleSave({ title: val });
  };

  const handleMetaToggle = async (field: 'is_pinned' | 'is_favorite' | 'is_archived') => {
    if (!selectedNote) return;
    await flushPendingSave();
    const nextVal = selectedNote[field] === 1 ? 0 : 1;
    const updated = await window.flowline.updateNote(selectedNote.id, { [field]: nextVal });
    if (updated) {
      setNotes((prev) =>
        prev.map((n) => (n.id === updated.id ? updated : n)).sort((a, b) => b.is_pinned - a.is_pinned || b.updated_at - a.updated_at),
      );
    }
  };

  const handleAddTag = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedNote) return;
    const clean = tagDraft.trim().replace(/^#/, '');
    if (!clean) return;
    setTagDraft('');
    if (selectedNote.tags.some((t) => t.toLowerCase() === clean.toLowerCase())) return;
    const nextTags = [...selectedNote.tags, clean];
    const updated = await window.flowline.updateNote(selectedNote.id, { tags: nextTags });
    if (updated) setNotes((prev) => prev.map((n) => (n.id === updated.id ? updated : n)));
  };

  const handleRemoveTag = async (tag: string) => {
    if (!selectedNote) return;
    const nextTags = selectedNote.tags.filter((t) => t !== tag);
    const updated = await window.flowline.updateNote(selectedNote.id, { tags: nextTags });
    if (updated) setNotes((prev) => prev.map((n) => (n.id === updated.id ? updated : n)));
  };

  const handleDeleteNote = async () => {
    if (!selectedNote) return;
    if (saveTimerRef.current) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    pendingPatchRef.current = null;
    const deletedId = selectedNote.id;
    await window.flowline.deleteNote(deletedId);
    const remaining = notes.filter((n) => n.id !== deletedId);
    setNotes(remaining);
    const next = remaining.find((n) => (filter === 'archive' ? n.is_archived === 1 : n.is_archived === 0)) ?? remaining[0] ?? null;
    setSelectedId(next?.id ?? null);
  };

  const handleSendToMission = async () => {
    if (!selectedNote) return;
    await flushPendingSave();
    const mission = await window.flowline.sendNoteToMission(selectedNote.id, localDayKey());
    if (mission) {
      onRefresh();
      const subCount = mission.subtasks?.length ?? 0;
      setSentNotice(subCount > 0 ? `Sent to Mission (${subCount} subtasks)` : 'Sent to Mission');
      window.setTimeout(() => setSentNotice(null), 2600);
    }
  };

  const applyLink = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editor) return;
    const url = linkUrl.trim();
    if (!url) {
      editor.chain().focus().unsetLink().run();
    } else {
      const href = /^https?:\/\//i.test(url) ? url : `https://${url}`;
      editor.chain().focus().extendMarkRange('link').setLink({ href }).run();
    }
    setLinkUrl('');
    setLinkOpen(false);
  };

  const blockType = editor
    ? editor.isActive('heading', { level: 1 })
      ? 'h1'
      : editor.isActive('heading', { level: 2 })
        ? 'h2'
        : editor.isActive('heading', { level: 3 })
          ? 'h3'
          : 'p'
    : 'p';

  const setBlockType = (val: string) => {
    if (!editor) return;
    if (val === 'p') editor.chain().focus().setParagraph().run();
    else editor.chain().focus().toggleHeading({ level: Number(val.slice(1)) as 1 | 2 | 3 }).run();
  };

  const tbBtn = (active: boolean) =>
    `p-1.5 rounded-lg transition-colors cursor-pointer ${
      active
        ? 'bg-[#10B981]/20 text-[#34D399]'
        : 'text-[#8A99A0] hover:text-[#EDF2F4] hover:bg-white/[0.06]'
    }`;

  return (
    <div className="h-full w-full grid grid-cols-[290px_1fr] overflow-hidden bg-[#0B0E10]">
      {/* Left Pane: Notesnook-style Notes List */}
      <aside className="h-full border-r border-white/[0.06] bg-[#0F1316] flex flex-col min-h-0">
        <div className="p-3 flex items-center gap-2 border-b border-white/[0.06] shrink-0">
          <div className="relative flex-1 min-w-0">
            <Search className="w-3.5 h-3.5 text-[#5C6B73] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search notes..."
              className="w-full pl-8 pr-2.5 py-1.5 rounded-lg bg-[#0B0E10] border border-white/[0.07] focus:border-[#10B981]/50 text-[12px] text-[#EDF2F4] placeholder-[#5C6B73] outline-none"
            />
          </div>
          <button
            type="button"
            onClick={handleCreateNote}
            className="btn-brand w-8 h-8 rounded-lg flex items-center justify-center shrink-0 cursor-pointer"
            title="New note"
            aria-label="New note"
          >
            <Plus className="w-4 h-4 stroke-[2.5]" />
          </button>
        </div>

        <div className="px-2.5 py-2 flex items-center gap-1 border-b border-white/[0.05] shrink-0">
          {(
            [
              { id: 'all', label: 'Notes', count: notes.filter((n) => n.is_archived === 0).length },
              { id: 'favorites', label: 'Favorites', count: notes.filter((n) => n.is_archived === 0 && n.is_favorite === 1).length },
              { id: 'archive', label: 'Archive', count: notes.filter((n) => n.is_archived === 1).length },
            ] as Array<{ id: NoteFilter; label: string; count: number }>
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setFilter(t.id)}
              className={`flex-1 px-2 py-1 rounded-lg text-[11px] font-medium transition-colors cursor-pointer ${
                filter === t.id ? 'bg-white/[0.08] text-[#EDF2F4]' : 'text-[#8A99A0] hover:text-[#EDF2F4]'
              }`}
            >
              {t.label}
              <span className="ml-1 opacity-55 tabular-nums">{t.count}</span>
            </button>
          ))}
        </div>

        <div className="flex-1 flow-scroll min-h-0">
          {groups.length === 0 ? (
            <div className="p-6 text-center text-[12px] text-[#5C6B73]">
              {search.trim()
                ? 'No notes match your search.'
                : filter === 'all'
                  ? 'No notes yet. Click + to start a brain dump or task list.'
                  : filter === 'favorites'
                    ? 'Star a note to pin it in Favorites.'
                    : 'No archived notes.'}
            </div>
          ) : (
            groups.map((g) => (
              <div key={g.label} className="mb-1">
                <div className="px-3.5 pt-3 pb-1 text-[10px] font-semibold uppercase tracking-wider text-[#34D399]/80">
                  {g.label}
                </div>
                {g.items.map((n) => {
                  const active = n.id === selectedId;
                  return (
                    <button
                      key={n.id}
                      type="button"
                      onClick={() => void handleSelectNote(n.id)}
                      className={`w-full text-left px-3.5 py-2.5 border-b border-white/[0.04] transition-colors cursor-pointer flex flex-col gap-0.5 ${
                        active
                          ? 'bg-white/[0.05] border-l-2 border-l-[#10B981]'
                          : 'border-l-2 border-l-transparent hover:bg-white/[0.025]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-[10px] text-[#5C6B73] tabular-nums">
                        <span>{formatNoteDate(n.updated_at)}</span>
                        <span className="flex items-center gap-1">
                          {n.is_favorite === 1 && <Star className="w-2.5 h-2.5 text-[#FBBF24] fill-[#FBBF24]" />}
                          {n.is_pinned === 1 && <Pin className="w-2.5 h-2.5 text-[#34D399]" />}
                        </span>
                      </div>
                      <div className="text-[13px] font-semibold text-[#EDF2F4] truncate">
                        {n.title.trim() || 'Untitled note'}
                      </div>
                      <div className="text-[11px] text-[#8A99A0] truncate">{getPreviewLine(n)}</div>
                    </button>
                  );
                })}
              </div>
            ))
          )}
        </div>
      </aside>

      {/* Right Pane: Notesnook-style Rich Text & Checklist Editor */}
      <section className="h-full flex flex-col min-w-0 min-h-0 bg-[#0B0E10]">
        {!selectedNote ? (
          <div className="flex-1 flex flex-col items-center justify-center text-center p-8">
            <div className="w-12 h-12 rounded-2xl bg-[#10B981]/12 flex items-center justify-center mb-3">
              <CheckSquare className="w-6 h-6 text-[#10B981]" />
            </div>
            <h2 className="text-[16px] font-semibold text-[#EDF2F4]">Brain dump &amp; format your tasks</h2>
            <p className="mt-1 text-[13px] text-[#8A99A0] max-w-[360px]">
              Write checklists with rich formatting, tag ideas, and send any note straight to Today&apos;s Mission &amp; Floating Pill.
            </p>
            <button
              type="button"
              onClick={handleCreateNote}
              className="btn-brand mt-4 px-4 py-2 rounded-xl text-[13px] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              New note
            </button>
          </div>
        ) : (
          <>
            {/* Formatting Toolbar — single crisp Notesnook-style row */}
            <div className="px-4 py-1.5 border-b border-white/[0.06] bg-[#0F1316]/70 flex items-center gap-0.5 overflow-x-auto shrink-0 relative">
              <button
                type="button"
                onClick={() => editor?.chain().focus().undo().run()}
                disabled={!editor?.can().undo()}
                className={`${tbBtn(false)} disabled:opacity-30 shrink-0`}
                title="Undo (Ctrl+Z)"
              >
                <Undo2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => editor?.chain().focus().redo().run()}
                disabled={!editor?.can().redo()}
                className={`${tbBtn(false)} disabled:opacity-30 shrink-0`}
                title="Redo (Ctrl+Y)"
              >
                <Redo2 className="w-3.5 h-3.5" />
              </button>

              <span className="w-px h-4 bg-white/[0.08] mx-1 shrink-0" />

              <button type="button" onClick={() => editor?.chain().focus().toggleBold().run()} className={`${tbBtn(Boolean(editor?.isActive('bold')))} shrink-0`} title="Bold (Ctrl+B)">
                <Bold className="w-3.5 h-3.5" />
              </button>
              <button type="button" onClick={() => editor?.chain().focus().toggleItalic().run()} className={`${tbBtn(Boolean(editor?.isActive('italic')))} shrink-0`} title="Italic (Ctrl+I)">
                <Italic className="w-3.5 h-3.5" />
              </button>
              <button type="button" onClick={() => editor?.chain().focus().toggleUnderline().run()} className={`${tbBtn(Boolean(editor?.isActive('underline')))} shrink-0`} title="Underline (Ctrl+U)">
                <UnderlineIcon className="w-3.5 h-3.5" />
              </button>
              <button type="button" onClick={() => editor?.chain().focus().toggleStrike().run()} className={`${tbBtn(Boolean(editor?.isActive('strike')))} shrink-0`} title="Strikethrough">
                <Strikethrough className="w-3.5 h-3.5" />
              </button>
              <button type="button" onClick={() => editor?.chain().focus().toggleHighlight().run()} className={`${tbBtn(Boolean(editor?.isActive('highlight')))} shrink-0`} title="Highlight">
                <Highlighter className="w-3.5 h-3.5" />
              </button>

              <span className="w-px h-4 bg-white/[0.08] mx-1 shrink-0" />

              <select
                aria-label="Text block style"
                value={blockType}
                onChange={(e) => setBlockType(e.target.value)}
                className="px-2 py-1 rounded-lg bg-[#0B0E10] border border-white/[0.08] text-[12px] text-[#EDF2F4] mr-0.5 shrink-0"
              >
                <option value="p">Paragraph</option>
                <option value="h1">Heading 1</option>
                <option value="h2">Heading 2</option>
                <option value="h3">Heading 3</option>
              </select>

              <button type="button" onClick={() => editor?.chain().focus().toggleTaskList().run()} className={`${tbBtn(Boolean(editor?.isActive('taskList')))} shrink-0`} title="Checklist">
                <CheckSquare className="w-3.5 h-3.5" />
              </button>
              <button type="button" onClick={() => editor?.chain().focus().toggleBulletList().run()} className={`${tbBtn(Boolean(editor?.isActive('bulletList')))} shrink-0`} title="Bullet list">
                <List className="w-3.5 h-3.5" />
              </button>
              <button type="button" onClick={() => editor?.chain().focus().toggleOrderedList().run()} className={`${tbBtn(Boolean(editor?.isActive('orderedList')))} shrink-0`} title="Numbered list">
                <ListOrdered className="w-3.5 h-3.5" />
              </button>

              <span className="w-px h-4 bg-white/[0.08] mx-1 shrink-0" />

              <button type="button" onClick={() => editor?.chain().focus().setTextAlign('left').run()} className={`${tbBtn(Boolean(editor?.isActive({ textAlign: 'left' })))} shrink-0`} title="Align left">
                <AlignLeft className="w-3.5 h-3.5" />
              </button>
              <button type="button" onClick={() => editor?.chain().focus().setTextAlign('center').run()} className={`${tbBtn(Boolean(editor?.isActive({ textAlign: 'center' })))} shrink-0`} title="Align center">
                <AlignCenter className="w-3.5 h-3.5" />
              </button>
              <button type="button" onClick={() => editor?.chain().focus().setTextAlign('right').run()} className={`${tbBtn(Boolean(editor?.isActive({ textAlign: 'right' })))} shrink-0`} title="Align right">
                <AlignRight className="w-3.5 h-3.5" />
              </button>

              <span className="w-px h-4 bg-white/[0.08] mx-1 shrink-0" />

              <button type="button" onClick={() => editor?.chain().focus().toggleBlockquote().run()} className={`${tbBtn(Boolean(editor?.isActive('blockquote')))} shrink-0`} title="Quote">
                <Quote className="w-3.5 h-3.5" />
              </button>
              <button type="button" onClick={() => editor?.chain().focus().toggleCodeBlock().run()} className={`${tbBtn(Boolean(editor?.isActive('codeBlock')))} shrink-0`} title="Code block">
                <Code className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => {
                  const prevUrl = editor?.getAttributes('link').href || '';
                  setLinkUrl(String(prevUrl));
                  setLinkOpen((o) => !o);
                }}
                className={`${tbBtn(Boolean(editor?.isActive('link')))} shrink-0`}
                title="Insert link"
              >
                <Link2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => editor?.chain().focus().clearNodes().unsetAllMarks().run()}
                className={`${tbBtn(false)} shrink-0`}
                title="Clear formatting"
              >
                <RemoveFormatting className="w-3.5 h-3.5" />
              </button>

              <span className="w-px h-4 bg-white/[0.08] mx-1 shrink-0 ml-auto" />

              <button
                type="button"
                onClick={() => void handleMetaToggle('is_pinned')}
                className={`${tbBtn(selectedNote.is_pinned === 1)} shrink-0`}
                title={selectedNote.is_pinned === 1 ? 'Unpin note' : 'Pin note'}
              >
                <Pin className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => void handleMetaToggle('is_favorite')}
                className={`${tbBtn(selectedNote.is_favorite === 1)} shrink-0`}
                title={selectedNote.is_favorite === 1 ? 'Remove from Favorites' : 'Add to Favorites'}
              >
                <Star className={`w-3.5 h-3.5 ${selectedNote.is_favorite === 1 ? 'fill-[#FBBF24] text-[#FBBF24]' : ''}`} />
              </button>
              <button
                type="button"
                onClick={() => void handleMetaToggle('is_archived')}
                className={`${tbBtn(selectedNote.is_archived === 1)} shrink-0`}
                title={selectedNote.is_archived === 1 ? 'Restore from Archive' : 'Archive note'}
              >
                {selectedNote.is_archived === 1 ? <ArchiveRestore className="w-3.5 h-3.5" /> : <Archive className="w-3.5 h-3.5" />}
              </button>
              <button
                type="button"
                onClick={() => void handleDeleteNote()}
                className="p-1.5 rounded-lg text-[#8A99A0] hover:text-[#F87171] hover:bg-[#F87171]/10 cursor-pointer shrink-0"
                title="Delete note"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>

              {linkOpen && (
                <form
                  onSubmit={applyLink}
                  className="fixed top-[104px] left-1/2 -translate-x-1/2 z-30 panel-surface p-2 flex items-center gap-2 shadow-xl"
                >
                  <input
                    autoFocus
                    type="text"
                    value={linkUrl}
                    onChange={(e) => setLinkUrl(e.target.value)}
                    placeholder="https://example.com"
                    className="w-60 px-2.5 py-1 rounded-lg bg-[#0B0E10] border border-white/[0.1] text-[12px] text-[#EDF2F4] placeholder-[#5C6B73]"
                  />
                  <button type="submit" className="btn-brand px-2.5 py-1 rounded-lg text-[12px] cursor-pointer">
                    Set
                  </button>
                  <button
                    type="button"
                    onClick={() => setLinkOpen(false)}
                    className="p-1 rounded text-[#8A99A0] hover:text-[#EDF2F4] cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </form>
              )}
            </div>

            {/* Editor Body */}
            <div className="flex-1 flow-scroll min-h-0 px-10 md:px-14 py-7">
              <div className="max-w-[780px] mx-auto flex flex-col gap-3">
                <div className="flex items-center justify-between gap-4">
                  <input
                    type="text"
                    value={titleDraft}
                    onChange={(e) => handleTitleChange(e.target.value)}
                    placeholder="Note title..."
                    className="flex-1 min-w-0 bg-transparent text-[28px] font-bold tracking-tight text-[#EDF2F4] placeholder-[#48565C] outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => void handleSendToMission()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#10B981]/14 hover:bg-[#10B981]/24 border border-[#10B981]/25 text-[#34D399] text-[12px] font-medium shrink-0 cursor-pointer transition-colors"
                    title="Set this note as Today's active Mission and import unchecked tasks as subtasks"
                  >
                    {sentNotice ? <Check className="w-3.5 h-3.5" /> : <Target className="w-3.5 h-3.5" />}
                    <span>{sentNotice ?? 'Send to Mission'}</span>
                  </button>
                </div>

                {/* Tags Row */}
                <div className="flex flex-wrap items-center gap-1.5 pb-2 border-b border-white/[0.05]">
                  {selectedNote.tags.map((tag) => (
                    <span
                      key={tag}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white/[0.05] text-[11px] text-[#B8C7CE]"
                    >
                      #{tag}
                      <button
                        type="button"
                        onClick={() => void handleRemoveTag(tag)}
                        className="text-[#5C6B73] hover:text-[#F87171] cursor-pointer"
                        aria-label={`Remove tag ${tag}`}
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                  <form onSubmit={handleAddTag} className="inline-flex items-center gap-1">
                    <Tag className="w-3 h-3 text-[#5C6B73]" />
                    <input
                      type="text"
                      value={tagDraft}
                      onChange={(e) => setTagDraft(e.target.value)}
                      placeholder="Add a tag"
                      maxLength={32}
                      className="w-28 bg-transparent text-[12px] text-[#8A99A0] placeholder-[#5C6B73] outline-none"
                    />
                  </form>
                </div>

                <div className="notes-editor pt-1">
                  <EditorContent editor={editor} />
                </div>
              </div>
            </div>

            {/* Bottom Status Bar */}
            <footer className="px-4 py-1.5 border-t border-white/[0.06] bg-[#0F1316]/60 flex items-center justify-between text-[11px] text-[#5C6B73] tabular-nums shrink-0">
              <div className="flex items-center gap-3">
                <span className={saveState === 'saving' ? 'text-[#FBBF24]' : 'text-[#34D399]'}>
                  {saveState === 'saving' ? 'Saving...' : 'Saved locally'}
                </span>
                <span>{editorStats.words} {editorStats.words === 1 ? 'word' : 'words'}</span>
                {editorStats.tasksTotal > 0 && (
                  <span>{editorStats.tasksDone}/{editorStats.tasksTotal} tasks done</span>
                )}
              </div>
              <span>{formatNoteTimestamp(selectedNote.updated_at)}</span>
            </footer>
          </>
        )}
      </section>
    </div>
  );
}
