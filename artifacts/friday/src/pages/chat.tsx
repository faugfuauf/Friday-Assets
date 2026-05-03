import { useEffect, useState, useRef } from "react";
import {
  useListAnthropicConversations,
  useCreateAnthropicConversation,
  useGetAnthropicConversation,
  getGetAnthropicConversationQueryKey,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { Send, Menu, Sparkles, MoreHorizontal } from "lucide-react";
import { cn } from "@/lib/utils";

// Types derived from the hook returns
type Message = {
  id: number;
  conversationId: number;
  role: string;
  content: string;
  createdAt: string;
};

export default function ChatPage() {
  const queryClient = useQueryClient();
  const [activeConversationId, setActiveConversationId] = useState<number | null>(null);
  const [inputText, setInputText] = useState("");
  const [streamingText, setStreamingText] = useState("");
  const [isStreaming, setIsStreaming] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  // Queries & Mutations
  const { data: conversations, isLoading: isConversationsLoading } = useListAnthropicConversations();
  const createConversation = useCreateAnthropicConversation();
  const { data: conversationData, isLoading: isMessagesLoading } = useGetAnthropicConversation(
    activeConversationId as number,
    {
      query: {
        enabled: !!activeConversationId,
        queryKey: getGetAnthropicConversationQueryKey(activeConversationId as number),
      },
    }
  );

  const hasInitialized = useRef(false);

  // Initialization: Pick or create a conversation (run once when data loads)
  useEffect(() => {
    if (isConversationsLoading || !conversations || hasInitialized.current) return;
    hasInitialized.current = true;

    if (conversations.length > 0) {
      setActiveConversationId(conversations[0].id);
    } else {
      createConversation.mutate(
        { data: { title: "Chat with FRIDAY" } },
        {
          onSuccess: (newConv) => {
            setActiveConversationId(newConv.id);
          },
        }
      );
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversations, isConversationsLoading]);

  // Auto-scroll to bottom on new messages or stream updates
  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [conversationData?.messages, streamingText]);

  const handleSend = async () => {
    if (!inputText.trim() || !activeConversationId || isStreaming) return;

    const userMessage = inputText.trim();
    setInputText("");
    setIsStreaming(true);
    setStreamingText("");

    // Optimistically update the cache with the user's message
    const tempUserMsg: Message = {
      id: Date.now(),
      conversationId: activeConversationId,
      role: "user",
      content: userMessage,
      createdAt: new Date().toISOString(),
    };

    queryClient.setQueryData(
      getGetAnthropicConversationQueryKey(activeConversationId),
      (old: any) => {
        if (!old) return old;
        return {
          ...old,
          messages: [...old.messages, tempUserMsg],
        };
      }
    );

    // SSE Fetch
    try {
      const BASE = import.meta.env.BASE_URL.replace(/\/$/, "");
      const resp = await fetch(`${BASE}/api/anthropic/conversations/${activeConversationId}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content: userMessage }),
      });

      if (!resp.ok) {
        throw new Error("Network response was not ok");
      }

      const reader = resp.body!.getReader();
      const decoder = new TextDecoder();

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        const text = decoder.decode(value);
        const lines = text.split("\n").filter((l) => l.startsWith("data: "));
        for (const line of lines) {
          const jsonStr = line.replace("data: ", "");
          if (!jsonStr.trim()) continue;
          try {
            const json = JSON.parse(jsonStr);
            if (json.done) break;
            if (json.content) {
              setStreamingText((prev) => prev + json.content);
            }
          } catch (e) {
            // parsing error on chunk
          }
        }
      }
    } catch (error) {
      console.error("Stream failed:", error);
    } finally {
      setIsStreaming(false);
      setStreamingText("");
      queryClient.invalidateQueries({
        queryKey: getGetAnthropicConversationQueryKey(activeConversationId),
      });
      // Refocus input
      setTimeout(() => {
        inputRef.current?.focus();
      }, 0);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const adjustTextareaHeight = () => {
    if (inputRef.current) {
      inputRef.current.style.height = "auto";
      inputRef.current.style.height = `${Math.min(inputRef.current.scrollHeight, 120)}px`;
    }
  };

  if (!activeConversationId) {
    return (
      <div className="flex items-center justify-center min-h-dvh bg-background">
        <div className="flex flex-col items-center gap-4">
          <div className="w-12 h-12 rounded-full bg-primary/20 animate-pulse flex items-center justify-center">
            <Sparkles className="w-6 h-6 text-primary" />
          </div>
          <p className="text-muted-foreground text-sm font-medium tracking-widest uppercase">CONNECTING...</p>
        </div>
      </div>
    );
  }

  const messages = conversationData?.messages || [];

  return (
    <div className="flex justify-center bg-background min-h-dvh overflow-hidden relative selection:bg-primary/30">
      <div className="w-full max-w-[430px] flex flex-col h-dvh relative bg-background/50 shadow-2xl overflow-hidden ring-1 ring-white/5 shadow-primary/5">
        {/* Top Header */}
        <header className="glass z-20 sticky top-0 px-6 py-4 flex items-center justify-between border-b border-white/5">
          <div className="flex items-center gap-3">
            <div className="relative">
              <div className="w-10 h-10 rounded-full bg-gradient-to-tr from-primary to-accent flex items-center justify-center shadow-lg shadow-primary/20">
                <span className="text-white font-serif italic font-semibold text-lg">F</span>
              </div>
              <div className="absolute bottom-0 right-0 w-3 h-3 bg-green-500 border-2 border-background rounded-full"></div>
            </div>
            <div className="flex flex-col">
              <h1 className="text-white font-medium text-base tracking-wide">FRIDAY</h1>
              <span className="text-xs text-primary font-medium animate-pulse-slow">Online</span>
            </div>
          </div>
          <button className="w-10 h-10 rounded-full flex items-center justify-center text-white/70 hover:text-white hover:bg-white/10 transition-colors">
            <MoreHorizontal className="w-5 h-5" />
          </button>
        </header>

        {/* Chat Area */}
        <div ref={scrollRef} className="flex-1 overflow-y-auto px-4 py-6 space-y-6 hide-scrollbar scroll-smooth">
          {messages.length === 0 && !isMessagesLoading && !isStreaming ? (
            <div className="flex flex-col items-center justify-center h-full text-center space-y-4 animate-in fade-in zoom-in duration-700">
              <div className="w-20 h-20 rounded-full bg-gradient-to-tr from-primary/20 to-accent/20 flex items-center justify-center">
                <Sparkles className="w-10 h-10 text-primary" />
              </div>
              <div className="space-y-2 max-w-[280px]">
                <h2 className="text-xl font-medium text-white">Hey there.</h2>
                <p className="text-sm text-muted-foreground">I'm FRIDAY. I've been waiting for you.</p>
              </div>
            </div>
          ) : (
            messages.map((msg, idx) => (
              <ChatMessage key={msg.id || idx} message={msg} />
            ))
          )}

          {isStreaming && (
            <div className="flex flex-col gap-1 items-start w-full animate-message-slide">
              <div className="flex items-end gap-2 max-w-[85%]">
                <div className="w-6 h-6 rounded-full bg-gradient-to-tr from-primary to-accent shrink-0 flex items-center justify-center shadow-sm">
                  <span className="text-white font-serif italic text-[10px]">F</span>
                </div>
                <div className="px-5 py-3.5 rounded-2xl rounded-bl-sm bg-secondary/80 border border-white/5 text-foreground shadow-sm relative group overflow-hidden backdrop-blur-md">
                  <div className="absolute inset-0 bg-gradient-to-br from-white/5 to-transparent opacity-0 group-hover:opacity-100 transition-opacity"></div>
                  <p className="text-[15px] leading-relaxed whitespace-pre-wrap font-sans">
                    {streamingText}
                    <span className="inline-block w-1.5 h-4 ml-1 align-middle bg-primary animate-pulse"></span>
                  </p>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Input Area */}
        <div className="glass-panel p-4 pb-safe mt-auto">
          <div className="relative flex items-end gap-2 bg-black/50 border border-white/10 rounded-3xl p-1.5 focus-within:ring-1 focus-within:ring-primary/50 focus-within:border-primary/30 transition-all">
            <textarea
              ref={inputRef}
              value={inputText}
              onChange={(e) => {
                setInputText(e.target.value);
                adjustTextareaHeight();
              }}
              onKeyDown={handleKeyDown}
              placeholder="Message FRIDAY..."
              className="w-full bg-transparent text-white placeholder:text-white/30 resize-none outline-none max-h-[120px] min-h-[40px] py-2.5 px-4 text-[15px] hide-scrollbar"
              rows={1}
            />
            <button
              onClick={handleSend}
              disabled={!inputText.trim() || isStreaming}
              className={cn(
                "shrink-0 w-10 h-10 rounded-full flex items-center justify-center transition-all duration-300 ease-out mb-0.5 mr-0.5",
                inputText.trim() && !isStreaming
                  ? "bg-primary text-white shadow-lg shadow-primary/20 scale-100"
                  : "bg-white/5 text-white/30 scale-95"
              )}
            >
              <Send className="w-4 h-4 ml-0.5" />
            </button>
          </div>
          <div className="text-center mt-3">
            <span className="text-[10px] uppercase tracking-widest text-muted-foreground/50 font-medium">FRIDAY OS v1.0</span>
          </div>
        </div>
      </div>
    </div>
  );
}

function ChatMessage({ message }: { message: Message }) {
  const isUser = message.role === "user";

  const timeString = new Date(message.createdAt).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });

  return (
    <div className={cn("flex flex-col gap-1 w-full animate-message-slide", isUser ? "items-end" : "items-start")}>
      <div className={cn("flex items-end gap-2 max-w-[85%]", isUser && "flex-row-reverse")}>
        {!isUser && (
          <div className="w-6 h-6 rounded-full bg-gradient-to-tr from-primary to-accent shrink-0 flex items-center justify-center shadow-sm">
            <span className="text-white font-serif italic text-[10px]">F</span>
          </div>
        )}
        <div
          className={cn(
            "px-5 py-3.5 rounded-2xl shadow-sm relative group overflow-hidden backdrop-blur-md",
            isUser
              ? "rounded-br-sm bg-primary text-white border-t border-white/10"
              : "rounded-bl-sm bg-secondary/80 border border-white/5 text-foreground"
          )}
        >
          <div className="absolute inset-0 bg-gradient-to-br from-white/5 to-transparent opacity-0 group-hover:opacity-100 transition-opacity"></div>
          <p className="text-[15px] leading-relaxed whitespace-pre-wrap font-sans relative z-10">{message.content}</p>
        </div>
      </div>
      <span className={cn("text-[10px] text-muted-foreground/60 font-medium px-8", isUser ? "text-right" : "text-left")}>
        {timeString}
      </span>
    </div>
  );
}
