import { useEffect, useRef, useState } from 'react';
import { Loader2, RefreshCw, Send, Sparkles, Trash2 } from 'lucide-react';
import { formatDayLabel, formatTimeOfDay } from '../lib/format';
import type { AiMessage, AiSummary } from '../types/flowline';

interface AssistantViewProps {
  day: string;
  onNavigate: (view: string) => void;
}

const STARTER_PROMPTS = [
  'Where did I waste the most time today?',
  'What YouTube videos took up my day?',
  'What were my best focus hours this week?',
  'Give me a concrete plan to cut distractions tomorrow',
];

function renderSimpleMarkdown(text: string) {
  return text.split('\n').map((line, i) => {
    const trimmed = line.trim();
    if (!trimmed) return <div key={i} className="h-2" />;
    const parts = trimmed.split(/(\*\*[^*]+\*\*)/g).map((seg, j) => {
      if (seg.startsWith('**') && seg.endsWith('**')) {
        return <strong key={j} className="font-semibold text-[#EEF2F3]">{seg.slice(2, -2)}</strong>;
      }
      return <span key={j}>{seg}</span>;
    });
    return (
      <p key={i} className="text-[13px] leading-relaxed text-[#C8D3D6]">
        {parts}
      </p>
    );
  });
}

export function AssistantView({ day, onNavigate }: AssistantViewProps) {
  const [summary, setSummary] = useState<AiSummary | null>(null);
  const [messages, setMessages] = useState<AiMessage[]>([]);
  const [hasKey, setHasKey] = useState(true);
  const [model, setModel] = useState('openai/gpt-4o-mini');
  const [input, setInput] = useState('');
  const [genLoading, setGenLoading] = useState(false);
  const [chatLoading, setChatLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    window.flowline.getAiSummary(day).then(setSummary);
    window.flowline.getAiMessages().then(setMessages);
    window.flowline.getSettings().then((s) => {
      setHasKey(Boolean(s.openrouter_api_key?.trim()));
      setModel(s.openrouter_model || 'openai/gpt-4o-mini');
    });
  }, [day]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, chatLoading]);

  const handleGenerateSummary = async () => {
    setError(null);
    setGenLoading(true);
    try {
      const next = await window.flowline.generateAiSummary(day);
      setSummary(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setGenLoading(false);
    }
  };

  const handleSend = async (text?: string) => {
    const msg = (text ?? input).trim();
    if (!msg || chatLoading) return;
    setError(null);
    setInput('');
    setChatLoading(true);
    const optimistic: AiMessage = {
      id: -Date.now(),
      role: 'user',
      content: msg,
      model: null,
      created_at: Date.now(),
    };
    setMessages((prev) => [...prev, optimistic]);
    try {
      await window.flowline.sendAiChat(msg, day);
      setMessages(await window.flowline.getAiMessages());
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setMessages(await window.flowline.getAiMessages());
    } finally {
      setChatLoading(false);
    }
  };

  const handleClear = async () => {
    await window.flowline.clearAiChat();
    setMessages([]);
  };

  return (
    <div className="max-w-[1080px] mx-auto h-full flex flex-col gap-5 min-h-0">
      {!hasKey && (
        <div className="panel-surface p-4 border-[#F59E0B]/30 bg-[#F59E0B]/10 flex items-center justify-between gap-4">
          <p className="text-[13px] text-[#FDE68A]">
            Add your OpenRouter API key in Settings to generate daily summaries and chat with your history.
          </p>
          <button
            type="button"
            onClick={() => onNavigate('settings')}
            className="btn-brand px-3.5 py-1.5 rounded-xl text-[12px] shrink-0 cursor-pointer"
          >
            Open Settings
          </button>
        </div>
      )}

      {error && (
        <div className="panel-surface px-4 py-3 border-[#F43F5E]/35 bg-[#F43F5E]/10 text-[13px] text-[#FDA4AF]">
          {error}
        </div>
      )}

      <div className="panel-surface p-5 shrink-0">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
          <div className="flex items-center gap-2.5">
            <Sparkles className="w-4 h-4 text-[#34D399]" />
            <h2 className="text-[14px] font-semibold text-[#EEF2F3]">
              Daily Summary · {formatDayLabel(day)}
            </h2>
            {summary && (
              <span className="text-[11px] text-[#5F6D72] tabular-nums">
                {formatTimeOfDay(summary.generated_at)} · {summary.model}
              </span>
            )}
          </div>
          <button
            type="button"
            disabled={genLoading || !hasKey}
            onClick={handleGenerateSummary}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#10B981]/16 hover:bg-[#10B981]/24 disabled:opacity-40 text-[#34D399] text-[12px] font-medium cursor-pointer"
          >
            {genLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
            {summary ? 'Regenerate' : 'Generate summary'}
          </button>
        </div>

        {summary ? (
          <div className="flex flex-col gap-1">{renderSimpleMarkdown(summary.summary_md)}</div>
        ) : (
          <p className="text-[13px] text-[#8D9A9E]">
            Click <strong className="text-[#EEF2F3] font-medium">Generate summary</strong> to get a blunt, data-backed review of {formatDayLabel(day).toLowerCase()} using <code className="text-[#34D399]">{model}</code>.
          </p>
        )}
      </div>

      <div className="panel-surface flex-1 flex flex-col overflow-hidden min-h-[320px]">
        <div className="px-5 py-3 border-b border-white/[0.065] flex items-center justify-between">
          <h2 className="text-[14px] font-semibold text-[#EEF2F3]">Ask your history</h2>
          {messages.length > 0 && (
            <button
              type="button"
              onClick={handleClear}
              className="flex items-center gap-1.5 text-[12px] text-[#8D9A9E] hover:text-[#FB7185] cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Clear chat
            </button>
          )}
        </div>

        <div className="flex-1 flow-scroll p-5 flex flex-col gap-3">
          {messages.length === 0 ? (
            <div className="flex flex-col gap-3 my-auto items-center text-center max-w-[520px] mx-auto">
              <p className="text-[13px] text-[#8D9A9E]">
                Ask anything about your tracked apps, YouTube videos, chats, Focus Score, or peak hours over the last 7 days.
              </p>
              <div className="flex flex-wrap justify-center gap-2">
                {STARTER_PROMPTS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    disabled={!hasKey}
                    onClick={() => handleSend(prompt)}
                    className="px-3 py-1.5 rounded-xl bg-[#0F1315] border border-white/[0.08] hover:border-[#10B981]/50 text-[12px] text-[#D8E1E3] disabled:opacity-40 cursor-pointer"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((m) => (
              <div
                key={m.id}
                className={`max-w-[82%] rounded-2xl px-4 py-3 ${
                  m.role === 'user'
                    ? 'self-end bg-[#10B981]/18 border border-[#10B981]/30 text-[#EEF2F3] text-[13px]'
                    : 'self-start bg-[#0F1315] border border-white/[0.065]'
                }`}
              >
                {m.role === 'user' ? m.content : <div className="flex flex-col gap-1">{renderSimpleMarkdown(m.content)}</div>}
              </div>
            ))
          )}
          {chatLoading && (
            <div className="self-start flex items-center gap-2 text-[12px] text-[#8D9A9E] px-2">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#10B981]" />
              Thinking...
            </div>
          )}
          <div ref={endRef} />
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleSend();
          }}
          className="p-3.5 border-t border-white/[0.065] flex items-center gap-2.5"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            disabled={!hasKey || chatLoading}
            placeholder="Ask about your day, wasted time, or focus patterns..."
            className="flex-1 px-3.5 py-2.5 rounded-xl bg-[#0E1214] border border-white/[0.08] text-[13px] text-[#EEF2F3] placeholder-[#5F6D72] disabled:opacity-50"
          />
          <button
            type="submit"
            disabled={!hasKey || chatLoading || !input.trim()}
            className="btn-brand px-4 py-2.5 rounded-xl text-[13px] flex items-center gap-1.5 disabled:opacity-40 cursor-pointer"
          >
            <Send className="w-3.5 h-3.5" />
            Send
          </button>
        </form>
      </div>
    </div>
  );
}
