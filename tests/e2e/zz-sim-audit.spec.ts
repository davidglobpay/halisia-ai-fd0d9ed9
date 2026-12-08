import { expect, test, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { muxMp4 } from "../../src/lib/mp4-mux";

// Temporary audit of the lighting studio and simulation exports.
const DIR = "test-results/sim-audit";
test.setTimeout(900_000);
test.use({ viewport: { width: 1366, height: 860 }, acceptDownloads: true });
const SITE = "/model-lab?type=4br_masonry_stone&lat=-1.319700&lng=36.707600&area=1012";

const sh = (cmd: string, args: string[]) => {
  try {
    return execFileSync(cmd, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  } catch (e) {
    const err = e as { stderr?: string; message: string };
    return `ERROR ${err.stderr ?? err.message}`.slice(0, 2000);
  }
};

async function save(name: string, data: unknown) {
  await mkdir(DIR, { recursive: true });
  await writeFile(`${DIR}/${name}.json`, JSON.stringify(data, null, 1));
}

test("H.264 encode in Chrome, muxed by HALISIA, checked by ffprobe and ffmpeg", async ({ page }) => {
  await page.goto("/");
  const enc = await page.evaluate(async () => {
    const sizes = [
      [1920, 1080],
      [3840, 2160],
      [1080, 1920],
      [1080, 1080],
      [4096, 2048],
    ];
    const support: Record<string, string | null> = {};
    const has = "VideoEncoder" in window;
    for (const [w, h] of sizes) {
      support[`${w}x${h}`] = null;
      if (!has) continue;
      for (const codec of ["avc1.640028", "avc1.640033", "avc1.640034", "avc1.4D0028", "avc1.420028", "avc1.42E01E"]) {
        const r = await VideoEncoder.isConfigSupported({ codec, width: w, height: h, bitrate: 8e6, framerate: 30, avc: { format: "avc" } }).catch(() => ({ supported: false }));
        if (r.supported) {
          support[`${w}x${h}`] = codec;
          break;
        }
      }
    }
    if (!has) return { has, support };
    const W = 640, H = 320;
    const c = document.createElement("canvas");
    c.width = W;
    c.height = H;
    const g = c.getContext("2d")!;
    const chunks: { b64: string; key: boolean }[] = [];
    let desc = "";
    const b64 = (u: Uint8Array) => {
      let s = "";
      for (let i = 0; i < u.length; i++) s += String.fromCharCode(u[i]);
      return btoa(s);
    };
    let codec = "";
    for (const cd of ["avc1.640028", "avc1.4D0028", "avc1.420028", "avc1.42E01E"]) {
      const r = await VideoEncoder.isConfigSupported({ codec: cd, width: W, height: H, bitrate: 2e6, framerate: 30, avc: { format: "avc" } }).catch(() => ({ supported: false }));
      if (r.supported) { codec = cd; break; }
    }
    if (!codec) return { has, support, error: "no codec for 640x320" };
    const e = new VideoEncoder({
      output: (ch, meta) => {
        const d = meta?.decoderConfig?.description;
        if (d && !desc) desc = b64(new Uint8Array(d instanceof ArrayBuffer ? d : (d as ArrayBufferView).buffer));
        const u = new Uint8Array(ch.byteLength);
        ch.copyTo(u);
        chunks.push({ b64: b64(u), key: ch.type === "key" });
      },
      error: () => {},
    });
    e.configure({ codec, width: W, height: H, bitrate: 2e6, framerate: 30, latencyMode: "quality", avc: { format: "avc" } });
    for (let i = 0; i < 60; i++) {
      g.fillStyle = `hsl(${i * 6},70%,50%)`;
      g.fillRect(0, 0, W, H);
      g.fillStyle = "#fff";
      g.fillRect(i * 9, 100, 60, 60);
      const f = new VideoFrame(c, { timestamp: Math.round((i * 1e6) / 30), duration: Math.round(1e6 / 30) });
      e.encode(f, { keyFrame: i % 30 === 0 });
      f.close();
    }
    await e.flush();
    e.close();
    return { has, support, codec, desc, chunks };
  });
  const out: Record<string, unknown> = { has: enc.has, support: enc.support, codec: (enc as { codec?: string }).codec };
  if ("chunks" in enc && enc.chunks && enc.desc) {
    const samples = enc.chunks.map((c) => ({ data: new Uint8Array(Buffer.from(c.b64, "base64")), key: c.key }));
    const avcC = new Uint8Array(Buffer.from(enc.desc, "base64"));
    await mkdir(DIR, { recursive: true });
    for (const [name, spherical] of [["flat", false], ["vr360", true]] as const) {
      const f = `${DIR}/${name}.mp4`;
      await writeFile(f, muxMp4({ width: 640, height: 320, fps: 30, avcC, samples, spherical }));
      out[`${name}_probe`] = sh("ffprobe", ["-v", "error", "-show_streams", "-show_format", "-of", "json", f]);
      out[`${name}_decode`] = sh("ffmpeg", ["-v", "error", "-i", f, "-f", "null", "-"]) || "decoded with no errors";
      out[`${name}_frames`] = sh("ffprobe", ["-v", "error", "-count_frames", "-select_streams", "v:0", "-show_entries", "stream=nb_read_frames", "-of", "csv=p=0", f]).trim();
    }
    out.keyFrames = samples.filter((s) => s.key).length;
  } else out.error = (enc as { error?: string }).error ?? "no encoder";
  await save("mp4", out);
});

async function openSite(page: Page, errors: string[]) {
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`.slice(0, 300)));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text().slice(0, 300)));
  await page.goto(SITE, { timeout: 120_000 });
  await page.waitForLoadState("networkidle", { timeout: 45_000 }).catch(() => {});
  await expect(page.getByTestId("site-lighting")).toBeVisible({ timeout: 120_000 });
  await page.waitForTimeout(25_000);
}

test("lighting studio: layers, dimmers, colour", async ({ page }) => {
  const errors: string[] = [];
  const r: Record<string, unknown> = {};
  await openSite(page, errors);
  const shot = async (n: string) => {
    await page.waitForTimeout(3500);
    await page.locator("canvas").first().screenshot({ path: `${DIR}/${n}.png` });
  };
  r.panelText = (await page.getByTestId("site-lighting").innerText()).slice(0, 600);
  // Evening, roof off, lights on.
  await page.locator('input[type="range"][min="6"]').fill("19");
  await page.getByRole("button", { name: /see inside/i }).first().click();
  await page.getByTestId("site-lighting-mode-on").click();
  r.status = await page.getByTestId("site-lighting-status").innerText();
  await shot("light-01-night-warm-inside");
  await page.getByTestId("site-lighting-theme").selectOption("cinematic");
  await shot("light-02-cinematic");
  await page.getByTestId("site-lighting-theme").selectOption("daylight");
  await shot("light-03-daylight-5000K");
  await page.getByTestId("site-lighting-master").fill("2");
  await shot("light-04-brightness-200");
  await page.getByTestId("site-lighting-master").fill("0.3");
  await shot("light-05-brightness-30");
  await page.getByTestId("site-lighting-master").fill("1");
  for (const k of ["ambient", "direct", "task"]) await page.getByTestId(`site-lighting-${k}`).uncheck();
  await page.getByTestId("site-lighting-theme").selectOption("warm");
  await shot("light-06-feature-only");
  for (const k of ["ambient", "direct", "task"]) await page.getByTestId(`site-lighting-${k}`).check();
  await page.getByRole("button", { name: /put the roof back/i }).first().click();
  await shot("light-07-exterior-night");
  await page.getByTestId("site-lighting-mode-off").click();
  await shot("light-08-exterior-night-lights-off");
  r.panelAfter = (await page.getByTestId("site-lighting").innerText()).slice(0, 600);
  r.errors = [...new Set(errors)].slice(0, 20);
  await save("lighting", r);
});

test("downloads: interactive 3D page, USDZ, site pack PDF, film presets", async ({ page }) => {
  const errors: string[] = [];
  const r: Record<string, unknown> = {};
  await openSite(page, errors);
  const grab = async (click: () => Promise<void>, name: string) => {
    const [d] = await Promise.all([page.waitForEvent("download", { timeout: 180_000 }), click()]);
    const f = `${DIR}/${name}-${d.suggestedFilename()}`;
    await d.saveAs(f);
    const b = await readFile(f);
    return { file: d.suggestedFilename(), bytes: b.length, b };
  };
  try {
    const h = await grab(() => page.getByTestId("site-interactive-3d").click(), "interactive");
    const s = h.b.toString("utf8");
    r.interactive = {
      file: h.file,
      mb: +(h.bytes / 1e6).toFixed(2),
      modelViewer: s.includes("model-viewer"),
      arModes: s.includes('ar-modes="webxr scene-viewer quick-look"'),
      liveLink: /Open the live 3D/.test(s),
    };
    // Open it as a file and see the viewer load the model.
    const p2 = await page.context().newPage();
    await p2.goto(`file://${process.cwd()}/${DIR}/interactive-${h.file}`);
    await p2.waitForTimeout(15_000);
    r.interactiveLoaded = await p2.evaluate(() => {
      const mv = document.querySelector("model-viewer") as unknown as { loaded?: boolean; src?: string } | null;
      return { loaded: mv?.loaded ?? null, hasSrc: !!mv?.src };
    });
    await p2.screenshot({ path: `${DIR}/dl-01-interactive-page.png` });
    await p2.close();
  } catch (e) {
    r.interactiveError = String(e).slice(0, 300);
  }
  try {
    const u = await grab(() => page.getByTestId("site-usdz-download").click(), "usdz");
    r.usdz = { file: u.file, mb: +(u.bytes / 1e6).toFixed(2), zip: u.b.subarray(0, 2).toString() === "PK" };
  } catch (e) {
    r.usdzError = String(e).slice(0, 300);
  }
  try {
    const p = await grab(() => page.getByRole("button", { name: /site pack/i }).first().click(), "pack");
    const s = p.b.toString("latin1");
    r.pack = { file: p.file, mb: +(p.bytes / 1e6).toFixed(2), uriLink: /\/URI\s*\(https?:/.test(s), pages: (s.match(/\/Type\s*\/Page\b/g) ?? []).length };
  } catch (e) {
    r.packError = String(e).slice(0, 300);
  }
  r.presets = await page.getByTestId("site-film-presets").innerText();
  r.presetEnabled = await page.evaluate(() =>
    [...document.querySelectorAll('[data-testid^="site-film-"]')]
      .filter((b) => b.tagName === "BUTTON")
      .map((b) => `${b.getAttribute("data-testid")}: ${(b as HTMLButtonElement).disabled ? "disabled" : "enabled"}`),
  );
  // Real film export speed on this (software-rendered) machine: run the square film for a while.
  const sq = page.getByTestId("site-film-square");
  if (await sq.isEnabled()) {
    const t0 = Date.now();
    await sq.click();
    await page.waitForTimeout(90_000);
    r.squareProgressAfter90s = await page.getByTestId("site-simulations").innerText().then((t) => t.match(/Rendering[^\n]*/)?.[0] ?? t.slice(0, 200));
    await page.getByRole("button", { name: /^cancel$/i }).click().catch(() => {});
    await page.waitForTimeout(3000);
    r.afterCancel = (await page.getByTestId("site-simulations").innerText()).match(/Export cancelled\.|could not[^\n]*/)?.[0] ?? null;
    r.squareSeconds = Math.round((Date.now() - t0) / 1000);
    await page.locator("canvas").first().screenshot({ path: `${DIR}/dl-02-after-export-cancel.png` });
  }
  r.errors = [...new Set(errors)].slice(0, 20);
  await save("downloads", r);
});

test("film: short 360 and vertical exports through the app", async ({ page }) => {
  // Full-length films take too long on a software GPU; this checks that a real
  // export starts, reports progress and produces frames without errors.
  const errors: string[] = [];
  const r: Record<string, unknown> = {};
  await openSite(page, errors);
  for (const k of ["vr360", "vertical"]) {
    const b = page.getByTestId(`site-film-${k}`);
    r[`${k}Enabled`] = await b.isEnabled();
    if (!(await b.isEnabled())) continue;
    await b.click();
    await page.waitForTimeout(45_000);
    r[`${k}Progress`] = await page.getByTestId("site-simulations").innerText().then((t) => t.match(/Rendering[^\n]*/)?.[0] ?? t.slice(0, 200));
    // Capture what the export is drawing (the canvas is at export size).
    await page.locator("canvas").first().screenshot({ path: `${DIR}/film-${k}-frame.png` }).catch(() => {});
    await page.getByRole("button", { name: /^cancel$/i }).click().catch(() => {});
    await page.waitForTimeout(4000);
  }
  r.errors = [...new Set(errors)].slice(0, 20);
  await save("film", r);
});
