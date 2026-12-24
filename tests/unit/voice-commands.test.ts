import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { appMapForAssistant, DESTINATIONS, DOORS, parseCommand } from "@/lib/voice-commands";

const goesTo = (said: string) => {
  const c = parseCommand(said);
  return c.kind === "go" ? c.to : c.kind;
};

describe("voice commands", () => {
  it.each([
    ["Home", "/"],
    ["Open the map", "/explore"],
    ["Hey Halisia, buy land", "/marketplace"],
    ["Nataka nunua shamba", "/marketplace"],
    ["Check my title.", "/title-deed"],
    ["Fungua hati miliki", "/title-deed"],
    ["I want to build a house", "/plot-planner"],
    ["Jenga nyumba", "/plot-planner"],
    ["How much does it cost to build?", "/build-cost"],
    ["Show me land news", "/pulse"],
    ["Find a surveyor", "/connections"],
    ["My projects", "/projects"],
  ])("%s opens %s", (said, to) => expect(goesTo(said)).toBe(to));

  it("searches the map for a place", () => {
    expect(parseCommand("Take me to Ruiru")).toEqual({
      kind: "search",
      to: "/explore",
      q: "ruiru",
    });
    expect(parseCommand("Tafuta Naivasha")).toEqual({
      kind: "search",
      to: "/explore",
      q: "naivasha",
    });
    expect(parseCommand("Kilimani")).toEqual({ kind: "search", to: "/explore", q: "kilimani" });
  });

  it("keeps coordinates intact", () => {
    expect(parseCommand("-1.2864, 36.8172")).toEqual({
      kind: "search",
      to: "/explore",
      q: "-1.2864, 36.8172",
    });
  });

  it("searches listings when land is asked for in a place", () => {
    expect(parseCommand("Show me plots in Kitengela")).toEqual({
      kind: "search",
      to: "/marketplace",
      q: "kitengela",
    });
    expect(parseCommand("land for sale near Konza")).toEqual({
      kind: "search",
      to: "/marketplace",
      q: "konza",
    });
  });

  it("sends real questions to the assistant with the original words", () => {
    expect(parseCommand("Is Ruiru prone to flooding?")).toEqual({
      kind: "ask",
      text: "Is Ruiru prone to flooding?",
    });
  });

  it("handles page controls and silence", () => {
    expect(parseCommand("Rudi nyuma").kind).toBe("back");
    expect(parseCommand("Read this page").kind).toBe("read");
    expect(parseCommand("Nyamaza").kind).toBe("quiet");
    expect(parseCommand("What can I say?").kind).toBe("help");
    expect(parseCommand("  ").kind).toBe("none");
  });

  it("points only at pages that exist", () => {
    const has = (to: string) =>
      ["src/routes", "src/routes/_authenticated"].some((dir) =>
        [`${to}.tsx`, `${to}.index.tsx`].some((f) =>
          existsSync(resolve(process.cwd(), dir, f.slice(1).replace(/\//g, "."))),
        ),
      );
    for (const d of DESTINATIONS) if (d.to !== "/") expect(has(d.to), d.to).toBe(true);
    for (const d of DOORS) expect(has(d.to), d.to).toBe(true);
  });

  it("never lists one phrase under two pages", () => {
    const all = DESTINATIONS.flatMap((d) => d.phrases);
    expect(new Set(all).size).toBe(all.length);
  });

  it("gives the assistant a map of the app", () => {
    expect(appMapForAssistant()).toContain("Title deed (/title-deed)");
  });
});
