import {
  AggregateImportCode,
  AggregateType,
  RuleProfile,
  RuleVerificationState,
} from "../types";

export const RULES_VERSION = "2026.1-provisional";

export const LAB_MASS_BALANCE_POLICY = {
  cautionThresholdPercent: 0.5,
  blockingThresholdPercent: 2.0,
  sourceLabel:
    "App Laboratory Quality Policy (<= 0.5% acceptable; > 0.5% to <= 2.0% caution; > 2.0% blocks assessment). Not an independent BIS clause.",
};

export const TEST_METHOD_REFERENCE = {
  name: "IS 2386 (Part I):1963",
  role: "Test Method Reference (Particle Size & Shape / Dry & Wet Sieving Procedure)",
  status:
    "Provisional — No authorised BIS PDF/standard text is bundled in this workspace; verify reaffirmed edition and sample-size clauses against an official BIS copy.",
};

export const GRADING_SPEC_REFERENCE = {
  name: "IS 383:2016",
  role: "Specification Reference (Coarse and Fine Aggregate for Concrete)",
  status:
    "Provisional — Existing app limit tables preserved pending official BIS IS 383:2016 + amendment verification.",
};

export const NEEDS_ENGINEERING_REVIEW: string[] = [
  "IS 383:2016 latest amendments (including Amendment 1/2) and exact Table numbers for Fine, Coarse, All-In, and Manufactured/Crushed Sand.",
  "Fine Aggregate Cl. 4.3 tolerance rule: verify whether the 5% allowance is cumulative across non-600 µm sieves or per-sieve, and confirm non-applicability at the coarse limit of Zone I and fine limit of Zone IV.",
  "Fine Aggregate (Manufactured / Crushed Sand) 150 µm sieve exception (legacy code raised upper limit to 20% across Zones I–IV).",
  "IS 2386 (Part I):1963 Cl. 2.3 minimum dry sample mass table (e.g., 25,000 g vs demo 5,000 g for 20 mm nominal coarse aggregate, and nominal size vs maximum particle size present).",
  "Decision-rounding rule (unrounded floating-point boundary check vs 1-decimal or integer half-up rounding per BIS clause).",
];

export const AGGREGATE_IMPORT_CODE_MAP: Record<AggregateImportCode, AggregateType> = {
  fine_natural: "Fine Aggregate (Natural Sand)",
  fine_crushed: "Fine Aggregate (Manufactured / Crushed Sand)",
  coarse_10: "Coarse Aggregate – 10 mm Nominal Size",
  coarse_20: "Coarse Aggregate – 20 mm Nominal Size",
  coarse_40: "Coarse Aggregate – 40 mm Nominal Size",
  all_in_20: "All-In Aggregate – 20 mm",
  all_in_40: "All-In Aggregate – 40 mm",
};

export const AGGREGATE_TYPE_TO_IMPORT_CODE: Record<AggregateType, AggregateImportCode> = {
  "Fine Aggregate (Natural Sand)": "fine_natural",
  "Fine Aggregate (Manufactured / Crushed Sand)": "fine_crushed",
  "Coarse Aggregate – 10 mm Nominal Size": "coarse_10",
  "Coarse Aggregate – 20 mm Nominal Size": "coarse_20",
  "Coarse Aggregate – 40 mm Nominal Size": "coarse_40",
  "All-In Aggregate – 20 mm": "all_in_20",
  "All-In Aggregate – 40 mm": "all_in_40",
};

export interface SieveDescriptor {
  sieveId: string;
  size: number | "pan";
  label: string;
  shortLabel: string;
}

export const SIEVE_CATALOG: Record<string, SieveDescriptor> = {
  "80": { sieveId: "80", size: 80, label: "80.00 mm", shortLabel: "80 mm" },
  "63": { sieveId: "63", size: 63, label: "63.00 mm", shortLabel: "63 mm" },
  "40": { sieveId: "40", size: 40, label: "40.00 mm", shortLabel: "40 mm" },
  "20": { sieveId: "20", size: 20, label: "20.00 mm", shortLabel: "20 mm" },
  "16": { sieveId: "16", size: 16, label: "16.00 mm", shortLabel: "16 mm" },
  "12.5": { sieveId: "12.5", size: 12.5, label: "12.50 mm", shortLabel: "12.5 mm" },
  "10": { sieveId: "10", size: 10, label: "10.00 mm", shortLabel: "10 mm" },
  "4.75": { sieveId: "4.75", size: 4.75, label: "4.75 mm", shortLabel: "4.75 mm" },
  "2.36": { sieveId: "2.36", size: 2.36, label: "2.36 mm", shortLabel: "2.36 mm" },
  "1.18": { sieveId: "1.18", size: 1.18, label: "1.18 mm", shortLabel: "1.18 mm" },
  "0.6": { sieveId: "0.6", size: 0.6, label: "0.600 mm (600 µm)", shortLabel: "600 µm" },
  "0.3": { sieveId: "0.3", size: 0.3, label: "0.300 mm (300 µm)", shortLabel: "300 µm" },
  "0.15": { sieveId: "0.15", size: 0.15, label: "0.150 mm (150 µm)", shortLabel: "150 µm" },
  pan: { sieveId: "pan", size: "pan", label: "PAN", shortLabel: "PAN" },
};

export function sieveSizeToId(size: number | "pan"): string {
  if (size === "pan") return "pan";
  if (Math.abs(size - 0.6) < 1e-6) return "0.6";
  if (Math.abs(size - 0.3) < 1e-6) return "0.3";
  if (Math.abs(size - 0.15) < 1e-6) return "0.15";
  if (Math.abs(size - 12.5) < 1e-6) return "12.5";
  if (Math.abs(size - 4.75) < 1e-6) return "4.75";
  if (Math.abs(size - 2.36) < 1e-6) return "2.36";
  if (Math.abs(size - 1.18) < 1e-6) return "1.18";
  return String(Number(size));
}

export function normalizeApertureToken(
  rawToken: string | number,
  explicitUnit?: "mm" | "um"
): { sieveId: string; size: number | "pan" } | null {
  const raw = String(rawToken).trim();
  if (!raw) return null;

  const lower = raw.toLowerCase().replace(/\s+/g, " ");
  if (lower === "pan" || lower === "receiver" || lower === "bottom pan") {
    return { sieveId: "pan", size: "pan" };
  }

  let unit: "mm" | "um" | null = explicitUnit || null;
  let cleaned = lower;

  if (/(µm|μm|um|micron|microns)/.test(cleaned)) {
    unit = "um";
    cleaned = cleaned.replace(/(µm|μm|um|microns?)/g, "").trim();
  } else if (/mm/.test(cleaned)) {
    unit = "mm";
    cleaned = cleaned.replace(/mm/g, "").trim();
  }

  if (!/^[+-]?\d+(\.\d+)?$/.test(cleaned)) {
    return null;
  }

  const parsed = Number(cleaned);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return null;
  }

  const mmValue = unit === "um" ? parsed / 1000 : parsed;
  const known = Object.values(SIEVE_CATALOG).find(
    (item) => typeof item.size === "number" && Math.abs(item.size - mmValue) < 1e-5
  );

  if (!known) return null;
  return { sieveId: known.sieveId, size: known.size };
}

export function parseAggregateTypeInput(raw: string): AggregateType | null {
  const cleaned = raw.trim();
  if (!cleaned) return null;
  const lower = cleaned.toLowerCase();

  if (lower in AGGREGATE_IMPORT_CODE_MAP) {
    return AGGREGATE_IMPORT_CODE_MAP[lower as AggregateImportCode];
  }

  const exactMatch = (Object.keys(AGGREGATE_TYPE_TO_IMPORT_CODE) as AggregateType[]).find(
    (t) => t.toLowerCase() === lower
  );
  if (exactMatch) return exactMatch;

  return null;
}

export const STACK_BY_AGGREGATE: Record<AggregateType, SieveDescriptor[]> = {
  "Fine Aggregate (Natural Sand)": [
    SIEVE_CATALOG["10"],
    SIEVE_CATALOG["4.75"],
    SIEVE_CATALOG["2.36"],
    SIEVE_CATALOG["1.18"],
    SIEVE_CATALOG["0.6"],
    SIEVE_CATALOG["0.3"],
    SIEVE_CATALOG["0.15"],
    SIEVE_CATALOG.pan,
  ],
  "Fine Aggregate (Manufactured / Crushed Sand)": [
    SIEVE_CATALOG["10"],
    SIEVE_CATALOG["4.75"],
    SIEVE_CATALOG["2.36"],
    SIEVE_CATALOG["1.18"],
    SIEVE_CATALOG["0.6"],
    SIEVE_CATALOG["0.3"],
    SIEVE_CATALOG["0.15"],
    SIEVE_CATALOG.pan,
  ],
  "Coarse Aggregate – 10 mm Nominal Size": [
    SIEVE_CATALOG["16"],
    SIEVE_CATALOG["12.5"],
    SIEVE_CATALOG["10"],
    SIEVE_CATALOG["4.75"],
    SIEVE_CATALOG["2.36"],
    SIEVE_CATALOG.pan,
  ],
  "Coarse Aggregate – 20 mm Nominal Size": [
    SIEVE_CATALOG["40"],
    SIEVE_CATALOG["20"],
    SIEVE_CATALOG["16"],
    SIEVE_CATALOG["12.5"],
    SIEVE_CATALOG["10"],
    SIEVE_CATALOG["4.75"],
    SIEVE_CATALOG["2.36"],
    SIEVE_CATALOG.pan,
  ],
  "Coarse Aggregate – 40 mm Nominal Size": [
    SIEVE_CATALOG["80"],
    SIEVE_CATALOG["63"],
    SIEVE_CATALOG["40"],
    SIEVE_CATALOG["20"],
    SIEVE_CATALOG["16"],
    SIEVE_CATALOG["10"],
    SIEVE_CATALOG["4.75"],
    SIEVE_CATALOG.pan,
  ],
  "All-In Aggregate – 20 mm": [
    SIEVE_CATALOG["40"],
    SIEVE_CATALOG["20"],
    SIEVE_CATALOG["10"],
    SIEVE_CATALOG["4.75"],
    SIEVE_CATALOG["2.36"],
    SIEVE_CATALOG["1.18"],
    SIEVE_CATALOG["0.6"],
    SIEVE_CATALOG["0.3"],
    SIEVE_CATALOG["0.15"],
    SIEVE_CATALOG.pan,
  ],
  "All-In Aggregate – 40 mm": [
    SIEVE_CATALOG["80"],
    SIEVE_CATALOG["40"],
    SIEVE_CATALOG["20"],
    SIEVE_CATALOG["10"],
    SIEVE_CATALOG["4.75"],
    SIEVE_CATALOG["2.36"],
    SIEVE_CATALOG["1.18"],
    SIEVE_CATALOG["0.6"],
    SIEVE_CATALOG["0.3"],
    SIEVE_CATALOG["0.15"],
    SIEVE_CATALOG.pan,
  ],
};

export function getMinimumSampleMassInfo(type: AggregateType): {
  minimumMassG: number;
  note: string;
  verificationState: RuleVerificationState;
} {
  if (type.includes("Fine Aggregate")) {
    return {
      minimumMassG: 200,
      note: "Existing app threshold: 200 g (provisional — verify against IS 2386 Part I Table 1 / Cl. 2.3)",
      verificationState: "provisional_unverified",
    };
  }
  if (type.includes("10 mm")) {
    return {
      minimumMassG: 6000,
      note: "Existing app threshold: 6,000 g for 10 mm nominal size (provisional — verify against IS 2386 Part I)",
      verificationState: "provisional_unverified",
    };
  }
  if (type.includes("20 mm")) {
    return {
      minimumMassG: 25000,
      note: "Existing app threshold: 25,000 g for 20 mm nominal size (provisional — verify against IS 2386 Part I; legacy CA-20-002 demo uses 5,000 g)",
      verificationState: "provisional_unverified",
    };
  }
  if (type.includes("40 mm")) {
    return {
      minimumMassG: 50000,
      note: "Existing app threshold: 50,000 g for 40 mm nominal size (provisional — verify against IS 2386 Part I)",
      verificationState: "provisional_unverified",
    };
  }
  return {
    minimumMassG: 5000,
    note: "Provisional fallback threshold: 5,000 g",
    verificationState: "provisional_unverified",
  };
}

const FINE_TYPES: AggregateType[] = [
  "Fine Aggregate (Natural Sand)",
  "Fine Aggregate (Manufactured / Crushed Sand)",
];

const MSAND_EXCEPTION = (description: string): RuleProfile["exceptions"][number] => ({
  sieveId: "0.15",
  appliesToAggregateTypes: ["Fine Aggregate (Manufactured / Crushed Sand)"],
  adjustedLimit: [0, 20],
  description,
  verificationState: "provisional_unverified",
});

export const RULE_PROFILES: RuleProfile[] = [
  {
    id: "fa_zone_1",
    name: "Zone I",
    standard: "IS 383:2016",
    edition: "2016 (Provisional — amendments unverified)",
    clauseOrTable: "Fine Aggregate Zone I (Legacy App Table)",
    aggregateTypes: FINE_TYPES,
    nominalSizeMm: 4.75,
    units: "% passing",
    ruleVersion: RULES_VERSION,
    verificationState: "provisional_unverified",
    limitsBySieve: {
      "10": [100, 100],
      "4.75": [90, 100],
      "2.36": [60, 95],
      "1.18": [30, 70],
      "0.6": [15, 34],
      "0.3": [5, 20],
      "0.15": [0, 10],
    },
    exceptions: [
      MSAND_EXCEPTION(
        "Manufactured / crushed fine aggregate 150 µm max raised from 10% to 20% (provisional — verify against IS 383:2016 Table 9 note)."
      ),
    ],
    needsReviewNotes: NEEDS_ENGINEERING_REVIEW,
  },
  {
    id: "fa_zone_2",
    name: "Zone II",
    standard: "IS 383:2016",
    edition: "2016 (Provisional — amendments unverified)",
    clauseOrTable: "Fine Aggregate Zone II (Legacy App Table)",
    aggregateTypes: FINE_TYPES,
    nominalSizeMm: 4.75,
    units: "% passing",
    ruleVersion: RULES_VERSION,
    verificationState: "provisional_unverified",
    limitsBySieve: {
      "10": [100, 100],
      "4.75": [90, 100],
      "2.36": [75, 100],
      "1.18": [55, 90],
      "0.6": [35, 59],
      "0.3": [8, 30],
      "0.15": [0, 10],
    },
    exceptions: [
      MSAND_EXCEPTION(
        "Manufactured / crushed fine aggregate 150 µm max raised from 10% to 20% (provisional — verify against IS 383:2016 Table 9 note)."
      ),
    ],
    needsReviewNotes: NEEDS_ENGINEERING_REVIEW,
  },
  {
    id: "fa_zone_3",
    name: "Zone III",
    standard: "IS 383:2016",
    edition: "2016 (Provisional — amendments unverified)",
    clauseOrTable: "Fine Aggregate Zone III (Legacy App Table)",
    aggregateTypes: FINE_TYPES,
    nominalSizeMm: 4.75,
    units: "% passing",
    ruleVersion: RULES_VERSION,
    verificationState: "provisional_unverified",
    limitsBySieve: {
      "10": [100, 100],
      "4.75": [90, 100],
      "2.36": [85, 100],
      "1.18": [75, 100],
      "0.6": [60, 79],
      "0.3": [12, 40],
      "0.15": [0, 10],
    },
    exceptions: [
      MSAND_EXCEPTION(
        "Manufactured / crushed fine aggregate 150 µm max raised from 10% to 20% (provisional — verify against IS 383:2016 Table 9 note)."
      ),
    ],
    needsReviewNotes: NEEDS_ENGINEERING_REVIEW,
  },
  {
    id: "fa_zone_4",
    name: "Zone IV",
    standard: "IS 383:2016",
    edition: "2016 (Provisional — amendments unverified)",
    clauseOrTable: "Fine Aggregate Zone IV (Legacy App Table)",
    aggregateTypes: FINE_TYPES,
    nominalSizeMm: 4.75,
    units: "% passing",
    ruleVersion: RULES_VERSION,
    verificationState: "provisional_unverified",
    limitsBySieve: {
      "10": [100, 100],
      "4.75": [95, 100],
      "2.36": [95, 100],
      "1.18": [90, 100],
      "0.6": [80, 100],
      "0.3": [15, 50],
      "0.15": [0, 15],
    },
    exceptions: [
      MSAND_EXCEPTION(
        "Manufactured / crushed fine aggregate 150 µm max raised from 15% to 20% (provisional — verify against IS 383:2016 Table 9 note)."
      ),
    ],
    needsReviewNotes: NEEDS_ENGINEERING_REVIEW,
  },
  {
    id: "ca_10_single",
    name: "Single Sized",
    standard: "IS 383:2016",
    edition: "2016 (Provisional — amendments unverified)",
    clauseOrTable: "Coarse 10 mm Single-Sized (Legacy App Table)",
    aggregateTypes: ["Coarse Aggregate – 10 mm Nominal Size"],
    nominalSizeMm: 10,
    units: "% passing",
    ruleVersion: RULES_VERSION,
    verificationState: "provisional_unverified",
    limitsBySieve: {
      "16": [100, 100],
      "12.5": [85, 100],
      "10": [0, 20],
      "4.75": [0, 5],
      "2.36": null,
    },
    exceptions: [],
    needsReviewNotes: NEEDS_ENGINEERING_REVIEW,
  },
  {
    id: "ca_20_single",
    name: "Single Sized",
    standard: "IS 383:2016",
    edition: "2016 (Provisional — amendments unverified)",
    clauseOrTable: "Coarse 20 mm Single-Sized (Legacy App Table)",
    aggregateTypes: ["Coarse Aggregate – 20 mm Nominal Size"],
    nominalSizeMm: 20,
    units: "% passing",
    ruleVersion: RULES_VERSION,
    verificationState: "provisional_unverified",
    limitsBySieve: {
      "40": [100, 100],
      "20": [85, 100],
      "16": null,
      "12.5": null,
      "10": [0, 20],
      "4.75": [0, 5],
      "2.36": null,
    },
    exceptions: [],
    needsReviewNotes: NEEDS_ENGINEERING_REVIEW,
  },
  {
    id: "ca_20_graded",
    name: "Graded",
    standard: "IS 383:2016",
    edition: "2016 (Provisional — amendments unverified)",
    clauseOrTable: "Coarse 20 mm Graded (Legacy App Table)",
    aggregateTypes: ["Coarse Aggregate – 20 mm Nominal Size"],
    nominalSizeMm: 20,
    units: "% passing",
    ruleVersion: RULES_VERSION,
    verificationState: "provisional_unverified",
    limitsBySieve: {
      "40": [100, 100],
      "20": [95, 100],
      "16": null,
      "12.5": null,
      "10": [25, 55],
      "4.75": [0, 10],
      "2.36": null,
    },
    exceptions: [],
    needsReviewNotes: NEEDS_ENGINEERING_REVIEW,
  },
  {
    id: "ca_40_single",
    name: "Single Sized",
    standard: "IS 383:2016",
    edition: "2016 (Provisional — amendments unverified)",
    clauseOrTable: "Coarse 40 mm Single-Sized (Legacy App Table)",
    aggregateTypes: ["Coarse Aggregate – 40 mm Nominal Size"],
    nominalSizeMm: 40,
    units: "% passing",
    ruleVersion: RULES_VERSION,
    verificationState: "provisional_unverified",
    limitsBySieve: {
      "80": [100, 100],
      "63": [85, 100],
      "40": [0, 30],
      "20": [0, 5],
      "16": null,
      "10": null,
      "4.75": null,
    },
    exceptions: [],
    needsReviewNotes: NEEDS_ENGINEERING_REVIEW,
  },
  {
    id: "ca_40_graded",
    name: "Graded",
    standard: "IS 383:2016",
    edition: "2016 (Provisional — amendments unverified)",
    clauseOrTable: "Coarse 40 mm Graded (Legacy App Table)",
    aggregateTypes: ["Coarse Aggregate – 40 mm Nominal Size"],
    nominalSizeMm: 40,
    units: "% passing",
    ruleVersion: RULES_VERSION,
    verificationState: "provisional_unverified",
    limitsBySieve: {
      "80": [100, 100],
      "63": [95, 100],
      "40": [30, 70],
      "20": [0, 35],
      "16": null,
      "10": [0, 5],
      "4.75": null,
    },
    exceptions: [],
    needsReviewNotes: NEEDS_ENGINEERING_REVIEW,
  },
  {
    id: "allin_20",
    name: "All-In 20mm",
    standard: "IS 383:2016",
    edition: "2016 (Provisional — amendments unverified)",
    clauseOrTable: "All-In 20 mm (Legacy App Table)",
    aggregateTypes: ["All-In Aggregate – 20 mm"],
    nominalSizeMm: 20,
    units: "% passing",
    ruleVersion: RULES_VERSION,
    verificationState: "provisional_unverified",
    limitsBySieve: {
      "40": [100, 100],
      "20": [95, 100],
      "10": null,
      "4.75": [30, 50],
      "2.36": null,
      "1.18": null,
      "0.6": [10, 35],
      "0.3": null,
      "0.15": [0, 6],
    },
    exceptions: [],
    needsReviewNotes: NEEDS_ENGINEERING_REVIEW,
  },
  {
    id: "allin_40",
    name: "All-In 40mm",
    standard: "IS 383:2016",
    edition: "2016 (Provisional — amendments unverified)",
    clauseOrTable: "All-In 40 mm (Legacy App Table)",
    aggregateTypes: ["All-In Aggregate – 40 mm"],
    nominalSizeMm: 40,
    units: "% passing",
    ruleVersion: RULES_VERSION,
    verificationState: "provisional_unverified",
    limitsBySieve: {
      "80": [100, 100],
      "40": [95, 100],
      "20": null,
      "10": null,
      "4.75": [25, 45],
      "2.36": null,
      "1.18": null,
      "0.6": [8, 30],
      "0.3": null,
      "0.15": [0, 6],
    },
    exceptions: [],
    needsReviewNotes: NEEDS_ENGINEERING_REVIEW,
  },
];

export function getProfilesForAggregateType(type: AggregateType): RuleProfile[] {
  return RULE_PROFILES.filter((profile) => profile.aggregateTypes.includes(type));
}

export function getDefaultTargetProfileId(type: AggregateType): string | null {
  const profiles = getProfilesForAggregateType(type);
  if (profiles.length === 0) return null;
  if (type.includes("Fine Aggregate")) {
    return "fa_zone_2";
  }
  return profiles[0].id;
}
