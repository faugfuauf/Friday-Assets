import { useEffect, useState, useRef, useCallback } from "react";
import {
  useListAnthropicConversations,
  useCreateAnthropicConversation,
  useGetAnthropicConversation,
  getGetAnthropicConversationQueryKey,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { Send, Sparkles, MoreHorizontal, Volume2, VolumeX, Play, Pause } from "lucide-react";
import { cn } from "@/lib/utils";

type Message = {
  id: number;
  conversationId: number;
  role: string;
  content: string;
  createdAt: string;
};

// ---------- Voice helpers ----------
const BASE = () => import.meta.env.BASE_URL.replace(/\/$/, "");

async function speakText(text: string): Promise<HTMLAudioElement | null> {
  try {
    const resp = await fetch(`${BASE()}/api/voice/speak`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
    });
    if (!resp.ok) return null;
    const blob = await resp.blob();
    const url = URL.createObjectURL(blob);
    const audio = new Audio(url);
    return audio;
  } catch {
    return null;
  }
}

// ---------- Waveform bars (animated when playing) ----------
function WaveformBars({ playing }: { playing: boolean }) {
  const bars = [3, 5, 8, 5, 4, 7, 9, 6, 4, 8, 5, 3];
  return (
    <div className="flex items-center gap-[2px] h-5">
      {bars.map((h, i) => (
        <div
          key={i}
          className={cn(
            "w-[2px] rounded-full bg-current transition-all",
            playing ? "animate-wave" : "opacity-60"
          )}
          style={{
            height: playing ? `${h}px` : "3px",
            animationDelay: playing ? `${i * 60}ms` : "0ms",
          }}
        />
      ))}
    </div>
  );
}

// ---------- Voice message bubble (FRIDAY only) ----------
function VoiceBubble({
  messageId,
  content,
  timeString,
  playingId,
  setPlayingId,
  audioCache,
}: {
  messageId: number;
  content: string;
  timeString: string;
  playingId: number | null;
  setPlayingId: (id: number | null) => void;
  audioCache: React.MutableRefObject<Map<number, HTMLAudioElement>>;
}) {
  const isPlaying = playingId === messageId;
  const [loading, setLoading] = useState(false);

  const togglePlay = async () => {
    // Pause any current audio
    if (playingId !== null && playingId !== messageId) {
      const prev = audioCache.current.get(playingId);
      if (prev) { prev.pause(); prev.currentTime = 0; }
    }

    if (isPlaying) {
      const audio = audioCache.current.get(messageId);
      if (audio) { audio.pause(); audio.currentTime = 0; }
      setPlayingId(null);
      return;
    }

    // Check cache first
    let audio = audioCache.current.get(messageId);
    if (!audio) {
      setLoading(true);
      audio = await speakText(content);
      setLoading(false);
      if (!audio) return;
      audioCache.current.set(messageId, audio);
    }

    setPlayingId(messageId);
    audio.currentTime = 0;
    audio.play();
    audio.onended = () => setPlayingId(null);
  };

  return (
    <div className="flex flex-col gap-1 items-start w-full animate-message-slide">
      <div className="flex items-end gap-2 max-w-[85%]">
        <div className="w-6 h-6 rounded-full bg-gradient-to-tr from-primary to-accent shrink-0 flex items-center justify-center shadow-sm">
          <span className="text-white font-serif italic text-[10px]">F</span>
        </div>
        <div className="px-4 py-3 rounded-2xl rounded-bl-sm bg-secondary/80 border border-white/5 text-foreground shadow-sm backdrop-blur-md">
          {/* Text content */}
          <p className="text-[14px] leading-relaxed whitespace-pre-wrap font-sans mb-2 text-foreground/90">
            {content}
          </p>
          {/* Voice player row */}
          <div className="flex items-center gap-3 mt-1">
            <button
              onClick={togglePlay}
              disabled={loading}
              className={cn(
                "w-7 h-7 rounded-full flex items-center justify-center shrink-0 transition-all",
                isPlaying
                  ? "bg-primary text-white shadow-md shadow-primary/30"
                  : "bg-primary/20 text-primary hover:bg-primary/30"
              )}
            >
              {loading ? (
                <div className="w-3 h-3 border border-primary border-t-transparent rounded-full animate-spin" />
              ) : isPlaying ? (
                <Pause className="w-3 h-3" />
              ) : (
                <Play className="w-3 h-3 ml-0.5" />
              )}
            </button>
            <div className={cn("text-primary transition-colors", !isPlaying && "text-primary/40")}>
              <WaveformBars playing={isPlaying} />
            </div>
          </div>
        </div>
      </div>
      <span className="text-[10px] text-muted-foreground/60 font-medium px-8 text-left">
        {timeString}
      </span>
    </div>
  );
}

// ---------- Main page ----------
export default function ChatPage() {
  const queryClient = useQueryClient();
  const [activeConversationId, setActiveConversationId] = useState<number | null>(null);
  const [inputText, setInputText] = useState("");
  const [streamingText, setStreamingText] = useState("");
  const [isStreaming, setIsStreaming] = useState(false);
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [playingId, setPlayingId] = useState<number | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const audioCache = useRef<Map<number, HTMLAudioElement>>(new Map());
  // Track IDs of messages that have already been auto-played
  const autoPlayedIds = useRef<Set<number>>(new Set());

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

  useEffect(() => {
    if (isConversationsLoading || !conversations || hasInitialized.current) return;
    hasInitialized.current = true;
    if (conversations.length > 0) {
      setActiveConversationId(conversations[0].id);
    } else {
      createConversation.mutate(
        { data: { title: "Chat with FRIDAY" } },
        { onSuccess: (newConv) => setActiveConversationId(newConv.id) }
      );
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversations, isConversationsLoading]);

  // Auto-scroll
  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [conversationData?.messages, streamingText]);

  // Auto-play new FRIDAY messages (only the most recent one, once)
  useEffect(() => {
    if (!voiceEnabled || !conversationData?.messages) return;
    const msgs = conversationData.messages as Message[];
    const last = msgs[msgs.length - 1];
    if (!last || last.role !== "assistant") return;
    if (autoPlayedIds.current.has(last.id)) return;
    autoPlayedIds.current.add(last.id);

    (async () => {
      const audio = await speakText(last.content);
      if (!audio) return;
      audioCache.current.set(last.id, audio);
      // Stop any currently playing
      if (playingId !== null) {
        const prev = audioCache.current.get(playingId);
        if (prev) { prev.pause(); prev.currentTime = 0; }
      }
      setPlayingId(last.id);
      audio.play();
      audio.onended = () => setPlayingId(null);
    })();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversationData?.messages, voiceEnabled]);

  const handleSend = async () => {
    if (!inputText.trim() || !activeConversationId || isStreaming) return;

    const userMessage = inputText.trim();
    setInputText("");
    if (inputRef.current) inputRef.current.style.height = "auto";
    setIsStreaming(true);
    setStreamingText("");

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
        return { ...old, messages: [...old.messages, tempUserMsg] };
      }
    );

    let fullResponse = "";

    try {
      const resp = await fetch(`${BASE()}/api/anthropic/conversations/${activeConversationId}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content: userMessage }),
      });

      if (!resp.ok) throw new Error("Network response was not ok");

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
              fullResponse += json.content;
              setStreamingText((prev) => prev + json.content);
            }
          } catch {
            // chunk parse error
          }
        }
      }
    } catch (error) {
      // stream error
    } finally {
      setIsStreaming(false);
      setStreamingText("");
      await queryClient.invalidateQueries({
        queryKey: getGetAnthropicConversationQueryKey(activeConversationId),
      });
      setTimeout(() => inputRef.current?.focus(), 0);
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

  const messages = (conversationData?.messages || []) as Message[];

  return (
    <div className="flex justify-center bg-background min-h-dvh overflow-hidden relative selection:bg-primary/30">
      <div className="w-full max-w-[430px] flex flex-col h-dvh relative bg-background/50 shadow-2xl overflow-hidden ring-1 ring-white/5 shadow-primary/5">

        {/* Header */}
        <header className="glass z-20 sticky top-0 px-6 py-4 flex items-center justify-between border-b border-white/5">
          <div className="flex items-center gap-3">
            <div className="relative">
              <div className="w-10 h-10 rounded-full bg-gradient-to-tr from-primary to-accent flex items-center justify-center shadow-lg shadow-primary/20">
                <span className="text-white font-serif italic font-semibold text-lg">F</span>
              </div>
              <div className="absolute bottom-0 right-0 w-3 h-3 bg-green-500 border-2 border-background rounded-full" />
            </div>
            <div className="flex flex-col">
              <h1 className="text-white font-medium text-base tracking-wide">FRIDAY</h1>
              <span className="text-xs text-primary font-medium animate-pulse-slow">Online</span>
            </div>
          </div>
          <div className="flex items-center gap-1">
            {/* Voice toggle */}
            <button
              onClick={() => setVoiceEnabled((v) => !v)}
              title={voiceEnabled ? "Mute voice" : "Enable voice"}
              className={cn(
                "w-9 h-9 rounded-full flex items-center justify-center transition-colors",
                voiceEnabled
                  ? "text-primary hover:bg-primary/10"
                  : "text-white/30 hover:bg-white/10"
              )}
            >
              {voiceEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
            </button>
            <button className="w-9 h-9 rounded-full flex items-center justify-center text-white/50 hover:text-white hover:bg-white/10 transition-colors">
              <MoreHorizontal className="w-5 h-5" />
            </button>
          </div>
        </header>

        {/* Chat Area */}
        <div ref={scrollRef} className="flex-1 overflow-y-auto px-4 py-6 space-y-5 hide-scrollbar scroll-smooth">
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
            messages.map((msg, idx) => {
              const timeString = new Date(msg.createdAt).toLocaleTimeString([], {
                hour: "2-digit",
                minute: "2-digit",
              });
              if (msg.role === "assistant") {
                return (
                  <VoiceBubble
                    key={msg.id || idx}
                    messageId={msg.id}
                    content={msg.content}
                    timeString={timeString}
                    playingId={playingId}
                    setPlayingId={setPlayingId}
                    audioCache={audioCache}
                  />
                );
              }
              return <ChatMessage key={msg.id || idx} message={msg} />;
            })
          )}

          {/* Streaming bubble */}
          {isStreaming && (
            <div className="flex flex-col gap-1 items-start w-full animate-message-slide">
              <div className="flex items-end gap-2 max-w-[85%]">
                <div className="w-6 h-6 rounded-full bg-gradient-to-tr from-primary to-accent shrink-0 flex items-center justify-center shadow-sm">
                  <span className="text-white font-serif italic text-[10px]">F</span>
                </div>
                <div className="px-5 py-3.5 rounded-2xl rounded-bl-sm bg-secondary/80 border border-white/5 text-foreground shadow-sm relative overflow-hidden backdrop-blur-md">
                  {streamingText ? (
                    <p className="text-[15px] leading-relaxed whitespace-pre-wrap font-sans">
                      {streamingText}
                      <span className="inline-block w-1.5 h-4 ml-1 align-middle bg-primary animate-pulse" />
                    </p>
                  ) : (
                    <div className="flex items-center gap-1 py-1 px-1">
                      {[0, 1, 2].map((i) => (
                        <div
                          key={i}
                          className="w-1.5 h-1.5 rounded-full bg-primary/60 animate-bounce"
                          style={{ animationDelay: `${i * 150}ms` }}
                        />
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Input */}
        <div className="glass-panel p-4 pb-safe mt-auto">
          <div className="relative flex items-end gap-2 bg-black/50 border border-white/10 rounded-3xl p-1.5 focus-within:ring-1 focus-within:ring-primary/50 focus-within:border-primary/30 transition-all">
            <textarea
              ref={inputRef}
              value={inputText}
              onChange={(e) => { setInputText(e.target.value); adjustTextareaHeight(); }}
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

// ---------- User chat bubble ----------
function ChatMessage({ message }: { message: Message }) {
  const timeString = new Date(message.createdAt).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });

  return (
    <div className="flex flex-col gap-1 w-full animate-message-slide items-end">
      <div className="flex items-end gap-2 max-w-[85%] flex-row-reverse">
        <div className="px-5 py-3.5 rounded-2xl rounded-br-sm shadow-sm relative group overflow-hidden backdrop-blur-md bg-primary text-white border-t border-white/10">
          <div className="absolute inset-0 bg-gradient-to-br from-white/5 to-transparent opacity-0 group-hover:opacity-100 transition-opacity" />
          <p className="text-[15px] leading-relaxed whitespace-pre-wrap font-sans relative z-10">{message.content}</p>
        </div>
      </div>
      <span className="text-[10px] text-muted-foreground/60 font-medium px-8 text-right">
        {timeString}
      </span>
    </div>
  );
}
