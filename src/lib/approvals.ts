/**
 * Approvals a Kenyan building project usually needs, with the documents each
 * one typically asks for, and an indicative NEMA screening.
 *
 * Pure data and functions. General guidance only: requirements differ by
 * county and change over time, and the named authority decides. HALISIA
 * records progress; it does not file applications.
 */
import type { TaskStatus } from "@/lib/journey";

export type ApprovalStatus =
  | "not_started"
  | "preparing"
  | "submitted"
  | "queried"
  | "approved"
  | "rejected"
  | "not_required";

export const APPROVAL_STATUSES: Array<{ value: ApprovalStatus; label: string }> = [
  { value: "not_started", label: "Not started" },
  { value: "preparing", label: "Preparing documents" },
  { value: "submitted", label: "Submitted" },
  { value: "queried", label: "Queried / changes asked" },
  { value: "approved", label: "Approved" },
  { value: "rejected", label: "Rejected" },
  { value: "not_required", label: "Not required" },
];

export type ApprovalDoc = { key: string; label: string };

export type ApprovalKind = {
  key: string;
  title: string;
  authority: string;
  what: string;
  /** Journey step this approval closes. */
  stepKey: string;
  /** Usually needs these approvals first. */
  after: string[];
  docs: ApprovalDoc[];
  optional?: boolean;
};

export const APPROVAL_KINDS: ApprovalKind[] = [
  {
    key: "planning",
    title: "Planning permission / change of user",
    authority: "County physical planning department",
    what: "Needed when the intended use or density differs from what the zoning allows.",
    stepKey: "approvals_planning",
    after: [],
    optional: true,
    docs: [
      { key: "title", label: "Title deed or lease (copy)" },
      { key: "survey_map", label: "Survey plan or registry index map" },
      { key: "site_plan", label: "Site location plan" },
      { key: "planner_report", label: "Report by a registered physical planner" },
      { key: "rates", label: "Land rates clearance" },
    ],
  },
  {
    key: "eia",
    title: "NEMA environmental assessment",
    authority: "National Environment Management Authority (NEMA)",
    what: "A summary project report or a fuller study, depending on the project's risk category.",
    stepKey: "approvals_eia",
    after: [],
    docs: [
      { key: "title", label: "Proof of land ownership" },
      { key: "site_plan", label: "Site location plan" },
      { key: "project_description", label: "Project description and drawings" },
      { key: "expert", label: "NEMA-registered expert engaged" },
      { key: "consultation", label: "Public consultation record (if the category needs it)" },
    ],
  },
  {
    key: "building_permit",
    title: "County building permit",
    authority: "County government (development approvals)",
    what: "Approval of the architectural and structural drawings before building starts.",
    stepKey: "approvals_building_permit",
    after: ["planning", "eia"],
    docs: [
      { key: "title", label: "Title deed or lease (copy)" },
      { key: "arch_drawings", label: "Architectural drawings by a registered architect" },
      {
        key: "struct_drawings",
        label: "Structural drawings and calculations by a registered engineer",
      },
      { key: "survey_map", label: "Survey plan" },
      { key: "rates", label: "Land rates clearance" },
      { key: "nema", label: "NEMA licence or decision" },
    ],
  },
  {
    key: "nca",
    title: "NCA project registration",
    authority: "National Construction Authority (NCA)",
    what: "The owner registers the works with NCA after awarding the contract; NCA states the registration is free.",
    stepKey: "approvals_nca",
    after: ["building_permit"],
    docs: [
      { key: "contract", label: "Signed contract or award letter" },
      { key: "contractor_cert", label: "Contractor's NCA registration certificate" },
      { key: "permit", label: "County building permit" },
      { key: "consultants", label: "Consultants' professional registration" },
    ],
  },
  {
    key: "fire",
    title: "Fire safety approval",
    authority: "County fire department",
    what: "Usually asked for on commercial, institutional and multi-storey buildings.",
    stepKey: "approvals_building_permit",
    after: [],
    optional: true,
    docs: [
      { key: "fire_plan", label: "Fire safety plan and drawings" },
      { key: "equipment", label: "Fire equipment schedule" },
    ],
  },
  {
    key: "occupation",
    title: "Occupation certificate",
    authority: "County government",
    what: "Confirms the finished building is fit to occupy.",
    stepKey: "handover_occupation",
    after: ["building_permit"],
    docs: [
      { key: "completion", label: "Practical completion certificate" },
      { key: "struct_cert", label: "Structural engineer's completion certificate" },
      { key: "as_built", label: "As-built drawings" },
      { key: "fire_cert", label: "Fire certificate (if required)" },
    ],
  },
];

const KIND_BY_KEY = new Map(APPROVAL_KINDS.map((k) => [k.key, k]));
export function approvalKind(key: string): ApprovalKind | undefined {
  return KIND_BY_KEY.get(key);
}

/** How an approval's status reads on its journey step. */
export function stepStatusFor(status: ApprovalStatus): TaskStatus | null {
  switch (status) {
    case "approved":
      return "done";
    case "not_required":
      return "skipped";
    case "submitted":
    case "queried":
      return "waiting";
    case "preparing":
    case "rejected":
      return "doing";
    default:
      return null;
  }
}

/**
 * Journey step statuses implied by the tracker. When two approvals share a
 * step (building permit and fire), the step is done only if both are closed.
 */
export function stepsFromApprovals(
  rows: ReadonlyArray<{ kind: string; status: ApprovalStatus }>,
): Map<string, TaskStatus> {
  const rank: Record<TaskStatus, number> = { doing: 0, waiting: 1, todo: 2, skipped: 3, done: 4 };
  const out = new Map<string, TaskStatus>();
  for (const r of rows) {
    const kind = approvalKind(r.kind);
    const s = stepStatusFor(r.status);
    if (!kind || !s) continue;
    const prev = out.get(kind.stepKey);
    // The least-finished approval decides the shared step.
    if (!prev || rank[s] < rank[prev]) out.set(kind.stepKey, s);
  }
  return out;
}

/** Approvals listed in `after` that are not yet approved or waived. */
export function blockedBy(
  kind: ApprovalKind,
  rows: ReadonlyArray<{ kind: string; status: ApprovalStatus }>,
): ApprovalKind[] {
  return kind.after
    .map((k) => approvalKind(k)!)
    .filter((dep) => {
      const r = rows.find((x) => x.kind === dep.key);
      if (!r) return !dep.optional;
      return r.status !== "approved" && r.status !== "not_required";
    });
}

// ---------------------------------------------------------------- EIA screening

export type BuildingUse =
  | "home"
  | "apartments"
  | "commercial"
  | "mixed"
  | "institutional"
  | "worship"
  | "industrial"
  | "agricultural";

export const BUILDING_USES: Array<{ value: BuildingUse; label: string }> = [
  { value: "home", label: "Single home" },
  { value: "apartments", label: "Apartments / housing units" },
  { value: "commercial", label: "Shops / offices" },
  { value: "mixed", label: "Mixed use" },
  { value: "institutional", label: "School, clinic or similar" },
  { value: "worship", label: "Place of worship" },
  { value: "industrial", label: "Industrial / factory" },
  { value: "agricultural", label: "Agricultural" },
];

export type ScreeningInput = {
  use: BuildingUse;
  units: number;
  /** Wetland, riparian reserve, forest, coastal zone or protected area on or next to the site. */
  sensitiveArea: boolean;
};

export type ScreeningResult = {
  category: "low" | "low_or_medium" | "high";
  report: string;
  reasons: string[];
};

/**
 * An indicative category from a few facts. It is a starting point for the
 * conversation with a NEMA-registered expert, who makes the real screening
 * against the current Second Schedule and regulations.
 */
export function screenEia(i: ScreeningInput): ScreeningResult {
  const reasons: string[] = [];
  let high = false;
  if (i.sensitiveArea) {
    high = true;
    reasons.push("Works in or beside a sensitive ecosystem are usually treated as high risk.");
  }
  if (i.use === "apartments" && i.units > 100) {
    high = true;
    reasons.push("Housing developments of more than 100 units have been classed as high risk.");
  }
  if (i.use === "industrial") {
    high = true;
    reasons.push("Industrial facilities often fall in the higher risk categories.");
  }
  if (high) {
    return {
      category: "high",
      report: "A full EIA study is likely.",
      reasons,
    };
  }
  if (i.use === "worship") {
    return {
      category: "low",
      report: "A summary project report is likely.",
      reasons: ["Places of worship are listed as low risk."],
    };
  }
  return {
    category: "low_or_medium",
    report: "A summary project report is likely; the expert confirms the category.",
    reasons: ["Nothing entered points to the high-risk list."],
  };
}

export const SCREENING_NOTE =
  "Indicative only. NEMA's project categories and report types were revised in 2019 and again in 2025; a NEMA-registered expert screens the project against the current rules.";
