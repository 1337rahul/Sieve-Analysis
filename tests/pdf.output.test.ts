import test from "node:test";
import assert from "node:assert/strict";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { evaluateSieveAnalysis } from "../src/utils/calculations";
import { createReportSnapshot, buildPdfDocument } from "../src/utils/PdfGenerator";
import { createDemoFAState } from "../src/utils/sampleSession";
import { TestDetails, SieveDataEntry } from "../src/types";

async function extractPdfTextByPage(pdfBytes: Uint8Array): Promise<string[]> {
  const loadingTask = getDocument({
    data: pdfBytes,
    verbosity: 0,
  });
  const pdf = await loadingTask.promise;
  const pages: string[] = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const content = await page.getTextContent();
    const strings = content.items
      .map((item: any) => (typeof item?.str === "string" ? item.str : ""))
      .filter(Boolean);
    pages.push(strings.join(" "));
  }
  await loadingTask.destroy();
  return pages;
}

function makeCleanFaSample(overrides: Partial<TestDetails> = {}): {
  details: TestDetails;
  entries: SieveDataEntry[];
} {
  const details: TestDetails = {
    projectName: "Metro Viaduct Package 4",
    labAgency: "Precision Materials Lab",
    sampleRef: "QC-001",
    dateOfTesting: "2026-10-19",
    sourceLocation: "Kaveri Basin",
    sampleWeight: 500,
    sampleWeightRaw: "500",
    aggregateType: "Fine Aggregate (Natural Sand)",
    testedBy: "R. Sharma",
    checkedBy: "A. Verma",
    specialNotes: "",
    targetProfileId: "fa_zone_2",
    isDemo: false,
    ...overrides,
  };
  const entries: SieveDataEntry[] = [
    { sieveId: "10", sieveSize: 10, weightRetained: 0, rawInput: "0" },
    { sieveId: "4.75", sieveSize: 4.75, weightRetained: 10, rawInput: "10" },
    { sieveId: "2.36", sieveSize: 2.36, weightRetained: 35, rawInput: "35" },
    { sieveId: "1.18", sieveSize: 1.18, weightRetained: 55, rawInput: "55" },
    { sieveId: "0.6", sieveSize: 0.6, weightRetained: 105, rawInput: "105" },
    { sieveId: "0.3", sieveSize: 0.3, weightRetained: 175, rawInput: "175" },
    { sieveId: "0.15", sieveSize: 0.15, weightRetained: 100, rawInput: "100" },
    { sieveId: "pan", sieveSize: "pan", weightRetained: 20, rawInput: "20" },
  ];
  return { details, entries };
}

test("Acceptance Test F1: Clean Pro PDF vs Free Watermarked PDF, omitted signatory, and output parity", async () => {
  const { details, entries } = makeCleanFaSample({
    testedBy: "",
    checkedBy: "",
    signatoryName: "Dr. Signatory",
    signatoryDesignation: "Chief Materials Engineer",
  });
  const calc = evaluateSieveAnalysis(details, entries);
  assert.equal(calc.finenessModulus.value, 2.44);
  assert.equal(calc.qualityStatus, "Within grading limits");

  // 1. Free watermarked report
  const freeSnap = createReportSnapshot({
    details,
    calculation: calc,
    selectedProfileId: "fa_zone_2",
    isPro: false,
    referralCode: "REF123",
  });
  const freeBuilt = buildPdfDocument(freeSnap);
  assert.equal(freeBuilt.filename, "Sieve_QC-001_2026-10-19.pdf");
  const freeBytes = new Uint8Array(freeBuilt.doc.output("arraybuffer") as ArrayBuffer);
  const freePages = await extractPdfTextByPage(freeBytes);
  const freeAllText = freePages.join("\n");

  assert.ok(freeAllText.includes("FREE EVALUATION COPY"));
  assert.ok(freeAllText.includes("sieveanalysis.rahulbevinagidad.com"));
  assert.ok(freeAllText.includes("QC-001"));
  assert.ok(freeAllText.includes("2.44"));
  assert.ok(freeAllText.includes("0.600 mm (600 μm)") || freeAllText.includes("0.600 mm (600 µm)"));
  assert.ok(freeAllText.includes(calc.ruleSetVersion));
  assert.ok(!freeAllText.includes("Dr. Signatory"), "Free report must not print Pro signatory");
  // Never fabricate testedBy/checkedBy names when omitted
  assert.match(freeAllText, /Tested By\s+—/);
  assert.match(freeAllText, /Checked By\s+—/);
  assert.match(freeAllText, /Tested By:\s+—/);
  assert.match(freeAllText, /Checked \/ Approved:\s+—/);

  // 2. Pro watermark-free report with custom signatory
  const proSnap = createReportSnapshot({
    details,
    calculation: calc,
    selectedProfileId: "fa_zone_2",
    isPro: true,
  });
  const proBuilt = buildPdfDocument(proSnap);
  const proBytes = new Uint8Array(proBuilt.doc.output("arraybuffer") as ArrayBuffer);
  const proPages = await extractPdfTextByPage(proBytes);
  const proAllText = proPages.join("\n");

  assert.ok(!proAllText.includes("FREE EVALUATION COPY"), "Pro PDF must omit free watermark");
  assert.ok(proAllText.includes("Dr. Signatory"));
  assert.ok(proAllText.includes("Chief Materials Engineer"));
  assert.ok(proAllText.includes("Page 1 of"));
});

test("Acceptance Test F2: Demo ribbon on every page, Draft ribbon for shortfall, and long notes wrapping", async () => {
  // Demo sample with long 320-char notes to force multi-page continuation header check
  const demo = createDemoFAState("2026-10-19");
  demo.details.specialNotes =
    "Long observation line: ".repeat(28) + "Sample dried at 110C before dry sieving (600 um check).";
  const demoCalc = evaluateSieveAnalysis(demo.details, demo.sieveData);

  const demoSnap = createReportSnapshot({
    details: demo.details,
    calculation: demoCalc,
    selectedProfileId: "fa_zone_2",
    isPro: true,
  });
  const demoBuilt = buildPdfDocument(demoSnap);
  assert.equal(demoBuilt.filename, "Sieve_FA-001_2026-10-19_DRAFT.pdf");
  const demoPages = await extractPdfTextByPage(
    new Uint8Array(demoBuilt.doc.output("arraybuffer") as ArrayBuffer)
  );
  assert.ok(demoPages.length >= 2, `Expected multi-page demo PDF with long notes, got ${demoPages.length}`);
  for (let i = 0; i < demoPages.length; i++) {
    assert.ok(
      demoPages[i].includes("DEMO — example data"),
      `Page ${i + 1} missing DEMO ribbon`
    );
    assert.ok(
      demoPages[i].includes(`Page ${i + 1} of ${demoPages.length}`),
      `Page ${i + 1} missing Page X of Y footer`
    );
    if (i > 0) {
      assert.ok(
        demoPages[i].includes("Continuation") && demoPages[i].includes("FA-001"),
        `Continuation header missing on page ${i + 1}`
      );
    }
  }

  // Mass-balance shortfall (PAN = 5 g -> 3.00% shortfall -> DRAFT / UNVERIFIED ribbon)
  const { details, entries } = makeCleanFaSample();
  entries[entries.length - 1] = { sieveId: "pan", sieveSize: "pan", weightRetained: 5, rawInput: "5" };
  const badCalc = evaluateSieveAnalysis(details, entries);
  assert.equal(badCalc.verdict.canIssueFinalReport, false);

  const draftSnap = createReportSnapshot({
    details,
    calculation: badCalc,
    selectedProfileId: "fa_zone_2",
    isPro: true,
    forceDraft: true,
  });
  const draftBuilt = buildPdfDocument(draftSnap);
  const draftPages = await extractPdfTextByPage(
    new Uint8Array(draftBuilt.doc.output("arraybuffer") as ArrayBuffer)
  );
  const draftText = draftPages.join("\n");
  assert.ok(draftText.includes("DRAFT / UNVERIFIED"));
  assert.ok(draftText.includes("3.00% shortfall"));
});
