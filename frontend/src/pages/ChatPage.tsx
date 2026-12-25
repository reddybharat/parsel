import { FormEvent, KeyboardEvent, ReactNode, useEffect, useLayoutEffect, useRef, useState, type ComponentPropsWithoutRef, type CSSProperties } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowUp, ArrowUpRight, Check, ChevronDown, Copy, SquarePen, Square } from "lucide-react";
import ReactMarkdown from "react-markdown";
import { Link, useSearchParams } from "react-router-dom";
import remarkGfm from "remark-gfm";

import { exitChat, invokeChat, resumeChat } from "../api/chat";
import { ParselMark } from "@/components/brand/ParselMark";
import { Bubble, BubbleContent } from "@/components/ui/bubble";
import { Marker, MarkerContent, MarkerIcon } from "@/components/ui/marker";
import { Message, MessageAvatar, MessageContent, MessageFooter } from "@/components/ui/message";
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
} from "@/components/ui/message-scroller";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { LatticeLoader } from "@/components/ui/lattice-loader";
import {
  DEFAULT_OLLAMA_MODEL,
  aiModelsQueryOptions,
  aiSettingsQueryKey,
  aiSettingsQueryOptions,
  useUpdateAiSettings,
} from "@/lib/aiSettingsQuery";
import { queryClient } from "@/lib/queryClient";
import { cn } from "@/lib/utils";

const LEDGER_SEARCH_PATH = "/ledger/search";
const AI_SETTINGS_PATH = "/settings#ai";
const BYTES_PER_GB = 1e9;
const COPIED_RESET_MS = 1500;
const STOPWATCH_TICK_MS = 100;
/** New chat fades the old thread out this long before the empty state. */
const THREAD_LEAVE_MS = 150;
/** Suggestion tiles on a fresh chat arrive this far apart. */
const SUGGESTION_STAGGER_MS = 40;
/** A cell that is only an amount, count or share: "(₹1,284.00)", "−₹420", "35%", "47". */
const NUMERIC_CELL = /^[\s(−\-+]*₹?\s*[\d,]+(\.\d+)?\s*%?\)?\s*$/;

type ChatMessage = { id: string; role: "user" | "assistant"; content: string };

const SUGGESTIONS = [
  "Total spend this month?",
  "Category breakdown this month?",
  "Last 10 transactions?",
  "Where did I spend most?",
];

const CHAT_UNKNOWN_ERROR = "Couldn't get an answer. Check your connection and try again.";

const NETWORK_ERROR_HINTS = [
  "failed to fetch",
  "network",
  "networkerror",
  "timeout",
  "connection",
  "offline",
  "econnrefused",
  "load failed",
  "fetch failed",
];

function isAbortError(err: unknown): boolean {
  return (
    (err instanceof DOMException && err.name === "AbortError") ||
    (err instanceof Error && err.name === "AbortError")
  );
}

function formatChatError(err: unknown): string {
  if (!(err instanceof Error)) {
    return CHAT_UNKNOWN_ERROR;
  }
  const message = err.message.trim();
  if (!message) {
    return CHAT_UNKNOWN_ERROR;
  }
  const lower = message.toLowerCase();
  if (NETWORK_ERROR_HINTS.some((hint) => lower.includes(hint))) {
    return CHAT_UNKNOWN_ERROR;
  }
  if (/\n\s*at\s/.test(message) || message.length > 200) {
    return CHAT_UNKNOWN_ERROR;
  }
  return message;
}

const ACTION_BUTTON_CLASS =
  "press flex h-7 items-center gap-1.5 px-1.5 text-[11px] text-parsel-muted hover:text-parsel-primary focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-parsel-primary";

/** Answer tables: a column whose body cells are all numbers is right-aligned, header included. */
function AnswerTable(props: ComponentPropsWithoutRef<"table">) {
  const ref = useRef<HTMLTableElement>(null);

  useLayoutEffect(() => {
    const table = ref.current;
    if (!table) return;
    const bodyRows = Array.from(table.tBodies).flatMap((body) => Array.from(body.rows));
    if (bodyRows.length === 0) return;
    const columns = Math.max(...bodyRows.map((row) => row.cells.length));
    for (let column = 0; column < columns; column++) {
      const numeric = bodyRows.every((row) => {
        const text = row.cells[column]?.textContent?.trim() ?? "";
        return text === "" || NUMERIC_CELL.test(text);
      });
      if (!numeric) continue;
      for (const row of Array.from(table.rows)) row.cells[column]?.style.setProperty("text-align", "right");
    }
  });

  return <table ref={ref} {...props} />;
}

const MARKDOWN_COMPONENTS = { table: AnswerTable };

/** Assistant column: Parsel chip on the left, content beside it (answer, thinking, stopped). */
function AssistantMessage({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <Message align="start" className={className}>
      <MessageAvatar className="self-start">
        <span className="flex size-6 items-center justify-center bg-parsel-nav-active-bg text-parsel-nav-active-text">
          <ParselMark className="size-4" />
        </span>
      </MessageAvatar>
      <MessageContent className="w-full max-w-[72ch]">{children}</MessageContent>
    </Message>
  );
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), COPIED_RESET_MS);
    return () => window.clearTimeout(timer);
  }, [copied]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch (err) {
      console.warn("Chat: copying the answer to the clipboard failed", err);
    }
  }

  return (
    <button type="button" className={ACTION_BUTTON_CLASS} onClick={() => void copy()}>
      <span className="swap !size-3.5" data-on={copied} aria-hidden>
        <Copy className="size-3.5" />
        <Check className="size-3.5" />
      </span>
      <span aria-live="polite">{copied ? "Copied" : "Copy"}</span>
    </button>
  );
}

function ChatMessageRow({ message, isLatest }: { message: ChatMessage; isLatest: boolean }) {
  if (message.role === "user") {
    return (
      <Message align="end">
        <MessageContent className="max-w-[75%]">
          <Bubble className="border-transparent bg-parsel-soft">
            <BubbleContent className="py-2.5">
              <p className="whitespace-pre-wrap break-words">{message.content}</p>
            </BubbleContent>
          </Bubble>
        </MessageContent>
      </Message>
    );
  }

  return (
    <AssistantMessage>
      <div className="chat-markdown settle-in pt-0.5 text-sm text-parsel-text">
        <ReactMarkdown remarkPlugins={[remarkGfm]} components={MARKDOWN_COMPONENTS}>
          {message.content}
        </ReactMarkdown>
      </div>
      <MessageFooter
        className={cn(
          // Copy and Verify fade in just after the answer settles.
          "-ml-1.5 gap-0 transition-opacity duration-150 ease-out [animation:fade-in_200ms_ease_180ms_both] focus-within:opacity-100 group-hover/message:opacity-100 [@media(hover:none)]:opacity-100",
          isLatest ? "opacity-100" : "opacity-0",
        )}
      >
        <CopyButton text={message.content} />
        <Link to={LEDGER_SEARCH_PATH} className={ACTION_BUTTON_CLASS}>
          <ArrowUpRight className="size-3.5" aria-hidden />
          Verify in Ledger
        </Link>
      </MessageFooter>
    </AssistantMessage>
  );
}

/** Lattice loader beside a live stopwatch, so a slow answer doesn't look stuck. */
function ThinkingRow() {
  const [elapsedMs, setElapsedMs] = useState(0);

  useEffect(() => {
    const startedAt = Date.now();
    const timer = window.setInterval(() => setElapsedMs(Date.now() - startedAt), STOPWATCH_TICK_MS);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <AssistantMessage>
      <Marker className="min-h-6 gap-2.5">
        <MarkerIcon>
          <LatticeLoader className="text-parsel-primary" />
        </MarkerIcon>
        <MarkerContent role="status" className="font-medium text-parsel-text">
          Reading your ledger
        </MarkerContent>
        <span className="text-xs tabular-nums text-parsel-muted" aria-hidden="true">
          {(elapsedMs / 1000).toFixed(1)}s
        </span>
      </Marker>
    </AssistantMessage>
  );
}

function StoppedRow() {
  return (
    <AssistantMessage>
      <Marker role="status" aria-live="polite" aria-atomic="true" className="min-h-6">
        <MarkerIcon>
          <Square
            className="size-4 text-parsel-muted"
            strokeWidth={0}
            fill="currentColor"
            aria-hidden
          />
        </MarkerIcon>
        <MarkerContent>Stopped — ask again when ready</MarkerContent>
      </Marker>
    </AssistantMessage>
  );
}

/** Header model picker: installed Ollama models, applied to the next message. */
function ModelPicker({ model, onError }: { model: string; onError: (message: string) => void }): JSX.Element {
  const models = useQuery(aiModelsQueryOptions());
  const update = useUpdateAiSettings();
  const ollama = models.data?.ollama;

  let empty: string | null = null;
  if (models.isPending) empty = "Checking Ollama…";
  else if (models.isError || !ollama?.running) empty = "Ollama isn't running. Restart Parsel to have it started for you.";
  else if (ollama.models.length === 0) empty = `No models yet. Run ollama pull ${DEFAULT_OLLAMA_MODEL}.`;

  return (
    <DropdownMenu onOpenChange={(open) => open && void models.refetch()}>
      <DropdownMenuTrigger
        className="press -my-1 flex h-[30px] min-w-0 items-center gap-2 border border-parsel-border bg-parsel-surface px-2.5 text-xs text-parsel-text hover:border-parsel-primary focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-parsel-primary disabled:opacity-50"
        disabled={update.isPending}
        aria-label={`Model: ${model}. Change model`}
      >
        <span className="truncate">{model}</span>
        <span className="text-[11px] text-parsel-muted">local</span>
        <ChevronDown className="size-3.5 shrink-0 text-parsel-muted" aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-[min(360px,calc(100vw-2rem))] p-0">
        <DropdownMenuLabel className="flex items-baseline gap-2 px-3.5 pb-1 pt-2.5">
          <span className="text-parsel-text">On this computer</span>
          <span className="font-normal normal-case tracking-normal">· Ollama</span>
        </DropdownMenuLabel>
        {empty ? (
          <p className="px-3.5 pb-3 pt-1 text-xs text-parsel-muted">{empty}</p>
        ) : (
          <DropdownMenuRadioGroup
            value={model}
            onValueChange={(next) =>
              update.mutate({ model: next }, { onError: (err) => onError(formatChatError(err)) })
            }
            className="pb-1"
          >
            {ollama?.models.map((item) => (
              <DropdownMenuRadioItem key={item.name} value={item.name} className="mx-1 gap-2.5 text-[13px]">
                <span className="truncate">{item.name}</span>
                <span className="ml-auto shrink-0 text-[11px] text-parsel-muted">
                  {(item.size / BYTES_PER_GB).toFixed(1)} GB
                </span>
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        )}
        <DropdownMenuSeparator className="mx-0 my-0" />
        <DropdownMenuItem asChild className="px-3.5 py-2 text-xs font-semibold text-parsel-primary">
          <Link to={AI_SETTINGS_PATH}>Ask Parsel settings…</Link>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function AiOffNotice(): JSX.Element {
  return (
    <div className="m-auto flex w-full max-w-xl flex-col gap-4 py-6">
      <span className="fade-up flex size-8 items-center justify-center bg-parsel-nav-active-bg text-parsel-nav-active-text [animation-duration:420ms]">
        <ParselMark className="size-5" />
      </span>
      <div className="fade-up flex flex-col gap-2.5 border border-parsel-border bg-parsel-soft p-4 [animation-duration:420ms]">
        <h2 className="text-sm font-semibold text-parsel-text">Ask Parsel is off for your account</h2>
        <p className="text-xs text-parsel-muted">
          Turn it on to ask questions about your transactions. It runs on this computer with Ollama.
        </p>
        <div>
          <Button asChild size="sm">
            <Link to={AI_SETTINGS_PATH}>Turn on in Settings</Link>
          </Button>
        </div>
      </div>
    </div>
  );
}

export function ChatPage() {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [threadId, setThreadId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [failedMessage, setFailedMessage] = useState<string | null>(null);
  // Keep user bubble; muted Stopped marker below (no draft restore).
  const [stoppedMessageIds, setStoppedMessageIds] = useState<string[]>([]);
  const abortRef = useRef<AbortController | null>(null);
  const inFlightAnchorIdRef = useRef<string | null>(null);
  const [searchParams, setSearchParams] = useSearchParams();
  const sentUrlQuestionRef = useRef(false);
  const [leaving, setLeaving] = useState(false);
  const [promptsOpen, setPromptsOpen] = useState(false);
  // The error strip keeps its last text while it folds closed.
  const lastErrorRef = useRef<string | null>(null);
  if (error) lastErrorRef.current = error;
  const { data: aiSettings } = useQuery(aiSettingsQueryOptions());
  const aiOff = aiSettings?.enabled === false;

  function stopProcessing() {
    abortRef.current?.abort();
  }

  function markStopped(anchorMessageId: string) {
    setStoppedMessageIds((prev) =>
      prev.includes(anchorMessageId) ? prev : [...prev, anchorMessageId],
    );
  }

  async function send(message: string, options?: { isRetry?: boolean }) {
    if (!message.trim()) return;

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const { signal } = controller;
    const retainedError = options?.isRetry ? error : null;

    let anchorMessageId: string;
    if (options?.isRetry) {
      const lastUser = [...messages].reverse().find((item) => item.role === "user");
      anchorMessageId = lastUser?.id ?? crypto.randomUUID();
    } else {
      anchorMessageId = crypto.randomUUID();
    }
    inFlightAnchorIdRef.current = anchorMessageId;
    // Drop stale stop marker for this turn before thinking / retry.
    setStoppedMessageIds((prev) => prev.filter((id) => id !== anchorMessageId));

    setProcessing(true);
    setError(null);
    if (!options?.isRetry) {
      const userMessage: ChatMessage = { id: anchorMessageId, role: "user", content: message };
      setMessages((prev) => [...prev, userMessage]);
      setDraft("");
      setFailedMessage(null);
    }
    try {
      let response;
      if (threadId) {
        try {
          response = await resumeChat(threadId, message, signal);
        } catch (err) {
          if (isAbortError(err)) throw err;
          const errorMessage = err instanceof Error ? err.message : "";
          if (errorMessage.includes("404")) {
            setThreadId(null);
            response = await invokeChat(message, signal);
          } else {
            throw err;
          }
        }
      } else {
        response = await invokeChat(message, signal);
      }
      setThreadId(response.thread_id);
      setFailedMessage(null);
      setMessages((prev) => [
        ...prev,
        {
          id: crypto.randomUUID(),
          role: "assistant",
          content: response.reply || "No answer came back. Try again.",
        },
      ]);
    } catch (err) {
      if (isAbortError(err)) {
        if (retainedError) setError(retainedError);
        if (abortRef.current === controller && inFlightAnchorIdRef.current) {
          markStopped(inFlightAnchorIdRef.current);
        }
        return;
      }
      setError(formatChatError(err));
      setFailedMessage(message);
      // AI may have been turned off elsewhere (the API answers 403); refetch so the page shows it.
      void queryClient.invalidateQueries({ queryKey: aiSettingsQueryKey });
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
        inFlightAnchorIdRef.current = null;
        setProcessing(false);
      }
    }
  }

  // Overview question chips link here as /chat?q=…; send once, then drop the param.
  useEffect(() => {
    const question = searchParams.get("q")?.trim();
    if (!question || sentUrlQuestionRef.current) return;
    sentUrlQuestionRef.current = true;
    setSearchParams({}, { replace: true });
    void send(question);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function startNewChat(): void {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    setLeaving(true);
    window.setTimeout(() => {
      setLeaving(false);
      void reset();
    }, reduced ? 0 : THREAD_LEAVE_MS);
  }

  async function reset() {
    abortRef.current?.abort();
    abortRef.current = null;
    inFlightAnchorIdRef.current = null;
    setProcessing(false);
    if (threadId) {
      try {
        await exitChat(threadId);
      } catch {
        // Ignore reset failure; local reset still proceeds.
      }
    }
    setThreadId(null);
    setMessages([]);
    setDraft("");
    setError(null);
    setFailedMessage(null);
    setStoppedMessageIds([]);
  }

  function retryFailedSend() {
    if (failedMessage) {
      void send(failedMessage, { isRetry: true });
    }
  }

  const showMidThreadSuggestions = messages.length > 0 && !processing && !error;

  return (
    <div className="flex h-full min-h-0 w-full justify-center bg-parsel-canvas">
      <section className="flex h-full min-h-0 w-full max-w-content flex-col rounded-none border-x border-parsel-border bg-parsel-surface shadow-none">
        <header className="flex shrink-0 items-center justify-between gap-4 border-b border-parsel-border px-6 py-2 md:px-8">
          <div className="flex min-w-0 items-baseline gap-2">
            <h1 className="text-xs font-semibold uppercase tracking-[0.08em] text-parsel-primary">Ask Parsel</h1>
            <span className="text-[11px] text-parsel-muted">your ledger</span>
          </div>
          <div className="flex min-w-0 items-center gap-2">
            {aiSettings?.enabled && aiSettings.model ? (
              <ModelPicker model={aiSettings.model} onError={setError} />
            ) : null}
            <button
              className="press -my-1.5 -mr-2 flex h-8 shrink-0 items-center gap-1.5 px-2 text-xs font-semibold text-parsel-secondary hover:text-parsel-primary focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-parsel-primary disabled:pointer-events-none disabled:opacity-45 dark:text-parsel-muted"
              type="button"
              onClick={startNewChat}
              disabled={processing || leaving || messages.length === 0}
            >
              <SquarePen className="size-3.5" aria-hidden />
              New chat
            </button>
          </div>
        </header>

        <MessageScrollerProvider autoScroll>
          <MessageScroller className="min-h-0 flex-1">
            <MessageScrollerViewport className="p-6 md:p-8">
              <MessageScrollerContent
                className={cn("flex-1 gap-6 transition-opacity duration-150", leaving && "opacity-0")}
              >
                {messages.length === 0 && !processing && aiOff ? <AiOffNotice /> : null}
                {messages.length === 0 && !processing && !aiOff && (
                  <div className="m-auto flex w-full max-w-xl flex-col gap-4 py-6">
                    <span className="fade-up flex size-8 items-center justify-center bg-parsel-nav-active-bg text-parsel-nav-active-text [animation-duration:420ms]">
                      <ParselMark className="size-5" />
                    </span>
                    <div className="fade-up space-y-1.5 [animation-duration:420ms]">
                      <h2 className="text-sm font-semibold leading-snug text-parsel-text">
                        Ask about your ₹ transaction history — read-only, no money moves.
                      </h2>
                      <p className="text-xs text-parsel-muted">
                        Answers are pulled from your imported ledger data.
                      </p>
                    </div>
                    <div className="grid gap-1.5 md:grid-cols-2">
                      {SUGGESTIONS.map((item, index) => (
                        <button
                          key={item}
                          className="ov-link press fade-up flex items-center justify-between gap-2 rounded-none border border-parsel-border bg-parsel-surface px-3 py-2.5 text-left text-[13px] text-parsel-text [--press:0.98] [animation-duration:420ms] hover:border-parsel-primary hover:text-parsel-primary focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-parsel-primary disabled:pointer-events-none disabled:opacity-50"
                          style={{ animationDelay: `${80 + index * SUGGESTION_STAGGER_MS}ms` } as CSSProperties}
                          onClick={() => void send(item)}
                          disabled={processing}
                          type="button"
                        >
                          {item}
                          <span aria-hidden="true" className="ov-arrow text-xs text-parsel-primary">
                            ↗
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {messages.map((message, index) => (
                  <MessageScrollerItem
                    key={message.id}
                    messageId={message.id}
                    scrollAnchor={message.role === "user"}
                  >
                    <div className="flex flex-col gap-3">
                      <ChatMessageRow
                        message={message}
                        isLatest={index === messages.length - 1 && !processing}
                      />
                      {stoppedMessageIds.includes(message.id) ? <StoppedRow /> : null}
                    </div>
                  </MessageScrollerItem>
                ))}

                {processing ? (
                  <MessageScrollerItem messageId="thinking">
                    <ThinkingRow />
                  </MessageScrollerItem>
                ) : null}
              </MessageScrollerContent>
            </MessageScrollerViewport>
            <MessageScrollerButton />
          </MessageScroller>
        </MessageScrollerProvider>

        <form
          className="shrink-0 border-t border-parsel-border px-6 py-3 md:px-8"
          onSubmit={(event: FormEvent) => {
            event.preventDefault();
            if (!processing && !aiOff) void send(draft);
          }}
          onKeyDown={(event: KeyboardEvent<HTMLFormElement>) => {
            if (event.key === "Escape" && processing) {
              event.preventDefault();
              stopProcessing();
            }
          }}
        >
          {showMidThreadSuggestions ? (
            <div className="mb-1.5">
              <button
                type="button"
                aria-expanded={promptsOpen}
                aria-controls="chat-prompts"
                onClick={() => setPromptsOpen((open) => !open)}
                className="inline-flex items-center gap-1.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-parsel-muted transition-colors hover:text-parsel-primary focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-parsel-primary"
              >
                Try a prompt
                <ChevronDown className="chev size-3" aria-hidden />
              </button>
              <div id="chat-prompts" className="collapse" data-open={promptsOpen} aria-hidden={!promptsOpen}>
                <div>
                  <div className="flex flex-wrap gap-1.5 pb-0.5 pt-1.5" role="group" aria-label="Suggested prompts">
                    {SUGGESTIONS.map((item) => (
                      <button
                        key={item}
                        tabIndex={promptsOpen ? undefined : -1}
                        className="press rounded-none border border-parsel-border bg-parsel-surface px-2.5 py-1 text-[11px] leading-snug text-parsel-muted hover:border-parsel-primary hover:text-parsel-primary focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-parsel-primary disabled:pointer-events-none disabled:opacity-50"
                        onClick={() => void send(item)}
                        type="button"
                      >
                        {item}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          ) : null}
          <div className="collapse" data-open={Boolean(error)} aria-hidden={!error}>
            <div>
              <div
                role="alert"
                className="mb-2 flex items-center justify-between gap-3 bg-parsel-danger-bg px-3 py-2 text-[12.5px] text-parsel-danger-text"
              >
                <span className="whitespace-pre-line">{lastErrorRef.current}</span>
                {failedMessage ? (
                  <Button size="sm" variant="outline" type="button" tabIndex={error ? undefined : -1} onClick={retryFailedSend}>
                    Retry
                  </Button>
                ) : null}
              </div>
            </div>
          </div>
          <div className="flex items-end gap-2 rounded-none border border-parsel-border bg-parsel-soft px-3 py-1.5 focus-within:border-parsel-primary focus-within:ring-1 focus-within:ring-parsel-primary">
            {/* shortcut: field-sizing auto-grows in Chromium only; elsewhere the box stays one row and scrolls. Add JS resize if Safari/Firefox users complain. */}
            <textarea
              className="max-h-40 min-h-9 w-full resize-none border-0 bg-transparent px-1 py-2 text-base leading-[1.43] outline-none md:text-sm [field-sizing:content] placeholder:text-parsel-muted disabled:cursor-not-allowed disabled:opacity-50"
              rows={1}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event: KeyboardEvent<HTMLTextAreaElement>) => {
                if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
                event.preventDefault();
                event.currentTarget.form?.requestSubmit();
              }}
              placeholder="Ask about your transactions…"
              aria-label="Ask about your transactions"
              disabled={aiOff}
            />
            {/* One button: Send and Stop swap icons in place with a blur crossfade. */}
            <button
              className={cn(
                "press flex h-9 w-9 shrink-0 items-center justify-center rounded-none border [--press:0.94] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-parsel-primary disabled:pointer-events-none disabled:opacity-40",
                processing
                  ? "border-parsel-border bg-parsel-surface text-parsel-secondary hover:border-parsel-primary hover:text-parsel-primary dark:text-parsel-text"
                  : "border-transparent bg-parsel-primary text-primary-foreground",
              )}
              type={processing ? "button" : "submit"}
              onClick={processing ? stopProcessing : undefined}
              disabled={!processing && (aiOff || !draft.trim())}
              aria-label={processing ? "Stop" : "Send message"}
            >
              <span className="swap" data-on={processing} aria-hidden>
                <ArrowUp className="size-4" strokeWidth={2.5} />
                <Square className="size-3.5 fill-current" strokeWidth={0} />
              </span>
            </button>
          </div>
          <p className="mt-2 text-center text-[11px] text-parsel-muted">
            {processing ? "Esc to stop" : aiOff ? "Ask Parsel is off." : "Answers can be wrong."}
          </p>
        </form>
      </section>
    </div>
  );
}
