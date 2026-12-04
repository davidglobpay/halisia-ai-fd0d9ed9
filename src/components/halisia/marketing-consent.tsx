import { useEffect, useState } from "react";
import { Link, useRouterState } from "@tanstack/react-router";
import { MessageCircle } from "lucide-react";
import {
  campaignRef,
  captureAttribution,
  hasAnyTag,
  loadTags,
  marketingConfig,
  readAttribution,
  readConsent,
  saveConsent,
  track,
  trackPageView,
  whatsappLink,
} from "@/lib/marketing";

/**
 * Mounted once in the app shell. Captures the campaign a visitor came from,
 * loads the advertising tags only after consent, and reports route changes.
 * Renders the cookie notice and the WhatsApp button; each stays hidden until
 * its ID or number is configured.
 */
export function MarketingLayer() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const [askConsent, setAskConsent] = useState(false);

  useEffect(() => {
    captureAttribution();
    if (!hasAnyTag()) return;
    if (readConsent() === null) setAskConsent(true);
    else loadTags();
    const open = () => setAskConsent(true);
    window.addEventListener("halisia:consent-open", open);
    return () => window.removeEventListener("halisia:consent-open", open);
  }, []);

  useEffect(() => {
    trackPageView();
  }, [pathname]);

  return (
    <>
      {askConsent && <ConsentNotice onDone={() => setAskConsent(false)} />}
      <WhatsAppButton pathname={pathname} />
    </>
  );
}

function ConsentNotice({ onDone }: { onDone: () => void }) {
  const choose = (yes: boolean) => {
    saveConsent(yes);
    onDone();
  };
  return (
    <div
      role="dialog"
      aria-modal="false"
      aria-labelledby="consent-title"
      data-testid="consent-notice"
      className="fixed inset-x-3 bottom-3 z-50 mx-auto max-w-xl rounded-2xl border border-border bg-card/95 p-4 text-sm text-card-foreground shadow-xl backdrop-blur sm:bottom-5"
    >
      <p id="consent-title" className="font-semibold">
        Advertising cookies
      </p>
      <p className="mt-1 text-muted-foreground">
        With your permission, HALISIA uses cookies from Meta, Google and LinkedIn to see which ads
        bring people here and to show HALISIA to people like you. Nothing is set unless you accept.
        You can change this at any time on the{" "}
        <Link to="/privacy" className="underline">
          privacy page
        </Link>
        .
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => choose(true)}
          className="min-h-10 rounded-full bg-primary px-4 font-medium text-primary-foreground"
        >
          Accept
        </button>
        <button
          type="button"
          onClick={() => choose(false)}
          className="min-h-10 rounded-full border border-border px-4 font-medium"
        >
          No thanks
        </button>
      </div>
    </div>
  );
}

/** Pages where a floating button would cover map or 3D controls. */
const HIDE_ON = ["/plot-planner", "/model-lab", "/spatial", "/design-studio", "/auth"];

function WhatsAppButton({ pathname }: { pathname: string }) {
  const number = marketingConfig.whatsappNumber;
  if (!number || HIDE_ON.some((p) => pathname.startsWith(p))) return null;
  return (
    <a
      href={whatsappLink(number, campaignRef(readAttribution()))}
      target="_blank"
      rel="noopener noreferrer"
      onClick={() => track({ name: "lead", method: "whatsapp" })}
      data-testid="whatsapp-button"
      aria-label="Chat with HALISIA on WhatsApp"
      className="fixed bottom-4 left-4 z-30 inline-flex min-h-11 items-center gap-2 rounded-full bg-[#1f8f4e] px-4 text-sm font-medium text-white shadow-lg transition hover:scale-105"
    >
      <MessageCircle className="h-4 w-4" aria-hidden />
      <span className="hidden sm:inline">Chat on WhatsApp</span>
    </a>
  );
}
