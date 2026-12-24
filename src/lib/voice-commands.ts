/**
 * Voice and typed commands: words in, a place in the app out.
 *
 * Pure data and pure functions, so the matching runs on the device, costs
 * nothing, and is tested without a microphone. Anything it does not recognise
 * is passed to the assistant as a question. It never guesses a destination.
 *
 * English and Swahili are listed side by side because people in Kenya mix them
 * in one sentence.
 */

export type DoorKey = "find" | "buy" | "check" | "build" | "money" | "people";

export type Door = {
  key: DoorKey;
  /** One or two words a young child can say back. */
  label: string;
  sw: string;
  /** Read aloud, so the door works for someone who cannot read yet. */
  say: string;
  to: string;
};

/** The six doors: every journey in HALISIA starts behind one of these. */
export const DOORS: Door[] = [
  {
    key: "find",
    label: "Find",
    sw: "Tafuta",
    say: "Find a place on the map.",
    to: "/explore",
  },
  {
    key: "buy",
    label: "Buy",
    sw: "Nunua",
    say: "See land and homes for sale.",
    to: "/marketplace",
  },
  {
    key: "check",
    label: "Check",
    sw: "Kagua",
    say: "Read a title deed.",
    to: "/title-deed",
  },
  {
    key: "build",
    label: "Build",
    sw: "Jenga",
    say: "Put a house on your land.",
    to: "/plot-planner",
  },
  {
    key: "money",
    label: "Money",
    sw: "Pesa",
    say: "See what your money can buy.",
    to: "/budget",
  },
  {
    key: "people",
    label: "People",
    sw: "Watu",
    say: "Find a surveyor, a lawyer or a valuer.",
    to: "/connections",
  },
];

export type Destination = {
  to: string;
  label: string;
  /** Phrases that mean this page. Matched as whole words, longest first. */
  phrases: string[];
  member?: boolean;
};

export const DESTINATIONS: Destination[] = [
  { to: "/", label: "Home", phrases: ["home", "go home", "start", "nyumbani", "mwanzo"] },
  {
    to: "/explore",
    label: "Explore map",
    phrases: ["map", "the map", "explore", "find", "tafuta", "ramani"],
  },
  {
    to: "/marketplace",
    label: "Buy land",
    phrases: [
      "buy",
      "buy land",
      "buy a plot",
      "marketplace",
      "land for sale",
      "plots for sale",
      "nunua",
      "nunua shamba",
      "nunua ploti",
      "soko",
    ],
  },
  {
    to: "/title-deed",
    label: "Title deed",
    phrases: [
      "check",
      "title",
      "title deed",
      "read a deed",
      "read my deed",
      "check my title",
      "hati",
      "hati miliki",
      "kagua",
      "kagua hati",
    ],
  },
  {
    to: "/plot-planner",
    label: "Plan a house on my plot",
    phrases: [
      "build",
      "plan a house",
      "plan my house",
      "build a house",
      "house on my plot",
      "jenga",
      "jenga nyumba",
      "panga nyumba",
    ],
  },
  {
    to: "/build-cost",
    label: "How much to build?",
    phrases: [
      "build cost",
      "building cost",
      "cost to build",
      "how much to build",
      "how much does it cost to build",
      "gharama ya ujenzi",
      "gharama ya kujenga",
    ],
  },
  {
    to: "/budget",
    label: "What can my budget buy?",
    phrases: ["money", "budget", "my budget", "what can i afford", "pesa", "bajeti"],
  },
  {
    to: "/connections",
    label: "Find experts",
    phrases: [
      "people",
      "expert",
      "experts",
      "surveyor",
      "find a surveyor",
      "lawyer",
      "find a lawyer",
      "advocate",
      "valuer",
      "watu",
      "wataalamu",
      "wakili",
      "mpima ardhi",
    ],
  },
  {
    to: "/land-transfer",
    label: "Land transfer costs",
    phrases: ["stamp duty", "transfer cost", "transfer costs", "land transfer", "ada ya uhamisho"],
  },
  {
    to: "/compare-locations",
    label: "Compare places",
    phrases: ["compare", "compare places", "compare locations", "linganisha"],
  },
  { to: "/compare", label: "Compare counties", phrases: ["compare counties", "linganisha kaunti"] },
  {
    to: "/spatial",
    label: "AR / VR land view",
    phrases: ["ar", "vr", "augmented reality", "virtual reality", "walk the land"],
  },
  {
    to: "/neighbourhood-3d",
    label: "3D neighbourhood",
    phrases: ["3d neighbourhood", "3d neighborhood", "3d area", "mtaa"],
  },
  { to: "/design-studio", label: "3D Design Studio", phrases: ["design studio", "3d design"] },
  { to: "/model-lab", label: "3D Model Lab", phrases: ["model lab", "3d model", "shadows"] },
  {
    to: "/pulse",
    label: "Land news",
    phrases: ["news", "land news", "pulse", "habari", "habari za ardhi"],
  },
  { to: "/pricing", label: "Prices", phrases: ["prices", "pricing", "plans", "bei"] },
  {
    to: "/projects",
    label: "My projects",
    phrases: ["my projects", "projects", "my project", "miradi", "miradi yangu"],
    member: true,
  },
  {
    to: "/reports",
    label: "My reports",
    phrases: ["my reports", "reports", "ripoti", "ripoti zangu"],
    member: true,
  },
  { to: "/saved", label: "My saved", phrases: ["saved", "my saved"], member: true },
  {
    to: "/financing",
    label: "Get financing",
    phrases: ["loan", "financing", "mortgage", "get a loan", "mkopo"],
    member: true,
  },
  {
    to: "/sell/new",
    label: "Sell land",
    phrases: ["sell", "sell land", "sell my land", "uza", "uza shamba"],
    member: true,
  },
  {
    to: "/rentals",
    label: "Rentals",
    phrases: ["rent", "rentals", "house to rent", "kodi", "kukodisha"],
    member: true,
  },
];

export type Command =
  | { kind: "go"; to: string; label: string; member: boolean }
  | { kind: "search"; to: "/explore" | "/marketplace"; q: string }
  | { kind: "back" }
  | { kind: "read" }
  | { kind: "quiet" }
  | { kind: "help" }
  | { kind: "ask"; text: string }
  | { kind: "none" };

/** Lower case, no punctuation except the comma and dot that coordinates need. */
export function normalise(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[’']/g, "")
    .replace(/[?!;:"]/g, " ")
    .replace(/[.,](?!\s*-?\d)/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Openers that carry no meaning: "please", "hey Halisia", "I want to". */
const LEAD =
  /^(?:(?:hey|hi|hello|ok|okay|habari|please|tafadhali|halisia|can you|could you|i want to|i would like to|i need to|id like to|lets|nataka|naomba)\s+)+/;

const OPEN =
  /^(?:open|go to|go|take me to|bring up|show me|show|fungua|nenda|nipeleke|nionyeshe)\s+(?:the\s+)?/;

const FIND =
  /^(?:find|search for|search|look for|where is|take me to|go to|fly to|show me|tafuta|nipeleke|nionyeshe|iko wapi)\s+(.+)$/;

const FOR_SALE =
  /^(?:(?:find|show me|show|search for|buy|see|tafuta|nunua|nionyeshe)\s+)?(?:me\s+)?(?:some\s+)?(?:a\s+)?(?:land|plots?|homes?|houses?|shamba|ploti|nyumba)\s+(?:for sale\s+)?(?:in|at|near|around|huko|katika)\s+(.+)$/;

const QUESTION =
  /^(?:what|why|how|when|who|which|is|are|does|do|can|should|will|nini|kwa nini|je|vipi|lini|nani)\b/;

function destinationFor(text: string): Destination | null {
  for (const d of DESTINATIONS) if (d.phrases.includes(text)) return d;
  return null;
}

const go = (d: Destination): Command => ({
  kind: "go",
  to: d.to,
  label: d.label,
  member: d.member ?? false,
});

export function parseCommand(raw: string): Command {
  const said = normalise(raw);
  if (!said) return { kind: "none" };
  const text = said.replace(LEAD, "").trim() || said;

  if (/^(?:help|what can i say|what can you do|msaada|nisaidie)$/.test(text))
    return { kind: "help" };
  if (/^(?:go back|back|rudi|rudi nyuma)$/.test(text)) return { kind: "back" };
  if (/^(?:stop|be quiet|quiet|stop reading|nyamaza|acha|simama)$/.test(text))
    return { kind: "quiet" };
  if (
    /^(?:read|read this|read it|read to me|read the page|read this page|soma|nisomee)$/.test(text)
  )
    return { kind: "read" };

  // The whole sentence, then the sentence without "open" or "show me".
  const exact = destinationFor(text) ?? destinationFor(text.replace(OPEN, "").trim());
  if (exact) return go(exact);

  const sale = text.match(FOR_SALE);
  if (sale) return { kind: "search", to: "/marketplace", q: sale[1].trim() };

  if (/^-?\d{1,2}(?:\.\d+)?\s*,\s*-?\d{1,3}(?:\.\d+)?$/.test(text))
    return { kind: "search", to: "/explore", q: text };

  const find = text.match(FIND);
  if (find) return { kind: "search", to: "/explore", q: find[1].replace(/^the\s+/, "").trim() };

  // A real question goes to the assistant even when it names a page's subject:
  // "how much is stamp duty on a gift" wants an answer, not a calculator.
  if (QUESTION.test(text) || text.split(" ").length > 4) return { kind: "ask", text: raw.trim() };

  // One to four words that are not a page: a place name, most likely.
  return { kind: "search", to: "/explore", q: text };
}

/** A short map of the app for the assistant, so answers can name a real page. */
export function appMapForAssistant(): string {
  return DESTINATIONS.filter((d) => d.to !== "/")
    .map((d) => `${d.label} (${d.to})`)
    .join("; ");
}
