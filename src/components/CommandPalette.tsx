import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  BellOff,
  Clock,
  Coffee,
  Home,
  LayoutPanelTop,
  Moon,
  NotebookPen,
  Play,
  Search,
  Settings,
  Shield,
  Sparkles,
  Square,
  Sun,
  Target,
} from 'lucide-react';
import type { LiveState, PillMode } from '../types/flowline';

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  live: LiveState | null;
  onNavigate: (view: string) => void;
  onStartFocus: (mins: number) => void;
  onStartBreak: () => void;
  onEndSession: () => void;
  onToggleSilent: () => void;
  onToggleTheme: () => void;
  onSetPillMode: (mode: PillMode) => void;
  onOpenWrapUp: () => void;
}

interface CommandItem {
  id: string;
  group: string;
  label: string;
  hint?: string;
  icon: React.ReactNode;
  run: () => void;
}

export function CommandPalette({
  open,
  onClose,
  live,
  onNavigate,
  onStartFocus,
  onStartBreak,
  onEndSession,
  onToggleSilent,
  onToggleTheme,
  onSetPillMode,
  onOpenWrapUp,
}: CommandPaletteProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [query, setQuery] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (open && !dlg.open) {
      setQuery('');
      setActiveIdx(0);
      dlg.showModal();
      setTimeout(() => inputRef.current?.focus(), 0);
    } else if (!open && dlg.open) {
      dlg.close();
    }
  }, [open]);

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    const onPointerDown = (e: PointerEvent) => {
      if (e.target === dlg) onClose();
    };
    const onCancel = (e: Event) => {
      e.preventDefault();
      onClose();
    };
    dlg.addEventListener('pointerdown', onPointerDown);
    dlg.addEventListener('cancel', onCancel);
    return () => {
      dlg.removeEventListener('pointerdown', onPointerDown);
      dlg.removeEventListener('cancel', onCancel);
    };
  }, [onClose]);

  const items = useMemo<CommandItem[]>(() => {
    const list: CommandItem[] = [];
    if (live?.active_session) {
      list.push({
        id: 'end-session',
        group: 'Actions',
        label: `End current ${live.active_session.kind} session`,
        icon: <Square className="w-4 h-4 text-[#F43F5E]" />,
        run: onEndSession,
      });
    } else {
      list.push(
        { id: 'focus-25', group: 'Actions', label: 'Start 25m Focus Session', hint: 'Sprint', icon: <Play className="w-4 h-4 text-[#10B981]" />, run: () => onStartFocus(25) },
        { id: 'focus-45', group: 'Actions', label: 'Start 45m Focus Session', hint: 'Deep work', icon: <Play className="w-4 h-4 text-[#10B981]" />, run: () => onStartFocus(45) },
        { id: 'focus-60', group: 'Actions', label: 'Start 60m Focus Session', hint: 'Extended', icon: <Play className="w-4 h-4 text-[#10B981]" />, run: () => onStartFocus(60) },
      );
    }

    list.push(
      { id: 'break-10', group: 'Actions', label: 'Take a 10m Break', icon: <Coffee className="w-4 h-4 text-[#10B981]" />, run: onStartBreak },
      { id: 'wrap-up', group: 'Actions', label: 'End-of-Day Wrap-Up', hint: 'Tomorrow top 3', icon: <Moon className="w-4 h-4 text-emerald-accent" />, run: onOpenWrapUp },
      {
        id: 'silent',
        group: 'Actions',
        label: live?.silent_mode ? 'Disable Silent Mode' : 'Enable Silent Mode',
        icon: <BellOff className="w-4 h-4 text-warn-accent" />,
        run: onToggleSilent,
      },
      {
        id: 'toggle-theme',
        group: 'Actions',
        label: live?.resolved_theme === 'light' ? 'Switch to Dark Glass Theme' : 'Switch to Light Glass Theme',
        icon:
          live?.resolved_theme === 'light' ? (
            <Moon className="w-4 h-4 text-fg-secondary" />
          ) : (
            <Sun className="w-4 h-4 text-warn-accent" />
          ),
        run: onToggleTheme,
      },
      { id: 'nav-home', group: 'Navigate', label: 'Go to Home', icon: <Home className="w-4 h-4 text-fg-secondary" />, run: () => onNavigate('home') },
      { id: 'nav-timeline', group: 'Navigate', label: 'Go to Timeline', icon: <Clock className="w-4 h-4 text-fg-secondary" />, run: () => onNavigate('timeline') },
      { id: 'nav-focus', group: 'Navigate', label: 'Go to Focus & Blocker', icon: <Target className="w-4 h-4 text-fg-secondary" />, run: () => onNavigate('focus') },
      { id: 'nav-notes', group: 'Navigate', label: 'Go to Notes', icon: <NotebookPen className="w-4 h-4 text-fg-secondary" />, run: () => onNavigate('notes') },
      { id: 'nav-reports', group: 'Navigate', label: 'Go to Reports', icon: <BarChart3 className="w-4 h-4 text-fg-secondary" />, run: () => onNavigate('reports') },
      { id: 'nav-assistant', group: 'Navigate', label: 'Go to AI Coach', icon: <Sparkles className="w-4 h-4 text-emerald-accent" />, run: () => onNavigate('assistant') },
      { id: 'nav-rules', group: 'Navigate', label: 'Go to Apps & Rules', icon: <Shield className="w-4 h-4 text-fg-secondary" />, run: () => onNavigate('rules') },
      { id: 'nav-settings', group: 'Navigate', label: 'Go to Settings', icon: <Settings className="w-4 h-4 text-fg-secondary" />, run: () => onNavigate('settings') },
      { id: 'pill-timer', group: 'Floating Pill', label: 'Pill Mode: Focus Timer', icon: <LayoutPanelTop className="w-4 h-4 text-fg-secondary" />, run: () => onSetPillMode('timer') },
      { id: 'pill-work', group: 'Floating Pill', label: 'Pill Mode: Work Hours', icon: <LayoutPanelTop className="w-4 h-4 text-fg-secondary" />, run: () => onSetPillMode('work') },
      { id: 'pill-expanded', group: 'Floating Pill', label: 'Pill Mode: Expanded', icon: <LayoutPanelTop className="w-4 h-4 text-fg-secondary" />, run: () => onSetPillMode('expanded') },
      { id: 'pill-minimal', group: 'Floating Pill', label: 'Pill Mode: Minimal Orb', icon: <LayoutPanelTop className="w-4 h-4 text-fg-secondary" />, run: () => onSetPillMode('minimal') },
    );

    const q = query.trim().toLowerCase();
    return q ? list.filter((i) => i.label.toLowerCase().includes(q) || i.group.toLowerCase().includes(q)) : list;
  }, [live, query, onStartFocus, onStartBreak, onEndSession, onToggleSilent, onToggleTheme, onNavigate, onSetPillMode, onOpenWrapUp]);

  useEffect(() => {
    setActiveIdx(0);
  }, [query]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIdx((i) => Math.min(items.length - 1, i + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIdx((i) => Math.max(0, i - 1));
    } else if (e.key === 'Enter' && items[activeIdx]) {
      e.preventDefault();
      items[activeIdx].run();
      onClose();
    }
  };

  return (
    <dialog
      ref={dialogRef}
      aria-label="Command palette"
      {...({ closedby: 'any' } as Record<string, string>)}
      onKeyDown={handleKeyDown}
    >
      <div className="glass-modal overflow-hidden">
        <div className="flex items-center gap-3 px-4 py-3.5 border-b border-line-sm">
          <Search className="w-4 h-4 text-fg-secondary shrink-0" />
          <input
            ref={inputRef}
            autoFocus
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Type a command or jump to a view..."
            className="w-full bg-transparent text-[14px] text-fg placeholder:text-fg-muted focus:outline-none"
          />
          <kbd className="text-[11px] px-2 py-0.5 rounded-md bg-tint-md text-fg-secondary border border-line-sm">
            Esc
          </kbd>
        </div>

        <div className="max-h-[360px] flow-scroll p-2">
          {items.length === 0 ? (
            <div className="py-8 text-center text-[13px] text-fg-secondary">No matching commands</div>
          ) : (
            items.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                onMouseEnter={() => setActiveIdx(idx)}
                onClick={() => {
                  item.run();
                  onClose();
                }}
                className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-lg text-left text-[13px] transition-colors cursor-pointer ${
                  idx === activeIdx ? 'bg-[#10B981]/16 text-fg' : 'text-fg-body hover:bg-tint-sm'
                }`}
              >
                <span className="flex items-center gap-3 min-w-0">
                  {item.icon}
                  <span className="truncate">{item.label}</span>
                </span>
                <span className="text-[11px] text-fg-secondary shrink-0">{item.hint ?? item.group}</span>
              </button>
            ))
          )}
        </div>
      </div>
    </dialog>
  );
}
