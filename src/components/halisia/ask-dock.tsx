import { useRef, useState, type ComponentType } from "react";
import { Link, useRouterState } from "@tanstack/react-router";
import { Flag, House, Loader2, MapPin, Mic, PencilRuler } from "lucide-react";
import { useLiquidLens } from "@/hooks/use-liquid-lens";

const TABS = [
  { to: "/", label: "Home", Icon: House },
  { to: "/explore", label: "Find", Icon: MapPin },
  { to: "/marketplace", label: "Buy", Icon: Flag },
  { to: "/plot-planner", label: "Build", Icon: PencilRuler },
];

/** Full-screen 3D viewers and sign-in keep the whole screen to themselves. */
const HIDDEN_ON =
  /^\/(?:spatial|model-lab|neighbourhood-3d|plot-planner|design-studio|auth|reset-password|admin|\.lovable)(?:\/|$)/;

type Sheet = ComponentType<{ open: boolean; onOpenChange: (open: boolean) => void }>;

const loadSheet = () => import("./ask-sheet").then((m) => m.default as Sheet);

/** The one control that is always in the same place: four doors and a mic. */
export function AskDock() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const dockRef = useRef<HTMLElement>(null);
  const [open, setOpen] = useState(false);
  const [Sheet, setSheet] = useState<Sheet | null>(null);
  const [status, setStatus] = useState<"idle" | "loading" | "failed">("idle");
  const hidden = HIDDEN_ON.test(pathname);

  useLiquidLens(dockRef, "halisia-dock-lens");

  const talk = async () => {
    if (!Sheet) {
      setStatus("loading");
      try {
        const loaded = await loadSheet();
        setSheet(() => loaded);
      } catch {
        // Offline or a dropped connection: say so, and let the next tap retry.
        setStatus("failed");
        return;
      }
      setStatus("idle");
    }
    setOpen(true);
  };

  return (
    <div data-ask-dock hidden={hidden}>
      <div aria-hidden="true" className="h-28" />
      {status === "failed" ? (
        <p role="alert" className="ask-notice">
          That did not load. Check your connection and tap again.
        </p>
      ) : null}
      <nav ref={dockRef} aria-label="Quick navigation" className="ask-dock liquid">
        {TABS.slice(0, 2).map((t) => (
          <DockTab key={t.to} {...t} active={pathname === t.to} />
        ))}
        <button
          type="button"
          aria-label="Talk to HALISIA"
          aria-busy={status === "loading"}
          className="ask-mic"
          // A finger or pointer arriving is a good moment to start the download.
          onPointerEnter={() => void loadSheet().catch(() => undefined)}
          onClick={() => void talk()}
        >
          {status === "loading" ? (
            <Loader2 className="h-8 w-8 animate-spin" aria-hidden="true" />
          ) : (
            <Mic className="h-8 w-8" aria-hidden="true" />
          )}
        </button>
        {TABS.slice(2).map((t) => (
          <DockTab key={t.to} {...t} active={pathname.startsWith(t.to)} />
        ))}
      </nav>
      {Sheet ? <Sheet open={open} onOpenChange={setOpen} /> : null}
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
