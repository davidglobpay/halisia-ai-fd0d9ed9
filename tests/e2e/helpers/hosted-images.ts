import { readFileSync } from "node:fs";
import type { APIRequestContext } from "@playwright/test";

/**
 * Logos and county emblems are stored by Lovable and served from
 * `/__l5e/assets-v1/` on the published site only. A CI build has no such
 * files, so checks of the pictures themselves cannot run there. Point
 * PLAYWRIGHT_BASE_URL at the published site to run them.
 */
export const HOSTED_IMAGES_REASON =
  "Lovable-hosted images are served only on the published site, not in CI";

export async function hostedImagesAvailable(request: APIRequestContext) {
  const { url } = JSON.parse(
    readFileSync(
      new URL("../../../src/assets/brand/halisia-mark.png.asset.json", import.meta.url),
      "utf8",
    ),
  ) as { url: string };
  const res = await request.get(url).catch(() => null);
  return !!res?.ok() && /^image\//.test(res.headers()["content-type"] ?? "");
}
