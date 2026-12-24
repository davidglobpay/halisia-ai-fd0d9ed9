import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useRouter, useRouterState } from "@tanstack/react-router";
import { Flag, House, MapPin, Mic, PencilRuler, Volume2, VolumeX } from "lucide-react";
import ReactMarkdown from "react-markdown";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useLiquidLens } from "@/hooks/use-liquid-lens";
import { useVoiceInput } from "@/hooks/use-voice-input";
import { parseCommand } from "@/lib/voice-commands";

const TABS = [
  { to: "/", label: "Home", Icon: House },
  { to: "/explore", label: "Find", Icon: MapPin },
  { to: "/marketplace", label: "Buy", Icon: Flag },
  { to: "/plot-planner", label: "Build", Icon: PencilRuler },
];

const PHRASES: Record<Lang, string[]> = {
  "en-KE": ["Take me to Ruiru", "Plots in Kitengela", "Check my title", "Cost to build", "Go back"],
  "sw-KE": ["Tafuta Naivasha", "Nunua shamba", "Kagua hati", "Jenga nyumba", "Rudi"],
};

/** Full-screen 3D viewers and sign-in keep the whole screen to themselves. */
const HIDDEN_ON =
  /^\/(?:spatial|model-lab|neighbourhood-3d|plot-planner|design-studio|auth|reset-password|admin|\.lovable)(?:\/|$)/;

const LANG_KEY = "halisia:voiceLang";
const SPEAK_KEY = "halisia:voiceReplies";

type Lang = "en-KE" | "sw-KE";

function readPref(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writePref(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /* storage disabled */
  }
}

function speak(text: string, lang: Lang) {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
  window.speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text.replace(/[*_#`>]/g, ""));
  u.lang = lang;
  window.speechSynthesis.speak(u);
}

/** Headings and paragraphs outside the dock, so "read this page" reads content. */
function pageText(): string {
  return Array.from(document.querySelectorAll<HTMLElement>("h1, h2, p"))
    .filter((el) => !el.closest("[data-ask-dock], header, footer, nav, [role=dialog]"))
    .filter((el) => el.offsetParent !== null)
    .map((el) => el.innerText.trim())
    .filter(Boolean)
    .join(". ")
    .slice(0, 1200);
}

/**
 * The one control that is always in the same place: four doors and a mic.
 * Commands are matched on the device; real questions go to the assistant.
 */
export function AskDock() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const href = useRouterState({ select: (s) => s.location.href });
  const navigate = useNavigate();
  const router = useRouter();
  const dockRef = useRef<HTMLElement>(null);
  const [open, setOpen] = useState(false);
  const [lang, setLang] = useState<Lang>("en-KE");
  const [aloud, setAloud] = useState(false);
  const [typed, setTyped] = useState("");
  const [reply, setReply] = useState("");
  const [needsSignIn, setNeedsSignIn] = useState(false);
  const [busy, setBusy] = useState(false);
  const asking = useRef(0);
  const hidden = HIDDEN_ON.test(pathname);

  useLiquidLens(dockRef, "halisia-dock-lens");

  useEffect(() => {
    if (readPref(LANG_KEY) === "sw-KE") setLang("sw-KE");
    setAloud(readPref(SPEAK_KEY) === "1");
  }, []);

  const tell = useCallback(
    (text: string) => {
      setReply(text);
      if (aloud) speak(text, lang);
    },
    [aloud, lang],
  );

  const ask = useCallback(
    async (text: string) => {
      const turn = ++asking.current;
      setBusy(true);
      try {
        const { supabase } = await import("@/integrations/supabase/client");
        const { data } = await supabase.auth.getSession();
        const token = data.session?.access_token;
        if (!token) {
          setNeedsSignIn(true);
          setReply("Sign in free and I can answer that.");
          return;
        }
        const res = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify({
            messages: [{ role: "user", content: text }],
            context: `The person is on ${pathname}. Answer in ${lang === "sw-KE" ? "Swahili" : "the language they used"}, in short plain sentences.`,
          }),
        });
        const body = (await res.json()) as { reply?: string };
        if (turn !== asking.current) return;
        tell(body.reply ?? "I could not answer that. Please try again.");
      } catch {
        if (turn === asking.current) setReply("The connection dropped. Please try again.");
      } finally {
        if (turn === asking.current) setBusy(false);
      }
    },
    [lang, pathname, tell],
  );

  const run = useCallback(
    (text: string) => {
      const c = parseCommand(text);
      asking.current++;
      setBusy(false);
      setNeedsSignIn(false);
      switch (c.kind) {
        case "go":
          void navigate({ to: c.to, viewTransition: true });
          tell(`Opening ${c.label}.`);
          setOpen(false);
          break;
        case "search":
          if (c.to === "/explore")
            void navigate({ to: "/explore", search: { q: c.q }, viewTransition: true });
          else void navigate({ to: "/marketplace", search: { q: c.q }, viewTransition: true });
          tell(`Looking for ${c.q}.`);
          setOpen(false);
          break;
        case "back":
          router.history.back();
          setOpen(false);
          break;
        case "read":
          setReply("Reading this page aloud. Say or tap “Stop” to end.");
          speak(pageText() || "There is nothing to read here yet.", lang);
          break;
        case "quiet":
          window.speechSynthesis?.cancel();
          setReply("Stopped.");
          break;
        case "help":
          setReply("Say a place, or try one of these.");
          break;
        case "ask":
          setReply("");
          void ask(c.text);
          break;
        case "none":
          setReply("I did not catch that. Try again, or type it.");
      }
    },
    [ask, lang, navigate, router, tell],
  );

  const voice = useVoiceInput({ onFinal: run, lang });

  const listen = () => {
    if (voice.listening) {
      voice.stop();
      return;
    }
    // Never let the app's own voice be heard as a command.
    window.speechSynthesis?.cancel();
    setReply("");
    voice.start();
  };

  const micProblem =
    voice.error === "not-allowed" || voice.error === "service-not-allowed"
      ? "The microphone is blocked. Allow it in your browser settings, or type below."
      : voice.error
        ? "I did not catch that. Try again, or type it."
        : "";
  // A typed command still gets its answer after the microphone has failed.
  const status = voice.listening
    ? voice.interim || "Listening…"
    : busy
      ? "Thinking…"
      : micProblem || "What would you like?";

  return (
    <div data-ask-dock hidden={hidden}>
      <div aria-hidden="true" className="h-28" />
      <nav ref={dockRef} aria-label="Quick navigation" className="ask-dock liquid">
        {TABS.slice(0, 2).map((t) => (
          <DockTab key={t.to} {...t} active={pathname === t.to} />
        ))}
        <button
          type="button"
          aria-label="Talk to HALISIA"
          className="ask-mic"
          onClick={() => {
            setReply("");
            setNeedsSignIn(false);
            setOpen(true);
          }}
        >
          <Mic className="h-8 w-8" aria-hidden="true" />
        </button>
        {TABS.slice(2).map((t) => (
          <DockTab key={t.to} {...t} active={pathname.startsWith(t.to)} />
        ))}
      </nav>

      <Dialog
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) voice.stop();
        }}
      >
        <DialogContent className="max-h-[88svh] overflow-y-auto rounded-3xl">
          <DialogHeader>
            <DialogTitle className="text-2xl">Say it or type it</DialogTitle>
            <DialogDescription>
              English and Swahili both work. Your browser may send speech to its own speech service.
            </DialogDescription>
          </DialogHeader>

          <div
            role="status"
            aria-live="polite"
            className="min-h-14 text-xl font-semibold leading-snug [&_p]:text-base [&_p]:font-normal"
          >
            {!busy && !voice.listening && reply ? <ReactMarkdown>{reply}</ReactMarkdown> : status}
          </div>

          {needsSignIn ? (
            <Link
              to="/auth"
              search={{ redirect: href }}
              onClick={() => setOpen(false)}
              className="btn-base btn-primary min-h-12"
            >
              Sign in free
            </Link>
          ) : null}

          {voice.supported ? (
            <button
              type="button"
              onClick={listen}
              className={`btn-base btn-primary min-h-14 w-full text-lg ${voice.listening ? "pin-pulse" : ""}`}
            >
              <Mic className="h-5 w-5" aria-hidden="true" />
              {voice.listening ? "Stop listening" : "Tap and talk"}
            </button>
          ) : null}

          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              const text = typed.trim();
              if (!text) return;
              setTyped("");
              run(text);
            }}
          >
            <input
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              aria-label="Type a command or question"
              placeholder={PHRASES[lang][0]}
              className="input min-h-12 flex-1 !text-base"
            />
            <button type="submit" className="btn-base btn-secondary min-h-12">
              Go
            </button>
          </form>

          <div className="flex flex-wrap gap-2">
            {PHRASES[lang].map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => run(p)}
                className="min-h-11 rounded-full border border-border bg-secondary px-4 text-[15px]"
              >
                {p}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              className="min-h-11 rounded-full px-3 text-[15px] underline underline-offset-4"
              onClick={() => {
                const next: Lang = lang === "en-KE" ? "sw-KE" : "en-KE";
                setLang(next);
                writePref(LANG_KEY, next);
              }}
            >
              {lang === "en-KE" ? "Sikiliza kwa Kiswahili" : "Listen in English"}
            </button>
            <button
              type="button"
              aria-pressed={aloud}
              className="inline-flex min-h-11 items-center gap-2 rounded-full px-3 text-[15px]"
              onClick={() => {
                const next = !aloud;
                setAloud(next);
                writePref(SPEAK_KEY, next ? "1" : "0");
                if (!next) window.speechSynthesis?.cancel();
              }}
            >
              {aloud ? (
                <Volume2 className="h-5 w-5" aria-hidden="true" />
              ) : (
                <VolumeX className="h-5 w-5" aria-hidden="true" />
              )}
              {aloud ? "Speaking answers" : "Answers are silent"}
            </button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function DockTab({ to, label, Icon, active }: (typeof TABS)[number] & { active: boolean }) {
  return (
    <Link
      to={to}
      {...(to === "/" ? { search: { compare: "" } } : {})}
      viewTransition
      aria-current={active ? "page" : undefined}
      className="ask-tab"
    >
      <Icon className="h-6 w-6" aria-hidden="true" />
      {label}
    </Link>
  );
}
