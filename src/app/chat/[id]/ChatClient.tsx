"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Ticks, TypingBubble, timeOf } from "../../components/Ticks";

interface Msg {
  id: number;
  sender: "customer" | "bot" | "agent" | "system";
  text: string;
  channel: string;
  created_at: string;
  delivered_at: string | null;
  seen_at: string | null;
}
interface Conv {
  id: string;
  brand: string;
  awb: string;
  lang: string;
  phase: string;
  agent_name: string | null;
  customer_first_name: string;
  item: string;
}

const QUICK: Record<string, { collect: string[]; confirm: string[] }> = {
  en: { collect: ["Tomorrow morning", "Tomorrow evening", "Pay online", "Return it"], confirm: ["Yes, correct", "No, change it"] },
  hinglish: { collect: ["Kal subah", "Kal shaam", "Online pay karunga", "Wapas le jao"], confirm: ["Haan sahi hai", "Nahi, badalna hai"] },
  hi: { collect: ["कल सुबह", "कल शाम", "ऑनलाइन भुगतान", "वापस ले जाइए"], confirm: ["हाँ, सही है", "नहीं, बदलना है"] },
  ta: { collect: ["நாளை காலை", "நாளை மாலை", "ஆன்லைனில் செலுத்துகிறேன்", "திருப்பி அனுப்புங்கள்"], confirm: ["ஆம், சரி", "இல்லை, மாற்ற வேண்டும்"] },
};
const SPEECH_LANG: Record<string, string> = { en: "en-IN", hinglish: "hi-IN", hi: "hi-IN", ta: "ta-IN" };

export default function ChatClient({ id }: { id: string }) {
  const [conv, setConv] = useState<Conv | null>(null);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [typing, setTyping] = useState(false);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [inCall, setInCall] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);
  const lastSeenSent = useRef(0);
  const lastTypingPing = useRef(0);
  const lastCount = useRef(0);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/chat/${id}`, { cache: "no-store" });
      if (!res.ok) {
        setError(res.status === 404 ? "This chat link is not valid." : "Connection problem, retrying…");
        return;
      }
      const data = await res.json();
      setError(null);
      setConv(data.conversation);
      setMsgs(data.messages);
      setTyping(data.typing);
    } catch {
      setError("You're offline. Retrying…");
    }
  }, [id]);

  // live updates by short polling (works on serverless hosting, no websocket server needed)
  useEffect(() => {
    load();
    const t = setInterval(load, 1500);
    return () => clearInterval(t);
  }, [load]);

  // auto-scroll when new messages arrive
  useEffect(() => {
    if (msgs.length !== lastCount.current) {
      lastCount.current = msgs.length;
      bottomRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [msgs.length, typing]);

  // read receipts: mark incoming messages as seen while the tab is visible
  useEffect(() => {
    const unseen = msgs.filter((m) => m.sender !== "customer" && !m.seen_at).map((m) => m.id);
    const max = unseen.length ? Math.max(...unseen) : 0;
    if (max > lastSeenSent.current && document.visibilityState === "visible") {
      lastSeenSent.current = max;
      fetch(`/api/chat/${id}/seen`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ upTo: max }) });
    }
  }, [msgs, id]);

  const send = useCallback(
    async (value: string, channel: "chat" | "voice" = "chat") => {
      const body = value.trim();
      if (!body || sending) return [];
      setSending(true);
      setText("");
      const temp: Msg = { id: Number.MAX_SAFE_INTEGER, sender: "customer", text: body, channel, created_at: new Date().toISOString(), delivered_at: null, seen_at: null };
      setMsgs((m) => [...m, temp]);
      setTyping(true);
      try {
        const res = await fetch(`/api/chat/${id}/messages`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: body, channel }) });
        const data = await res.json();
        await load();
        return (data.messages ?? []) as { text: string }[];
      } catch {
        setError("Message not sent. Please try again.");
        return [];
      } finally {
        setSending(false);
      }
    },
    [id, load, sending],
  );

  const onType = (v: string) => {
    setText(v);
    if (Date.now() - lastTypingPing.current > 3000) {
      lastTypingPing.current = Date.now();
      fetch(`/api/chat/${id}/typing`, { method: "POST" });
    }
  };

  const lang = conv?.lang ?? "en";
  const optedOut = conv?.phase === "opted_out";
  const finished = conv && ["resolved", "closed", "opted_out"].includes(conv.phase);
  const quick = conv?.phase === "confirming" ? QUICK[lang]?.confirm : finished ? [] : QUICK[lang]?.collect;
  const headerStatus = conv?.phase === "human" ? `${conv.agent_name ?? "Support"} (Dellivery team)` : typing ? "typing…" : "online";

  return (
    <div className="relative mx-auto flex h-dvh w-full max-w-md flex-col bg-white shadow-xl sm:my-4 sm:h-[calc(100dvh-2rem)] sm:overflow-hidden sm:rounded-2xl">
      {/* header */}
      <header className="flex items-center gap-3 bg-wa px-3 py-2.5 text-white">
        <div className="relative flex h-10 w-10 items-center justify-center rounded-full bg-white/20 text-lg font-semibold">
          D<span className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-wa bg-green-300" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1 font-semibold leading-tight">
            Dellivery
            <svg width="14" height="14" viewBox="0 0 24 24" className="text-white/90" aria-label="verified">
              <path fill="currentColor" d="M12 2l2.4 2.1 3.2-.4.9 3.1 2.8 1.6-1.2 3 1.2 3-2.8 1.6-.9 3.1-3.2-.4L12 22l-2.4-2.1-3.2.4-.9-3.1L2.7 15.6l1.2-3-1.2-3 2.8-1.6.9-3.1 3.2.4z" />
              <path d="M8 12l3 3 5-6" stroke="#008069" strokeWidth="2" fill="none" />
            </svg>
          </div>
          <div className="truncate text-xs text-white/80">{headerStatus}</div>
        </div>
        <button
          onClick={() => setInCall(true)}
          disabled={!conv || optedOut}
          className="rounded-full p-2 hover:bg-white/10 disabled:opacity-40"
          aria-label="Voice call"
          title="Talk to us (voice)"
        >
          <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor">
            <path d="M6.6 10.8a15.5 15.5 0 006.6 6.6l2.2-2.2c.3-.3.7-.4 1-.2 1.1.4 2.3.6 3.6.6.6 0 1 .4 1 1V20c0 .6-.4 1-1 1A17 17 0 013 4c0-.6.4-1 1-1h3.5c.6 0 1 .4 1 1 0 1.3.2 2.5.6 3.6.1.3 0 .7-.2 1z" />
          </svg>
        </button>
      </header>

      {/* order card */}
      {conv && (
        <div className="border-b bg-emerald-50 px-4 py-2 text-xs text-emerald-900">
          📦 {conv.brand} · {conv.item} · AWB <span className="font-mono">{conv.awb}</span>
        </div>
      )}

      {/* messages */}
      <main className="wa-wallpaper flex-1 space-y-1.5 overflow-y-auto px-3 py-4">
        <div className="mx-auto mb-3 w-fit rounded-md bg-amber-50 px-3 py-1.5 text-center text-[11px] text-amber-900 shadow-sm">
          🔒 Messages are private. We never ask for card details or OTPs here.
        </div>
        {msgs.map((m) =>
          m.sender === "system" ? (
            <div key={m.id} className="mx-auto w-fit rounded-md bg-sky-50 px-3 py-1 text-center text-xs text-sky-900 shadow-sm">
              {m.text}
            </div>
          ) : (
            <div key={m.id} className={`flex ${m.sender === "customer" ? "justify-end" : "justify-start"}`}>
              <div
                className={`max-w-[82%] rounded-lg px-2.5 py-1.5 text-[14.5px] leading-snug shadow-sm ${
                  m.sender === "customer" ? "rounded-tr-none bg-wa-out" : "rounded-tl-none bg-white"
                }`}
              >
                {m.sender === "agent" && <div className="mb-0.5 text-xs font-semibold text-wa">{conv?.agent_name ?? "Support"}</div>}
                <div className="whitespace-pre-wrap break-words">
                  {m.channel === "voice" && <span title="sent by voice">🎙️ </span>}
                  <Linkify text={m.text} />
                </div>
                <div className="mt-0.5 flex items-center justify-end gap-1 text-[10.5px] text-gray-500">
                  {timeOf(m.created_at)}
                  {m.sender === "customer" && <Ticks delivered={!!m.delivered_at || m.id !== Number.MAX_SAFE_INTEGER} seen={!!m.seen_at} />}
                </div>
              </div>
            </div>
          ),
        )}
        {typing && !optedOut && <TypingBubble />}
        <div ref={bottomRef} />
      </main>

      {/* quick replies */}
      {quick && quick.length > 0 && !optedOut && (
        <div className="flex gap-2 overflow-x-auto bg-[#f0f2f5] px-3 pt-2">
          {quick.map((q) => (
            <button key={q} onClick={() => send(q)} disabled={sending} className="shrink-0 rounded-full border border-wa/30 bg-white px-3 py-1 text-sm text-wa shadow-sm hover:bg-emerald-50 disabled:opacity-50">
              {q}
            </button>
          ))}
        </div>
      )}

      {/* composer */}
      <footer className="bg-[#f0f2f5] px-3 py-2">
        {error && <div className="mb-1 text-center text-xs text-red-600">{error}</div>}
        {optedOut ? (
          <div className="py-2 text-center text-sm text-gray-500">You have unsubscribed from these messages.</div>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              send(text);
            }}
            className="flex items-end gap-2"
          >
            <input
              value={text}
              onChange={(e) => onType(e.target.value)}
              placeholder="Type a message"
              className="min-w-0 flex-1 rounded-full bg-white px-4 py-2.5 text-[15px] outline-none"
              aria-label="Message"
            />
            <button type="submit" disabled={!text.trim() || sending} className="flex h-11 w-11 items-center justify-center rounded-full bg-wa text-white disabled:opacity-50" aria-label="Send">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
                <path d="M2 21l21-9L2 3v7l15 2-15 2z" />
              </svg>
            </button>
          </form>
        )}
        <p className="mt-1 text-center text-[10px] text-gray-400">Reply STOP anytime to stop messages</p>
      </footer>

      {inCall && conv && <VoiceCall lang={lang} lastBotText={[...msgs].reverse().find((m) => m.sender !== "customer")?.text ?? ""} onSend={(t) => send(t, "voice")} onClose={() => setInCall(false)} />}
    </div>
  );
}

function Linkify({ text }: { text: string }) {
  const parts = text.split(/(https?:\/\/\S+)/g);
  return (
    <>
      {parts.map((p, i) =>
        /^https?:\/\//.test(p) ? (
          <a key={i} href={p} target="_blank" rel="noreferrer" className="text-sky-700 underline">
            {p}
          </a>
        ) : (
          <span key={i}>{p}</span>
        ),
      )}
    </>
  );
}

/* ---------------- in-browser voice call (free: Web Speech API) ---------------- */

type Rec = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: ((e: { results: ArrayLike<{ 0: { transcript: string }; isFinal: boolean }> }) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
};

function VoiceCall({ lang, lastBotText, onSend, onClose }: { lang: string; lastBotText: string; onSend: (t: string) => Promise<{ text: string }[]>; onClose: () => void }) {
  const [status, setStatus] = useState<"connecting" | "speaking" | "listening" | "thinking" | "unsupported" | "error">("connecting");
  const [heard, setHeard] = useState("");
  const [seconds, setSeconds] = useState(0);
  const [callLang, setCallLang] = useState(SPEECH_LANG[lang] ?? "en-IN");
  const recRef = useRef<Rec | null>(null);
  const active = useRef(true);

  const speak = useCallback(
    (text: string) =>
      new Promise<void>((resolve) => {
        if (!("speechSynthesis" in window) || !text) return resolve();
        const u = new SpeechSynthesisUtterance(text.replace(/https?:\/\/\S+/g, "the link in chat"));
        u.lang = callLang;
        const voice = window.speechSynthesis.getVoices().find((v) => v.lang.toLowerCase().startsWith(callLang.slice(0, 2).toLowerCase()));
        if (voice) u.voice = voice;
        u.rate = 1;
        u.onend = () => resolve();
        u.onerror = () => resolve();
        setStatus("speaking");
        window.speechSynthesis.cancel();
        window.speechSynthesis.speak(u);
      }),
    [callLang],
  );

  const listen = useCallback(() => {
    if (!active.current) return;
    const w = window as unknown as { SpeechRecognition?: new () => Rec; webkitSpeechRecognition?: new () => Rec };
    const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (!Ctor) return setStatus("unsupported");
    const rec = new Ctor();
    recRef.current = rec;
    rec.lang = callLang;
    rec.interimResults = true;
    rec.continuous = false;
    let finalText = "";
    rec.onresult = (e) => {
      let interim = "";
      for (let i = 0; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) finalText += r[0].transcript;
        else interim += r[0].transcript;
      }
      setHeard(finalText || interim);
    };
    rec.onerror = (e) => {
      if (e.error === "not-allowed") setStatus("error");
    };
    rec.onend = async () => {
      if (!active.current) return;
      if (!finalText.trim()) return listen(); // silence: keep listening
      setStatus("thinking");
      const replies = await onSend(finalText.trim());
      setHeard("");
      for (const r of replies) {
        if (!active.current) return;
        await speak(r.text);
      }
      listen();
    };
    setStatus("listening");
    try {
      rec.start();
    } catch {
      setStatus("error");
    }
  }, [callLang, onSend, speak]);

  useEffect(() => {
    active.current = true;
    const t = setInterval(() => setSeconds((s) => s + 1), 1000);
    const w = window as unknown as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown };
    if (!w.SpeechRecognition && !w.webkitSpeechRecognition) setStatus("unsupported");
    else {
      const go = setTimeout(async () => {
        await speak(lastBotText);
        listen();
      }, 700);
      return () => {
        clearTimeout(go);
        clearInterval(t);
        active.current = false;
        recRef.current?.abort();
        window.speechSynthesis?.cancel();
      };
    }
    return () => {
      clearInterval(t);
      active.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [callLang]);

  const label = {
    connecting: "Connecting…",
    speaking: "Dellivery is speaking…",
    listening: "Listening… speak now",
    thinking: "Working on it…",
    unsupported: "Voice calls need Chrome or Edge. Please use chat.",
    error: "Microphone blocked. Allow the microphone to talk.",
  }[status];

  return (
    <div className="absolute inset-0 z-20 flex flex-col items-center justify-between bg-gradient-to-b from-wa-dark to-[#0b3d36] px-6 py-10 text-white sm:rounded-2xl" role="dialog" aria-label="Voice call">
      <div className="text-center">
        <div className="text-sm text-white/70">Voice call · end-to-end in your browser</div>
        <div className="mt-1 text-2xl font-semibold">Dellivery</div>
        <div className="mt-1 font-mono text-sm text-white/80">
          {String(Math.floor(seconds / 60)).padStart(2, "0")}:{String(seconds % 60).padStart(2, "0")}
        </div>
      </div>
      <div className="relative flex h-40 w-40 items-center justify-center">
        {(status === "listening" || status === "speaking") && <span className="pulse-ring absolute h-32 w-32 rounded-full bg-white/25" />}
        <div className="relative flex h-28 w-28 items-center justify-center rounded-full bg-white/15 text-5xl">{status === "listening" ? "🎙️" : status === "speaking" ? "🔊" : "📞"}</div>
      </div>
      <div className="w-full text-center">
        <div className="text-base">{label}</div>
        {heard && <div className="mt-2 rounded-lg bg-black/20 px-3 py-2 text-sm italic">“{heard}”</div>}
        <div className="mt-4 flex justify-center gap-2 text-xs">
          {[
            ["en-IN", "English"],
            ["hi-IN", "हिंदी"],
            ["ta-IN", "தமிழ்"],
          ].map(([code, name]) => (
            <button key={code} onClick={() => setCallLang(code)} className={`rounded-full px-3 py-1 ${callLang === code ? "bg-white text-wa-dark" : "bg-white/15"}`}>
              {name}
            </button>
          ))}
        </div>
        <button onClick={onClose} className="mx-auto mt-6 flex h-14 w-14 items-center justify-center rounded-full bg-red-500 shadow-lg hover:bg-red-600" aria-label="End call">
          <svg width="26" height="26" viewBox="0 0 24 24" fill="white">
            <path d="M12 9c-1.6 0-3.1.3-4.5.8v3.1c0 .4-.2.7-.6.9-1 .5-1.8 1.1-2.6 1.8-.2.2-.4.3-.7.3s-.5-.1-.7-.3L.3 13.1A1 1 0 010 12.4c0-.3.1-.5.3-.7A16.9 16.9 0 0112 7c4.5 0 8.6 1.8 11.7 4.7.2.2.3.4.3.7s-.1.5-.3.7l-2.5 2.5c-.2.2-.4.3-.7.3s-.5-.1-.7-.3c-.8-.7-1.6-1.3-2.6-1.8-.3-.2-.6-.5-.6-.9V9.8C15.1 9.3 13.6 9 12 9z" />
          </svg>
        </button>
        <p className="mt-3 text-[11px] text-white/60">Everything you say also appears in the chat.</p>
      </div>
    </div>
  );
}
