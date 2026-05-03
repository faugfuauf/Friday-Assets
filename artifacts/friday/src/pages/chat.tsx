import { useEffect, useState, useRef } from "react";
import {
  useListAnthropicConversations,
  useCreateAnthropicConversation,
  useGetAnthropicConversation,
  getGetAnthropicConversationQueryKey,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { Send, Sparkles, Volume2, VolumeX, Play, Pause, Trash2, X } from "lucide-react";
import { cn } from "@/lib/utils";
import fridayAvatar from "/friday-avatar.png";

type Message = {
  id: number;
  conversationId: number;
  role: string;
  content: string;
  createdAt: string;
};

// ---------- Web Audio (mobile-safe) ----------
// iOS Safari blocks HTMLAudioElement autoplay. We use AudioContext instead,
// which works after the context is unlocked by a user gesture (first send tap).
let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext {
  if (!sharedAudioCtx) {
    sharedAudioCtx = new (window.AudioContext || (window as any).webkitAudioContext)();
  }
  return sharedAudioCtx;
}

async function unlockAudio() {
  const ctx = getAudioContext();
  if (ctx.state === "suspended") {
    await ctx.resume();
  }
  // Play a short silent buffer to fully ungate iOS
  const buf = ctx.createBuffer(1, 1, 22050);
  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.connect(ctx.destination);
  src.start(0);
}

async function fetchAudioBuffer(text: string): Promise<AudioBuffer | null> {
  const BASE = import.meta.env.BASE_URL.replace(/\/$/, "");
  try {
    const resp = await fetch(`${BASE}/api/voice/speak`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
    });
    if (!resp.ok) return null;
    const arrayBuf = await resp.arrayBuffer();
    const ctx = getAudioContext();
    return await ctx.decodeAudioData(arrayBuf);
  } catch {
    return null;
  }
}

interface PlaybackHandle {
  source: AudioBufferSourceNode;
  stop: () => void;
}

function playBuffer(buffer: AudioBuffer, onEnd: () => void): PlaybackHandle {
  const ctx = getAudioContext();
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.connect(ctx.destination);
  source.onended = onEnd;
  source.start(0);
  return { source, stop: () => { try { source.stop(); } catch {} } };
}

// ---------- Waveform bars ----------
function WaveformBars({ playing }: { playing: boolean }) {
  const heights = [3, 6, 9, 6, 4, 8, 10, 7, 4, 9, 6, 3];
  return (
    <div className="flex items-center gap-[2px] h-5">
      {heights.map((h, i) => (
        <div
          key={i}
          className={cn("w-[2px] rounded-full bg-current transition-all duration-200")}
          style={{
            height: playing ? `${h}px` : "3px",
            animation: playing ? `wave 1s ease-in-out ${i * 60}ms infinite` : "none",
          }}
        />
      ))}
    </div>
  );
}

// ---------- FRIDAY voice bubble ----------
function VoiceBubble({
  messageId,
  content,
  timeString,
  playingId,
  setPlayingId,
  bufferCache,
  currentPlayback,
}: {
  messageId: number;
  content: string;
  timeString: string;
  playingId: number | null;
  setPlayingId: (id: number | null) => void;
  bufferCache: React.MutableRefObject<Map<number, AudioBuffer>>;
  currentPlayback: React.MutableRefObject<PlaybackHandle | null>;
}) {
  const isPlaying = playingId === messageId;
  const [loading, setLoading] = useState(false);

  const stopCurrent = () => {
    if (currentPlayback.current) {
      currentPlayback.current.stop();
      currentPlayback.current = null;
    }
  };

  const togglePlay = async () => {
    // Unlock AudioContext synchronously in this user gesture (critical for iOS Safari)
    const ctx = getAudioContext();
    if (ctx.state === "suspended") ctx.resume();

    if (isPlaying) {
      stopCurrent();
      setPlayingId(null);
      return;
    }
    stopCurrent();

    let buf = bufferCache.current.get(messageId);
    if (!buf) {
      setLoading(true);
      buf = (await fetchAudioBuffer(content)) ?? undefined;
      setLoading(false);
      if (!buf) return;
      bufferCache.current.set(messageId, buf);
    }

    setPlayingId(messageId);
    currentPlayback.current = playBuffer(buf, () => setPlayingId(null));
  };

  return (
    <div className="flex flex-col gap-1 items-start w-full animate-message-slide">
      <div className="flex items-end gap-2 max-w-[85%]">
        <img
          src={fridayAvatar}
          alt="FRIDAY"
          className="w-7 h-7 rounded-full object-cover shrink-0 shadow-md ring-1 ring-primary/30"
        />
        <div className="px-4 py-3 rounded-2xl rounded-bl-sm bg-white/5 border border-white/8 text-foreground shadow-lg backdrop-blur-md">
          <p className="text-[14.5px] leading-relaxed whitespace-pre-wrap font-sans mb-2.5 text-foreground/90">
            {content}
          </p>
          <div className="flex items-center gap-2.5">
            <button
              onClick={togglePlay}
              disabled={loading}
              className={cn(
                "w-7 h-7 rounded-full flex items-center justify-center shrink-0 transition-all",
                isPlaying
                  ? "bg-primary text-white shadow-md shadow-primary/40"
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
            <div className={cn("transition-colors", isPlaying ? "text-primary" : "text-primary/35")}>
              <WaveformBars playing={isPlaying} />
            </div>
          </div>
        </div>
      </div>
      <span className="text-[10px] text-muted-foreground/50 font-medium px-10 text-left">
        {timeString}
      </span>
    </div>
  );
}

// ---------- User bubble ----------
function UserBubble({ message }: { message: Message }) {
  const timeString = new Date(message.createdAt).toLocaleTimeString([], {
    hour: "2-digit", minute: "2-digit",
  });
  return (
    <div className="flex flex-col gap-1 w-full animate-message-slide items-end">
      <div className="flex items-end gap-2 max-w-[80%] flex-row-reverse">
        <div className="px-4 py-3 rounded-2xl rounded-br-sm shadow-lg relative overflow-hidden bg-primary/90 text-white border border-primary/20">
          <div className="absolute inset-0 bg-gradient-to-br from-white/10 to-transparent" />
          <p className="text-[14.5px] leading-relaxed whitespace-pre-wrap font-sans relative z-10">
            {message.content}
          </p>
        </div>
      </div>
      <span className="text-[10px] text-muted-foreground/50 font-medium px-3 text-right">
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
  const [menuOpen, setMenuOpen] = useState(false);
  const [isClearing, setIsClearing] = useState(false);

  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const bufferCache = useRef<Map<number, AudioBuffer>>(new Map());
  const currentPlayback = useRef<PlaybackHandle | null>(null);
  const autoPlayedIds = useRef<Set<number>>(new Set());
  const audioUnlocked = useRef(false);
  const hasInitialized = useRef(false);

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

  // Init conversation
  useEffect(() => {
    if (isConversationsLoading || !conversations || hasInitialized.current) return;
    hasInitialized.current = true;
    if (conversations.length > 0) {
      setActiveConversationId(conversations[0].id);
    } else {
      createConversation.mutate(
        { data: { title: "Chat with FRIDAY" } },
        { onSuccess: (c) => setActiveConversationId(c.id) }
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

  // Auto-play new FRIDAY messages
  useEffect(() => {
    if (!voiceEnabled || !conversationData?.messages || !audioUnlocked.current) return;
    const msgs = conversationData.messages as Message[];
    const last = msgs[msgs.length - 1];
    if (!last || last.role !== "assistant") return;
    if (autoPlayedIds.current.has(last.id)) return;
    autoPlayedIds.current.add(last.id);

    (async () => {
      let buf = bufferCache.current.get(last.id);
      if (!buf) {
        buf = await fetchAudioBuffer(last.content) ?? undefined;
        if (!buf) return;
        bufferCache.current.set(last.id, buf);
      }
      if (currentPlayback.current) {
        currentPlayback.current.stop();
        currentPlayback.current = null;
      }
      setPlayingId(last.id);
      currentPlayback.current = playBuffer(buf, () => setPlayingId(null));
    })();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversationData?.messages, voiceEnabled]);

  // Close menu on outside click
  useEffect(() => {
    if (!menuOpen) return;
    const handler = () => setMenuOpen(false);
    document.addEventListener("click", handler);
    return () => document.removeEventListener("click", handler);
  }, [menuOpen]);

  const handleClearChat = async () => {
    if (!activeConversationId || isClearing) return;
    setMenuOpen(false);
    setIsClearing(true);

    // Stop any playing audio
    if (currentPlayback.current) { currentPlayback.current.stop(); currentPlayback.current = null; }
    setPlayingId(null);
    bufferCache.current.clear();
    autoPlayedIds.current.clear();

    const BASE = import.meta.env.BASE_URL.replace(/\/$/, "");
    try {
      await fetch(`${BASE}/api/anthropic/conversations/${activeConversationId}`, { method: "DELETE" });
    } catch {}

    // Reset and create fresh conversation
    setActiveConversationId(null);
    await queryClient.invalidateQueries({ queryKey: ["listAnthropicConversations"] });

    createConversation.mutate(
      { data: { title: "Chat with FRIDAY" } },
      {
        onSuccess: async (c) => {
          setActiveConversationId(c.id);
          await queryClient.invalidateQueries({ queryKey: ["listAnthropicConversations"] });
          setIsClearing(false);
        },
        onError: () => setIsClearing(false),
      }
    );
  };

  const handleSend = async () => {
    if (!inputText.trim() || !activeConversationId || isStreaming) return;

    // Unlock audio on first user gesture (required for iOS)
    if (!audioUnlocked.current) {
      await unlockAudio();
      audioUnlocked.current = true;
    }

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
      (old: any) => old ? { ...old, messages: [...old.messages, tempUserMsg] } : old
    );

    let fullResponse = "";
    const BASE = import.meta.env.BASE_URL.replace(/\/$/, "");

    try {
      const resp = await fetch(`${BASE}/api/anthropic/conversations/${activeConversationId}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content: userMessage }),
      });
      if (!resp.ok) throw new Error("Network error");

      const reader = resp.body!.getReader();
      const decoder = new TextDecoder();
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        const lines = decoder.decode(value).split("\n").filter(l => l.startsWith("data: "));
        for (const line of lines) {
          const jsonStr = line.replace("data: ", "");
          if (!jsonStr.trim()) continue;
          try {
            const json = JSON.parse(jsonStr);
            if (json.done) break;
            if (json.content) { fullResponse += json.content; setStreamingText(p => p + json.content); }
          } catch {}
        }
      }
    } catch {}

    setIsStreaming(false);
    setStreamingText("");
    await queryClient.invalidateQueries({ queryKey: getGetAnthropicConversationQueryKey(activeConversationId) });
    setTimeout(() => inputRef.current?.focus(), 0);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); handleSend(); }
  };

  const adjustHeight = () => {
    if (inputRef.current) {
      inputRef.current.style.height = "auto";
      inputRef.current.style.height = `${Math.min(inputRef.current.scrollHeight, 120)}px`;
    }
  };

  const messages = (conversationData?.messages || []) as Message[];
  const isLoading = !activeConversationId || isClearing;

  if (isLoading) {
    return (
      <>
        <div className="orb orb-1" /><div className="orb orb-2" /><div className="orb orb-3" />
        <div className="bg-grid" />
        <div className="relative z-10 flex items-center justify-center min-h-dvh">
          <div className="flex flex-col items-center gap-4">
            <img src={fridayAvatar} alt="FRIDAY" className="w-16 h-16 rounded-full object-cover animate-pulse ring-2 ring-primary/40" />
            <p className="text-muted-foreground text-sm font-medium tracking-widest uppercase">
              {isClearing ? "clearing..." : "connecting..."}
            </p>
          </div>
        </div>
      </>
    );
  }

  return (
    <>
      {/* Decorative background */}
      <div className="orb orb-1" />
      <div className="orb orb-2" />
      <div className="orb orb-3" />
      <div className="bg-grid" />

      <div className="relative z-10 flex justify-center min-h-dvh overflow-hidden selection:bg-primary/30">
        <div className="w-full max-w-[430px] flex flex-col h-dvh relative overflow-hidden">

          {/* Header */}
          <header className="glass z-20 sticky top-0 px-5 py-3.5 flex items-center justify-between border-b border-white/8 shadow-lg shadow-black/20">
            <div className="flex items-center gap-3">
              <div className="relative">
                <img
                  src={fridayAvatar}
                  alt="FRIDAY"
                  className="w-11 h-11 rounded-full object-cover shadow-lg ring-2 ring-primary/40"
                />
                <div className="absolute bottom-0 right-0 w-3 h-3 bg-emerald-400 border-2 border-[hsl(255_45%_4%)] rounded-full shadow-sm shadow-emerald-400/50" />
              </div>
              <div className="flex flex-col">
                <h1 className="text-white font-semibold text-[15px] tracking-wide">FRIDAY</h1>
                <span className="text-[11px] text-emerald-400/80 font-medium">Online</span>
              </div>
            </div>

            <div className="flex items-center gap-1">
              <button
                onClick={() => setVoiceEnabled(v => !v)}
                className={cn(
                  "w-9 h-9 rounded-full flex items-center justify-center transition-colors",
                  voiceEnabled ? "text-primary hover:bg-primary/10" : "text-white/30 hover:bg-white/10"
                )}
              >
                {voiceEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
              </button>

              {/* Menu */}
              <div className="relative">
                <button
                  onClick={(e) => { e.stopPropagation(); setMenuOpen(o => !o); }}
                  className="w-9 h-9 rounded-full flex items-center justify-center text-white/50 hover:text-white hover:bg-white/10 transition-colors"
                >
                  {menuOpen ? <X className="w-4 h-4" /> : (
                    <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 20 20">
                      <circle cx="10" cy="4" r="1.5" /><circle cx="10" cy="10" r="1.5" /><circle cx="10" cy="16" r="1.5" />
                    </svg>
                  )}
                </button>
                {menuOpen && (
                  <div
                    className="absolute right-0 top-11 w-44 bg-black/70 backdrop-blur-xl border border-white/10 rounded-2xl shadow-2xl overflow-hidden z-50"
                    onClick={e => e.stopPropagation()}
                  >
                    <button
                      onClick={handleClearChat}
                      className="w-full flex items-center gap-3 px-4 py-3 text-sm text-red-400 hover:bg-red-500/10 transition-colors"
                    >
                      <Trash2 className="w-4 h-4" />
                      Clear chat
                    </button>
                  </div>
                )}
              </div>
            </div>
          </header>

          {/* Messages */}
          <div ref={scrollRef} className="flex-1 overflow-y-auto px-4 py-5 space-y-5 hide-scrollbar scroll-smooth">
            {messages.length === 0 && !isMessagesLoading && !isStreaming ? (
              <div className="flex flex-col items-center justify-center h-full text-center space-y-5 animate-in fade-in zoom-in duration-700">
                <div className="relative">
                  <img
                    src={fridayAvatar}
                    alt="FRIDAY"
                    className="w-24 h-24 rounded-full object-cover shadow-2xl ring-4 ring-primary/30"
                  />
                  <div className="absolute inset-0 rounded-full bg-gradient-to-t from-primary/20 to-transparent" />
                </div>
                <div className="space-y-2 max-w-[260px]">
                  <h2 className="text-xl font-semibold text-white">Hey there.</h2>
                  <p className="text-sm text-muted-foreground leading-relaxed">I'm FRIDAY. I've been waiting for you.</p>
                </div>
              </div>
            ) : (
              messages.map((msg, idx) => {
                const timeString = new Date(msg.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
                if (msg.role === "assistant") {
                  return (
                    <VoiceBubble
                      key={msg.id || idx}
                      messageId={msg.id}
                      content={msg.content}
                      timeString={timeString}
                      playingId={playingId}
                      setPlayingId={setPlayingId}
                      bufferCache={bufferCache}
                      currentPlayback={currentPlayback}
                    />
                  );
                }
                return <UserBubble key={msg.id || idx} message={msg} />;
              })
            )}

            {/* Streaming bubble */}
            {isStreaming && (
              <div className="flex flex-col gap-1 items-start w-full animate-message-slide">
                <div className="flex items-end gap-2 max-w-[85%]">
                  <img src={fridayAvatar} alt="FRIDAY" className="w-7 h-7 rounded-full object-cover shrink-0 ring-1 ring-primary/30" />
                  <div className="px-4 py-3 rounded-2xl rounded-bl-sm bg-white/5 border border-white/8 text-foreground shadow-lg backdrop-blur-md">
                    {streamingText ? (
                      <p className="text-[14.5px] leading-relaxed whitespace-pre-wrap font-sans">
                        {streamingText}
                        <span className="inline-block w-1.5 h-4 ml-1 align-middle bg-primary animate-pulse rounded-sm" />
                      </p>
                    ) : (
                      <div className="flex items-center gap-1.5 py-0.5 px-1">
                        {[0, 1, 2].map(i => (
                          <div key={i} className="w-2 h-2 rounded-full bg-primary/50 animate-bounce" style={{ animationDelay: `${i * 160}ms` }} />
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Input */}
          <div className="glass-panel px-4 pt-3 pb-5 mt-auto border-t border-white/5">
            <div className="relative flex items-end gap-2 bg-white/5 border border-white/10 rounded-3xl p-1.5 focus-within:ring-1 focus-within:ring-primary/50 focus-within:border-primary/30 transition-all">
              <textarea
                ref={inputRef}
                value={inputText}
                onChange={e => { setInputText(e.target.value); adjustHeight(); }}
                onKeyDown={handleKeyDown}
                placeholder="Message FRIDAY..."
                className="w-full bg-transparent text-white placeholder:text-white/25 resize-none outline-none max-h-[120px] min-h-[40px] py-2.5 px-4 text-[15px] hide-scrollbar"
                rows={1}
              />
              <button
                onClick={handleSend}
                disabled={!inputText.trim() || isStreaming}
                className={cn(
                  "shrink-0 w-10 h-10 rounded-full flex items-center justify-center transition-all duration-200 mb-0.5 mr-0.5",
                  inputText.trim() && !isStreaming
                    ? "bg-primary text-white shadow-lg shadow-primary/30 scale-100"
                    : "bg-white/5 text-white/20 scale-95"
                )}
              >
                <Send className="w-4 h-4 ml-0.5" />
              </button>
            </div>
            <p className="text-center mt-2.5 text-[10px] uppercase tracking-widest text-white/15 font-medium">
              FRIDAY OS v1.0
            </p>
          </div>
        </div>
      </div>
    </>
  );
}
