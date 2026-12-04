/**
 * Advertising measurement for the HALISIA campaign: Meta Pixel, the Google
 * tag (Analytics and Ads) and the LinkedIn Insight Tag.
 *
 * Rules this module keeps, and the privacy page states:
 * - Nothing loads until the visitor accepts the cookie notice (Kenya Data
 *   Protection Act 2019: consent is prior, explicit and recorded).
 * - Each tag is off until its ID is set in the environment. With no IDs at
 *   all there is nothing to consent to, so no notice is shown.
 * - No email, phone number, coordinates or deed details are sent with an
 *   event. Events carry only a short category word.
 * - Meta's automatic button and form scraping (autoConfig) is switched off.
 */

type Env = Record<string, string | undefined>;

export type MarketingConfig = {
  metaPixelId?: string;
  /** One or more Google tag IDs: G-… (Analytics) and/or AW-… (Ads). */
  googleTagIds: string[];
  /** Google Ads conversion targets, "AW-123/abcDEF". */
  googleSignupSendTo?: string;
  googleLeadSendTo?: string;
  linkedinPartnerId?: string;
  linkedinSignupConversionId?: string;
  linkedinLeadConversionId?: string;
  /** Digits only, with country code: 2547XXXXXXXX. */
  whatsappNumber?: string;
};

const clean = (v: string | undefined) => {
  const t = (v ?? "").trim();
  return t ? t : undefined;
};

export function readMarketingConfig(env: Env): MarketingConfig {
  const digits = (clean(env.VITE_WHATSAPP_NUMBER) ?? "").replace(/\D/g, "");
  return {
    metaPixelId: clean(env.VITE_META_PIXEL_ID),
    googleTagIds: (clean(env.VITE_GOOGLE_TAG_IDS) ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter((s) => /^(G|AW)-[A-Z0-9]+$/i.test(s)),
    googleSignupSendTo: clean(env.VITE_GOOGLE_ADS_SIGNUP_SEND_TO),
    googleLeadSendTo: clean(env.VITE_GOOGLE_ADS_LEAD_SEND_TO),
    linkedinPartnerId: clean(env.VITE_LINKEDIN_PARTNER_ID),
    linkedinSignupConversionId: clean(env.VITE_LINKEDIN_SIGNUP_CONVERSION_ID),
    linkedinLeadConversionId: clean(env.VITE_LINKEDIN_LEAD_CONVERSION_ID),
    whatsappNumber: digits.length >= 10 && digits.length <= 15 ? digits : undefined,
  };
}

export const marketingConfig: MarketingConfig = readMarketingConfig(
  (import.meta as unknown as { env?: Env }).env ?? {},
);

export function hasAnyTag(c: MarketingConfig = marketingConfig): boolean {
  return !!(c.metaPixelId || c.googleTagIds.length || c.linkedinPartnerId);
}

/* ---------------- consent ---------------- */

export const CONSENT_KEY = "halisia:consent:v1";
export type ConsentRecord = { marketing: boolean; at: string };

export function readConsent(): ConsentRecord | null {
  try {
    const raw = window.localStorage.getItem(CONSENT_KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as ConsentRecord;
    return typeof v?.marketing === "boolean" && typeof v.at === "string" ? v : null;
  } catch {
    return null;
  }
}

const listeners = new Set<() => void>();
export function onConsentChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function saveConsent(marketing: boolean, now: Date = new Date()): void {
  const prev = readConsent();
  try {
    window.localStorage.setItem(
      CONSENT_KEY,
      JSON.stringify({ marketing, at: now.toISOString() } satisfies ConsentRecord),
    );
  } catch {
    /* storage blocked: the choice lasts for this page only */
  }
  if (marketing) {
    storePendingAttribution();
    loadTags();
  } else if (prev?.marketing) {
    // Tags already in the page cannot be unloaded: tell them, then reload.
    withWindow((w) => {
      w.fbq?.("consent", "revoke");
      w.gtag?.("consent", "update", { ad_storage: "denied", analytics_storage: "denied" });
      try {
        w.localStorage.removeItem(ATTRIBUTION_KEY);
      } catch {
        /* ignore */
      }
      w.location.reload();
    });
  }
  listeners.forEach((fn) => fn());
}

/** Ask the notice to show again (the "Cookie settings" link). */
export function openConsentSettings(): void {
  withWindow((w) => w.dispatchEvent(new Event("halisia:consent-open")));
}

/* ---------------- campaign source ---------------- */

export const ATTRIBUTION_KEY = "halisia:attribution:v1";
const ATTR_PARAMS = [
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_content",
  "utm_term",
  "gclid",
  "fbclid",
  "li_fat_id",
] as const;
export type Attribution = Partial<Record<(typeof ATTR_PARAMS)[number], string>> & {
  landing?: string;
  at?: string;
};

/** The campaign parameters on a URL, or null when it carries none. */
export function parseAttribution(href: string, now: Date = new Date()): Attribution | null {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return null;
  }
  const out: Attribution = {};
  for (const k of ATTR_PARAMS) {
    const v = url.searchParams.get(k);
    if (v) out[k] = v.slice(0, 200);
  }
  if (!Object.keys(out).length) return null;
  out.landing = url.pathname;
  out.at = now.toISOString();
  return out;
}

let pending: Attribution | null = null;

/** Remember where this visit came from. Written to storage only with consent. */
export function captureAttribution(): void {
  withWindow((w) => {
    const a = parseAttribution(w.location.href);
    if (!a) return;
    pending = a;
    if (readConsent()?.marketing) storePendingAttribution();
  });
}

function storePendingAttribution() {
  if (!pending) return;
  const a = pending;
  withWindow((w) => {
    try {
      // First touch wins: keep the campaign that first brought this visitor.
      if (!w.localStorage.getItem(ATTRIBUTION_KEY))
        w.localStorage.setItem(ATTRIBUTION_KEY, JSON.stringify(a));
    } catch {
      /* ignore */
    }
  });
}

export function readAttribution(): Attribution | null {
  try {
    const raw = window.localStorage.getItem(ATTRIBUTION_KEY);
    return raw ? (JSON.parse(raw) as Attribution) : pending;
  } catch {
    return pending;
  }
}

/** A short code for the WhatsApp message, so a chat can be matched to its campaign. */
export function campaignRef(a: Attribution | null): string | null {
  if (!a) return null;
  const src =
    a.utm_source ?? (a.fbclid ? "meta" : a.gclid ? "google" : a.li_fat_id ? "linkedin" : "");
  const parts = [src, a.utm_campaign, a.utm_content].filter(Boolean) as string[];
  const ref = parts
    .join("-")
    .replace(/[^\w.-]+/g, "_")
    .slice(0, 60);
  return ref || null;
}

export function whatsappLink(
  number: string,
  ref: string | null,
  topic = "checking a plot",
): string {
  const text = `Hello HALISIA, I'd like help with ${topic}.${ref ? ` (ref: ${ref})` : ""}`;
  return `https://wa.me/${number}?text=${encodeURIComponent(text)}`;
}

/* ---------------- tags ---------------- */

type TagWindow = Window & {
  fbq?: ((...a: unknown[]) => void) & {
    queue?: unknown[];
    loaded?: boolean;
    version?: string;
    callMethod?: (...a: unknown[]) => void;
  };
  _fbq?: unknown;
  dataLayer?: unknown[];
  gtag?: (...a: unknown[]) => void;
  _linkedin_partner_id?: string;
  _linkedin_data_partner_ids?: string[];
  lintrk?: ((...a: unknown[]) => void) & { q?: unknown[] };
};

function withWindow(fn: (w: TagWindow) => void) {
  if (typeof window === "undefined") return;
  fn(window as TagWindow);
}

function addScript(w: TagWindow, src: string) {
  const s = w.document.createElement("script");
  s.async = true;
  s.src = src;
  w.document.head.appendChild(s);
}

let loaded = false;
export function tagsLoaded() {
  return loaded;
}

/** Load the configured tags. Does nothing without consent or IDs. */
export function loadTags(c: MarketingConfig = marketingConfig): void {
  withWindow((w) => {
    if (loaded || !readConsent()?.marketing || !hasAnyTag(c)) return;
    loaded = true;

    if (c.metaPixelId) {
      if (!w.fbq) {
        // Meta's own stub: queue until fbevents.js sets callMethod, then pass through.
        const f = function (...args: unknown[]) {
          if (f.callMethod) f.callMethod(...args);
          else (f.queue = f.queue ?? []).push(args);
        } as NonNullable<TagWindow["fbq"]>;
        f.queue = [];
        f.loaded = true;
        f.version = "2.0";
        w.fbq = f;
        w._fbq = f;
        addScript(w, "https://connect.facebook.net/en_US/fbevents.js");
      }
      w.fbq("set", "autoConfig", false, c.metaPixelId);
      w.fbq("init", c.metaPixelId);
      w.fbq("track", "PageView");
    }

    if (c.googleTagIds.length) {
      w.dataLayer = w.dataLayer ?? [];
      const dl = w.dataLayer;
      w.gtag = function () {
        // gtag.js reads the arguments object itself, not an array.
        // eslint-disable-next-line prefer-rest-params
        dl.push(arguments);
      };
      w.gtag("consent", "default", {
        ad_storage: "granted",
        ad_user_data: "granted",
        ad_personalization: "granted",
        analytics_storage: "granted",
      });
      w.gtag("js", new Date());
      for (const id of c.googleTagIds) w.gtag("config", id, { page_location: pageAddress(w) });
      addScript(w, `https://www.googletagmanager.com/gtag/js?id=${c.googleTagIds[0]}`);
    }

    if (c.linkedinPartnerId) {
      w._linkedin_partner_id = c.linkedinPartnerId;
      w._linkedin_data_partner_ids = [...(w._linkedin_data_partner_ids ?? []), c.linkedinPartnerId];
      if (!w.lintrk) {
        const l = function (...args: unknown[]) {
          (l.q = l.q ?? []).push(args);
        } as NonNullable<TagWindow["lintrk"]>;
        l.q = [];
        w.lintrk = l;
      }
      addScript(w, "https://snap.licdn.com/li.lms-analytics/insight.min.js");
    }
  });
}

/** The page address sent to Google, without the query string (searched places stay out). */
function pageAddress(w: TagWindow) {
  return `${w.location.origin}${w.location.pathname}`;
}

/** A route change in the single-page app. */
export function trackPageView(): void {
  withWindow((w) => {
    if (!loaded) return;
    w.fbq?.("track", "PageView");
    w.gtag?.("event", "page_view", { page_location: pageAddress(w) });
  });
}

export type MarketingEvent =
  | { name: "sign_up" }
  | { name: "lead"; method: "whatsapp" | "enquiry" | "scout" }
  | { name: "view_profile"; kind: "location" | "passport" };

/** Send one conversion to every loaded tag. Category words only, never personal data. */
export function track(e: MarketingEvent, c: MarketingConfig = marketingConfig): void {
  withWindow((w) => {
    if (!loaded) return;
    if (e.name === "sign_up") {
      w.fbq?.("track", "CompleteRegistration");
      w.gtag?.("event", "sign_up", { method: "email" });
      if (c.googleSignupSendTo) w.gtag?.("event", "conversion", { send_to: c.googleSignupSendTo });
      if (c.linkedinSignupConversionId)
        w.lintrk?.("track", { conversion_id: Number(c.linkedinSignupConversionId) });
    } else if (e.name === "lead") {
      w.fbq?.("track", e.method === "whatsapp" ? "Contact" : "Lead", {
        content_category: e.method,
      });
      w.gtag?.("event", "generate_lead", { method: e.method });
      if (c.googleLeadSendTo) w.gtag?.("event", "conversion", { send_to: c.googleLeadSendTo });
      if (c.linkedinLeadConversionId)
        w.lintrk?.("track", { conversion_id: Number(c.linkedinLeadConversionId) });
    } else {
      w.fbq?.("track", "ViewContent", { content_category: e.kind });
      w.gtag?.("event", "view_item", { item_category: e.kind });
    }
  });
}

/** Test hook. */
export function __resetForTests() {
  loaded = false;
  pending = null;
}
