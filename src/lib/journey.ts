/**
 * The property journey: every step from finding land to managing the finished
 * building, in order, with the HALISIA tool or professional that handles it.
 *
 * Pure data and pure functions: no network, no database. The project page
 * combines these with the project's saved task rows and linked records.
 *
 * The Kenyan process notes are general guidance about what a step usually
 * involves. They are not legal, planning or financial advice, and the
 * authority named for each step makes the actual decision.
 */

export type TaskStatus = "todo" | "doing" | "waiting" | "done" | "skipped";

export const TASK_STATUSES: Array<{ value: TaskStatus; label: string }> = [
  { value: "todo", label: "To do" },
  { value: "doing", label: "In progress" },
  { value: "waiting", label: "Waiting on others" },
  { value: "done", label: "Done" },
  { value: "skipped", label: "Not needed" },
];

/** Facts about a project that let the app tick a step without being told. */
export type ProjectSignals = {
  hasPlace: boolean;
  savedReports: number;
  listings: number;
  financing: number;
  bids: number;
  /** A priced BOQ saved on the project. */
  boq?: number;
  /** Contracts recorded on the project. */
  contracts?: number;
  /** Contracts signed, under way or completed. */
  contractsSigned?: number;
  /** 1 when every contract stage is paid. */
  stagesPaid?: number;
  /** 1 when snags were logged and all are fixed. */
  snagsCleared?: number;
  /** 1 when every handover pack item is ticked. */
  handoverPack?: number;
  /** Items in the maintenance plan. */
  maintenancePlan?: number;
};

export type Detector = keyof ProjectSignals;

export type JourneyStep = {
  key: string;
  title: string;
  /** One line: what the step is and why it matters. */
  why: string;
  /** Who usually does it. */
  who?: string;
  /** In-app tool that handles it, if any. */
  tool?: { label: string; href: string };
  /** Ticked automatically when this project signal is present. */
  detect?: Detector;
  /** Optional steps never block the phase from counting as complete. */
  optional?: boolean;
};

export type JourneyPhase = {
  key: string;
  title: string;
  summary: string;
  steps: JourneyStep[];
};

export const JOURNEY: JourneyPhase[] = [
  {
    key: "land",
    title: "Land intelligence",
    summary: "Find a site and understand it before money moves.",
    steps: [
      {
        key: "land_pick_site",
        title: "Pin the site on the map",
        why: "Every later check, price and design is tied to this point.",
        tool: { label: "Explore", href: "/explore" },
        detect: "hasPlace",
      },
      {
        key: "land_passport",
        title: "Run the Land Passport and save it",
        why: "Terrain, flood, soil, access, services and prices in one report.",
        tool: { label: "Land Passport", href: "/passport" },
        detect: "savedReports",
      },
      {
        key: "land_compare",
        title: "Compare against other options",
        why: "Check the site against alternatives on the same measures.",
        tool: { label: "Compare locations", href: "/compare-locations" },
        optional: true,
      },
      {
        key: "land_site_visit",
        title: "Visit the site in person",
        why: "Confirm access, neighbours and beacons with your own eyes.",
        who: "You, or a HALISIA scout",
      },
    ],
  },
  {
    key: "acquire",
    title: "Due diligence & purchase",
    summary: "Prove the seller can sell, then transfer the title safely.",
    steps: [
      {
        key: "acquire_official_search",
        title: "Official search on the title",
        why: "Confirms the registered owner and any charges, cautions or restrictions.",
        who: "Advocate or buyer, at the Lands Registry / Ardhisasa",
        tool: { label: "Title deed search", href: "/title-deed" },
      },
      {
        key: "acquire_survey",
        title: "Verify beacons and boundaries",
        why: "Checks that the land on the ground matches the survey map.",
        who: "Licensed surveyor",
        tool: { label: "Find a surveyor", href: "/connections" },
      },
      {
        key: "acquire_valuation",
        title: "Independent valuation",
        why: "Needed by lenders and for stamp duty; protects against overpaying.",
        who: "Registered valuer",
        tool: { label: "Find a valuer", href: "/connections" },
      },
      {
        key: "acquire_agreement",
        title: "Sale agreement",
        why: "Sets price, deposit, completion terms and who pays which costs.",
        who: "Advocate",
      },
      {
        key: "acquire_lcb",
        title: "Land Control Board consent",
        why: "Usually required when the land is agricultural.",
        who: "Land Control Board",
        optional: true,
      },
      {
        key: "acquire_stamp_duty",
        title: "Pay stamp duty and register the transfer",
        why: "Ownership passes only once the transfer is registered.",
        who: "Advocate, KRA and the Lands Registry",
        tool: { label: "Transfer cost guide", href: "/land-transfer" },
      },
    ],
  },
  {
    key: "finance",
    title: "Financing",
    summary: "Know the budget and secure the money for land and build.",
    steps: [
      {
        key: "finance_budget",
        title: "Set the budget",
        why: "Land, fees, build, furnishing and a contingency in one plan.",
        tool: { label: "Budget planner", href: "/budget" },
      },
      {
        key: "finance_apply",
        title: "Prepare a financing application",
        why: "A lender-ready summary with your documents in the vault.",
        who: "Bank, SACCO or financial adviser",
        tool: { label: "Financing", href: "/financing" },
        detect: "financing",
      },
      {
        key: "finance_offer",
        title: "Accept a loan offer",
        why: "Agree rate, term, drawdown stages and security.",
        who: "Lender and your advocate",
        optional: true,
      },
    ],
  },
  {
    key: "team",
    title: "Professional team",
    summary: "Appoint the people who design, approve and supervise the build.",
    steps: [
      {
        key: "team_match",
        title: "Match a team to the project",
        why: "Architect, engineer, quantity surveyor and others for this project type.",
        tool: { label: "Connections", href: "/connections" },
      },
      {
        key: "team_appoint",
        title: "Appoint the architect and engineer",
        why: "Agree scope and fees in writing before design starts.",
        who: "Registered architect and structural engineer",
      },
    ],
  },
  {
    key: "design",
    title: "Architectural & structural design",
    summary: "Turn the brief into drawings that can be approved and built.",
    steps: [
      {
        key: "design_concept",
        title: "Explore concepts and massing",
        why: "Try layouts, sizes and styles on the real plot before paying for drawings.",
        tool: { label: "Design Studio", href: "/design-studio" },
      },
      {
        key: "design_site_plan",
        title: "Plan the plot",
        why: "Setbacks, access, parking and where the building sits.",
        tool: { label: "Plot planner", href: "/plot-planner" },
      },
      {
        key: "design_walkthrough",
        title: "Walk through the design in 3D, AR or VR",
        why: "Catch problems while they are still cheap to change.",
        tool: { label: "Model Lab", href: "/model-lab" },
        optional: true,
      },
      {
        key: "design_drawings",
        title: "Architectural drawings",
        why: "Plans, sections and elevations for approval and tender.",
        who: "Registered architect",
      },
      {
        key: "design_structural",
        title: "Structural design and calculations",
        why: "Foundations and frame sized for the soil and loads.",
        who: "Registered structural engineer",
      },
    ],
  },
  {
    key: "approvals",
    title: "Government approvals & EIA",
    summary: "Get the permits that make the build legal.",
    steps: [
      {
        key: "approvals_planning",
        title: "Planning permission or change of user",
        why: "Needed when the use or density differs from the current zoning.",
        who: "County planning department",
        optional: true,
      },
      {
        key: "approvals_eia",
        title: "NEMA environmental assessment",
        why: "A project report or full study, depending on the project's risk level.",
        who: "NEMA-registered environmental expert",
      },
      {
        key: "approvals_building_permit",
        title: "County building permit",
        why: "Approval of the architectural and structural drawings.",
        who: "County government",
      },
      {
        key: "approvals_nca",
        title: "NCA project registration",
        why: "Registers the works and the contractor with the National Construction Authority.",
        who: "Contractor and NCA",
      },
    ],
  },
  {
    key: "costing",
    title: "Bill of quantities",
    summary: "Price every item before inviting contractors.",
    steps: [
      {
        key: "costing_estimate",
        title: "Early cost estimate",
        why: "A size-and-spec estimate from current Kenyan rates, saved on the project.",
        tool: { label: "Build cost calculator", href: "/build-cost" },
        detect: "boq",
      },
      {
        key: "costing_boq",
        title: "Full bill of quantities",
        why: "Itemised quantities and rates that every bid is compared against.",
        who: "Quantity surveyor",
      },
    ],
  },
  {
    key: "tender",
    title: "Contractor & contract",
    summary: "Choose a builder and sign a clear contract.",
    steps: [
      {
        key: "tender_bids",
        title: "Invite bids",
        why: "Several priced offers against the same scope.",
        tool: { label: "Professionals", href: "/pros" },
        detect: "bids",
      },
      {
        key: "tender_select",
        title: "Compare bids and choose a contractor",
        why: "Check NCA category, past work and the price against the BOQ.",
        who: "You and your quantity surveyor",
        detect: "contracts",
      },
      {
        key: "tender_contract",
        title: "Sign the building contract",
        why: "Scope, price, programme, payment stages and retention.",
        who: "Advocate or quantity surveyor",
        detect: "contractsSigned",
      },
    ],
  },
  {
    key: "supply",
    title: "Materials supply",
    summary: "Buy the right materials at the right time and price.",
    steps: [
      {
        key: "supply_schedule",
        title: "Materials schedule",
        why: "What is needed at each stage, from the BOQ.",
        who: "Quantity surveyor or contractor",
      },
      {
        key: "supply_quotes",
        title: "Supplier quotes and orders",
        why: "Compare prices and lock in delivery dates.",
        who: "Suppliers",
      },
    ],
  },
  {
    key: "build",
    title: "Construction",
    summary: "Build, inspect and pay by stage.",
    steps: [
      {
        key: "build_utilities",
        title: "Water and power connections",
        why: "Temporary supply for the site, then the permanent connection.",
        who: "Water company and Kenya Power",
      },
      {
        key: "build_foundation",
        title: "Foundations",
        why: "Inspect before concrete is poured; it cannot be checked later.",
        who: "Contractor, inspected by the engineer",
      },
      {
        key: "build_superstructure",
        title: "Walls, frame and roof",
        why: "The main structure, built to the approved drawings.",
        who: "Contractor",
      },
      {
        key: "build_finishes",
        title: "Services and finishes",
        why: "Plumbing, electrical, plaster, floors and paint.",
        who: "Contractor and specialists",
      },
      {
        key: "build_payments",
        title: "Pay certified stages",
        why: "Pay only for work the supervisor has certified.",
        who: "Quantity surveyor and lender",
        detect: "stagesPaid",
      },
    ],
  },
  {
    key: "furnish",
    title: "Furnish & decorate",
    summary: "Make it ready to live in, sell or let.",
    steps: [
      {
        key: "furnish_plan",
        title: "Interior plan",
        why: "Style, layout and a furnishing budget room by room.",
        who: "Interior designer",
        tool: { label: "Find an interior designer", href: "/connections" },
        optional: true,
      },
      {
        key: "furnish_install",
        title: "Furnish and decorate",
        why: "Buy, deliver and install.",
        optional: true,
      },
      {
        key: "furnish_landscape",
        title: "Landscaping",
        why: "Paving, planting, drainage and fencing.",
        who: "Landscape designer",
        optional: true,
      },
    ],
  },
  {
    key: "handover",
    title: "Handover",
    summary: "Receive the finished property with everything that proves it.",
    steps: [
      {
        key: "handover_snagging",
        title: "Snagging inspection",
        why: "List every defect for the contractor to fix before handover.",
        who: "You, architect and contractor",
        detect: "snagsCleared",
      },
      {
        key: "handover_occupation",
        title: "Occupation certificate",
        why: "The county confirms the building is fit to occupy.",
        who: "County government",
      },
      {
        key: "handover_pack",
        title: "Collect the handover pack",
        why: "As-built drawings, warranties, manuals, keys and certificates.",
        who: "Contractor",
        detect: "handoverPack",
      },
    ],
  },
  {
    key: "manage",
    title: "Manage & maintain",
    summary: "Live in it, let it or sell it, and keep it in good order.",
    steps: [
      {
        key: "manage_insure",
        title: "Insure the property",
        why: "Buildings cover from the day you take it over.",
        who: "Insurer",
      },
      {
        key: "manage_list",
        title: "List it to let or sell",
        why: "Reach tenants or buyers through the marketplace.",
        tool: { label: "List a property", href: "/sell/new" },
        detect: "listings",
        optional: true,
      },
      {
        key: "manage_tenants",
        title: "Tenants and rent",
        why: "Leases, rent collection and renewals.",
        who: "Property manager",
        tool: { label: "Rentals", href: "/rentals" },
        optional: true,
      },
      {
        key: "manage_maintenance",
        title: "Maintenance plan",
        why: "Routine servicing so small faults do not become big repairs.",
        who: "Property manager",
        detect: "maintenancePlan",
      },
    ],
  },
];

export const ALL_STEPS: JourneyStep[] = JOURNEY.flatMap((p) => p.steps);

const STEP_BY_KEY = new Map(ALL_STEPS.map((s) => [s.key, s]));
const PHASE_BY_STEP = new Map(JOURNEY.flatMap((p) => p.steps.map((s) => [s.key, p] as const)));

export function stepByKey(key: string): JourneyStep | undefined {
  return STEP_BY_KEY.get(key);
}

export function phaseOfStep(key: string): JourneyPhase | undefined {
  return PHASE_BY_STEP.get(key);
}

export type StepState = {
  step: JourneyStep;
  status: TaskStatus;
  /** True when the status comes from a project signal or tracker, not a saved choice. */
  detected: boolean;
  /** Where a detected status came from, e.g. "approvals tracker". */
  via?: string;
};

/**
 * The status of every step. A saved choice always wins; then a status from a
 * linked tracker (such as approvals); then a step whose signal is present
 * reads as done ("detected"); the rest are to do.
 */
export function resolveSteps(
  saved: ReadonlyMap<string, TaskStatus>,
  signals: ProjectSignals,
  linked?: { statuses: ReadonlyMap<string, TaskStatus>; via: string },
): Map<string, StepState> {
  const out = new Map<string, StepState>();
  for (const step of ALL_STEPS) {
    const own = saved.get(step.key);
    const fromTracker = linked?.statuses.get(step.key);
    if (own) {
      out.set(step.key, { step, status: own, detected: false });
    } else if (fromTracker) {
      out.set(step.key, { step, status: fromTracker, detected: true, via: linked!.via });
    } else if (step.detect && signalOn(signals, step.detect)) {
      out.set(step.key, { step, status: "done", detected: true });
    } else {
      out.set(step.key, { step, status: "todo", detected: false });
    }
  }
  return out;
}

function signalOn(signals: ProjectSignals, d: Detector): boolean {
  const v = signals[d];
  if (v == null) return false;
  return typeof v === "boolean" ? v : v > 0;
}

const closed = (s: TaskStatus) => s === "done" || s === "skipped";

export type PhaseProgress = {
  phase: JourneyPhase;
  done: number;
  total: number;
  complete: boolean;
  started: boolean;
};

/** Per phase: required steps closed out of required steps. */
export function phaseProgress(states: ReadonlyMap<string, StepState>): PhaseProgress[] {
  return JOURNEY.map((phase) => {
    const required = phase.steps.filter((s) => !s.optional);
    const done = required.filter((s) => closed(states.get(s.key)!.status)).length;
    const started = phase.steps.some((s) => states.get(s.key)!.status !== "todo");
    return { phase, done, total: required.length, complete: done === required.length, started };
  });
}

/** Share of all required steps closed, 0 to 1. */
export function overallProgress(states: ReadonlyMap<string, StepState>): number {
  const required = ALL_STEPS.filter((s) => !s.optional);
  const done = required.filter((s) => closed(states.get(s.key)!.status)).length;
  return required.length ? done / required.length : 0;
}

/** The first phase with an open required step; the last phase when all are complete. */
export function currentPhase(states: ReadonlyMap<string, StepState>): JourneyPhase {
  return phaseProgress(states).find((p) => !p.complete)?.phase ?? JOURNEY[JOURNEY.length - 1];
}

/**
 * What to do next: steps already in progress first, then open required steps
 * in journey order. Steps waiting on others are left out, since there is
 * nothing for the owner to do until they reply.
 */
export function nextSteps(states: ReadonlyMap<string, StepState>, limit = 3): StepState[] {
  const all = ALL_STEPS.map((s) => states.get(s.key)!);
  const doing = all.filter((s) => s.status === "doing");
  const open = all.filter((s) => s.status === "todo" && !s.step.optional);
  return [...doing, ...open].slice(0, limit);
}
