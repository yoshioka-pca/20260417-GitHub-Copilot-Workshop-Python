import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import "./App.css";

type Role = "user" | "assistant";

interface ChatMessage {
  id: string;
  role: Role;
  content: string;
  streaming?: boolean;
  error?: boolean;
}

type ConnectionStatus = "connecting" | "connected" | "disconnected";

type ServerMessage =
  | { type: "delta"; content: string }
  | { type: "message"; content: string }
  | { type: "done" }
  | { type: "error"; message: string }
  | { type: "user"; content: string };

function genId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function getWebSocketUrl(): string {
  if (typeof window !== "undefined" && window.location?.host) {
    const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
    return `${proto}//${window.location.host}/ws`;
  }
  return "ws://localhost:3001/ws";
}

export default function App() {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [status, setStatus] = useState<ConnectionStatus>("connecting");
  const [isStreaming, setIsStreaming] = useState(false);

  const wsRef = useRef<WebSocket | null>(null);
  const streamingIdRef = useRef<string | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const shouldReconnectRef = useRef(true);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const appendToStreaming = useCallback((chunk: string) => {
    const id = streamingIdRef.current;
    if (!id) return;
    setMessages((prev) =>
      prev.map((m) => (m.id === id ? { ...m, content: m.content + chunk } : m))
    );
  }, []);

  const replaceStreaming = useCallback((content: string) => {
    const id = streamingIdRef.current;
    if (!id) return;
    setMessages((prev) =>
      prev.map((m) => (m.id === id ? { ...m, content } : m))
    );
  }, []);

  const finalizeStreaming = useCallback(() => {
    const id = streamingIdRef.current;
    if (id) {
      setMessages((prev) =>
        prev.map((m) => (m.id === id ? { ...m, streaming: false } : m))
      );
    }
    streamingIdRef.current = null;
    setIsStreaming(false);
  }, []);

  const handleServerMessage = useCallback(
    (data: ServerMessage) => {
      switch (data.type) {
        case "delta":
          appendToStreaming(data.content);
          break;
        case "message":
          replaceStreaming(data.content);
          break;
        case "done":
          finalizeStreaming();
          break;
        case "error": {
          const id = streamingIdRef.current;
          if (id) {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === id
                  ? {
                      ...m,
                      content: `⚠️ ${data.message}`,
                      streaming: false,
                      error: true,
                    }
                  : m
              )
            );
          } else {
            setMessages((prev) => [
              ...prev,
              {
                id: genId(),
                role: "assistant",
                content: `⚠️ ${data.message}`,
                error: true,
              },
            ]);
          }
          streamingIdRef.current = null;
          setIsStreaming(false);
          break;
        }
        case "user":
          // Already rendered locally; ignore.
          break;
        default:
          break;
      }
    },
    [appendToStreaming, replaceStreaming, finalizeStreaming]
  );

  const connect = useCallback(() => {
    setStatus("connecting");
    const ws = new WebSocket(getWebSocketUrl());
    wsRef.current = ws;

    ws.onopen = () => {
      setStatus("connected");
    };

    ws.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data) as ServerMessage;
        handleServerMessage(data);
      } catch (err) {
        console.error("Failed to parse WS message", err);
      }
    };

    ws.onclose = () => {
      setStatus("disconnected");
      wsRef.current = null;
      // Finalize any in-flight streaming message so UI doesn't hang.
      if (streamingIdRef.current) {
        finalizeStreaming();
      }
      if (shouldReconnectRef.current) {
        if (reconnectTimerRef.current) {
          window.clearTimeout(reconnectTimerRef.current);
        }
        reconnectTimerRef.current = window.setTimeout(() => {
          connect();
        }, 1500);
      }
    };

    ws.onerror = () => {
      // Let onclose handle reconnection.
      ws.close();
    };
  }, [handleServerMessage, finalizeStreaming]);

  useEffect(() => {
    shouldReconnectRef.current = true;
    connect();
    return () => {
      shouldReconnectRef.current = false;
      if (reconnectTimerRef.current) {
        window.clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      wsRef.current?.close();
      wsRef.current = null;
    };
  }, [connect]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [messages]);

  const canSend = useMemo(
    () => input.trim().length > 0 && status === "connected" && !isStreaming,
    [input, status, isStreaming]
  );

  const handleSend = useCallback(() => {
    const prompt = input.trim();
    if (!prompt) return;
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    if (isStreaming) return;

    const userMsg: ChatMessage = {
      id: genId(),
      role: "user",
      content: prompt,
    };
    const assistantId = genId();
    const assistantPlaceholder: ChatMessage = {
      id: assistantId,
      role: "assistant",
      content: "",
      streaming: true,
    };
    streamingIdRef.current = assistantId;

    setMessages((prev) => [...prev, userMsg, assistantPlaceholder]);
    setInput("");
    setIsStreaming(true);

    try {
      ws.send(JSON.stringify({ type: "prompt", prompt }));
    } catch (err) {
      console.error("Failed to send prompt", err);
      handleServerMessage({
        type: "error",
        message: "Failed to send prompt",
      });
    }
  }, [input, isStreaming, handleServerMessage]);

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      if (canSend) handleSend();
    }
  };

  const statusLabel =
    status === "connected"
      ? "Connected"
      : status === "connecting"
        ? "Connecting…"
        : "Disconnected";

  return (
    <div className="app">
      <header className="header">
        <div className="brand">
          <span className="brand-dot" aria-hidden />
          <h1 className="brand-title">Copilot Web Relay</h1>
        </div>
        <div className={`status status-${status}`} title={statusLabel}>
          <span className="status-dot" aria-hidden />
          <span className="status-text">{statusLabel}</span>
        </div>
      </header>

      <main className="chat" ref={scrollRef}>
        {messages.length === 0 ? (
          <div className="empty">
            <h2>Start a conversation</h2>
            <p>Type a prompt below and press Enter to send.</p>
          </div>
        ) : (
          <ul className="messages">
            {messages.map((m) => (
              <li
                key={m.id}
                className={`message message-${m.role}${
                  m.error ? " message-error" : ""
                }`}
              >
                <div className="bubble">
                  {m.role === "assistant" ? (
                    <div className="markdown">
                      <ReactMarkdown remarkPlugins={[remarkGfm]}>
                        {m.content || (m.streaming ? "…" : "")}
                      </ReactMarkdown>
                      {m.streaming && <span className="caret" aria-hidden />}
                    </div>
                  ) : (
                    <div className="plain">{m.content}</div>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </main>

      <footer className="composer">
        <div className="composer-inner">
          <textarea
            ref={textareaRef}
            className="composer-input"
            placeholder={
              status === "connected"
                ? "Message Copilot…  (Shift+Enter for newline)"
                : "Waiting for connection…"
            }
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={onKeyDown}
            rows={2}
            disabled={status !== "connected"}
          />
          <button
            className="send-button"
            onClick={handleSend}
            disabled={!canSend}
            aria-label="Send message"
          >
            {isStreaming ? "…" : "Send"}
          </button>
        </div>
      </footer>
    </div>
  );
}
