import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ATTRIBUTION_KEY,
  CONSENT_KEY,
  __resetForTests,
  campaignRef,
  hasAnyTag,
  loadTags,
  parseAttribution,
  readConsent,
  readMarketingConfig,
  saveConsent,
  tagsLoaded,
  track,
  whatsappLink,
} from "@/lib/marketing";

const CFG = readMarketingConfig({
  VITE_META_PIXEL_ID: "123456",
  VITE_GOOGLE_TAG_IDS: "G-ABC123, AW-999, junk",
  VITE_GOOGLE_ADS_LEAD_SEND_TO: "AW-999/lead",
  VITE_LINKEDIN_PARTNER_ID: "777",
  VITE_WHATSAPP_NUMBER: "+254 700 000 000",
});

type W = Window & {
  fbq?: ((...a: unknown[]) => void) & { queue?: unknown[][] };
  dataLayer?: IArguments[];
  lintrk?: unknown;
};
const w = () => window as W;
const scripts = () => [...document.head.querySelectorAll("script")].map((s) => s.src);

beforeEach(() => {
  localStorage.clear();
  document.head.innerHTML = "";
  delete w().fbq;
  delete w().dataLayer;
  delete w().lintrk;
  __resetForTests();
});
afterEach(() => vi.restoreAllMocks());

describe("config", () => {
  it("keeps only valid Google IDs and normalises the WhatsApp number", () => {
    expect(CFG.googleTagIds).toEqual(["G-ABC123", "AW-999"]);
    expect(CFG.whatsappNumber).toBe("254700000000");
    expect(hasAnyTag(CFG)).toBe(true);
  });
  it("is fully off with no IDs", () => {
    const off = readMarketingConfig({});
    expect(hasAnyTag(off)).toBe(false);
    expect(off.whatsappNumber).toBeUndefined();
  });
});

describe("consent gate", () => {
  it("loads nothing before consent", () => {
    loadTags(CFG);
    expect(tagsLoaded()).toBe(false);
    expect(scripts()).toEqual([]);
  });
  it("loads nothing after No thanks", () => {
    saveConsent(false);
    loadTags(CFG);
    expect(readConsent()?.marketing).toBe(false);
    expect(scripts()).toEqual([]);
  });
  it("loads Meta, Google and LinkedIn after Accept, with Meta autoConfig off", () => {
    localStorage.setItem(
      CONSENT_KEY,
      JSON.stringify({ marketing: true, at: "2026-12-04T00:00:00Z" }),
    );
    loadTags(CFG);
    const s = scripts().join(" ");
    expect(s).toContain("connect.facebook.net");
    expect(s).toContain("googletagmanager.com/gtag/js?id=G-ABC123");
    expect(s).toContain("snap.licdn.com");
    expect(w().fbq?.queue?.[0]).toEqual(["set", "autoConfig", false, "123456"]);
  });
});

describe("events", () => {
  it("send category words only, never personal data", () => {
    localStorage.setItem(CONSENT_KEY, JSON.stringify({ marketing: true, at: "x" }));
    loadTags(CFG);
    track({ name: "lead", method: "whatsapp" }, CFG);
    const meta = JSON.stringify(w().fbq?.queue);
    const google = JSON.stringify((w().dataLayer ?? []).map((a) => [...a]));
    expect(meta).toContain('["track","Contact",{"content_category":"whatsapp"}]');
    expect(google).toContain('"send_to":"AW-999/lead"');
    expect(meta + google).not.toMatch(/@|\+254|lat|lng/);
  });
  it("do nothing without consent", () => {
    track({ name: "sign_up" }, CFG);
    expect(w().fbq).toBeUndefined();
  });
});

describe("campaign source", () => {
  it("reads UTM and click IDs from a landing URL", () => {
    const a = parseAttribution(
      "https://halisia.ai/explore?utm_source=meta&utm_campaign=diaspora-uk&fbclid=xyz&q=Karen",
      new Date("2026-12-04T10:00:00Z"),
    );
    expect(a).toMatchObject({
      utm_source: "meta",
      utm_campaign: "diaspora-uk",
      fbclid: "xyz",
      landing: "/explore",
    });
    expect(a).not.toHaveProperty("q");
    expect(parseAttribution("https://halisia.ai/explore?q=Karen")).toBeNull();
  });
  it("turns into a short ref for the WhatsApp message", () => {
    expect(
      campaignRef({ utm_source: "meta", utm_campaign: "diaspora uk", utm_content: "film-1" }),
    ).toBe("meta-diaspora_uk-film-1");
    expect(campaignRef({ gclid: "abc" })).toBe("google");
    expect(campaignRef(null)).toBeNull();
    const link = whatsappLink("254700000000", "meta-diaspora_uk");
    expect(link.startsWith("https://wa.me/254700000000?text=")).toBe(true);
    expect(decodeURIComponent(link)).toContain("(ref: meta-diaspora_uk)");
  });
  it("is stored only after consent", () => {
    expect(localStorage.getItem(ATTRIBUTION_KEY)).toBeNull();
  });
});
