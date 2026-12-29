import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import {
  Check,
  Copy,
  MessageSquareText,
  Send,
  ShieldCheck,
  Square,
  Trash2,
  Wrench,
} from 'lucide-react';
import { ApiError, streamSsePost } from '../lib/api';
import { Badge } from '../components/Badge';
import { ErrorBanner } from '../components/StateViews';

interface ToolTrace {
  name: string;
  summary?: string;
}

interface ChatMessage {
  id: string;
  role: 'user' | 'model';
  text: string;
  tools: ToolTrace[];
  isStreaming?: boolean;
  isMock?: boolean;
  failed?: boolean;
}

const SUGGESTIONS = [
  'Which SKUs are currently low on stock?',
  'Check recent orders and their statuses',
  'Show the most recent audit logs',
];

// Splits a single line into plain text and 4 safe inline tokens:
// **bold**, `code`, _italic_, and *italic*. Word-boundary lookarounds keep
// identifiers like GEMINI_MOCK_MODE intact instead of turning them into italics.
const INLINE_MARKDOWN_REGEX =
  /(\*\*[^*\n]+\*\*|`[^`\n]+`|(?<!\w)_[^_\n]+_(?!\w)|(?<!\*)\*[^*\n]+\*(?!\*))/g;

function renderInlineMarkdown(line: string): ReactNode[] {
  const parts = line.split(INLINE_MARKDOWN_REGEX);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**')) {
      return (
        <strong key={idx} className="font-semibold text-ink">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('`') && part.endsWith('`')) {
      return (
        <code
          key={idx}
          className="rounded border border-line bg-surface-sunk px-1 py-0.5 font-mono text-[11px] font-medium text-ink"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    if (
      (part.startsWith('_') && part.endsWith('_') && part.length > 2) ||
      (part.startsWith('*') && part.endsWith('*') && part.length > 2)
    ) {
      return (
        <em key={idx} className="italic text-ink-muted">
          {part.slice(1, -1)}
        </em>
      );
    }
    return <span key={idx}>{part}</span>;
  });
}

function FormattedText({ text }: { text: string }) {
  const lines = text.split('\n');
  return (
    <div className="space-y-1.5 text-sm leading-relaxed text-ink-secondary">
      {lines.map((line, i) => {
        if (!line.trim()) {
          return <div key={i} className="h-1" />;
        }
        if (line.startsWith('- ')) {
          return (
            <div key={i} className="flex gap-2 pl-1.5">
              <span aria-hidden="true" className="text-accent">
                •
              </span>
              <span className="min-w-0">{renderInlineMarkdown(line.slice(2))}</span>
            </div>
          );
        }
        return <p key={i}>{renderInlineMarkdown(line)}</p>;
      })}
    </div>
  );
}

export function AssistantPage() {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [error, setError] = useState<{ code?: string; message: string } | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const inFlightRef = useRef(false);
  const endRef = useRef<HTMLDivElement | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  async function copyMessage(id: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(
        () => setCopiedId((prev) => (prev === id ? null : prev)),
        1500,
      );
    } catch {
      // Clipboard API unavailable.
    }
  }

  useEffect(() => {
    if (messages.length === 0) return;
    endRef.current?.scrollIntoView({ behavior: streaming ? 'auto' : 'smooth' });
  }, [messages, streaming]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  async function sendPrompt(promptText: string) {
    const trimmed = promptText.trim();
    if (!trimmed || inFlightRef.current) return;
    inFlightRef.current = true;

    setError(null);
    setInput('');

    const userMsg: ChatMessage = {
      id: crypto.randomUUID(),
      role: 'user',
      text: trimmed,
      tools: [],
    };
    const assistantId = crypto.randomUUID();
    const assistantMsg: ChatMessage = {
      id: assistantId,
      role: 'model',
      text: '',
      tools: [],
      isStreaming: true,
    };

    const history = messages
      .filter((m) => !m.failed && m.text.trim().length > 0)
      .slice(-10)
      .map((m) => ({ role: m.role, text: m.text.trim().slice(0, 4000) }));

    setMessages((prev) => [...prev, userMsg, assistantMsg]);
    setStreaming(true);

    const controller = new AbortController();
    abortRef.current = controller;
    let receivedTerminalEvent = false;

    try {
      await streamSsePost(
        '/api/ai/ops-assistant',
        { message: trimmed, history },
        {
          signal: controller.signal,
          onEvent: ({ event, data }) => {
            const payload = (typeof data === 'object' && data !== null ? data : {}) as Record<
              string,
              unknown
            >;

            if (event === 'tool_call') {
              const name = String(payload.name ?? 'tool');
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantId ? { ...m, tools: [...m.tools, { name }] } : m,
                ),
              );
            } else if (event === 'tool_result') {
              const name = String(payload.name ?? 'tool');
              const summary = String(payload.summary ?? '');
              setMessages((prev) =>
                prev.map((m) => {
                  if (m.id !== assistantId) return m;
                  const idx = m.tools.findIndex((t) => t.name === name && !t.summary);
                  if (idx === -1) return m;
                  const updated = [...m.tools];
                  updated[idx] = { name, summary };
                  return { ...m, tools: updated };
                }),
              );
            } else if (event === 'token') {
              const chunk = String(payload.text ?? '');
              setMessages((prev) =>
                prev.map((m) => (m.id === assistantId ? { ...m, text: m.text + chunk } : m)),
              );
            } else if (event === 'done') {
              receivedTerminalEvent = true;
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantId
                    ? { ...m, isStreaming: false, isMock: Boolean(payload.isMock) }
                    : m,
                ),
              );
            } else if (event === 'error') {
              receivedTerminalEvent = true;
              const code = String(payload.code ?? 'STREAM_ERROR');
              const message = String(payload.message ?? 'Streaming error');
              setError({ code, message });
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantId ? { ...m, isStreaming: false, failed: true } : m,
                ),
              );
            }
          },
        },
      );
      if (!receivedTerminalEvent && !controller.signal.aborted) {
        setError({
          code: 'STREAM_INTERRUPTED',
          message: 'Assistant stream ended unexpectedly before completing.',
        });
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId ? { ...m, isStreaming: false, failed: true } : m,
          ),
        );
      }
    } catch (err) {
      if (!controller.signal.aborted) {
        if (err instanceof ApiError) {
          setError({ code: err.code, message: err.message });
        } else {
          setError({ message: 'Failed to connect to Ops Assistant stream.' });
        }
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId ? { ...m, isStreaming: false, failed: true } : m,
          ),
        );
      }
    } finally {
      inFlightRef.current = false;
      setStreaming(false);
      abortRef.current = null;
      setMessages((prev) =>
        prev.map((m) => (m.id === assistantId ? { ...m, isStreaming: false } : m)),
      );
    }
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    void sendPrompt(input);
  }

  function renderModelBody(msg: ChatMessage): ReactNode {
    if (msg.text) {
      return <FormattedText text={msg.text} />;
    }
    if (msg.isStreaming) {
      return (
        <span className="text-xs font-medium text-ink-muted">
          Executing allowlisted read-only tools...
        </span>
      );
    }
    if (msg.failed) {
      return (
        <span className="text-xs font-medium text-danger">
          Assistant request failed.
        </span>
      );
    }
    return <span className="text-xs text-ink-muted">Stream stopped.</span>;
  }

  return (
    <div className="flex min-h-[540px] flex-col gap-4 lg:h-[calc(100dvh-3.75rem)]">
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-line pb-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-ink">Ops Assistant</h1>
          <p className="mt-1 text-sm text-ink-muted">
            Read-only SSE query console backed by allowlisted tools:{' '}
            <code className="rounded bg-surface-sunk px-1.5 py-0.5 font-mono text-xs text-ink">
              getLowStockProducts
            </code>
            ,{' '}
            <code className="rounded bg-surface-sunk px-1.5 py-0.5 font-mono text-xs text-ink">
              getOrderStatus
            </code>
            ,{' '}
            <code className="rounded bg-surface-sunk px-1.5 py-0.5 font-mono text-xs text-ink">
              getRecentAuditLogs
            </code>
            .
          </p>
        </div>
        {messages.length > 0 && !streaming ? (
          <button
            type="button"
            onClick={() => {
              setMessages([]);
              setError(null);
            }}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-md border border-line-strong bg-surface px-3 text-xs font-semibold text-ink-secondary hover:bg-surface-hover hover:text-ink"
          >
            <Trash2 aria-hidden="true" className="h-3.5 w-3.5" />
            Clear chat
          </button>
        ) : null}
      </div>

      {error ? (
        <ErrorBanner code={error.code} message={error.message} onDismiss={() => setError(null)} />
      ) : null}

      <div className="flex min-h-[420px] flex-1 flex-col overflow-hidden rounded-[10px] border border-line bg-surface shadow-[var(--shadow-panel)]">
        {/* Guardrail Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-surface-hover px-4 py-2 text-[11px] text-ink-muted">
          <span className="inline-flex items-center gap-1.5 font-medium text-ink-secondary">
            <ShieldCheck aria-hidden="true" className="h-3.5 w-3.5 text-accent" />
            Read-only enforcement active · Tools inherit your role and record ownership
          </span>
          <span className="font-mono text-[10px] uppercase tracking-wider text-ink-muted">
            Max 8 tool calls / turn
          </span>
        </div>

        {/* Message Stream */}
        <div
          aria-live="polite"
          className="flex-1 space-y-5 overflow-y-auto p-4 sm:p-5"
        >
          {messages.length === 0 ? (
            <div className="flex h-full min-h-[280px] flex-col items-center justify-center py-6 text-center">
              <div className="flex h-11 w-11 items-center justify-center rounded-[9px] border border-accent-border bg-accent-soft text-accent">
                <MessageSquareText aria-hidden="true" className="h-5 w-5" />
              </div>
              <h2 className="mt-4 text-base font-semibold text-ink">
                Query live operations data
              </h2>
              <p className="mt-1.5 max-w-md text-xs leading-relaxed text-ink-muted">
                Responses stream over SSE with visible tool execution traces. Requests attempting to mutate stock, orders, or audit logs are blocked by the backend tool allowlist.
              </p>
              <div className="mt-6 grid w-full max-w-xl gap-2 sm:grid-cols-3">
                {SUGGESTIONS.map((suggestion) => (
                  <button
                    key={suggestion}
                    type="button"
                    onClick={() => void sendPrompt(suggestion)}
                    className="flex min-h-[56px] items-center justify-center rounded-[8px] border border-line bg-surface-hover px-3.5 py-2.5 text-center text-xs font-medium text-ink-secondary transition-colors hover:border-accent-border hover:bg-accent-soft/60 hover:text-accent-strong"
                  >
                    {suggestion}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                <div
                  className={`max-w-2xl rounded-[10px] px-4 py-3 ${
                    msg.role === 'user'
                      ? 'bg-rail text-sm text-white'
                      : 'w-full border border-line bg-surface-hover text-ink'
                  }`}
                >
                  {msg.role === 'model' && msg.tools.length > 0 ? (
                    <div className="mb-3 flex flex-wrap gap-1.5 border-b border-line pb-2.5">
                      {msg.tools.map((tool, idx) => (
                        <Badge key={`${tool.name}-${idx}`} tone="teal">
                          <Wrench aria-hidden="true" className="h-3 w-3 shrink-0" />
                          <span className="font-mono">{tool.name}</span>
                          {tool.summary ? (
                            <span className="font-normal opacity-80">· {tool.summary}</span>
                          ) : null}
                        </Badge>
                      ))}
                    </div>
                  ) : null}

                  {msg.role === 'user' ? (
                    <span className="leading-relaxed">{msg.text}</span>
                  ) : (
                    renderModelBody(msg)
                  )}

                  {msg.role === 'model' && msg.isStreaming ? (
                    <span
                      aria-hidden="true"
                      className="ml-1 inline-block h-3.5 w-1.5 animate-pulse bg-accent align-middle"
                    />
                  ) : msg.role === 'model' && msg.isMock !== undefined ? (
                    <div className="mt-3 flex items-center justify-end gap-2 border-t border-line/70 pt-2">
                      {msg.text ? (
                        <button
                          type="button"
                          onClick={() => void copyMessage(msg.id, msg.text)}
                          className="inline-flex min-h-[32px] items-center gap-1 rounded px-2 text-[11px] font-semibold text-ink-muted hover:bg-surface-sunk hover:text-ink"
                        >
                          {copiedId === msg.id ? (
                            <>
                              <Check aria-hidden="true" className="h-3 w-3 text-ok" />
                              Copied
                            </>
                          ) : (
                            <>
                              <Copy aria-hidden="true" className="h-3 w-3" />
                              Copy
                            </>
                          )}
                        </button>
                      ) : null}
                      <Badge tone={msg.isMock ? 'amber' : 'emerald'} dot>
                        {msg.isMock ? 'Mock Mode' : 'Live Gemini'}
                      </Badge>
                    </div>
                  ) : null}
                </div>
              </div>
            ))
          )}
          <div ref={endRef} />
        </div>

        {/* Follow-up suggestions */}
        {messages.length > 0 && !streaming ? (
          <div className="no-scrollbar flex gap-2 overflow-x-auto border-t border-line bg-surface-hover px-3 py-2">
            {SUGGESTIONS.map((suggestion) => (
              <button
                key={suggestion}
                type="button"
                onClick={() => void sendPrompt(suggestion)}
                className="min-h-[36px] shrink-0 rounded-full border border-line-strong bg-surface px-3 text-[11px] font-medium text-ink-secondary hover:border-accent-border hover:bg-accent-soft hover:text-accent-strong"
              >
                {suggestion}
              </button>
            ))}
          </div>
        ) : null}

        {/* Composer */}
        <form
          onSubmit={handleSubmit}
          className="flex items-center gap-2 border-t border-line bg-surface p-3"
        >
          <input
            type="text"
            aria-label="Ask Operations Assistant"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask about low-stock SKUs, order status, or recent audit events..."
            className="min-h-[44px] min-w-0 flex-1 rounded-md border border-line-strong bg-surface px-3.5 text-sm text-ink placeholder:text-ink-muted/70 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/15"
          />
          {streaming ? (
            <button
              type="button"
              onClick={() => abortRef.current?.abort()}
              className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-md border border-danger-border bg-danger-soft px-4 text-sm font-semibold text-danger hover:bg-danger/15"
            >
              <Square aria-hidden="true" className="h-3.5 w-3.5" />
              Stop
            </button>
          ) : (
            <button
              type="submit"
              disabled={!input.trim()}
              className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-md bg-accent px-4 text-sm font-semibold text-white transition-colors hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-45"
            >
              <Send aria-hidden="true" className="h-4 w-4" />
              <span>Send</span>
            </button>
          )}
        </form>
      </div>
    </div>
  );
}
