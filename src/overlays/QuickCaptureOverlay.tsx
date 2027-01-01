import { useEffect, useRef, useState } from 'react';
import { Check, NotebookPen, Target, X, Zap } from 'lucide-react';

type CaptureDest = 'filler' | 'priority' | 'note';

const DEST_ORDER: CaptureDest[] = ['filler', 'priority', 'note'];

const DEST_META: Record<CaptureDest, { label: string; placeholder: string; icon: typeof Zap }> = {
  filler: {
    label: '2m Filler',
    placeholder: 'Quick task while waiting on AI or builds (e.g. Send 1 outreach DM)...',
    icon: Zap,
  },
  priority: {
    label: 'Today Priority',
    placeholder: 'Add a priority to today’s plan...',
    icon: Target,
  },
  note: {
    label: 'Quick Note',
    placeholder: 'Jot a raw thought into Quick Inbox...',
    icon: NotebookPen,
  },
};

export function QuickCaptureOverlay() {
  const [dest, setDest] = useState<CaptureDest>('filler');
  const [text, setText] = useState('');
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setTimeout(() => inputRef.current?.focus(), 20);
    return window.flowline.onNavigate((view) => {
      if (view === 'capture-reset') {
        setText('');
        setSaved(false);
        setError(null);
        setTimeout(() => inputRef.current?.focus(), 20);
      }
    });
  }, []);

  const handleClose = () => {
    void window.flowline.closeQuickCapture();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = text.trim();
    if (!clean) return;
    setError(null);
    const res = await window.flowline.submitQuickCapture(dest, clean);
    if (!res.ok) {
      setError(res.error || 'Could not save.');
      return;
    }
    setSaved(true);
    setText('');
    setTimeout(() => {
      setSaved(false);
      handleClose();
    }, 260);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      handleClose();
    } else if (e.key === 'Tab') {
      e.preventDefault();
      const idx = DEST_ORDER.indexOf(dest);
      setDest(DEST_ORDER[(idx + (e.shiftKey ? -1 : 1) + DEST_ORDER.length) % DEST_ORDER.length]);
    }
  };

  return (
    <div
      className="w-screen h-screen glass-tray rounded-[14px] p-4 flex flex-col justify-between gap-3 select-none"
      onKeyDown={handleKeyDown}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="glass-segmented flex items-center gap-0.5">
          {DEST_ORDER.map((d) => {
            const Icon = DEST_META[d].icon;
            const active = dest === d;
            return (
              <button
                key={d}
                type="button"
                onClick={() => {
                  setDest(d);
                  inputRef.current?.focus();
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[12px] font-medium transition-all cursor-pointer ${
                  active ? 'glass-segment-active text-[#6EE7B7]' : 'text-[#9BA8B1] hover:text-[#F3F6F8]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{DEST_META[d].label}</span>
              </button>
            );
          })}
        </div>
        <button
          type="button"
          onClick={handleClose}
          className="p-1.5 rounded-full text-[#9BA8B1] hover:text-[#F3F6F8] hover:bg-white/[0.08] cursor-pointer transition-colors"
          aria-label="Close quick capture"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <form onSubmit={handleSubmit} className="flex items-center gap-2">
        <input
          ref={inputRef}
          autoFocus
          type="text"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={DEST_META[dest].placeholder}
          maxLength={140}
          className="glass-input flex-1 min-w-0 px-3.5 py-2.5 rounded-xl text-[13px] placeholder-[#66757F]"
        />
        <button
          type="submit"
          disabled={!text.trim() && !saved}
          className={`px-4 py-2.5 rounded-xl text-[12px] inline-flex items-center gap-1.5 shrink-0 transition-all ${
            text.trim() || saved
              ? 'btn-brand cursor-pointer'
              : 'bg-white/[0.08] border border-white/[0.1] text-[#9BA8B1]/70 cursor-default'
          }`}
        >
          {saved ? (
            <>
              <Check className="w-3.5 h-3.5" />
              Saved
            </>
          ) : (
            'Save'
          )}
        </button>
      </form>

      <div className="flex items-center justify-between text-[11px] text-[#9BA8B1]/70">
        <span>{error ? <span className="text-[#F87171]">{error}</span> : 'Tab switches destination · Enter saves · Esc closes'}</span>
        <span>Quick Capture</span>
      </div>
    </div>
  );
}
