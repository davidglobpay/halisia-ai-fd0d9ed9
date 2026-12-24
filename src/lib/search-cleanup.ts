/**
 * Route search middleware: keeps empty strings and NaN out of the address bar.
 * The route's validateSearch fills the same defaults back in when the page
 * reads its search, so pages see no difference; links just stay clean
 * (no "?lat=NaN&lng=NaN&ref=" when a page is opened from the menu).
 */
export function dropEmptySearch<T extends object>({
  search,
  next,
}: {
  search: T;
  next: (search: T) => T;
}): T {
  const out = next(search) as Record<string, unknown>;
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(out)) {
    if (v === "" || v === undefined || (typeof v === "number" && Number.isNaN(v))) continue;
    clean[k] = v;
  }
  return clean as T;
}
