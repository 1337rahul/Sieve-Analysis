import {
  AggregateType,
  CalculatedSieveRow,
  CalculationResult,
  ConformanceResult,
  DecisionRoundingMode,
  FinenessModulusResult,
  MassBalanceStatus,
  MassDirection,
  ProfileComparison,
  QualityStatus,
  RuleProfile,
  SieveComparisonDetail,
  SieveDataEntry,
  TestDetails,
  ValidationIssue,
} from "../types";
import {
  getMinimumSampleMassInfo,
  getProfilesForAggregateType,
  GRADING_SPEC_REFERENCE,
  LAB_MASS_BALANCE_POLICY,
  NEEDS_ENGINEERING_REVIEW,
  RULES_VERSION,
  sieveSizeToId,
  STACK_BY_AGGREGATE,
  TEST_METHOD_REFERENCE,
} from "./rulesRegistry";
import { getSieveSetForType, getZonesForType } from "./sieveData";

export interface CalculationOptions {
  profilesOverride?: RuleProfile[];
  decisionRounding?: DecisionRoundingMode;
  cautionThresholdPercent?: number;
  blockingThresholdPercent?: number;
  allowProvisionalRulesVerdict?: boolean;
}

const FM_SIEVE_IDS = ["4.75", "2.36", "1.18", "0.6", "0.3", "0.15"];

export function classifyFM(fm: number | null): string {
  if (fm === null || !Number.isFinite(fm)) return "Not Applicable";
  if (fm === 0) return "Zero / Unclassified";
  if (fm < 2.0) return "Very Fine Sand";
  if (fm < 2.5) return "Fine Sand";
  if (fm < 3.0) return "Medium Sand";
  if (fm <= 3.5) return "Coarse Sand";
  return "Very Coarse Sand";
}

function roundForDecision(value: number, mode: DecisionRoundingMode): number {
  if (mode === "unrounded") return value;
  if (mode === "half_up_1dp") {
    return Math.round((value + Number.EPSILON) * 10) / 10;
  }
  return Math.round(value + Number.EPSILON);
}

export function evaluateSieveAnalysis(
  details: TestDetails,
  entries: SieveDataEntry[],
  options: CalculationOptions = {}
): CalculationResult {
  const decisionRounding: DecisionRoundingMode = options.decisionRounding ?? "unrounded";
  const cautionThreshold =
    options.cautionThresholdPercent ?? LAB_MASS_BALANCE_POLICY.cautionThresholdPercent;
  const blockingThreshold =
    options.blockingThresholdPercent ?? LAB_MASS_BALANCE_POLICY.blockingThresholdPercent;

  const stack = STACK_BY_AGGREGATE[details.aggregateType] || STACK_BY_AGGREGATE["Fine Aggregate (Natural Sand)"];
  const blockingErrors: ValidationIssue[] = [];
  const warnings: ValidationIssue[] = [];

  // 1. Validate denominator (original sample mass M)
  const rawSampleMass = details.sampleWeight;
  let validSampleMass: number | null = null;
  if (
    rawSampleMass === null ||
    rawSampleMass === undefined ||
    !Number.isFinite(rawSampleMass) ||
    rawSampleMass <= 0
  ) {
    blockingErrors.push({
      code: "INVALID_SAMPLE_MASS",
      severity: "error",
      fieldId: "sample-weight-input",
      message: "Original sample mass M must be greater than 0 g.",
      reason:
        rawSampleMass === null || rawSampleMass === undefined
          ? "Sample mass is blank."
          : "Sample mass must be a positive finite number.",
    });
  } else {
    validSampleMass = rawSampleMass;
  }

  // 2. Check duplicate apertures in input entries
  const seenSieveIds = new Set<string>();
  const duplicateSieveIds = new Set<string>();
  const entryById = new Map<string, SieveDataEntry>();

  for (const entry of entries) {
    const id = entry.sieveId || sieveSizeToId(entry.sieveSize);
    if (seenSieveIds.has(id)) {
      duplicateSieveIds.add(id);
    } else {
      seenSieveIds.add(id);
      entryById.set(id, entry);
    }
  }

  if (duplicateSieveIds.size > 0) {
    const dupList = Array.from(duplicateSieveIds).join(", ");
    blockingErrors.push({
      code: "DUPLICATE_APERTURE",
      severity: "error",
      fieldId: `sieve-input-${Array.from(duplicateSieveIds)[0]}`,
      sieveId: Array.from(duplicateSieveIds)[0],
      message: `Duplicate sieve entries found (${dupList}).`,
      reason: "Each aperture and PAN may appear only once in a test.",
    });
  }

  // 3. Parse and calculate each stack row in descending aperture order
  let runningMass = 0;
  let allRequiredMeasured = true;
  let hasInvalidWeightEntry = false;
  let upstreamIncompleteOrInvalid = false;

  const rows: CalculatedSieveRow[] = stack.map((def) => {
    const entry = entryById.get(def.sieveId);
    const rawStr =
      entry?.rawInput !== undefined
        ? entry.rawInput
        : entry && entry.weightRetained !== null && entry.weightRetained !== undefined
          ? String(entry.weightRetained)
          : "";

    const trimmed = rawStr.trim();
    let numericWeight: number | null = null;
    let rowError: string | null = null;

    if (entry?.weightRetained !== null && entry?.weightRetained !== undefined) {
      if (!Number.isFinite(entry.weightRetained)) {
        rowError = "Weight must be a finite number.";
        hasInvalidWeightEntry = true;
      } else if (entry.weightRetained < 0) {
        rowError = "Retained weight cannot be negative.";
        hasInvalidWeightEntry = true;
      } else {
        numericWeight = entry.weightRetained;
      }
    } else if (trimmed !== "") {
      const parsed = Number(trimmed);
      if (!Number.isFinite(parsed)) {
        rowError = "Enter a valid numeric weight in grams.";
        hasInvalidWeightEntry = true;
      } else if (parsed < 0) {
        rowError = "Retained weight cannot be negative.";
        hasInvalidWeightEntry = true;
      } else {
        numericWeight = parsed;
      }
    } else {
      allRequiredMeasured = false;
    }

    if (rowError) {
      upstreamIncompleteOrInvalid = true;
      blockingErrors.push({
        code: "INVALID_SIEVE_WEIGHT",
        severity: "error",
        fieldId: `sieve-input-${def.sieveId}`,
        sieveId: def.sieveId,
        message: `${def.label}: ${rowError}`,
        reason: rowError,
      });
    }

    if (numericWeight === null) {
      upstreamIncompleteOrInvalid = true;
    } else if (!upstreamIncompleteOrInvalid) {
      runningMass += numericWeight;
    }

    let percentRetained: number | null = null;
    let cumulativeWeight: number | null = null;
    let cumulativePercentRetained: number | null = null;
    let cumulativePercentPassing: number | null = null;

    if (validSampleMass !== null && numericWeight !== null) {
      percentRetained = (100 * numericWeight) / validSampleMass;
      if (!upstreamIncompleteOrInvalid) {
        cumulativeWeight = runningMass;
        cumulativePercentRetained = (100 * cumulativeWeight) / validSampleMass;
        cumulativePercentPassing =
          def.size === "pan" ? 0 : 100 - cumulativePercentRetained;
      }
    }

    return {
      sieveId: def.sieveId,
      sieveSize: def.size,
      label: def.label,
      isPan: def.size === "pan",
      weightRetained: numericWeight,
      rawInput: rawStr,
      percentRetained,
      cumulativeWeight,
      cumulativePercentRetained,
      cumulativePercentPassing,
      rowError,
    };
  });

  if (!allRequiredMeasured) {
    blockingErrors.push({
      code: "INCOMPLETE_READINGS",
      severity: "error",
      fieldId: `sieve-input-${rows.find((r) => r.weightRetained === null && !r.rowError)?.sieveId || "pan"}`,
      message: "One or more sieve or PAN weights are blank.",
      reason:
        "Enter 0 for a measured zero weight. Blank readings remain incomplete and block a final verdict.",
    });
  }

  // 4. Mass reconciliation (original M, recovered R, signed R - M, abs %, shortfall/excess)
  const measuredWeights = rows
    .map((r) => r.weightRetained)
    .filter((w): w is number => w !== null);
  const recoveredMassG =
    measuredWeights.length > 0
      ? measuredWeights.reduce((acc, w) => acc + w, 0)
      : null;

  const minMassInfo = getMinimumSampleMassInfo(details.aggregateType);
  const isBelowMinimumMass =
    validSampleMass !== null && validSampleMass < minMassInfo.minimumMassG;

  let signedDiffG: number | null = null;
  let absDiffG: number | null = null;
  let absDiffPercent: number | null = null;
  let direction: MassDirection = "unavailable";
  let massStatus: MassBalanceStatus = "invalid";
  let extraPrecisionRecommended = false;

  if (validSampleMass !== null && recoveredMassG !== null && !hasInvalidWeightEntry) {
    signedDiffG = recoveredMassG - validSampleMass;
    absDiffG = Math.abs(signedDiffG);
    absDiffPercent = (100 * absDiffG) / validSampleMass;
    direction =
      Math.abs(signedDiffG) < 1e-12
        ? "balanced"
        : signedDiffG < 0
          ? "shortfall"
          : "excess";

    const roundedDiffPct1 = Number(absDiffPercent.toFixed(1));
    const roundedDiffPct2 = Number(absDiffPercent.toFixed(2));
    if (
      (absDiffPercent > 0 && roundedDiffPct2 === 0) ||
      (absDiffPercent > cautionThreshold && roundedDiffPct1 <= cautionThreshold) ||
      (absDiffPercent > blockingThreshold && roundedDiffPct2 <= blockingThreshold)
    ) {
      extraPrecisionRecommended = true;
    }

    if (!allRequiredMeasured) {
      massStatus = absDiffPercent > blockingThreshold ? "caution" : "invalid";
    } else if (absDiffPercent > blockingThreshold) {
      massStatus = "blocking_error";
      const kindLabel = direction === "shortfall" ? "shortfall" : "excess";
      blockingErrors.push({
        code: "MASS_BALANCE_EXCEEDED",
        severity: "error",
        fieldId: "sample-weight-input",
        message: `Mass balance ${kindLabel}: ${absDiffG.toFixed(2)} g (${absDiffPercent.toFixed(2)}%) exceeds ${blockingThreshold.toFixed(1)}% policy limit.`,
        reason:
          "Recheck sieve weights, PAN reading, and original sample mass M. Results are provisional only and cannot produce a clean final report.",
      });
    } else if (absDiffPercent > cautionThreshold) {
      massStatus = "caution";
      const kindLabel = direction === "shortfall" ? "shortfall" : "excess";
      warnings.push({
        code: "MASS_BALANCE_CAUTION",
        severity: "warning",
        fieldId: "sample-weight-input",
        message: `Mass balance caution (${kindLabel} of ${absDiffG.toFixed(2)} g / ${absDiffPercent.toFixed(2)}% > ${cautionThreshold.toFixed(1)}% lab policy threshold).`,
        reason: "Verify balances and brushing recovery before submitting report.",
      });
    } else {
      massStatus = "ok";
    }
  }

  if (isBelowMinimumMass) {
    warnings.push({
      code: "BELOW_MINIMUM_MASS",
      severity: "warning",
      fieldId: "sample-weight-input",
      message: `Original mass (${validSampleMass} g) is below app minimum threshold (${minMassInfo.minimumMassG.toLocaleString()} g).`,
      reason: minMassInfo.note,
    });
  }

  // 5. Fineness Modulus (only for Fine Aggregate categories when all 6 FM sieves are complete and valid)
  const isFineAggregate = details.aggregateType.includes("Fine Aggregate");
  let finenessModulus: FinenessModulusResult;

  if (!isFineAggregate) {
    finenessModulus = {
      applicable: false,
      value: null,
      sumCumulativeRetained: null,
      includedSieveIds: [],
      classification: "Not Applicable",
      note: "Fineness Modulus applies to fine aggregate standard series (4.75 mm to 150 µm) only.",
    };
  } else {
    const fmRows = rows.filter((r) => FM_SIEVE_IDS.includes(r.sieveId));
    const allFmValid =
      validSampleMass !== null &&
      !hasInvalidWeightEntry &&
      fmRows.length === FM_SIEVE_IDS.length &&
      fmRows.every((r) => r.cumulativePercentRetained !== null);

    if (allFmValid) {
      const sumCum = fmRows.reduce(
        (acc, r) => acc + (r.cumulativePercentRetained ?? 0),
        0
      );
      const fmVal = sumCum / 100;
      finenessModulus = {
        applicable: true,
        value: fmVal,
        sumCumulativeRetained: sumCum,
        includedSieveIds: [...FM_SIEVE_IDS],
        classification: classifyFM(fmVal),
        note: "Descriptive index = sum(Cum. % Retained on 4.75, 2.36, 1.18, 0.600, 0.300, 0.150 mm) / 100. Grading zone is governed by passing limits, never FM alone.",
      };
    } else {
      finenessModulus = {
        applicable: true,
        value: null,
        sumCumulativeRetained: null,
        includedSieveIds: [...FM_SIEVE_IDS],
        classification: "Incomplete",
        note: "Enter all fine aggregate sieves from 4.75 mm to 150 µm and valid sample mass M to compute FM.",
      };
    }
  }

  // 6. Profile Comparisons
  const profiles =
    options.profilesOverride ?? getProfilesForAggregateType(details.aggregateType);
  const hasBlockingInputOrMassError =
    validSampleMass === null ||
    hasInvalidWeightEntry ||
    duplicateSieveIds.size > 0 ||
    !allRequiredMeasured ||
    massStatus === "blocking_error";

  const hasUnavailableRules =
    profiles.length === 0 ||
    profiles.some((p) => p.verificationState === "rules_unavailable");

  const profileComparisons: ProfileComparison[] = profiles.map((profile) => {
    const sieveDetails: Record<string, SieveComparisonDetail> = {};
    const exceptionsList: ProfileComparison["exceptionsList"] = [];
    let assessedCount = 0;
    let passedCount = 0;
    let failedCount = 0;
    let allBasePass = true;
    let allExceptionPass = true;
    let hasExceptionApplied = false;
    let provisionalNon600Sum = 0;
    let provisional600Pass = true;

    for (const row of rows) {
      if (row.isPan || typeof row.sieveSize !== "number") continue;

      const baseLimit =
        profile.limitsBySieve[row.sieveId] !== undefined
          ? profile.limitsBySieve[row.sieveId]
          : null;

      if (profile.verificationState === "rules_unavailable") {
        sieveDetails[row.sieveId] = {
          sieveId: row.sieveId,
          sieveSize: row.sieveSize,
          label: row.label,
          measuredPassing: row.cumulativePercentPassing,
          baseLimit,
          effectiveLimit: baseLimit,
          status: "rules_unavailable",
          deviationPp: null,
          outOfRangeSide: null,
          exceptionNote: "Authorised rule table unavailable for this profile.",
        };
        allBasePass = false;
        allExceptionPass = false;
        continue;
      }

      if (baseLimit === null) {
        sieveDetails[row.sieveId] = {
          sieveId: row.sieveId,
          sieveSize: row.sieveSize,
          label: row.label,
          measuredPassing: row.cumulativePercentPassing,
          baseLimit: null,
          effectiveLimit: null,
          status: "no_limit",
          deviationPp: null,
          outOfRangeSide: null,
          exceptionNote: null,
        };
        continue;
      }

      if (row.cumulativePercentPassing === null || hasInvalidWeightEntry || validSampleMass === null) {
        sieveDetails[row.sieveId] = {
          sieveId: row.sieveId,
          sieveSize: row.sieveSize,
          label: row.label,
          measuredPassing: row.cumulativePercentPassing,
          baseLimit,
          effectiveLimit: baseLimit,
          status: "unassessed",
          deviationPp: null,
          outOfRangeSide: null,
          exceptionNote: null,
        };
        allBasePass = false;
        allExceptionPass = false;
        continue;
      }

      assessedCount += 1;
      const applicableException = profile.exceptions.find(
        (ex) =>
          ex.sieveId === row.sieveId &&
          ex.appliesToAggregateTypes.includes(details.aggregateType)
      );

      const effectiveLimit: [number, number] = applicableException
        ? applicableException.adjustedLimit
        : baseLimit;

      if (applicableException) {
        hasExceptionApplied = true;
      }

      const rawPassing = row.cumulativePercentPassing;
      const evalPassing = roundForDecision(rawPassing, decisionRounding);
      const [baseMin, baseMax] = baseLimit;
      const [effMin, effMax] = effectiveLimit;

      const passesEffective = evalPassing >= effMin && evalPassing <= effMax;
      const passesBase = evalPassing >= baseMin && evalPassing <= baseMax;

      let deviationPp = 0;
      let outOfRangeSide: "below" | "above" | null = null;

      if (!passesEffective) {
        if (evalPassing < effMin) {
          deviationPp = effMin - evalPassing;
          outOfRangeSide = "below";
        } else {
          deviationPp = evalPassing - effMax;
          outOfRangeSide = "above";
        }
        failedCount += 1;
        allExceptionPass = false;
        exceptionsList.push({
          sieveId: row.sieveId,
          label: row.label,
          measuredPassing: rawPassing,
          limit: effectiveLimit,
          deviationPp,
          side: outOfRangeSide,
        });
      } else {
        passedCount += 1;
      }

      if (!passesBase) {
        allBasePass = false;
        if (row.sieveId === "0.6") {
          provisional600Pass = false;
        } else {
          const baseDev =
            evalPassing < baseMin
              ? baseMin - evalPassing
              : evalPassing - baseMax;
          provisionalNon600Sum += baseDev;
        }
      }

      sieveDetails[row.sieveId] = {
        sieveId: row.sieveId,
        sieveSize: row.sieveSize,
        label: row.label,
        measuredPassing: rawPassing,
        baseLimit,
        effectiveLimit,
        status: passesEffective ? "pass" : "fail",
        deviationPp,
        outOfRangeSide,
        exceptionNote: applicableException ? applicableException.description : null,
      };
    }

    const canAssess = !hasBlockingInputOrMassError && profile.verificationState !== "rules_unavailable" && assessedCount > 0;
    const isFineProfile = profile.id.startsWith("fa_zone_");
    const hasProvisionalToleranceNote =
      canAssess &&
      isFineProfile &&
      !allExceptionPass &&
      provisional600Pass &&
      provisionalNon600Sum > 0 &&
      provisionalNon600Sum <= 5;

    return {
      profileId: profile.id,
      profileName: profile.name,
      standard: profile.standard,
      edition: profile.edition,
      clauseOrTable: profile.clauseOrTable,
      verificationState: profile.verificationState,
      ruleVersion: profile.ruleVersion,
      assessedSieveCount: assessedCount,
      passedSieveCount: passedCount,
      failedSieveCount: failedCount,
      isBasePassing: canAssess ? allBasePass : null,
      isExceptionAdjustedPassing: canAssess
        ? hasExceptionApplied
          ? allExceptionPass
          : allBasePass
        : null,
      hasProvisionalToleranceNote,
      provisionalToleranceDetails: hasProvisionalToleranceNote
        ? `Cumulative non-600 µm deviation is ${provisionalNon600Sum.toFixed(2)} pp (<= 5 pp). Verify IS 383:2016 Cl. 4.3 cumulative tolerance & Zone I/IV extreme-end exclusions against official standard before accepting.`
        : null,
      sieveDetails,
      exceptionsList,
    };
  });

  // 7. Determine authoritative quality status & verdict
  let qualityStatus: QualityStatus;
  if (validSampleMass === null || hasInvalidWeightEntry || duplicateSieveIds.size > 0) {
    qualityStatus = "Invalid test";
  } else if (!allRequiredMeasured) {
    qualityStatus = "Incomplete";
  } else if (massStatus === "blocking_error") {
    qualityStatus = "Check mass balance";
  } else if (hasUnavailableRules) {
    qualityStatus = "Rules unverified";
  } else {
    const anyMatches = profileComparisons.some(
      (p) => p.isExceptionAdjustedPassing === true
    );
    const targetComp = details.targetProfileId
      ? profileComparisons.find((p) => p.profileId === details.targetProfileId) || null
      : null;

    if (targetComp) {
      qualityStatus =
        targetComp.isExceptionAdjustedPassing === true
          ? "Within grading limits"
          : "Outside grading limits";
    } else {
      qualityStatus = anyMatches
        ? "Within grading limits"
        : "Outside grading limits";
    }
  }

  const canClaimDefinitiveConformance =
    qualityStatus === "Within grading limits" ||
    qualityStatus === "Outside grading limits";

  const matchingProfiles = canClaimDefinitiveConformance
    ? profileComparisons.filter((p) => p.isExceptionAdjustedPassing === true)
    : [];

  const targetProfile =
    details.targetProfileId
      ? profileComparisons.find((p) => p.profileId === details.targetProfileId) || null
      : null;

  const targetMatches =
    canClaimDefinitiveConformance && targetProfile
      ? targetProfile.isExceptionAdjustedPassing
      : null;

  // Report readiness checks
  const finalReportBlockers: string[] = [];
  if (qualityStatus === "Invalid test") {
    finalReportBlockers.push("Test contains invalid weights, duplicate apertures, or invalid sample mass.");
  } else if (qualityStatus === "Incomplete") {
    finalReportBlockers.push("One or more sieve or PAN weights are blank.");
  } else if (qualityStatus === "Check mass balance") {
    finalReportBlockers.push(
      `Mass balance difference (${absDiffPercent?.toFixed(2) ?? "—"}%) exceeds ${blockingThreshold.toFixed(1)}% limit.`
    );
  } else if (qualityStatus === "Rules unverified") {
    finalReportBlockers.push("Grading rules are unavailable for assessment.");
  }
  if (!details.sampleRef || !details.sampleRef.trim()) {
    finalReportBlockers.push("Sample Reference / ID is required for a final report.");
  }
  if (!details.dateOfTesting || !details.dateOfTesting.trim()) {
    finalReportBlockers.push("Date of Testing is required for a final report.");
  }
  if (details.isDemo) {
    finalReportBlockers.push("Demo example records are flagged as DEMO and cannot be issued as a clean client test report.");
  }

  const canIssueFinalReport = finalReportBlockers.length === 0;

  let overallSummary: string;
  let mismatchReason: string | null = null;

  if (qualityStatus === "Invalid test") {
    overallSummary = "INVALID TEST — Fix measurement or sample mass errors";
  } else if (qualityStatus === "Incomplete") {
    overallSummary = "INCOMPLETE — Enter all sieve and PAN weights (use 0 for zero)";
  } else if (qualityStatus === "Check mass balance") {
    overallSummary = `CHECK MASS BALANCE — ${direction === "shortfall" ? "Shortfall" : "Excess"} ${absDiffPercent?.toFixed(2)}% (> ${blockingThreshold.toFixed(1)}%)`;
  } else if (qualityStatus === "Rules unverified") {
    overallSummary = "RULES UNVERIFIED — Grading assessment unavailable";
  } else if (targetProfile) {
    if (targetProfile.isExceptionAdjustedPassing) {
      overallSummary = `WITHIN GRADING LIMITS (${targetProfile.profileName} · Provisional Rules)`;
    } else {
      const otherText =
        matchingProfiles.length > 0
          ? `; matches ${matchingProfiles.map((m) => m.profileName).join(", ")}`
          : "";
      overallSummary = `OUTSIDE TARGET LIMITS (${targetProfile.profileName}${otherText})`;
      mismatchReason = targetProfile.exceptionsList
        .map(
          (ex) =>
            `${ex.label}: ${ex.measuredPassing.toFixed(2)}% (${ex.side === "below" ? "below" : "above"} ${ex.limit[0]}–${ex.limit[1]}% by ${ex.deviationPp.toFixed(2)} pp)`
        )
        .join("; ");
    }
  } else if (matchingProfiles.length > 0) {
    overallSummary = `WITHIN GRADING LIMITS (${matchingProfiles.map((m) => m.profileName).join(" & ")} · Provisional Rules)`;
  } else {
    overallSummary = "OUTSIDE SPECIFIED GRADING LIMITS";
    const firstProfile = profileComparisons[0];
    if (firstProfile && firstProfile.exceptionsList.length > 0) {
      mismatchReason = firstProfile.exceptionsList
        .map(
          (ex) =>
            `${ex.label}: ${ex.measuredPassing.toFixed(2)}% (${ex.side === "below" ? "below" : "above"} ${ex.limit[0]}–${ex.limit[1]}% by ${ex.deviationPp.toFixed(2)} pp)`
        )
        .join("; ");
    }
  }

  return {
    ruleSetVersion: RULES_VERSION,
    decisionRounding,
    calculationBasisNote:
      "Original dry sample mass basis: % Ret = 100 * m_i / M, Cum % Ret = 100 * C_i / M, Passing % = 100 - Cum % Ret (evaluated without silent renormalization).",
    standards: {
      testMethod: TEST_METHOD_REFERENCE,
      gradingSpec: GRADING_SPEC_REFERENCE,
      labPolicy: {
        name: "Laboratory Mass Balance & Precision Policy",
        role: "Data Quality & Decision Rounding Controls",
        status: LAB_MASS_BALANCE_POLICY.sourceLabel,
      },
      needsEngineeringReview: NEEDS_ENGINEERING_REVIEW,
    },
    rows,
    massReconciliation: {
      originalMassG: validSampleMass,
      recoveredMassG,
      signedDiffG,
      absDiffG,
      absDiffPercent,
      direction,
      status: massStatus,
      minimumSampleMassG: minMassInfo.minimumMassG,
      minimumMassSourceNote: minMassInfo.note,
      isBelowMinimumMass,
      extraPrecisionRecommended,
      cautionThresholdPercent: cautionThreshold,
      blockingThresholdPercent: blockingThreshold,
    },
    finenessModulus,
    profileComparisons,
    qualityStatus,
    blockingErrors,
    warnings,
    verdict: {
      canClaimDefinitiveConformance,
      canIssueFinalReport,
      finalReportBlockers,
      matchingProfileIds: matchingProfiles.map((m) => m.profileId),
      matchingProfileNames: matchingProfiles.map((m) => m.profileName),
      targetProfileId: targetProfile?.profileId ?? null,
      targetProfileName: targetProfile?.profileName ?? null,
      targetMatches,
      overallSummary,
      mismatchReason,
    },
  };
}

// Legacy adapter helpers preserved for backwards compatibility
export function calculateSieveData(
  sieveData: SieveDataEntry[],
  sampleWeight: number,
  type: AggregateType
): CalculatedSieveRow[] {
  const res = evaluateSieveAnalysis(
    {
      projectName: "",
      labAgency: "",
      sourceLocation: "",
      sampleRef: "LEGACY",
      dateOfTesting: "2026-01-01",
      testedBy: "",
      checkedBy: "",
      aggregateType: type,
      sampleWeight,
    },
    sieveData
  );
  return res.rows;
}

export function calculateFM(calculatedData: CalculatedSieveRow[]): number {
  const fmSieves = [4.75, 2.36, 1.18, 0.6, 0.3, 0.15];
  let sumCumRetained = 0;
  calculatedData.forEach((row) => {
    if (
      typeof row.sieveSize === "number" &&
      fmSieves.includes(row.sieveSize) &&
      row.cumulativePercentRetained !== null
    ) {
      sumCumRetained += row.cumulativePercentRetained;
    }
  });
  return sumCumRetained / 100;
}

export function checkConformance(
  calculatedData: CalculatedSieveRow[],
  type: AggregateType
): ConformanceResult[] {
  const definitions = getSieveSetForType(type);
  const zones = getZonesForType(type);
  const entries: SieveDataEntry[] = definitions.map((def) => {
    const match = calculatedData.find((r) => r.sieveSize === def.size);
    return {
      sieveSize: def.size,
      weightRetained: match?.weightRetained ?? 0,
    };
  });
  const totalSample = calculatedData.reduce(
    (sum, r) => sum + (r.weightRetained ?? 0),
    0
  );
  const res = evaluateSieveAnalysis(
    {
      projectName: "",
      labAgency: "",
      sourceLocation: "",
      sampleRef: "LEGACY",
      dateOfTesting: "2026-01-01",
      testedBy: "",
      checkedBy: "",
      aggregateType: type,
      sampleWeight: totalSample > 0 ? totalSample : 1,
    },
    entries
  );

  return res.profileComparisons.map((comp) => {
    const sieveResults: ConformanceResult["sieveResults"] = {};
    for (const detail of Object.values(comp.sieveDetails)) {
      sieveResults[detail.sieveSize] = {
        isPassing: detail.status === "pass" || detail.status === "no_limit",
        value: detail.measuredPassing ?? 0,
        limit: detail.effectiveLimit,
      };
    }
    return {
      profileId: comp.profileId,
      zoneName: comp.profileName || zones[0]?.name || "",
      isPassing: comp.isExceptionAdjustedPassing === true,
      sieveResults,
    };
  });
}
