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
      className="w-screen h-screen bg-[#111618] border border-white/[0.12] rounded-[12px] p-4 flex flex-col justify-between gap-3 select-none"
      onKeyDown={handleKeyDown}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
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
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[12px] font-medium transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#10B981]/18 text-[#34D399] border border-[#10B981]/40'
                    : 'bg-white/[0.04] text-[#8A99A0] border border-transparent hover:text-[#EDF2F4]'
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
          className="p-1 rounded-lg text-[#5C6B73] hover:text-[#EDF2F4] hover:bg-white/[0.06] cursor-pointer"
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
          className="flex-1 min-w-0 px-3 py-2.5 rounded-xl bg-[#0B0E10] border border-white/[0.1] focus:border-[#10B981]/60 text-[13px] text-[#EDF2F4] placeholder-[#5C6B73] outline-none"
        />
        <button
          type="submit"
          disabled={!text.trim() && !saved}
          className="btn-brand px-4 py-2.5 rounded-xl text-[12px] font-semibold inline-flex items-center gap-1.5 disabled:opacity-40 cursor-pointer shrink-0"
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

      <div className="flex items-center justify-between text-[11px] text-[#5C6B73]">
        <span>{error ? <span className="text-[#F87171]">{error}</span> : 'Tab switches destination · Enter saves · Esc closes'}</span>
        <span>Quick Capture</span>
      </div>
    </div>
  );
}
