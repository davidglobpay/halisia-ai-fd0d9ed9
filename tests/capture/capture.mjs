// Temporary marketing capture of the LIVE site (read-only browsing).
// Signed-in pages use a mocked demo session inside this browser only:
// every Supabase REST call for project data is answered locally with demo
// rows, and no write ever leaves the browser.
import { chromium } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";

const BASE = "https://halisia-ai.lovable.app";
const OUT = `capture-out`;
const SB = "https://nvcxhtdahzcpqijfxbsb.supabase.co";
const KARAMBA = { lat: -1.3197, lng: 36.7076 };
const SITE = `/model-lab?type=4br_masonry_stone&lat=-1.319700&lng=36.707600&area=1012`;
const log = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function shot(page, name, opts = {}) {
  await mkdir(`${OUT}/stills`, { recursive: true });
  try {
    await page.screenshot({ path: `${OUT}/stills/${name}.jpg`, type: "jpeg", quality: 88, ...opts });
    log.push({ shot: name, ok: true });
  } catch (e) {
    log.push({ shot: name, ok: false, err: String(e).slice(0, 300) });
  }
}

async function outline(page, name) {
  try {
    const o = await page.evaluate(() => {
      const t = (s) =>
        [...document.querySelectorAll(s)]
          .map((e) => e.innerText.trim().replace(/\s+/g, " "))
          .filter(Boolean)
          .slice(0, 60);
      return {
        url: location.href,
        title: document.title,
        h: t("h1,h2,h3"),
        buttons: t("button").slice(0, 50),
        height: document.documentElement.scrollHeight,
        testids: [...document.querySelectorAll("[data-testid]")].map((e) => e.getAttribute("data-testid")).slice(0, 150),
        text: document.body.innerText.replace(/\s+/g, " ").slice(0, 2500),
      };
    });
    await mkdir(`${OUT}/pages`, { recursive: true });
    await writeFile(`${OUT}/pages/${name}.json`, JSON.stringify(o, null, 1));
  } catch (e) {
    log.push({ outline: name, err: String(e).slice(0, 200) });
  }
}

async function go(page, path, wait = 6000) {
  try {
    await page.goto(BASE + path, { waitUntil: "domcontentloaded", timeout: 60000 });
  } catch (e) {
    log.push({ goto: path, err: String(e).slice(0, 200) });
  }
  await page.waitForLoadState("networkidle", { timeout: 20000 }).catch(() => {});
  await sleep(wait);
}

async function sections(page, name, max = 5) {
  const h = await page.evaluate(() => document.documentElement.scrollHeight).catch(() => 1080);
  const vh = page.viewportSize().height;
  const n = Math.min(max, Math.max(1, Math.ceil(h / vh)));
  for (let i = 0; i < n; i++) {
    await page.evaluate((y) => window.scrollTo(0, y), i * vh * 0.9).catch(() => {});
    await sleep(1200);
    await shot(page, `${name}-${i}`);
  }
  await page.evaluate(() => window.scrollTo(0, 0)).catch(() => {});
}

async function scrollBurst(page, name, { frames = 70, step = 22, start = 0, delay = 40 } = {}) {
  const dir = `${OUT}/frames/${name}`;
  await mkdir(dir, { recursive: true });
  for (let i = 0; i < frames; i++) {
    if (late()) break;
    await page.evaluate((y) => window.scrollTo(0, y), start + i * step).catch(() => {});
    await sleep(delay);
    await page
      .screenshot({ path: `${dir}/${String(i).padStart(4, "0")}.jpg`, type: "jpeg", quality: 80 })
      .catch(() => {});
  }
  log.push({ burst: name, frames });
}

async function bigCanvas(page) {
  return page.evaluate(() => {
    let best = null;
    for (const c of document.querySelectorAll("canvas")) {
      const r = c.getBoundingClientRect();
      if (r.width * r.height > (best ? best.w * best.h : 0) && r.width > 200)
        best = { x: r.x, y: r.y, w: r.width, h: r.height };
    }
    return best;
  });
}

async function orbitBurst(page, name, { frames = 48, dx = 14, dy = 0, delay = 120 } = {}) {
  const c = await bigCanvas(page).catch(() => null);
  if (!c) return log.push({ burst: name, err: "no canvas" });
  const dir = `${OUT}/frames/${name}`;
  await mkdir(dir, { recursive: true });
  let x = c.x + c.w / 2;
  let y = c.y + c.h / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (let i = 0; i < frames; i++) {
    if (late()) break;
    x += dx;
    y += dy;
    await page.mouse.move(x, y, { steps: 2 });
    await sleep(delay);
    await page
      .screenshot({ path: `${dir}/${String(i).padStart(4, "0")}.jpg`, type: "jpeg", quality: 80 })
      .catch(() => {});
  }
  await page.mouse.up();
  log.push({ burst: name, frames });
}

async function click(page, sel, wait = 2500) {
  try {
    await page.locator(sel).first().click({ timeout: 8000 });
    await sleep(wait);
    return true;
  } catch (e) {
    log.push({ click: sel, err: String(e).slice(0, 160) });
    return false;
  }
}

// ---------------------------------------------------------------- demo data
const UID = "0d3e0000-0000-4000-8000-000000000001";
const PID = "0d3e0000-0000-4000-8000-0000000000a1";
const now = "2026-12-01T08:00:00.000Z";
const base = { project_id: PID, created_by: UID, created_at: now, updated_at: now };
const demoProject = {
  id: PID,
  owner_id: UID,
  name: "Karen 4-bedroom family home (demo)",
  county: "Nairobi",
  latitude: KARAMBA.lat,
  longitude: KARAMBA.lng,
  location_key: "-1.3197,36.7076",
  parcel_id: null,
  property_id: null,
  boundary: null,
  stage: "build",
  notes: "Demo project for the product tour. Not a real parcel.",
  created_at: "2026-06-02T08:00:00.000Z",
  updated_at: now,
};
const doneSteps = [
  "land_pick_site", "land_passport", "land_compare", "land_site_visit",
  "acquire_official_search", "acquire_survey", "acquire_valuation", "acquire_agreement", "acquire_lcb", "acquire_stamp_duty",
  "finance_budget", "finance_apply", "finance_offer", "team_match", "team_appoint",
  "design_concept", "design_site_plan", "design_walkthrough", "design_drawings", "design_structural",
  "approvals_planning", "approvals_eia", "approvals_building_permit", "approvals_nca",
  "costing_estimate", "costing_boq", "tender_bids", "tender_select", "tender_contract",
  "supply_schedule", "supply_quotes",
];
const tasks = doneSteps.map((k, i) => ({
  ...base, id: `0d3e0000-0000-4000-8000-1000000000${String(i).padStart(2, "0")}`,
  step_key: k, title: null, status: "done", due_on: null, owner_note: null, notes: null, completed_at: now,
}));
const appr = (i, kind, status, authority, ref, sub, dec) => ({
  ...base, id: `0d3e0000-0000-4000-8000-20000000000${i}`, kind, status, authority, reference_no: ref,
  submitted_on: sub, decided_on: dec, expires_on: null, documents_ready: {}, screening: null, notes: null,
});
const approvals = [
  appr(1, "planning", "approved", "Nairobi City County – Planning", "DEMO-PL-0412", "2026-07-02", "2026-07-30"),
  appr(2, "eia", "approved", "NEMA", "DEMO-EIA-2219", "2026-07-05", "2026-08-12"),
  appr(3, "building_permit", "approved", "Nairobi City County – Building", "DEMO-BP-0977", "2026-08-14", "2026-09-03"),
  appr(4, "nca", "approved", "National Construction Authority", "DEMO-NCA-5531", "2026-09-04", "2026-09-10"),
  appr(5, "fire", "submitted", "County Fire Department", "DEMO-FS-118", "2026-11-20", null),
  appr(6, "occupation", "not_started", "Nairobi City County", null, null, null),
];
const CID = "0d3e0000-0000-4000-8000-300000000001";
const contracts = [{
  ...base, id: CID, bid_request_id: null, bid_proposal_id: null, contractor_name: "Demo Builders Ltd",
  contractor_nca_no: "DEMO-NCA4", scope: "Full build of 4-bedroom masonry home, 248 m²", contract_sum_kes: 18450000,
  retention_pct: 10, status: "active", signed_on: "2026-09-15", start_on: "2026-09-22", completion_on: "2027-06-30",
  defects_end_on: "2027-12-30", notes: null,
}];
const ms = [
  ["Mobilisation & setting out", 5, "paid", 100],
  ["Foundations & ground slab", 15, "paid", 100],
  ["Walling to ring beam", 20, "certified", 100],
  ["Roof structure & covering", 15, "in_progress", 60],
  ["Plaster, plumbing & electrical first fix", 15, "planned", 0],
  ["Finishes, joinery & second fix", 20, "planned", 0],
  ["Practical completion", 10, "planned", 0],
].map(([title, share, status, prog], i) => ({
  ...base, id: `0d3e0000-0000-4000-8000-40000000000${i}`, contract_id: CID, seq: i + 1, title, share_pct: share,
  amount_kes: Math.round(18450000 * share / 100), status, progress_pct: prog, due_on: null,
  certified_on: status === "paid" || status === "certified" ? "2026-11-10" : null,
  paid_on: status === "paid" ? "2026-11-14" : null, notes: null,
}));
const logs = [
  ["2026-12-01", "progress", "Roof trusses on site, 60% fixed. 14 workers.", 14],
  ["2026-11-27", "inspection", "County inspector visited ring beam. Passed.", 9],
  ["2026-11-24", "delivery", "Mabati sheets and ridge caps delivered (demo).", 6],
  ["2026-11-20", "variation", "Owner asked for a larger kitchen window.", 10],
].map(([d, k, n, w], i) => ({
  ...base, id: `0d3e0000-0000-4000-8000-50000000000${i}`, milestone_id: null, log_date: d, kind: k, note: n,
  workers: w, cost_change_kes: k === "variation" ? 38000 : null, closed: false, closed_on: null,
}));
const maintenance = [
  ["Gutters and downpipes clean", 6], ["Water tank clean", 12], ["Exterior repaint", 60], ["Septic / biodigester check", 12],
].map(([item, m], i) => ({
  ...base, id: `0d3e0000-0000-4000-8000-60000000000${i}`, item, interval_months: m, last_done_on: null, provider: null, notes: null,
}));
const BID = "0d3e0000-0000-4000-8000-700000000001";
const tables = {
  projects: [demoProject],
  project_tasks: tasks,
  project_approvals: approvals,
  project_boqs: [],
  project_contracts: contracts,
  project_milestones: ms,
  project_site_logs: logs,
  project_maintenance: maintenance,
  saved_items: [],
  properties: [],
  financing_applications: [{ id: "0d3e0000-0000-4000-8000-800000000001", borrower_name: "Demo Owner", status: "approved", requested_amount: 12000000, project_id: PID }],
  bid_requests: [{ id: BID, title: "Main contractor – Karen home (demo)", status: "awarded", project_id: PID }],
  bid_proposals: [
    ["Demo Builders Ltd", 18450000, 280, "accepted"],
    ["Sample Construct Co", 19900000, 300, "declined"],
    ["Example Works", 17600000, 360, "declined"],
  ].map(([company_name, amount, timeline_days, status], i) => ({
    id: `0d3e0000-0000-4000-8000-90000000000${i}`, bid_request_id: BID, provider_id: UID, company_name, amount,
    currency: "KES", timeline_days, status, message: null, portfolio_url: null, contact_email: null, contact_phone: null,
    created_at: now, updated_at: now,
  })),
  resource_observations: [],
};

function b64url(o) {
  return Buffer.from(JSON.stringify(o)).toString("base64url");
}
const exp = Math.floor(Date.now() / 1000) + 3600 * 24 * 30;
const user = {
  id: UID, aud: "authenticated", role: "authenticated", email: "demo@example.com",
  app_metadata: { provider: "email" }, user_metadata: { full_name: "Demo Owner" },
  created_at: "2026-06-01T08:00:00Z", confirmed_at: "2026-06-01T08:00:00Z", email_confirmed_at: "2026-06-01T08:00:00Z",
};
const jwt = `${b64url({ alg: "HS256", typ: "JWT" })}.${b64url({ sub: UID, role: "authenticated", aud: "authenticated", exp, email: user.email })}.demo`;
const session = { access_token: jwt, refresh_token: "demo", token_type: "bearer", expires_in: 3600 * 24 * 30, expires_at: exp, user };

async function mockAuth(context) {
  await context.addInitScript(
    ([k, v]) => {
      try { localStorage.setItem(k, v); } catch {}
    },
    ["sb-nvcxhtdahzcpqijfxbsb-auth-token", JSON.stringify(session)],
  );
  await context.route(`${SB}/auth/v1/**`, (route) => {
    const u = route.request().url();
    if (u.includes("/user")) return route.fulfill({ json: user });
    if (u.includes("/token")) return route.fulfill({ json: session });
    return route.fulfill({ json: {} });
  });
  await context.route(`${SB}/rest/v1/**`, async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const table = url.pathname.replace("/rest/v1/", "").split("/")[0];
    const method = req.method();
    if (table === "rpc") {
      const fn = url.pathname.split("/").pop();
      return route.fulfill({ json: /active|member|editor/.test(fn) ? true : null });
    }
    if (method !== "GET" && method !== "HEAD") {
      // Never let a write leave the browser.
      return route.fulfill({ status: 201, json: [] });
    }
    if (table in tables) {
      let rows = tables[table];
      for (const [k, v] of url.searchParams) {
        if (v.startsWith("eq.") && rows.length && k in rows[0]) rows = rows.filter((r) => String(r[k]) === v.slice(3));
      }
      const single = (req.headers()["accept"] || "").includes("vnd.pgrst.object");
      if (single) return rows[0] ? route.fulfill({ json: rows[0] }) : route.fulfill({ status: 406, json: { code: "PGRST116", message: "0 rows" } });
      return route.fulfill({ json: rows, headers: { "content-range": `0-${Math.max(0, rows.length - 1)}/${rows.length}` } });
    }
    const h = { ...req.headers() };
    delete h["authorization"];
    return route.continue({ headers: h });
  });
}

// ---------------------------------------------------------------- run
const GROUP = process.env.GROUP || "all";
const DEADLINE = Date.now() + Number(process.env.BUDGET_MIN || 50) * 60000;
const late = () => Date.now() > DEADLINE;
async function quiet(context) {
  await context.addInitScript(() => {
    try {
      localStorage.setItem("halisia:navguide:v1:seen", String(Date.now()));
      for (const id of ["terrain-3d", "plot-planner", "globe", "site-viewer"])
        localStorage.setItem(`halisia:viewer-guide:${id}:seen`, "1");
      sessionStorage.setItem("halisia:globe-intro:v1", "1");
    } catch {}
  });
}
const browser = await chromium.launch({
  args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--enable-webgl"],
});
const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1, locale: "en-KE", timezoneId: "Africa/Nairobi" });
await quiet(ctx);
const page = await ctx.newPage();
page.on("pageerror", (e) => log.push({ pageerror: String(e).slice(0, 200), url: page.url() }));

const { lat, lng } = KARAMBA;
const publicPages = [
  ["home", "/", 9000],
  ["explore", "/explore", 9000],
  ["explore-karen", "/explore?q=Karen", 9000],
  ["passport", `/passport?lat=${lat}&lng=${lng}`, 14000],
  ["report", `/report?lat=${lat}&lng=${lng}`, 12000],
  ["title-deed", "/title-deed", 5000],
  ["land-transfer", "/land-transfer", 5000],
  ["compare-locations", "/compare-locations", 8000],
  ["compare", "/compare", 6000],
  ["marketplace", "/marketplace", 8000],
  ["connections", "/connections", 6000],
  ["budget", "/budget", 5000],
  ["build-cost", "/build-cost", 6000],
  ["design-studio", `/design-studio?lat=${lat}&lng=${lng}`, 12000],
  ["plot-planner", `/plot-planner?lat=${lat}&lng=${lng}`, 14000],
  ["spatial", "/spatial", 10000],
  ["pulse", "/pulse", 6000],
  ["county-nairobi", "/county/47", 8000],
  ["pricing", "/pricing", 4000],
];

if (GROUP === "A" || GROUP === "all") for (const [name, path, wait] of publicPages) {
  if (late()) break;
  await go(page, path, wait);
  await outline(page, name);
  await shot(page, name);
  await sections(page, name, name === "home" ? 9 : 5);
}

// Scroll footage for the video
if (GROUP === "B" || GROUP === "all") {
await go(page, "/", 9000);
await scrollBurst(page, "home-scroll", { frames: 90, step: 24 });
await go(page, `/passport?lat=${lat}&lng=${lng}`, 14000);
await scrollBurst(page, "passport-scroll", { frames: 80, step: 26 });
await go(page, "/marketplace", 8000);
await scrollBurst(page, "marketplace-scroll", { frames: 60, step: 24 });
await go(page, "/explore?q=Karen", 9000);
await scrollBurst(page, "explore-hold", { frames: 30, step: 0, delay: 150 });
}

// Design studio + plot planner 3D
if (GROUP === "D" || GROUP === "all") {
await go(page, `/design-studio?lat=${lat}&lng=${lng}`, 12000);
await orbitBurst(page, "design-orbit", { frames: 40, dx: 12 });
await go(page, `/plot-planner?lat=${lat}&lng=${lng}`, 14000);
await orbitBurst(page, "plot-orbit", { frames: 40, dx: 12 });
await shot(page, "plot-planner-orbited");
await sections(page, "plot-planner", 3);
}

// House-on-site viewer: exterior, orbit, night, inside, finishes, relief
if (GROUP === "C" || GROUP === "all") {
await go(page, SITE, 20000);
await outline(page, "site-viewer");
await shot(page, "site-exterior");
await orbitBurst(page, "site-orbit", { frames: 60, dx: 10, delay: 150 });
await shot(page, "site-exterior-2");
// time of day sweep
try {
  const slider = page.locator('input[type="range"][min="6"]').first();
  const dir = `${OUT}/frames/site-daycycle`;
  await mkdir(dir, { recursive: true });
  let i = 0;
  for (let h = 7; h <= 19; h += 0.5) {
    if (late()) break;
    await slider.evaluate((el, v) => {
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
      set.call(el, String(v));
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
    }, h);
    await sleep(500);
    await page.screenshot({ path: `${dir}/${String(i++).padStart(4, "0")}.jpg`, type: "jpeg", quality: 80 });
  }
  await shot(page, "site-dusk");
} catch (e) {
  log.push({ daycycle: String(e).slice(0, 200) });
}
await click(page, '[data-testid="site-lighting-mode-on"]', 3000);
await shot(page, "site-lighting-on");
await click(page, 'button:has-text("See inside")', 5000);
await shot(page, "site-inside");
await orbitBurst(page, "site-inside-orbit", { frames: 40, dx: 10, delay: 150 });
await shot(page, "site-inside-2");
await click(page, 'button:has-text("Put the roof back")', 3000);
for (const id of ["site-lighting", "site-photoreal", "site-simulations", "material-studio-canvas", "site-relief", "site-neighbours"]) {
  try {
    const el = page.locator(`[data-testid="${id}"]`).first();
    await el.scrollIntoViewIfNeeded({ timeout: 5000 });
    await sleep(2500);
    await shot(page, `site-panel-${id}`);
  } catch (e) {
    log.push({ panel: id, err: String(e).slice(0, 120) });
  }
}
await sections(page, "site-viewer", 8);
}

// Signed-in pages with the mocked demo session
if (GROUP === "E" || GROUP === "all") {
const actx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, locale: "en-KE", timezoneId: "Africa/Nairobi" });
await quiet(actx);
await mockAuth(actx);
const ap = await actx.newPage();
ap.on("pageerror", (e) => log.push({ pageerror: String(e).slice(0, 200), url: ap.url() }));
for (const [name, path, wait] of [
  ["dashboard", "/dashboard", 8000],
  ["projects", "/projects", 8000],
  ["project", `/project/${PID}`, 10000],
  ["financing", "/financing", 7000],
  ["pros", "/pros", 7000],
  ["rentals", "/rentals", 6000],
  ["seller-tools", "/seller-tools", 6000],
  ["sell-new", "/sell/new", 6000],
  ["saved", "/saved", 5000],
  ["reports", "/reports", 5000],
  ["scout", "/scout", 6000],
]) {
  await go(ap, path, wait);
  await outline(ap, `auth-${name}`);
  await shot(ap, `auth-${name}`);
  if (late()) break;
  await sections(ap, `auth-${name}`, name === "project" ? 12 : 4);
}
await go(ap, `/project/${PID}`, 10000);
await scrollBurst(ap, "project-scroll", { frames: 110, step: 30 });
}

// Phone views for the vertical cut
if (GROUP === "F" || GROUP === "all") {
const mctx = await browser.newContext({ viewport: { width: 430, height: 932 }, deviceScaleFactor: 2.5, isMobile: true, hasTouch: true, locale: "en-KE" });
await quiet(mctx);
const mp = await mctx.newPage();
for (const [name, path, wait] of [
  ["m-home", "/", 9000],
  ["m-passport", `/passport?lat=${lat}&lng=${lng}`, 14000],
  ["m-marketplace", "/marketplace", 8000],
  ["m-site", SITE, 20000],
  ["m-plot", `/plot-planner?lat=${lat}&lng=${lng}`, 14000],
]) {
  await go(mp, path, wait);
  await shot(mp, name);
  if (late()) break;
  await sections(mp, name, 4);
}
}

await mkdir(OUT, { recursive: true });
await writeFile(`${OUT}/log.json`, JSON.stringify(log, null, 1));
await browser.close();
console.log(JSON.stringify(log.filter((l) => !l.ok || l.err), null, 1));
