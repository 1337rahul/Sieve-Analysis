import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import { CalculationResult, TestDetails } from "../types";
import { renderPrintFriendlyChartPng } from "../components/ChartPanel";
import { buildReferralUrl } from "./growthLinks";

export interface ReportSnapshot {
  reportRefId: string;
  generatedAtIso: string;
  details: TestDetails;
  calculation: CalculationResult;
  selectedProfileId: string | null;
  chartPngDataUrl?: string;
  isPro: boolean;
  isDraft: boolean;
  referralCode?: string;
}

export function buildSafePdfFilename(
  details: TestDetails,
  isDraft: boolean
): string {
  const safeId =
    (details.sampleRef || "Sample")
      .trim()
      .replace(/[^a-zA-Z0-9_-]+/g, "_")
      .replace(/^_+|_+$/g, "") || "Sample";
  const datePart = (
    details.dateOfTesting || new Date().toISOString().split("T")[0]
  ).replace(/[^0-9-]/g, "");
  return isDraft
    ? `Sieve_${safeId}_${datePart}_DRAFT.pdf`
    : `Sieve_${safeId}_${datePart}.pdf`;
}

export function createReportSnapshot(params: {
  details: TestDetails;
  calculation: CalculationResult;
  selectedProfileId: string | null;
  isPro: boolean;
  forceDraft?: boolean;
  referralCode?: string;
  chartPngDataUrl?: string;
}): ReportSnapshot {
  const detailsCopy: TestDetails = JSON.parse(JSON.stringify(params.details));
  const calcCopy: CalculationResult = JSON.parse(JSON.stringify(params.calculation));
  const isDraft =
    Boolean(params.forceDraft) || !calcCopy.verdict.canIssueFinalReport;

  const now = new Date();
  const yyyymmdd = now.toISOString().slice(0, 10).replace(/-/g, "");
  const suffix = Math.random().toString(36).slice(2, 6).toUpperCase();
  const reportRefId = `RPT-${yyyymmdd}-${suffix}`;

  let chartPngDataUrl = params.chartPngDataUrl;
  if (!chartPngDataUrl && typeof document !== "undefined") {
    try {
      chartPngDataUrl = renderPrintFriendlyChartPng({
        details: detailsCopy,
        calculation: calcCopy,
        exploreProfileId: params.selectedProfileId,
      });
    } catch {
      chartPngDataUrl = undefined;
    }
  }

  return {
    reportRefId,
    generatedAtIso: now.toISOString(),
    details: detailsCopy,
    calculation: calcCopy,
    selectedProfileId: params.selectedProfileId,
    chartPngDataUrl,
    isPro: params.isPro,
    isDraft,
    referralCode: params.referralCode,
  };
}

export function buildPdfDocument(snapshot: ReportSnapshot): {
  doc: jsPDF;
  filename: string;
} {
  const { details, calculation, isPro, isDraft, reportRefId, generatedAtIso } =
    snapshot;
  const doc = new jsPDF("p", "mm", "a4");
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 15;
  const contentWidth = pageWidth - marginX * 2;
  const viralTargetUrl = buildReferralUrl(snapshot.referralCode);

  const activeProfile =
    calculation.profileComparisons.find(
      (p) => p.profileId === (snapshot.selectedProfileId || details.targetProfileId)
    ) ||
    calculation.profileComparisons[0] ||
    null;

  const addText = (
    text: string,
    x: number,
    lineY: number,
    size: number,
    font: "normal" | "bold" | "italic" = "normal",
    align: "left" | "center" | "right" = "left",
    color: [number, number, number] = [15, 23, 42]
  ) => {
    doc.setFontSize(size);
    doc.setFont("helvetica", font);
    doc.setTextColor(color[0], color[1], color[2]);
    doc.text(text, x, lineY, { align });
    doc.setTextColor(15, 23, 42);
  };

  // Watermark renderer (non-obstructing background layer for Free copies)
  const drawFreeBackgroundWatermark = () => {
    if (isPro) return;
    doc.setFontSize(8);
    doc.setFont("helvetica", "bold");
    doc.setTextColor(232, 236, 242);
    const repeater =
      "SIEVEANALYSIS.RAHULBEVINAGIDAD.COM   •   FREE EVALUATION COPY";
    for (let wy = 40; wy < 320; wy += 52) {
      for (let wx = -40; wx < 240; wx += 150) {
        doc.text(repeater, wx, wy, { angle: 32 });
      }
    }
    doc.setFontSize(22);
    doc.setTextColor(220, 226, 235);
    doc.text("IS SIEVE ANALYSIS — FREE COPY", pageWidth / 2, pageHeight / 2, {
      align: "center",
      angle: 32,
    });
    doc.setTextColor(15, 23, 42);
  };

  const drawDemoOrDraftRibbon = (pageNum: number) => {
    if (details.isDemo) {
      doc.setFillColor(254, 243, 199);
      doc.rect(marginX, 7, contentWidth, 6, "F");
      addText(
        "DEMO — example data (Not for laboratory certification)",
        pageWidth / 2,
        11.2,
        8.5,
        "bold",
        "center",
        [146, 64, 14]
      );
    } else if (isDraft) {
      doc.setFillColor(254, 226, 226);
      doc.rect(marginX, 7, contentWidth, 6, "F");
      addText(
        `DRAFT / UNVERIFIED — ${calculation.qualityStatus.toUpperCase()} — NOT FOR FINAL SUBMISSION`,
        pageWidth / 2,
        11.2,
        8,
        "bold",
        "center",
        [153, 27, 27]
      );
    }

    if (pageNum > 1) {
      addText(
        `Continuation · Sample ID: ${details.sampleRef?.trim() || "—"} · Ref: ${reportRefId}`,
        marginX,
        details.isDemo || isDraft ? 18 : 12,
        8,
        "bold",
        "left",
        [71, 85, 105]
      );
    }
  };

  drawFreeBackgroundWatermark();

  let y = details.isDemo || isDraft ? 20 : 14;

  // Header
  if (isPro && details.labLogo) {
    try {
      doc.addImage(details.labLogo, "JPEG", marginX, y - 3, 22, 16);
    } catch {
      // ignore invalid image format gracefully
    }
  }

  const titleX = isPro && details.labLogo ? pageWidth / 2 + 10 : pageWidth / 2;
  addText(
    isDraft ? "SIEVE ANALYSIS DRAFT REPORT" : "SIEVE ANALYSIS TEST REPORT",
    titleX,
    y + 2,
    15,
    "bold",
    "center"
  );
  y += 7;
  addText(
    `Method: ${calculation.standards.testMethod.name}  |  Spec: ${calculation.standards.gradingSpec.name}  |  Rules: ${calculation.ruleSetVersion}`,
    titleX,
    y,
    8.5,
    "normal",
    "center",
    [71, 85, 105]
  );
  y += 5;

  if (!isPro) {
    addText(
      "Free Evaluation Copy · sieveanalysis.rahulbevinagidad.com · Upgrade for Custom Lab Logo & Watermark-Free PDFs",
      pageWidth / 2,
      y,
      7.8,
      "bold",
      "center",
      [180, 83, 9]
    );
    doc.link(marginX, y - 3.5, contentWidth, 5, { url: viralTargetUrl });
    y += 4.5;
  }

  addText(
    `Report Ref: ${reportRefId}   |   Generated: ${generatedAtIso.slice(0, 19).replace("T", " ")} UTC`,
    pageWidth / 2,
    y,
    7.8,
    "normal",
    "center",
    [100, 116, 139]
  );
  y += 3.5;
  doc.setDrawColor(203, 213, 225);
  doc.line(marginX, y, pageWidth - marginX, y);
  y += 4.5;

  // Compact Metadata Block (blank optional fields shown as —)
  const metadataRows = [
    [
      "Project Name",
      details.projectName?.trim() || "—",
      "Sample Ref / ID",
      details.sampleRef?.trim() || "—",
    ],
    [
      "Lab / Agency",
      details.labAgency?.trim() || "—",
      "Test Date",
      details.dateOfTesting?.trim() || "—",
    ],
    [
      "Sample Source",
      details.sourceLocation?.trim() || "—",
      "Tested By",
      details.testedBy?.trim() || "—",
    ],
    [
      "Aggregate Type",
      details.aggregateType,
      "Checked By",
      details.checkedBy?.trim() || "—",
    ],
    [
      "Target Profile",
      activeProfile ? `${activeProfile.profileName} (${activeProfile.verificationState === "provisional_unverified" ? "Provisional" : "Verified"})` : "—",
      "Original Sample Mass (M)",
      calculation.massReconciliation.originalMassG !== null
        ? `${calculation.massReconciliation.originalMassG} g`
        : "—",
    ],
  ];

  autoTable(doc, {
    startY: y,
    body: metadataRows,
    theme: "grid",
    styles: {
      fontSize: 8.2,
      cellPadding: 1.8,
      font: "helvetica",
      textColor: [15, 23, 42],
      lineColor: [203, 213, 225],
    },
    columnStyles: {
      0: { fontStyle: "bold", fillColor: [248, 250, 252], cellWidth: 34 },
      1: { cellWidth: 56 },
      2: { fontStyle: "bold", fillColor: [248, 250, 252], cellWidth: 34 },
      3: { cellWidth: 56 },
    },
    margin: { left: marginX, right: marginX },
  });

  y = (doc as any).lastAutoTable.finalY + 6;

  // Prominent Data Quality & Grading Summary Box
  const mr = calculation.massReconciliation;
  const signedDiffStr =
    mr.signedDiffG !== null
      ? `${mr.signedDiffG > 0 ? "+" : ""}${mr.signedDiffG.toFixed(2)} g (${mr.absDiffPercent?.toFixed(2)}% ${mr.direction})`
      : "—";
  const fmStr = calculation.finenessModulus.applicable
    ? calculation.finenessModulus.value !== null
      ? `${calculation.finenessModulus.value.toFixed(2)} (${calculation.finenessModulus.classification})`
      : "Incomplete"
    : "N/A (Coarse / All-In)";
  const matchingStr =
    calculation.verdict.canClaimDefinitiveConformance &&
    calculation.verdict.matchingProfileNames.length > 0
      ? calculation.verdict.matchingProfileNames.join(", ")
      : calculation.verdict.canClaimDefinitiveConformance
        ? "None"
        : "Suppressed";

  autoTable(doc, {
    startY: y,
    head: [["DATA QUALITY & GRADING VERDICT SUMMARY", ""]],
    body: [
      ["Data Quality Status", calculation.qualityStatus],
      ["Assessment Summary", calculation.verdict.overallSummary],
      ["Matching Profiles", matchingStr],
      [
        "Recovered Mass (R) / Difference (R - M)",
        `${mr.recoveredMassG !== null ? `${mr.recoveredMassG.toFixed(2)} g` : "—"}  |  ${signedDiffStr}`,
      ],
      ["Fineness Modulus (FM)", fmStr],
    ],
    theme: "grid",
    headStyles: {
      fillColor: [30, 41, 59],
      textColor: [255, 255, 255],
      fontSize: 8.5,
    },
    styles: { fontSize: 8.2, cellPadding: 2, lineColor: [203, 213, 225] },
    columnStyles: {
      0: { fontStyle: "bold", fillColor: [248, 250, 252], cellWidth: 64 },
    },
    margin: { left: marginX, right: marginX },
  });

  y = (doc as any).lastAutoTable.finalY + 5;

  // Warnings / Blockers Banner if any exist
  if (
    calculation.blockingErrors.length > 0 ||
    calculation.warnings.length > 0
  ) {
    const noticeRows = [
      ...calculation.blockingErrors.map((b) => ["BLOCKING", b.message]),
      ...calculation.warnings.map((w) => ["WARNING", w.message]),
    ];
    autoTable(doc, {
      startY: y,
      body: noticeRows,
      theme: "grid",
      styles: { fontSize: 7.8, cellPadding: 1.6, lineColor: [252, 165, 165] },
      columnStyles: {
        0: {
          fontStyle: "bold",
          fillColor: [254, 242, 242],
          textColor: [153, 27, 27],
          cellWidth: 24,
        },
        1: { fillColor: [255, 251, 235], textColor: [30, 41, 59] },
      },
      margin: { left: marginX, right: marginX },
    });
    y = (doc as any).lastAutoTable.finalY + 6;
  }

  // Section 1: Sieve Measurement Table
  if (y > 235) {
    doc.addPage();
    drawFreeBackgroundWatermark();
    y = 24;
  }

  addText("1. SIEVE ANALYSIS MEASUREMENTS", marginX, y, 10, "bold");
  y += 3;

  const measurementBody = calculation.rows.map((row) => [
    row.label,
    row.weightRetained !== null ? row.weightRetained.toString() : "Blank",
    row.percentRetained !== null ? row.percentRetained.toFixed(2) : "—",
    row.cumulativePercentRetained !== null
      ? row.cumulativePercentRetained.toFixed(2)
      : "—",
    row.isPan
      ? "—"
      : row.cumulativePercentPassing !== null
        ? row.cumulativePercentPassing.toFixed(2)
        : "—",
  ]);

  autoTable(doc, {
    startY: y,
    head: [
      [
        "IS Sieve",
        "Wt. Retained (g)",
        "% Retained",
        "Cumul. % Ret.",
        "Cumul. % Pass.",
      ],
    ],
    body: measurementBody,
    theme: "grid",
    showHead: "everyPage",
    headStyles: {
      fillColor: [30, 41, 59],
      textColor: [255, 255, 255],
      fontSize: 8.2,
      halign: "center",
    },
    bodyStyles: { fontSize: 8.2, halign: "center", textColor: [15, 23, 42] },
    margin: { left: marginX, right: marginX, top: 24 },
  });

  y = (doc as any).lastAutoTable.finalY + 7;

  // Section 2: Specification Comparison Table
  if (activeProfile) {
    if (y > 225) {
      doc.addPage();
      drawFreeBackgroundWatermark();
      y = 24;
    }

    addText(
      `2. GRADING LIMIT COMPARISON — ${activeProfile.profileName.toUpperCase()} (${activeProfile.standard})`,
      marginX,
      y,
      10,
      "bold"
    );
    y += 3;

    const compRows = calculation.rows
      .filter((r) => !r.isPan)
      .map((row) => {
        const d = activeProfile.sieveDetails[row.sieveId];
        const passingStr =
          d?.measuredPassing !== null && d?.measuredPassing !== undefined
            ? d.measuredPassing.toFixed(2)
            : "—";
        const limitStr = d?.effectiveLimit
          ? `${d.effectiveLimit[0]} – ${d.effectiveLimit[1]}%`
          : d?.status === "no_limit"
            ? "No limit"
            : "—";
        const statusStr =
          d?.status === "pass"
            ? "Within"
            : d?.status === "fail"
              ? `Outside (${d.deviationPp?.toFixed(2)} pp)`
              : d?.status === "no_limit"
                ? "No limit"
                : d?.status === "rules_unavailable"
                  ? "Rules unverified"
                  : "Unassessed";
        const noteStr = d?.exceptionNote ? d.exceptionNote : "—";
        return [row.label, passingStr, limitStr, statusStr, noteStr];
      });

    autoTable(doc, {
      startY: y,
      head: [
        [
          "IS Sieve",
          "Passing (%)",
          "Permitted Range",
          "Sieve Status",
          "Exceptions / Notes",
        ],
      ],
      body: compRows,
      theme: "grid",
      showHead: "everyPage",
      headStyles: {
        fillColor: [51, 65, 85],
        textColor: [255, 255, 255],
        fontSize: 8,
        halign: "center",
      },
      bodyStyles: { fontSize: 7.8, halign: "center", textColor: [15, 23, 42] },
      columnStyles: { 4: { halign: "left", cellWidth: 50 } },
      margin: { left: marginX, right: marginX, top: 24 },
    });

    y = (doc as any).lastAutoTable.finalY + 7;
  }

  // Section 3: Particle Size Distribution Plot
  if (snapshot.chartPngDataUrl) {
    const imgWidth = contentWidth;
    const imgHeight = (contentWidth * 740) / 1280;
    if (y + imgHeight + 14 > pageHeight - 16) {
      doc.addPage();
      drawFreeBackgroundWatermark();
      y = 24;
    }
    addText("3. PARTICLE SIZE DISTRIBUTION CURVE", marginX, y, 10, "bold");
    y += 3;
    doc.addImage(
      snapshot.chartPngDataUrl,
      "PNG",
      marginX,
      y,
      imgWidth,
      imgHeight
    );
    y += imgHeight + 7;
  }

  // Section 4: User Observations (kept separate from derived results)
  if (details.specialNotes && details.specialNotes.trim().length > 0) {
    const splitNotes = doc.splitTextToSize(
      details.specialNotes.trim(),
      contentWidth - 6
    );
    const boxHeight = splitNotes.length * 4.5 + 6;
    if (y + boxHeight + 14 > pageHeight - 16) {
      doc.addPage();
      drawFreeBackgroundWatermark();
      y = 24;
    }
    addText("4. USER OBSERVATIONS & LAB REMARKS", marginX, y, 10, "bold");
    y += 3.5;
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(203, 213, 225);
    doc.rect(marginX, y, contentWidth, boxHeight, "FD");
    doc.setFontSize(8.5);
    doc.setFont("helvetica", "normal");
    doc.text(splitNotes, marginX + 3, y + 5);
    y += boxHeight + 7;
  }

  // Section 5: Method, Specification, Rule Versions & Signatory Block
  if (y > 235) {
    doc.addPage();
    drawFreeBackgroundWatermark();
    y = 24;
  }

  doc.setDrawColor(203, 213, 225);
  doc.line(marginX, y, pageWidth - marginX, y);
  y += 4.5;
  addText(
    "STANDARDS, CALCULATION BASIS & AUDIT NOTES",
    marginX,
    y,
    8.5,
    "bold"
  );
  y += 4;
  const auditLines = doc.splitTextToSize(
    [
      `Calculation Basis: ${calculation.calculationBasisNote}`,
      `Test Method: ${calculation.standards.testMethod.name} (${calculation.standards.testMethod.status})`,
      `Grading Spec: ${calculation.standards.gradingSpec.name} (${calculation.standards.gradingSpec.status})`,
      `Mass Policy: ${calculation.standards.labPolicy.status}`,
      `Rule Version: ${calculation.ruleSetVersion} | Decision Rounding: ${calculation.decisionRounding}`,
    ].join("\n"),
    contentWidth
  );
  doc.setFontSize(7.3);
  doc.setFont("helvetica", "normal");
  doc.setTextColor(71, 85, 105);
  doc.text(auditLines, marginX, y);
  doc.setTextColor(15, 23, 42);
  y += auditLines.length * 3.4 + 10;

  if (y > 268) {
    doc.addPage();
    drawFreeBackgroundWatermark();
    y = 30;
  }

  // Signatories — leave blank / dash when omitted (never fabricate names)
  const leftX = 20;
  const rightX = pageWidth - 78;
  doc.setDrawColor(148, 163, 184);
  doc.line(leftX, y, leftX + 55, y);
  doc.line(rightX, y, rightX + 55, y);
  y += 4;

  addText("Tested By:", leftX, y, 8, "bold");
  addText(details.testedBy?.trim() || "—", leftX + 18, y, 8, "normal");

  const checkerLabel =
    isPro && details.signatoryName?.trim()
      ? details.signatoryName.trim()
      : details.checkedBy?.trim() || "—";
  addText("Checked / Approved:", rightX, y, 8, "bold");
  addText(checkerLabel, rightX + 31, y, 8, "normal");

  if (isPro && details.signatoryDesignation?.trim()) {
    y += 4;
    addText(
      details.signatoryDesignation.trim(),
      rightX + 31,
      y,
      7.4,
      "italic",
      "left",
      [71, 85, 105]
    );
  }

  // Post-process headers/footers/links on all pages
  const totalPages = doc.getNumberOfPages();
  for (let pageNum = 1; pageNum <= totalPages; pageNum++) {
    doc.setPage(pageNum);
    drawDemoOrDraftRibbon(pageNum);

    if (!isPro) {
      doc.setFontSize(7.5);
      doc.setFont("helvetica", "bold");
      doc.setTextColor(180, 83, 9);
      doc.text(
        "sieveanalysis.rahulbevinagidad.com  •  Remove Watermark with Pro",
        pageWidth / 2,
        pageHeight - 7,
        { align: "center" }
      );
      doc.link(pageWidth / 2 - 52, pageHeight - 10, 104, 6, {
        url: viralTargetUrl,
      });
    }

    doc.setFontSize(7.5);
    doc.setFont("helvetica", "normal");
    doc.setTextColor(100, 116, 139);
    doc.text(
      `Ref: ${reportRefId} · ${details.sampleRef?.trim() || "—"}`,
      marginX,
      pageHeight - 7,
      { align: "left" }
    );
    doc.text(
      `Page ${pageNum} of ${totalPages}`,
      pageWidth - marginX,
      pageHeight - 7,
      { align: "right" }
    );
    doc.setTextColor(15, 23, 42);
  }

  const filename = buildSafePdfFilename(details, isDraft);
  return { doc, filename };
}

export async function generatePdfReportFromSnapshot(
  snapshot: ReportSnapshot
): Promise<string> {
  const { doc, filename } = buildPdfDocument(snapshot);
  doc.save(filename);
  return filename;
}

// Legacy wrapper retained for direct callers
export async function generatePdfReport(
  details: TestDetails,
  _calculatedData: any,
  _conformance: any,
  _fm: number,
  _massBalanceStats: any,
  isPro: boolean = false,
  referralCode?: string,
  calculationOverride?: CalculationResult
) {
  if (!calculationOverride) {
    throw new Error("CalculationResult snapshot required to build PDF report.");
  }
  const snap = createReportSnapshot({
    details,
    calculation: calculationOverride,
    selectedProfileId: details.targetProfileId || null,
    isPro,
    referralCode,
  });
  return generatePdfReportFromSnapshot(snap);
}
