import { useState, useEffect, useRef, useCallback } from "react";
import {
  useListAnthropicConversations,
  useCreateAnthropicConversation,
  useGetAnthropicConversation,
  useDeleteAnthropicConversation,
} from "@workspace/api-client-react";

// ─── Types ──────────────────────────────────────────────────────────────────
type Mode = "companion" | "therapist" | "hype" | "study" | "assistant";
interface LocalMessage {
  id: number | string;
  role: "user" | "assistant";
  content: string;
  imagePreview?: string;
  createdAt: string;
}

// ─── Audio ───────────────────────────────────────────────────────────────────
let _ctx: AudioContext | null = null;
function getAudioCtx(): AudioContext {
  if (!_ctx) _ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
  return _ctx;
}
function playSilent() {
  try {
    const ctx = getAudioCtx();
    const buf = ctx.createBuffer(1, 1, 22050);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(ctx.destination);
    src.start(0);
  } catch {}
}
async function speakViaTTS(text: string): Promise<AudioBufferSourceNode | null> {
  try {
    const res = await fetch("/api/voice/speak", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text, voiceId: "cgSgspJ2msm6clMCkdW9" }),
    });
    if (!res.ok) throw new Error("TTS failed");
    const ab = await res.arrayBuffer();
    const ctx = getAudioCtx();
    if (ctx.state === "suspended") await ctx.resume();
    const buf = await ctx.decodeAudioData(ab);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(ctx.destination);
    return src;
  } catch {
    return null;
  }
}
function speakViaWebSpeech(text: string) {
  try {
    window.speechSynthesis?.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.rate = 1.0;
    u.pitch = 1.1;
    window.speechSynthesis.speak(u);
  } catch {}
}

// ─── LocalStorage ─────────────────────────────────────────────────────────────
function getStreak(): number {
  try {
    const d = localStorage.getItem("friday_streak");
    if (!d) return 0;
    const { count, lastDate } = JSON.parse(d);
    const today = new Date().toDateString();
    const yesterday = new Date(Date.now() - 86400000).toDateString();
    if (lastDate === today || lastDate === yesterday) return count;
    return 0;
  } catch { return 0; }
}
function touchStreak(): number {
  try {
    const today = new Date().toDateString();
    const yesterday = new Date(Date.now() - 86400000).toDateString();
    const d = localStorage.getItem("friday_streak");
    let count = 1;
    if (d) {
      const { count: prev, lastDate } = JSON.parse(d);
      if (lastDate === today) return prev;
      if (lastDate === yesterday) count = prev + 1;
    }
    localStorage.setItem("friday_streak", JSON.stringify({ count, lastDate: today }));
    return count;
  } catch { return 1; }
}
function getVoiceEnabled(): boolean {
  return localStorage.getItem("friday_voice") !== "false";
}
function setVoicePref(v: boolean) {
  localStorage.setItem("friday_voice", v ? "true" : "false");
}

// ─── Mode Detection ──────────────────────────────────────────────────────────
const THERAPIST_KW = ["sad","depressed","anxious","stressed","lonely","heartbreak","break up","breakup","crying","hurt","overwhelmed","struggling","i'm going through","need to talk","mental health","feel like giving up","so tired","can't cope","miss them","miss her","miss him","having a hard time"];
const HYPE_KW = ["passed","got accepted","promotion","won","achieved","so excited","amazing news","great news","i did it","nailed it","aced","finally","got the job","milestone","so proud","best day"];
const STUDY_KW = ["study","exam","mcq","quiz me","flashcard","homework","assignment","explain","definition","formula","eli5","how does","what is","lecture","notes on","help me understand","teach me","test me","practice"];
const ASSISTANT_KW = ["write me","generate","summarize","translate","write a","code","program","create a","make a list","give me a plan","schedule for","help me write"];

function detectMode(text: string): Mode {
  const t = text.toLowerCase();
  if (THERAPIST_KW.some(k => t.includes(k))) return "therapist";
  if (HYPE_KW.some(k => t.includes(k))) return "hype";
  if (STUDY_KW.some(k => t.includes(k))) return "study";
  if (ASSISTANT_KW.some(k => t.includes(k))) return "assistant";
  return "companion";
}

const MODE_CFG: Record<Mode, { label: string; color: string; bg: string }> = {
  companion: { label: "Companion", color: "#a78bfa", bg: "rgba(124,58,237,0.25)" },
  therapist: { label: "Therapist 💚", color: "#4ade80", bg: "rgba(34,197,94,0.2)" },
  hype: { label: "Hype 🔥", color: "#fb923c", bg: "rgba(249,115,22,0.2)" },
  study: { label: "Study 📚", color: "#60a5fa", bg: "rgba(59,130,246,0.2)" },
  assistant: { label: "Assistant ⚡", color: "#22d3ee", bg: "rgba(6,182,212,0.2)" },
};

// ─── Typing Indicator ────────────────────────────────────────────────────────
function TypingIndicator() {
  return (
    <div className="msg-friday">
      <img src="/friday-avatar.png" alt="FRIDAY" className="avatar-sm" />
      <div className="bubble-friday typing-bubble">
        <span className="dot" style={{ animationDelay: "0ms" }} />
        <span className="dot" style={{ animationDelay: "150ms" }} />
        <span className="dot" style={{ animationDelay: "300ms" }} />
      </div>
    </div>
  );
}

// ─── Settings Panel ──────────────────────────────────────────────────────────
interface SettingsProps {
  streak: number;
  voiceEnabled: boolean;
  onVoiceToggle: () => void;
  onClearChat: () => void;
  onMemoryReset: () => void;
  onClose: () => void;
}
function SettingsPanel({ streak, voiceEnabled, onVoiceToggle, onClearChat, onMemoryReset, onClose }: SettingsProps) {
  return (
    <>
      <div className="overlay" onClick={onClose} />
      <div className="settings-panel">
        <div className="settings-handle" />
        <div className="flex flex-col items-center gap-2 pt-2 pb-3">
          <img src="/friday-avatar.png" alt="FRIDAY" className="w-20 h-20 rounded-full object-cover" style={{ border: "2px solid #7c3aed" }} />
          <div className="text-center">
            <p className="font-bold text-lg text-white">FRIDAY</p>
            <p style={{ color: "rgba(255,255,255,0.45)", fontSize: 13 }}>your bestie who knows everything fr 🔥</p>
          </div>
          {streak > 0 && (
            <div className="streak-pill">🔥 {streak} day{streak !== 1 ? "s" : ""} straight</div>
          )}
        </div>
        <hr className="divider" />
        <div className="settings-row" onClick={onVoiceToggle}>
          <div>
            <p className="font-medium text-white">Auto Voice</p>
            <p style={{ color: "rgba(255,255,255,0.4)", fontSize: 12 }}>FRIDAY speaks every message</p>
          </div>
          <div className={`toggle ${voiceEnabled ? "on" : "off"}`}><div className="knob" /></div>
        </div>
        <hr className="divider" />
        <button className="action-btn danger" onClick={() => { onClearChat(); onClose(); }}>🗑 Clear Chat</button>
        <button className="action-btn" onClick={() => { onMemoryReset(); onClose(); }}>🧠 Reset Memory</button>
        <hr className="divider" />
        <p className="text-center pb-1" style={{ color: "rgba(255,255,255,0.25)", fontSize: 11 }}>FRIDAY v2.0 · made with ♥ by Chitransh</p>
      </div>
    </>
  );
}

// ─── Main ────────────────────────────────────────────────────────────────────
export default function ChatPage() {
  const [convId, setConvId] = useState<number | null>(null);
  const [localMsgs, setLocalMsgs] = useState<LocalMessage[]>([]);
  const [inputText, setInputText] = useState("");
  const [isTyping, setIsTyping] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [mode, setMode] = useState<Mode>("companion");
  const [voiceEnabled, setVoiceEnabled] = useState(getVoiceEnabled);
  const [showSettings, setShowSettings] = useState(false);
  const [streak, setStreak] = useState(getStreak);
  const [isRecording, setIsRecording] = useState(false);
  const [selectedImage, setSelectedImage] = useState<{ base64: string; mimeType: string; preview: string } | null>(null);
  const [speakingId, setSpeakingId] = useState<number | string | null>(null);

  const audioUnlocked = useRef(false);
  const hasInit = useRef(false);
  const endRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const recRef = useRef<any>(null);
  const srcRef = useRef<AudioBufferSourceNode | null>(null);
  const voiceRef = useRef(voiceEnabled);
  voiceRef.current = voiceEnabled;

  const { data: convList, refetch: refetchList } = useListAnthropicConversations();
  const createConv = useCreateAnthropicConversation();
  const { data: convData, refetch: refetchConv } = useGetAnthropicConversation(
    convId ?? 0, { enabled: convId !== null }
  );
  const deleteConv = useDeleteAnthropicConversation();

  // Init conversation
  useEffect(() => {
    if (hasInit.current || convList === undefined) return;
    hasInit.current = true;
    if (convList.length > 0) {
      setConvId(convList[0].id);
    } else {
      createConv.mutateAsync({ title: "Chat" }).then(c => {
        setConvId(c.id);
        refetchList();
      }).catch(() => {});
    }
  }, [convList]);

  // Sync messages
  useEffect(() => {
    if (convData?.messages) setLocalMsgs(convData.messages as LocalMessage[]);
  }, [convData?.messages]);

  // Scroll to bottom
  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [localMsgs, isTyping]);

  // Unlock AudioContext on first interaction
  useEffect(() => {
    const unlock = async () => {
      if (audioUnlocked.current) return;
      try {
        const ctx = getAudioCtx();
        if (ctx.state === "suspended") await ctx.resume();
        playSilent();
        audioUnlocked.current = true;
      } catch {}
    };
    document.addEventListener("touchstart", unlock, { passive: true, once: true });
    document.addEventListener("click", unlock, { once: true });
    return () => {
      document.removeEventListener("touchstart", unlock);
      document.removeEventListener("click", unlock);
    };
  }, []);

  // Auto-speak FRIDAY message
  const speakMessage = useCallback(async (id: number | string, text: string) => {
    if (!voiceRef.current) return;
    if (srcRef.current) { try { srcRef.current.stop(); } catch {} srcRef.current = null; }
    setSpeakingId(id);
    if (!audioUnlocked.current) {
      speakViaWebSpeech(text);
      setTimeout(() => setSpeakingId(null), text.length * 60);
      return;
    }
    const src = await speakViaTTS(text);
    if (src) {
      srcRef.current = src;
      src.onended = () => { setSpeakingId(null); srcRef.current = null; };
      src.start(0);
    } else {
      speakViaWebSpeech(text);
      setTimeout(() => setSpeakingId(null), text.length * 60);
    }
  }, []);

  // Send message
  const handleSend = async () => {
    const text = inputText.trim();
    if (!text && !selectedImage) return;
    if (isSending || !convId) return;

    // Unlock audio on send gesture
    if (!audioUnlocked.current) {
      try {
        const ctx = getAudioCtx();
        if (ctx.state === "suspended") await ctx.resume();
        playSilent();
        audioUnlocked.current = true;
      } catch {}
    }

    const displayText = text || "📷 Image";
    const imgToSend = selectedImage;
    const userMsg: LocalMessage = {
      id: `u-${Date.now()}`,
      role: "user",
      content: displayText,
      imagePreview: selectedImage?.preview,
      createdAt: new Date().toISOString(),
    };

    setLocalMsgs(prev => [...prev, userMsg]);
    setInputText("");
    setSelectedImage(null);
    setIsSending(true);
    setIsTyping(true);
    setMode(detectMode(displayText));
    setStreak(touchStreak());

    const body: Record<string, string> = { content: displayText };
    if (imgToSend) { body.imageBase64 = imgToSend.base64; body.imageMimeType = imgToSend.mimeType; }

    try {
      const resp = await fetch(`/api/anthropic/conversations/${convId}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!resp.body) throw new Error("no stream");

      const reader = resp.body.getReader();
      const dec = new TextDecoder();
      let fullText = "";
      const aId = `a-${Date.now()}`;

      setLocalMsgs(prev => [...prev, { id: aId, role: "assistant", content: "", createdAt: new Date().toISOString() }]);
      setIsTyping(false);

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        const lines = dec.decode(value).split("\n").filter(l => l.startsWith("data: "));
        for (const line of lines) {
          try {
            const d = JSON.parse(line.slice(6));
            if (d.content) {
              fullText += d.content;
              setLocalMsgs(prev => prev.map(m => m.id === aId ? { ...m, content: fullText } : m));
            }
            if (d.done) {
              refetchConv();
              speakMessage(aId, fullText);
            }
          } catch {}
        }
      }
    } catch {
      setIsTyping(false);
    } finally {
      setIsSending(false);
      setIsTyping(false);
    }
  };

  // Clear chat
  const handleClearChat = async () => {
    if (!convId) return;
    try { await deleteConv.mutateAsync(convId); } catch {}
    hasInit.current = false;
    setConvId(null);
    setLocalMsgs([]);
    try {
      const c = await createConv.mutateAsync({ title: "Chat" });
      setConvId(c.id);
      hasInit.current = true;
    } catch {}
  };

  // Memory reset
  const handleMemoryReset = () => {
    localStorage.removeItem("friday_streak");
    localStorage.removeItem("friday_voice");
    setStreak(0);
  };

  // Image select
  const handleImageSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = reader.result as string;
      setSelectedImage({ base64: dataUrl.split(",")[1], mimeType: file.type || "image/jpeg", preview: dataUrl });
    };
    reader.readAsDataURL(file);
    e.target.value = "";
  };

  // Voice input
  const toggleRecording = () => {
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) return;
    if (isRecording && recRef.current) { recRef.current.stop(); setIsRecording(false); return; }
    const r = new SR();
    r.continuous = false;
    r.interimResults = false;
    r.lang = "en-US";
    r.onresult = (e: any) => { setInputText(e.results[0][0].transcript); setIsRecording(false); };
    r.onerror = () => setIsRecording(false);
    r.onend = () => setIsRecording(false);
    recRef.current = r;
    r.start();
    setIsRecording(true);
  };

  // Voice toggle
  const handleVoiceToggle = () => {
    const v = !voiceEnabled;
    setVoiceEnabled(v);
    setVoicePref(v);
    if (!v) {
      try { srcRef.current?.stop(); } catch {}
      window.speechSynthesis?.cancel();
      setSpeakingId(null);
    }
  };

  const cfg = MODE_CFG[mode];

  return (
    <div className="chat-root">
      {/* Background */}
      <div className="bg-orbs" aria-hidden>
        <div className="orb orb1" />
        <div className="orb orb2" />
        <div className="orb orb3" />
        <div className="bg-grid" />
      </div>

      {/* Header */}
      <header className="chat-header">
        <button className="avatar-btn" onClick={() => setShowSettings(true)}>
          <img src="/friday-avatar.png" alt="FRIDAY" className="header-avatar" />
          <span className="online-dot" />
        </button>
        <div className="header-info">
          <div className="header-name-row">
            <span className="header-name">FRIDAY</span>
            <span className="mode-badge" style={{ background: cfg.bg, color: cfg.color }}>{cfg.label}</span>
          </div>
          <span className="header-status">Online</span>
        </div>
        <div className="header-actions">
          {streak > 0 && <span className="streak-chip">🔥 {streak}</span>}
          <button className="hdr-btn" onClick={handleVoiceToggle} title="Toggle voice">
            {voiceEnabled ? "🔊" : "🔇"}
          </button>
          <button className="hdr-btn" onClick={() => setShowSettings(true)}>⋮</button>
        </div>
      </header>

      {/* Messages */}
      <main className="messages-area">
        {localMsgs.length === 0 && !isTyping && (
          <div className="empty-state">
            <img src="/friday-avatar.png" alt="FRIDAY" className="empty-avatar" />
            <p className="empty-title">heyyy bestie!! 👋</p>
            <p className="empty-sub">I'm FRIDAY — your Gen Z bestie who knows everything fr no cap 🔥</p>
            <p className="empty-hint">what's on your mind?</p>
          </div>
        )}

        {localMsgs.map(msg =>
          msg.role === "user" ? (
            <div key={msg.id} className="row-user">
              <div className="col-user">
                {msg.imagePreview && <img src={msg.imagePreview} alt="img" className="msg-img" />}
                {msg.content && msg.content !== "📷 Image" && <div className="bubble-user">{msg.content}</div>}
                {msg.content === "📷 Image" && !msg.imagePreview && <div className="bubble-user">📷 Image</div>}
              </div>
            </div>
          ) : (
            <div key={msg.id} className="row-friday">
              <img src="/friday-avatar.png" alt="FRIDAY" className="msg-avatar" />
              <div className="col-friday">
                <div className="bubble-friday">
                  {msg.content || <span className="loading-text">...</span>}
                  {speakingId === msg.id && <span className="speaking-pulse">🔊</span>}
                </div>
                <span className="msg-time">
                  {new Date(msg.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                </span>
              </div>
            </div>
          )
        )}

        {isTyping && <TypingIndicator />}
        <div ref={endRef} style={{ height: 4 }} />
      </main>

      {/* Input */}
      <footer className="input-footer">
        {selectedImage && (
          <div className="img-preview-strip">
            <img src={selectedImage.preview} alt="preview" className="img-thumb" />
            <button className="img-remove" onClick={() => setSelectedImage(null)}>✕</button>
          </div>
        )}
        <div className="input-row">
          <button className="inp-btn" onClick={() => fileRef.current?.click()} title="Attach image">📷</button>
          <input type="file" accept="image/*" ref={fileRef} onChange={handleImageSelect} style={{ display: "none" }} />
          <input
            className="msg-input"
            placeholder="Message FRIDAY..."
            value={inputText}
            onChange={e => setInputText(e.target.value)}
            onKeyDown={e => e.key === "Enter" && !e.shiftKey && handleSend()}
          />
          <button className={`inp-btn mic-btn ${isRecording ? "recording" : ""}`} onClick={toggleRecording} title="Voice input">🎤</button>
          <button
            className={`send-btn ${(!isSending && (inputText.trim() || selectedImage)) ? "active" : ""}`}
            onClick={handleSend}
            disabled={isSending || (!inputText.trim() && !selectedImage)}
          >
            ↑
          </button>
        </div>
      </footer>

      {showSettings && (
        <SettingsPanel
          streak={streak}
          voiceEnabled={voiceEnabled}
          onVoiceToggle={handleVoiceToggle}
          onClearChat={handleClearChat}
          onMemoryReset={handleMemoryReset}
          onClose={() => setShowSettings(false)}
        />
      )}
    </div>
  );
}
