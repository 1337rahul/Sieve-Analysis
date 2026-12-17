import test from "node:test";
import assert from "node:assert/strict";
import { evaluateSieveAnalysis } from "../src/utils/calculations";
import {
  createBlankTestState,
  createDemoCAState,
  createDemoFAState,
  applyAggregateTypeChange,
  analyzeAggregateTransition,
  restoreSavedTestToSession,
  applyTemplateToSession,
  clearDemoIdentityKeepMeasurements,
} from "../src/utils/sampleSession";
import {
  autoDetectColumnMapping,
  escapeCsvCell,
  exportInputsCsv,
  exportResultsCsv,
  exportWorkbookXlsxBuffer,
  extractDistinctSampleIds,
  generateTemplateCsv,
  parseCsvOrTsvText,
  parseXlsxBuffer,
  sanitizeSpreadsheetText,
  validateAndBuildImportSample,
} from "../src/utils/spreadsheetExchange";
import {
  buildTemplateFromCurrentSetup,
  duplicateTemplateRecord,
  loadTemplates,
  persistTemplates,
  StorageLike,
} from "../src/utils/templatesStorage";
import { RULE_PROFILES, RULES_VERSION } from "../src/utils/rulesRegistry";
import { RuleProfile, TestDetails } from "../src/types";

function makeDetails(overrides: Partial<TestDetails> = {}): TestDetails {
  return {
    projectName: "Test Project",
    labAgency: "Test Lab",
    sourceLocation: "Site 1",
    sampleRef: "QC-001",
    dateOfTesting: "2026-10-19",
    testedBy: "Tech A",
    checkedBy: "Eng B",
    aggregateType: "Fine Aggregate (Natural Sand)",
    sampleWeight: 500,
    targetProfileId: "fa_zone_2",
    isDemo: false,
    ...overrides,
  };
}

test("Acceptance Test A: Balanced FA (QC-001) exact arithmetic and FM 2.44", () => {
  const details = makeDetails({
    sampleRef: "QC-001",
    aggregateType: "Fine Aggregate (Natural Sand)",
    sampleWeight: 500,
    targetProfileId: "fa_zone_2",
  });
  const entries = [
    { sieveId: "10", sieveSize: 10, weightRetained: 0 },
    { sieveId: "4.75", sieveSize: 4.75, weightRetained: 10 },
    { sieveId: "2.36", sieveSize: 2.36, weightRetained: 35 },
    { sieveId: "1.18", sieveSize: 1.18, weightRetained: 55 },
    { sieveId: "0.6", sieveSize: 0.6, weightRetained: 105 },
    { sieveId: "0.3", sieveSize: 0.3, weightRetained: 175 },
    { sieveId: "0.15", sieveSize: 0.15, weightRetained: 100 },
    { sieveId: "pan", sieveSize: "pan" as const, weightRetained: 20 },
  ];

  const res = evaluateSieveAnalysis(details, entries);

  assert.equal(res.massReconciliation.originalMassG, 500);
  assert.equal(res.massReconciliation.recoveredMassG, 500);
  assert.equal(res.massReconciliation.signedDiffG, 0);
  assert.equal(res.massReconciliation.absDiffPercent, 0);
  assert.equal(res.massReconciliation.direction, "balanced");

  const passingExcludingPan = res.rows
    .filter((r) => !r.isPan)
    .map((r) => r.cumulativePercentPassing);
  assert.deepEqual(passingExcludingPan, [100, 98, 91, 80, 59, 24, 4]);

  const fmCumRetained = res.rows
    .filter((r) => ["4.75", "2.36", "1.18", "0.6", "0.3", "0.15"].includes(r.sieveId))
    .map((r) => r.cumulativePercentRetained);
  assert.deepEqual(fmCumRetained, [2, 9, 20, 41, 76, 96]);

  assert.equal(res.finenessModulus.applicable, true);
  assert.equal(res.finenessModulus.sumCumulativeRetained, 244);
  assert.ok(Math.abs((res.finenessModulus.value ?? 0) - 2.44) < 1e-9);

  assert.equal(res.qualityStatus, "Within grading limits");
  assert.equal(res.verdict.canClaimDefinitiveConformance, true);
  assert.equal(res.verdict.canIssueFinalReport, true);
  assert.deepEqual(res.verdict.matchingProfileNames, ["Zone II"]);
});

test("Acceptance Test B: Balanced CA (CA-20-002) 5000g passing & separate minimum-mass eligibility check", () => {
  const details = makeDetails({
    sampleRef: "CA-20-002",
    aggregateType: "Coarse Aggregate – 20 mm Nominal Size",
    sampleWeight: 5000,
    targetProfileId: "ca_20_single",
  });
  const entries = [
    { sieveId: "40", sieveSize: 40, weightRetained: 0 },
    { sieveId: "20", sieveSize: 20, weightRetained: 350 },
    { sieveId: "16", sieveSize: 16, weightRetained: 1500 },
    { sieveId: "12.5", sieveSize: 12.5, weightRetained: 1850 },
    { sieveId: "10", sieveSize: 10, weightRetained: 1000 },
    { sieveId: "4.75", sieveSize: 4.75, weightRetained: 250 },
    { sieveId: "2.36", sieveSize: 2.36, weightRetained: 0 },
    { sieveId: "pan", sieveSize: "pan" as const, weightRetained: 50 },
  ];

  const res = evaluateSieveAnalysis(details, entries);

  assert.equal(res.massReconciliation.recoveredMassG, 5000);
  assert.equal(res.massReconciliation.absDiffG, 0);
  assert.equal(res.massReconciliation.isBelowMinimumMass, true);
  assert.equal(res.finenessModulus.applicable, false);
  assert.equal(res.finenessModulus.value, null);

  const passingBeforePan = res.rows
    .filter((r) => !r.isPan)
    .map((r) => r.cumulativePercentPassing);
  assert.deepEqual(passingBeforePan, [100, 93, 63, 26, 6, 1, 1]);

  assert.equal(res.qualityStatus, "Within grading limits");
  assert.deepEqual(res.verdict.matchingProfileNames, ["Single Sized"]);
  assert.ok(res.warnings.some((w) => w.code === "BELOW_MINIMUM_MASS"));
});

test("Acceptance Test C: Shortfall (-15g), Excess (+15g), threshold boundaries (0.5%, 2.0%), and clear recovery", () => {
  const baseDetails = makeDetails({ sampleRef: "QC-001", sampleWeight: 500 });
  const baseEntries = [
    { sieveId: "10", sieveSize: 10, weightRetained: 0 },
    { sieveId: "4.75", sieveSize: 4.75, weightRetained: 10 },
    { sieveId: "2.36", sieveSize: 2.36, weightRetained: 35 },
    { sieveId: "1.18", sieveSize: 1.18, weightRetained: 55 },
    { sieveId: "0.6", sieveSize: 0.6, weightRetained: 105 },
    { sieveId: "0.3", sieveSize: 0.3, weightRetained: 175 },
    { sieveId: "0.15", sieveSize: 0.15, weightRetained: 100 },
    { sieveId: "pan", sieveSize: "pan" as const, weightRetained: 5 },
  ];

  // Shortfall: PAN = 5 -> 485 g
  const shortfall = evaluateSieveAnalysis(baseDetails, baseEntries);
  assert.equal(shortfall.massReconciliation.recoveredMassG, 485);
  assert.equal(shortfall.massReconciliation.signedDiffG, -15);
  assert.equal(shortfall.massReconciliation.absDiffPercent, 3);
  assert.equal(shortfall.massReconciliation.direction, "shortfall");
  assert.equal(shortfall.qualityStatus, "Check mass balance");
  assert.equal(shortfall.verdict.canClaimDefinitiveConformance, false);
  assert.equal(shortfall.verdict.canIssueFinalReport, false);

  // Excess: PAN = 35 -> 515 g
  const excessEntries = baseEntries.map((e) =>
    e.sieveId === "pan" ? { ...e, weightRetained: 35 } : e
  );
  const excess = evaluateSieveAnalysis(baseDetails, excessEntries);
  assert.equal(excess.massReconciliation.recoveredMassG, 515);
  assert.equal(excess.massReconciliation.signedDiffG, 15);
  assert.equal(excess.massReconciliation.absDiffPercent, 3);
  assert.equal(excess.massReconciliation.direction, "excess");
  assert.equal(excess.qualityStatus, "Check mass balance");
  assert.equal(excess.verdict.canClaimDefinitiveConformance, false);
  assert.equal(excess.verdict.canIssueFinalReport, false);

  // Restore PAN = 20 -> clean
  const restoredEntries = baseEntries.map((e) =>
    e.sieveId === "pan" ? { ...e, weightRetained: 20 } : e
  );
  const restored = evaluateSieveAnalysis(baseDetails, restoredEntries);
  assert.equal(restored.qualityStatus, "Within grading limits");
  assert.equal(restored.verdict.canIssueFinalReport, true);
  assert.equal(restored.blockingErrors.length, 0);

  // Exact equality and just-above checks for 0.5% and 2.0% on M = 500 g
  // 0.50% = 2.5 g -> PAN = 22.5 g (R = 502.5) -> ok
  const eq05 = evaluateSieveAnalysis(
    baseDetails,
    baseEntries.map((e) => (e.sieveId === "pan" ? { ...e, weightRetained: 22.5 } : e))
  );
  assert.equal(eq05.massReconciliation.status, "ok");

  // 0.52% = 2.6 g -> PAN = 22.6 g (R = 502.6) -> caution
  const over05 = evaluateSieveAnalysis(
    baseDetails,
    baseEntries.map((e) => (e.sieveId === "pan" ? { ...e, weightRetained: 22.6 } : e))
  );
  assert.equal(over05.massReconciliation.status, "caution");

  // 2.00% = 10 g -> PAN = 30 g (R = 510) -> caution (not blocking since <= 2.0%)
  const eq20 = evaluateSieveAnalysis(
    baseDetails,
    baseEntries.map((e) => (e.sieveId === "pan" ? { ...e, weightRetained: 30 } : e))
  );
  assert.equal(eq20.massReconciliation.status, "caution");
  assert.equal(eq20.verdict.canClaimDefinitiveConformance, true);

  // 2.02% = 10.1 g -> PAN = 30.1 g (R = 510.1) -> blocking_error
  const over20 = evaluateSieveAnalysis(
    baseDetails,
    baseEntries.map((e) => (e.sieveId === "pan" ? { ...e, weightRetained: 30.1 } : e))
  );
  assert.equal(over20.massReconciliation.status, "blocking_error");
  assert.equal(over20.qualityStatus, "Check mass balance");
});

test("Acceptance Test D: Synthetic 35-59% unrounded boundaries, unassessed, simultaneous match, unavailable rules, and crushed sand exception", () => {
  const syntheticProfile: RuleProfile = {
    id: "synth_range",
    name: "Synthetic 35-59",
    standard: "TEST-ONLY",
    edition: "test",
    clauseOrTable: "Synthetic",
    aggregateTypes: ["Fine Aggregate (Natural Sand)"],
    nominalSizeMm: 4.75,
    units: "% passing",
    ruleVersion: "test",
    verificationState: "test_only",
    limitsBySieve: {
      "10": null,
      "4.75": null,
      "2.36": null,
      "1.18": null,
      "0.6": [35, 59],
      "0.3": null,
      "0.15": null,
    },
    exceptions: [],
    needsReviewNotes: [],
  };

  const eval600Passing = (passingPct600: number) => {
    const cumRetained600 = 100 - passingPct600;
    const ret600 = cumRetained600 * 10; // M = 1000g -> weight = cumRet * 10
    const pan = 1000 - ret600;
    return evaluateSieveAnalysis(
      makeDetails({ sampleWeight: 1000, targetProfileId: "synth_range" }),
      [
        { sieveId: "10", sieveSize: 10, weightRetained: 0 },
        { sieveId: "4.75", sieveSize: 4.75, weightRetained: 0 },
        { sieveId: "2.36", sieveSize: 2.36, weightRetained: 0 },
        { sieveId: "1.18", sieveSize: 1.18, weightRetained: 0 },
        { sieveId: "0.6", sieveSize: 0.6, weightRetained: ret600 },
        { sieveId: "0.3", sieveSize: 0.3, weightRetained: 0 },
        { sieveId: "0.15", sieveSize: 0.15, weightRetained: 0 },
        { sieveId: "pan", sieveSize: "pan", weightRetained: pan },
      ],
      { profilesOverride: [syntheticProfile], decisionRounding: "unrounded" }
    );
  };

  assert.equal(eval600Passing(35).qualityStatus, "Within grading limits");
  assert.equal(eval600Passing(59).qualityStatus, "Within grading limits");

  const low = eval600Passing(34.99);
  assert.equal(low.qualityStatus, "Outside grading limits");
  assert.ok(Math.abs((low.profileComparisons[0].sieveDetails["0.6"].deviationPp ?? 0) - 0.01) < 1e-6);

  const high = eval600Passing(59.01);
  assert.equal(high.qualityStatus, "Outside grading limits");
  assert.ok(Math.abs((high.profileComparisons[0].sieveDetails["0.6"].deviationPp ?? 0) - 0.01) < 1e-6);

  // Missing 0.6 value -> unassessed, and missing PAN -> incomplete verdict suppressed
  const missing06 = evaluateSieveAnalysis(
    makeDetails({ sampleWeight: 1000, targetProfileId: "synth_range" }),
    [
      { sieveId: "10", sieveSize: 10, weightRetained: 0 },
      { sieveId: "4.75", sieveSize: 4.75, weightRetained: 0 },
      { sieveId: "2.36", sieveSize: 2.36, weightRetained: 0 },
      { sieveId: "1.18", sieveSize: 1.18, weightRetained: 0 },
      { sieveId: "0.6", sieveSize: 0.6, weightRetained: null, rawInput: "" },
      { sieveId: "0.3", sieveSize: 0.3, weightRetained: 0 },
      { sieveId: "0.15", sieveSize: 0.15, weightRetained: 0 },
      { sieveId: "pan", sieveSize: "pan", weightRetained: 500 },
    ],
    { profilesOverride: [syntheticProfile] }
  );
  assert.equal(missing06.qualityStatus, "Incomplete");
  assert.equal(missing06.profileComparisons[0].sieveDetails["0.6"].status, "unassessed");
  assert.equal(missing06.profileComparisons[0].isBasePassing, null);

  // Simultaneous matches
  const matchA = { ...syntheticProfile, id: "synth_a", name: "Match A" };
  const matchB = { ...syntheticProfile, id: "synth_b", name: "Match B" };
  const simultaneous = evaluateSieveAnalysis(
    makeDetails({ sampleWeight: 1000, targetProfileId: null }),
    [
      { sieveId: "10", sieveSize: 10, weightRetained: 0 },
      { sieveId: "4.75", sieveSize: 4.75, weightRetained: 0 },
      { sieveId: "2.36", sieveSize: 2.36, weightRetained: 0 },
      { sieveId: "1.18", sieveSize: 1.18, weightRetained: 0 },
      { sieveId: "0.6", sieveSize: 0.6, weightRetained: 500 },
      { sieveId: "0.3", sieveSize: 0.3, weightRetained: 0 },
      { sieveId: "0.15", sieveSize: 0.15, weightRetained: 0 },
      { sieveId: "pan", sieveSize: "pan", weightRetained: 500 },
    ],
    { profilesOverride: [matchA, matchB] }
  );
  assert.deepEqual(simultaneous.verdict.matchingProfileNames, ["Match A", "Match B"]);

  // Unavailable rules
  const unavailable = evaluateSieveAnalysis(
    makeDetails({ sampleWeight: 1000 }),
    [
      { sieveId: "10", sieveSize: 10, weightRetained: 0 },
      { sieveId: "4.75", sieveSize: 4.75, weightRetained: 0 },
      { sieveId: "2.36", sieveSize: 2.36, weightRetained: 0 },
      { sieveId: "1.18", sieveSize: 1.18, weightRetained: 0 },
      { sieveId: "0.6", sieveSize: 0.6, weightRetained: 500 },
      { sieveId: "0.3", sieveSize: 0.3, weightRetained: 0 },
      { sieveId: "0.15", sieveSize: 0.15, weightRetained: 0 },
      { sieveId: "pan", sieveSize: "pan", weightRetained: 500 },
    ],
    { profilesOverride: [{ ...syntheticProfile, verificationState: "rules_unavailable" }] }
  );
  assert.equal(unavailable.qualityStatus, "Rules unverified");
  assert.equal(unavailable.verdict.canClaimDefinitiveConformance, false);

  // Manufactured / Crushed Sand 150 um exception (18% passing passes under M-sand 0-20 exception, fails base 0-10)
  const crushedRes = evaluateSieveAnalysis(
    makeDetails({
      aggregateType: "Fine Aggregate (Manufactured / Crushed Sand)",
      sampleWeight: 500,
      targetProfileId: "fa_zone_2",
    }),
    [
      { sieveId: "10", sieveSize: 10, weightRetained: 0 },
      { sieveId: "4.75", sieveSize: 4.75, weightRetained: 10 },
      { sieveId: "2.36", sieveSize: 2.36, weightRetained: 35 },
      { sieveId: "1.18", sieveSize: 1.18, weightRetained: 55 },
      { sieveId: "0.6", sieveSize: 0.6, weightRetained: 105 },
      { sieveId: "0.3", sieveSize: 0.3, weightRetained: 175 },
      { sieveId: "0.15", sieveSize: 0.15, weightRetained: 30 }, // passing = 18%
      { sieveId: "pan", sieveSize: "pan", weightRetained: 90 },
    ]
  );
  const zone2 = crushedRes.profileComparisons.find((p) => p.profileId === "fa_zone_2")!;
  assert.equal(zone2.isBasePassing, false);
  assert.equal(zone2.isExceptionAdjustedPassing, true);
  assert.ok(zone2.sieveDetails["0.15"].exceptionNote);
});

test("Acceptance Test E1: Demo FA -> Demo CA -> Demo FA single-click atomic transition & negative/zero/duplicate guards", () => {
  // Single-click Demo FA -> Demo CA -> Demo FA -> Demo CA -> Demo CA
  const fa1 = createDemoFAState("2026-10-19");
  assert.equal(fa1.details.sampleRef, "FA-001");
  assert.equal(fa1.details.sampleWeight, 500);
  assert.equal(fa1.details.isDemo, true);

  const ca1 = createDemoCAState("2026-10-19");
  assert.equal(ca1.details.sampleRef, "CA-20-002");
  assert.equal(ca1.details.sampleWeight, 5000);
  assert.equal(ca1.sieveData.find((r) => r.sieveId === "16")?.weightRetained, 1500);
  const caCalc = evaluateSieveAnalysis(ca1.details, ca1.sieveData);
  assert.equal(caCalc.massReconciliation.recoveredMassG, 5000);
  assert.equal(caCalc.massReconciliation.absDiffPercent, 0);
  assert.equal(caCalc.qualityStatus, "Within grading limits");

  const fa2 = createDemoFAState("2026-10-19");
  assert.equal(fa2.details.sampleWeight, 500);
  assert.equal(fa2.sieveData.find((r) => r.sieveId === "0.3")?.weightRetained, 175);

  // Aggregate change uses stable sieve IDs, never row index, and flags incompatible rows
  const transition = analyzeAggregateTransition(
    fa1,
    "Coarse Aggregate – 20 mm Nominal Size"
  );
  assert.ok(transition.incompatibleSievesWithData.some((i) => i.sieveId === "0.3"));

  const preserved = applyAggregateTypeChange(
    fa1,
    "Coarse Aggregate – 20 mm Nominal Size",
    "preserve_matching"
  );
  assert.equal(preserved.sieveData.find((r) => r.sieveId === "10")?.weightRetained, 0);
  assert.equal(preserved.sieveData.find((r) => r.sieveId === "4.75")?.weightRetained, 10);
  assert.equal(preserved.sieveData.find((r) => r.sieveId === "16")?.weightRetained, null);

  // Demo identity cleared explicitly without losing measurements
  const nonDemo = clearDemoIdentityKeepMeasurements(fa1);
  assert.equal(nonDemo.details.isDemo, false);
  assert.equal(nonDemo.details.projectName, "");
  assert.equal(nonDemo.sieveData.find((r) => r.sieveId === "0.3")?.weightRetained, 175);

  // Negative weight, zero denominator, duplicate aperture guards
  const invalid = evaluateSieveAnalysis(
    makeDetails({ sampleWeight: 0 }),
    [
      { sieveId: "10", sieveSize: 10, weightRetained: -2 },
      { sieveId: "10", sieveSize: 10, weightRetained: 5 },
    ]
  );
  assert.equal(invalid.qualityStatus, "Invalid test");
  assert.ok(invalid.blockingErrors.some((e) => e.code === "INVALID_SAMPLE_MASS"));
  assert.ok(invalid.blockingErrors.some((e) => e.code === "DUPLICATE_APERTURE"));
  assert.ok(invalid.blockingErrors.some((e) => e.code === "INVALID_SIEVE_WEIGHT"));
  assert.equal(invalid.verdict.canIssueFinalReport, false);
});

test("Acceptance Test E2: CSV & XLSX round-trips, formula-injection escaping, duplicate 0.6/0.600, macros, and formulas", async () => {
  const sampleCsv = [
    "sample_id,aggregate_type,sample_mass_g,sieve_mm,retained_g,project,notes",
    '00123,fine_natural,500,10,0,"Bridge, Pier 2","Normal note with 600 µm check"',
    '00123,fine_natural,500,4.75,10,"Bridge, Pier 2","Normal note with 600 µm check"',
    '00123,fine_natural,500,2.36,35,"Bridge, Pier 2","Normal note with 600 µm check"',
    '00123,fine_natural,500,1.18,55,"Bridge, Pier 2","Normal note with 600 µm check"',
    '00123,fine_natural,500,600 µm,105,"Bridge, Pier 2","Normal note with 600 µm check"',
    '00123,fine_natural,500,0.300,175,"Bridge, Pier 2","Normal note with 600 µm check"',
    '00123,fine_natural,500,0.150,100,"Bridge, Pier 2","Normal note with 600 µm check"',
    '00123,fine_natural,500,PAN,20,"Bridge, Pier 2","Normal note with 600 µm check"',
  ].join("\n");

  const parsed = parseCsvOrTsvText(sampleCsv);
  assert.equal(parsed.errors.length, 0);
  const sheet = { sheetName: "CSV", headers: parsed.headers, rows: parsed.rows };
  const mapping = autoDetectColumnMapping(sheet.headers);
  const summary = validateAndBuildImportSample({
    sheet,
    mapping,
    selectedSampleId: extractDistinctSampleIds(sheet, mapping)[0],
    confirmUnitConversion: true,
  });

  assert.equal(summary.errors.length, 0);
  assert.equal(summary.sampleId, "00123");
  assert.ok(summary.session);
  assert.equal(summary.session.details.sampleRef, "00123");
  assert.equal(summary.session.details.projectName, "Bridge, Pier 2");
  assert.equal(summary.session.sieveData.find((r) => r.sieveId === "0.6")?.weightRetained, 105);

  const calc = evaluateSieveAnalysis(summary.session.details, summary.session.sieveData);
  assert.equal(calc.finenessModulus.value, 2.44);

  // Formula-injection guard including leading whitespace and control characters
  assert.equal(sanitizeSpreadsheetText("=SUM(A1:A2)"), "'=SUM(A1:A2)");
  assert.equal(sanitizeSpreadsheetText("  \t+cmd|'/C calc'!A0"), "'  \t+cmd|'/C calc'!A0");
  assert.equal(escapeCsvCell(" -1+1"), "' -1+1");
  assert.equal(escapeCsvCell(" -1,1"), '"\' -1,1"');

  // Export CSV + re-import round trip
  const exportedInputsCsv = exportInputsCsv(summary.session.details, summary.session.sieveData);
  const reParsed = parseCsvOrTsvText(exportedInputsCsv);
  const reSheet = { sheetName: "CSV", headers: reParsed.headers, rows: reParsed.rows };
  const reSummary = validateAndBuildImportSample({
    sheet: reSheet,
    mapping: autoDetectColumnMapping(reSheet.headers),
    selectedSampleId: "00123",
  });
  assert.equal(reSummary.errors.length, 0);
  assert.equal(reSummary.session?.details.sampleRef, "00123");
  assert.equal(reSummary.session?.sieveData.find((r) => r.sieveId === "10")?.weightRetained, 0);

  // Results CSV includes status & rule version
  const resCsv = exportResultsCsv(summary.session.details, calc);
  assert.ok(resCsv.includes(RULES_VERSION));
  assert.ok(resCsv.includes("Within grading limits"));

  // Real XLSX export -> parse -> import round trip
  const xlsxBytes = await exportWorkbookXlsxBuffer({
    details: summary.session.details,
    entries: summary.session.sieveData,
    calc,
  });
  const parsedXlsx = await parseXlsxBuffer(xlsxBytes);
  assert.equal(parsedXlsx.errors.length, 0);
  assert.deepEqual(
    parsedXlsx.workbook?.sheets.map((s) => s.sheetName),
    ["Inputs", "Results", "Rules"]
  );
  const inputsSheet = parsedXlsx.workbook!.sheets[0];
  const xlsxReImport = validateAndBuildImportSample({
    sheet: inputsSheet,
    mapping: autoDetectColumnMapping(inputsSheet.headers),
    selectedSampleId: "00123",
  });
  assert.equal(xlsxReImport.errors.length, 0);
  assert.equal(xlsxReImport.session?.details.sampleRef, "00123");
  assert.equal(xlsxReImport.session?.sieveData.find((r) => r.sieveId === "10")?.weightRetained, 0);

  // Reject duplicate 0.6 and 0.600 rows
  const dupCsv = [
    "sample_id,aggregate_type,sample_mass_g,sieve_mm,retained_g",
    "QC-DUP,fine_natural,500,0.6,50",
    "QC-DUP,fine_natural,500,0.600,55",
  ].join("\n");
  const dupParsed = parseCsvOrTsvText(dupCsv);
  const dupSheet = { sheetName: "CSV", headers: dupParsed.headers, rows: dupParsed.rows };
  const dupSummary = validateAndBuildImportSample({
    sheet: dupSheet,
    mapping: autoDetectColumnMapping(dupSheet.headers),
    selectedSampleId: "QC-DUP",
  });
  assert.ok(dupSummary.errors.some((e) => e.reason.includes("Duplicate aperture")));

  // Reject corrupt XLSX buffer
  const corrupt = await parseXlsxBuffer(new Uint8Array([1, 2, 3, 4]));
  assert.ok(corrupt.errors.length > 0);

  // Reject macro-enabled workbook and formula cells in XLSX
  const JSZip = (await import("jszip")).default;
  const macroZip = new JSZip();
  macroZip.file("xl/vbaProject.bin", "binary");
  const macroRes = await parseXlsxBuffer(await macroZip.generateAsync({ type: "uint8array" }));
  assert.ok(macroRes.errors[0].reason.includes("Macro-enabled"));

  const formulaZip = new JSZip();
  formulaZip.file("[Content_Types].xml", `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"></Types>`);
  formulaZip.file("xl/workbook.xml", `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>`);
  formulaZip.file("xl/_rels/workbook.xml.rels", `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>`);
  formulaZip.file("xl/worksheets/sheet1.xml", `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>retained_g</t></is></c></row><row r="2"><c r="A2"><f>SUM(1,2)</f><v>3</v></c></row></sheetData></worksheet>`);
  const formulaRes = await parseXlsxBuffer(await formulaZip.generateAsync({ type: "uint8array" }));
  assert.ok(formulaRes.errors[0].reason.includes("Formula cell detected"));

  // Blank & filled templates
  const blankTpl = generateTemplateCsv("Fine Aggregate (Natural Sand)", false);
  assert.ok(blankTpl.includes("sample_id,aggregate_type,sample_mass_g,sieve_mm,retained_g"));
});

test("Acceptance Test E3: Templates, localStorage failure handling, and legacy archive migration", () => {
  const brokenStorage: StorageLike = {
    getItem: () => {
      throw new Error("QuotaExceededError");
    },
    setItem: () => {
      throw new Error("QuotaExceededError");
    },
  };

  const loadErr = loadTemplates(brokenStorage);
  assert.equal(loadErr.templates.length, 0);
  assert.ok(loadErr.error);

  const mem = new Map<string, string>();
  const goodStorage: StorageLike = {
    getItem: (k) => mem.get(k) ?? null,
    setItem: (k, v) => mem.set(k, v),
  };

  const tpl = buildTemplateFromCurrentSetup({
    name: "Highway 20mm CA",
    details: makeDetails({
      sampleRef: "SECRET-SAMPLE-99",
      aggregateType: "Coarse Aggregate – 20 mm Nominal Size",
      sampleWeight: 25000,
      specialNotes: "Client confidential note",
      signatoryName: "Dr. Signatory",
      testedBy: "Tech X",
    }),
    includeLabDefaults: true,
  });

  // Template must NEVER store sampleRef, notes, testedBy, weights, or signatures
  assert.equal((tpl as any).sampleRef, undefined);
  assert.equal((tpl as any).specialNotes, undefined);
  assert.equal((tpl as any).signatoryName, undefined);

  const dup = duplicateTemplateRecord(tpl);
  assert.equal(dup.name, "Highway 20mm CA (Copy)");

  const saveRes = persistTemplates([tpl, dup], goodStorage);
  assert.equal(saveRes.ok, true);
  assert.equal(loadTemplates(goodStorage).templates.length, 2);

  const applied = applyTemplateToSession(tpl, "2026-10-19");
  assert.equal(applied.details.sampleRef, "");
  assert.equal(applied.details.specialNotes, "");
  assert.equal(applied.sieveData.every((r) => r.weightRetained === null), true);

  // Legacy archive restoration flags missing ruleVersion cleanly
  const restored = restoreSavedTestToSession({
    id: "old-1",
    timestamp: 1700000000000,
    details: makeDetails({ sampleRef: "OLD-01", sampleWeight: 500 }),
    sieveData: [{ sieveSize: 4.75, weightRetained: 10 }],
    resultSummary: "Zone II CONFORMING",
  });
  assert.ok(restored.ruleMismatchNotice);
  assert.equal(restored.session.details.sampleRef, "OLD-01");
  assert.equal(restored.session.sieveData.find((r) => r.sieveId === "4.75")?.weightRetained, 10);
});
