import {
  AggregateType,
  SampleTemplate,
  SavedTest,
  SieveDataEntry,
  TestDetails,
} from "../types";
import {
  getDefaultTargetProfileId,
  getMinimumSampleMassInfo,
  RULES_VERSION,
  sieveSizeToId,
  STACK_BY_AGGREGATE,
} from "./rulesRegistry";

export interface TestSessionState {
  details: TestDetails;
  sieveData: SieveDataEntry[];
  exploreProfileId: string | null;
  isDirty: boolean;
}

function todayIso(): string {
  return new Date().toISOString().split("T")[0];
}

export function buildBlankSieveEntries(type: AggregateType): SieveDataEntry[] {
  return STACK_BY_AGGREGATE[type].map((def) => ({
    sieveId: def.sieveId,
    sieveSize: def.size,
    weightRetained: null,
    rawInput: "",
  }));
}

export function createDemoFAState(date: string = todayIso()): TestSessionState {
  const aggregateType: AggregateType = "Fine Aggregate (Natural Sand)";
  const defaultProfile = getDefaultTargetProfileId(aggregateType);
  return {
    details: {
      projectName: "Demo Project – QC Lab",
      labAgency: "Materials Testing Laboratory",
      sourceLocation: "Riverbed, Site A",
      sampleRef: "FA-001",
      dateOfTesting: date,
      testedBy: "Eng. R. Sharma",
      checkedBy: "Eng. K. Patel",
      aggregateType,
      sampleWeight: 500,
      sampleWeightRaw: "500",
      targetProfileId: defaultProfile,
      specialNotes:
        "Fine aggregate sample exhibits standard compliance with Zone II grading curve. Moisture content was minimal.",
      isDemo: true,
      demoKind: "FA",
      demoEdited: false,
    },
    sieveData: [
      { sieveId: "10", sieveSize: 10, weightRetained: 0, rawInput: "0" },
      { sieveId: "4.75", sieveSize: 4.75, weightRetained: 10, rawInput: "10" },
      { sieveId: "2.36", sieveSize: 2.36, weightRetained: 35, rawInput: "35" },
      { sieveId: "1.18", sieveSize: 1.18, weightRetained: 55, rawInput: "55" },
      { sieveId: "0.6", sieveSize: 0.6, weightRetained: 105, rawInput: "105" },
      { sieveId: "0.3", sieveSize: 0.3, weightRetained: 175, rawInput: "175" },
      { sieveId: "0.15", sieveSize: 0.15, weightRetained: 100, rawInput: "100" },
      { sieveId: "pan", sieveSize: "pan", weightRetained: 20, rawInput: "20" },
    ],
    exploreProfileId: defaultProfile,
    isDirty: false,
  };
}

export function createDemoCAState(date: string = todayIso()): TestSessionState {
  const aggregateType: AggregateType = "Coarse Aggregate – 20 mm Nominal Size";
  const defaultProfile = getDefaultTargetProfileId(aggregateType);
  return {
    details: {
      projectName: "Demo Project – Site Plant",
      labAgency: "Field Testing Lab",
      sourceLocation: "Quarry B",
      sampleRef: "CA-20-002",
      dateOfTesting: date,
      testedBy: "A. Kumar",
      checkedBy: "S. Singh",
      aggregateType,
      sampleWeight: 5000,
      sampleWeightRaw: "5000",
      targetProfileId: defaultProfile,
      specialNotes:
        "Coarse aggregate nominal size is 20mm. All particle shapes are predominantly angular.",
      isDemo: true,
      demoKind: "CA",
      demoEdited: false,
    },
    sieveData: [
      { sieveId: "40", sieveSize: 40, weightRetained: 0, rawInput: "0" },
      { sieveId: "20", sieveSize: 20, weightRetained: 350, rawInput: "350" },
      { sieveId: "16", sieveSize: 16, weightRetained: 1500, rawInput: "1500" },
      { sieveId: "12.5", sieveSize: 12.5, weightRetained: 1850, rawInput: "1850" },
      { sieveId: "10", sieveSize: 10, weightRetained: 1000, rawInput: "1000" },
      { sieveId: "4.75", sieveSize: 4.75, weightRetained: 250, rawInput: "250" },
      { sieveId: "2.36", sieveSize: 2.36, weightRetained: 0, rawInput: "0" },
      { sieveId: "pan", sieveSize: "pan", weightRetained: 50, rawInput: "50" },
    ],
    exploreProfileId: defaultProfile,
    isDirty: false,
  };
}

export function createBlankTestState(
  aggregateType: AggregateType = "Fine Aggregate (Natural Sand)",
  date: string = todayIso(),
  branding?: Pick<TestDetails, "labLogo" | "signatoryName" | "signatoryDesignation">
): TestSessionState {
  const defaultProfile = getDefaultTargetProfileId(aggregateType);
  const minMass = aggregateType.includes("Fine Aggregate")
    ? 500
    : getMinimumSampleMassInfo(aggregateType).minimumMassG;
  return {
    details: {
      projectName: "",
      labAgency: "",
      sourceLocation: "",
      sampleRef: "",
      dateOfTesting: date,
      testedBy: "",
      checkedBy: "",
      aggregateType,
      sampleWeight: minMass,
      sampleWeightRaw: String(minMass),
      targetProfileId: defaultProfile,
      specialNotes: "",
      labLogo: branding?.labLogo,
      signatoryName: branding?.signatoryName,
      signatoryDesignation: branding?.signatoryDesignation,
      isDemo: false,
      demoKind: null,
      demoEdited: false,
    },
    sieveData: buildBlankSieveEntries(aggregateType),
    exploreProfileId: defaultProfile,
    isDirty: false,
  };
}

export function analyzeAggregateTransition(
  current: TestSessionState,
  nextType: AggregateType
): {
  incompatibleSievesWithData: Array<{ sieveId: string; label: string; weightRetained: number | null }>;
  compatibleCount: number;
  hasAnyEnteredWeights: boolean;
} {
  const nextStack = STACK_BY_AGGREGATE[nextType];
  const nextIds = new Set(nextStack.map((d) => d.sieveId));
  const currentDefs = STACK_BY_AGGREGATE[current.details.aggregateType];

  const incompatibleSievesWithData: Array<{
    sieveId: string;
    label: string;
    weightRetained: number | null;
  }> = [];
  let compatibleCount = 0;
  let hasAnyEnteredWeights = false;

  for (const row of current.sieveData) {
    const sid = row.sieveId || sieveSizeToId(row.sieveSize);
    const hasVal = row.weightRetained !== null && row.weightRetained !== undefined;
    if (hasVal) hasAnyEnteredWeights = true;

    if (nextIds.has(sid)) {
      if (hasVal) compatibleCount += 1;
    } else if (hasVal) {
      const def = currentDefs.find((d) => d.sieveId === sid);
      incompatibleSievesWithData.push({
        sieveId: sid,
        label: def?.label || sid,
        weightRetained: row.weightRetained,
      });
    }
  }

  return { incompatibleSievesWithData, compatibleCount, hasAnyEnteredWeights };
}

export function applyAggregateTypeChange(
  current: TestSessionState,
  nextType: AggregateType,
  mode: "preserve_matching" | "reset_blank"
): TestSessionState {
  const nextStack = STACK_BY_AGGREGATE[nextType];
  const defaultProfile = getDefaultTargetProfileId(nextType);
  const currentById = new Map<string, SieveDataEntry>();

  for (const row of current.sieveData) {
    const sid = row.sieveId || sieveSizeToId(row.sieveSize);
    currentById.set(sid, row);
  }

  const nextSieveData: SieveDataEntry[] = nextStack.map((def) => {
    if (mode === "preserve_matching") {
      const existing = currentById.get(def.sieveId);
      if (existing) {
        return {
          sieveId: def.sieveId,
          sieveSize: def.size,
          weightRetained: existing.weightRetained,
          rawInput:
            existing.rawInput !== undefined
              ? existing.rawInput
              : existing.weightRetained !== null
                ? String(existing.weightRetained)
                : "",
        };
      }
    }
    return {
      sieveId: def.sieveId,
      sieveSize: def.size,
      weightRetained: null,
      rawInput: "",
    };
  });

  const nextMinWeight = nextType.includes("Fine Aggregate")
    ? 500
    : getMinimumSampleMassInfo(nextType).minimumMassG;
  const nextSampleWeight =
    mode === "reset_blank"
      ? nextMinWeight
      : current.details.sampleWeight ?? nextMinWeight;

  return {
    details: {
      ...current.details,
      aggregateType: nextType,
      sampleWeight: nextSampleWeight,
      sampleWeightRaw: nextSampleWeight !== null ? String(nextSampleWeight) : "",
      targetProfileId: defaultProfile,
      isDemo: current.details.isDemo ? true : false,
      demoEdited: current.details.isDemo ? true : current.details.demoEdited,
    },
    sieveData: nextSieveData,
    exploreProfileId: defaultProfile,
    isDirty: true,
  };
}

export function clearDemoIdentityKeepMeasurements(
  current: TestSessionState
): TestSessionState {
  return {
    ...current,
    details: {
      ...current.details,
      projectName: "",
      labAgency: "",
      sourceLocation: "",
      sampleRef: "",
      testedBy: "",
      checkedBy: "",
      specialNotes: "",
      isDemo: false,
      demoKind: null,
      demoEdited: false,
    },
    isDirty: true,
  };
}

export function restoreSavedTestToSession(saved: SavedTest): {
  session: TestSessionState;
  ruleMismatchNotice: string | null;
} {
  const aggregateType = saved.details.aggregateType;
  const stack = STACK_BY_AGGREGATE[aggregateType] || STACK_BY_AGGREGATE["Fine Aggregate (Natural Sand)"];
  const byId = new Map<string, SieveDataEntry>();

  for (const row of saved.sieveData || []) {
    const sid = row.sieveId || sieveSizeToId(row.sieveSize);
    byId.set(sid, row);
  }

  const normalizedRows: SieveDataEntry[] = stack.map((def) => {
    const match = byId.get(def.sieveId);
    const weight =
      match && match.weightRetained !== undefined ? match.weightRetained : null;
    return {
      sieveId: def.sieveId,
      sieveSize: def.size,
      weightRetained: weight,
      rawInput:
        match?.rawInput !== undefined
          ? match.rawInput
          : weight !== null
            ? String(weight)
            : "",
    };
  });

  const targetProfile =
    saved.details.targetProfileId || getDefaultTargetProfileId(aggregateType);

  const ruleMismatchNotice =
    !saved.ruleVersion || saved.ruleVersion !== RULES_VERSION
      ? `Archived under ${saved.ruleVersion || "legacy v1.0"} rules; recalculated under ${RULES_VERSION} without modifying the saved snapshot.`
      : null;

  return {
    session: {
      details: {
        ...saved.details,
        sampleWeightRaw:
          saved.details.sampleWeight !== null &&
          saved.details.sampleWeight !== undefined
            ? String(saved.details.sampleWeight)
            : "",
        targetProfileId: targetProfile,
      },
      sieveData: normalizedRows,
      exploreProfileId: targetProfile,
      isDirty: false,
    },
    ruleMismatchNotice,
  };
}

export function applyTemplateToSession(
  template: SampleTemplate,
  date: string = todayIso(),
  branding?: Pick<TestDetails, "labLogo" | "signatoryName" | "signatoryDesignation">
): TestSessionState {
  const stack = STACK_BY_AGGREGATE[template.aggregateType];
  const defaultSampleWeight =
    template.optionalLabDefaults?.defaultSampleWeight ??
    (template.aggregateType.includes("Fine Aggregate")
      ? 500
      : getMinimumSampleMassInfo(template.aggregateType).minimumMassG);

  const targetProfile =
    template.targetProfileId || getDefaultTargetProfileId(template.aggregateType);

  return {
    details: {
      projectName: template.optionalLabDefaults?.projectName || "",
      labAgency: template.optionalLabDefaults?.labAgency || "",
      sourceLocation: template.optionalLabDefaults?.sourceLocation || "",
      sampleRef: "",
      dateOfTesting: date,
      testedBy: "",
      checkedBy: "",
      aggregateType: template.aggregateType,
      sampleWeight: defaultSampleWeight,
      sampleWeightRaw:
        defaultSampleWeight !== null ? String(defaultSampleWeight) : "",
      targetProfileId: targetProfile,
      specialNotes: "",
      labLogo: branding?.labLogo,
      signatoryName: branding?.signatoryName,
      signatoryDesignation: branding?.signatoryDesignation,
      isDemo: false,
      demoKind: null,
      demoEdited: false,
    },
    sieveData: stack.map((def) => ({
      sieveId: def.sieveId,
      sieveSize: def.size,
      weightRetained: null,
      rawInput: "",
    })),
    exploreProfileId: targetProfile,
    isDirty: false,
  };
}
