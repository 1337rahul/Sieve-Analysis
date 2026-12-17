import clsx from "clsx";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { CalculationResult, SieveDataEntry, TestDetails } from "../types";
import { AGGREGATE_IMPORT_CODE_MAP } from "../utils/rulesRegistry";
import { TestSessionState } from "../utils/sampleSession";
import {
  autoDetectColumnMapping,
  CanonicalImportField,
  ColumnMapping,
  exportInputsCsv,
  exportResultsCsv,
  exportWorkbookXlsxBuffer,
  extractDistinctSampleIds,
  generateTemplateCsv,
  MAX_SPREADSHEET_FILE_BYTES,
  parseCsvOrTsvText,
  ParsedWorkbookContainer,
  parseXlsxBuffer,
  SpreadsheetParseError,
  validateAndBuildImportSample,
} from "../utils/spreadsheetExchange";

interface SpreadsheetModalProps {
  isOpen: boolean;
  initialTab?: "import" | "export";
  initialPasteText?: string;
  onClose: () => void;
  details: TestDetails;
  sieveData: SieveDataEntry[];
  calculation: CalculationResult;
  exploreProfileId: string | null;
  onApplyImportedSession: (session: TestSessionState) => void;
  onNotify: (msg: string) => void;
}

const MAPPABLE_FIELDS: Array<{
  key: CanonicalImportField;
  label: string;
  required?: boolean;
}> = [
  { key: "sample_id", label: "Sample ID" },
  { key: "aggregate_type", label: "Aggregate Type / Code" },
  { key: "sample_mass_g", label: "Original Sample Mass" },
  { key: "sieve_mm", label: "Sieve Size / PAN", required: true },
  { key: "retained_g", label: "Retained Weight", required: true },
  { key: "project", label: "Project" },
  { key: "lab", label: "Lab / Agency" },
  { key: "source", label: "Source" },
  { key: "test_date", label: "Test Date (YYYY-MM-DD)" },
  { key: "tested_by", label: "Tested By" },
  { key: "checked_by", label: "Checked By" },
  { key: "target_profile", label: "Target Profile" },
  { key: "notes", label: "Notes" },
];

function triggerDownloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function buildExchangeBaseFilename(details: TestDetails): string {
  const safeId =
    (details.sampleRef || "Sample")
      .trim()
      .replace(/[^a-zA-Z0-9_-]+/g, "_")
      .replace(/^_+|_+$/g, "") || "Sample";
  const datePart = (details.dateOfTesting || new Date().toISOString().split("T")[0]).replace(
    /[^0-9-]/g,
    ""
  );
  return `Sieve_${safeId}_${datePart}`;
}

export default function SpreadsheetModal({
  isOpen,
  initialTab = "import",
  initialPasteText = "",
  onClose,
  details,
  sieveData,
  calculation,
  exploreProfileId,
  onApplyImportedSession,
  onNotify,
}: SpreadsheetModalProps) {
  const [tab, setTab] = useState<"import" | "export">(initialTab);
  const [pasteText, setPasteText] = useState("");
  const [workbook, setWorkbook] = useState<ParsedWorkbookContainer | null>(null);
  const [parseErrors, setParseErrors] = useState<SpreadsheetParseError[]>([]);
  const [selectedSheetIndex, setSelectedSheetIndex] = useState(0);
  const [mapping, setMapping] = useState<ColumnMapping>({});
  const [selectedSampleId, setSelectedSampleId] = useState<string>("");
  const [confirmUnitConversion, setConfirmUnitConversion] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);

  const loadParsedContainer = useCallback((container: ParsedWorkbookContainer) => {
    setWorkbook(container);
    setParseErrors([]);
    setSelectedSheetIndex(0);
    setConfirmUnitConversion(false);
    const first = container.sheets[0];
    if (first) {
      const detected = autoDetectColumnMapping(first.headers);
      setMapping(detected);
      const ids = extractDistinctSampleIds(first, detected);
      setSelectedSampleId(ids[0] || "DEFAULT_SAMPLE");
    }
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    setTab(initialTab);
    if (initialPasteText.trim()) {
      setPasteText(initialPasteText);
      const parsed = parseCsvOrTsvText(initialPasteText);
      if (parsed.errors.length > 0) {
        setWorkbook(null);
        setParseErrors(parsed.errors);
      } else {
        loadParsedContainer({
          format: parsed.format,
          sheets: [
            {
              sheetName: "Pasted Data",
              headers: parsed.headers,
              rows: parsed.rows,
            },
          ],
          warnings: [],
        });
      }
    }
  }, [isOpen, initialTab, initialPasteText, loadParsedContainer]);

  const activeSheet = workbook?.sheets[selectedSheetIndex] || null;
  const distinctSamples = useMemo(() => {
    if (!activeSheet) return [];
    return extractDistinctSampleIds(activeSheet, mapping);
  }, [activeSheet, mapping]);

  const effectiveSampleId = useMemo(() => {
    if (distinctSamples.length === 0) return "DEFAULT_SAMPLE";
    if (distinctSamples.includes(selectedSampleId)) return selectedSampleId;
    return distinctSamples[0];
  }, [distinctSamples, selectedSampleId]);

  const importSummary = useMemo(() => {
    if (!activeSheet) return null;
    return validateAndBuildImportSample({
      sheet: activeSheet,
      mapping,
      selectedSampleId: effectiveSampleId,
      fallbackAggregateType: details.aggregateType,
      fallbackSampleMassG: details.sampleWeight,
      confirmUnitConversion,
    });
  }, [
    activeSheet,
    mapping,
    effectiveSampleId,
    details.aggregateType,
    details.sampleWeight,
    confirmUnitConversion,
  ]);

  if (!isOpen) return null;

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsProcessing(true);
    setParseErrors([]);

    try {
      if (file.size > MAX_SPREADSHEET_FILE_BYTES) {
        setWorkbook(null);
        setParseErrors([
          {
            row: null,
            column: null,
            reason: `File size (${(file.size / 1024 / 1024).toFixed(2)} MB) exceeds the 5 MB limit.`,
            suggestedFix: "Trim unused sheets or export as UTF-8 CSV.",
          },
        ]);
        return;
      }

      const lower = file.name.toLowerCase();
      if (lower.endsWith(".xlsm")) {
        setWorkbook(null);
        setParseErrors([
          {
            row: null,
            column: null,
            reason: "Macro-enabled workbooks (.xlsm) are rejected.",
            suggestedFix: "Save as standard .xlsx or UTF-8 CSV without macros.",
          },
        ]);
        return;
      }

      if (lower.endsWith(".xlsx")) {
        const buffer = await file.arrayBuffer();
        const res = await parseXlsxBuffer(buffer);
        if (res.errors.length > 0 || !res.workbook) {
          setWorkbook(null);
          setParseErrors(res.errors);
        } else {
          loadParsedContainer(res.workbook);
        }
      } else {
        const text = await file.text();
        const parsed = parseCsvOrTsvText(text);
        if (parsed.errors.length > 0) {
          setWorkbook(null);
          setParseErrors(parsed.errors);
        } else {
          loadParsedContainer({
            format: parsed.format,
            sheets: [
              {
                sheetName: file.name,
                headers: parsed.headers,
                rows: parsed.rows,
              },
            ],
            warnings: [],
          });
        }
      }
    } finally {
      setIsProcessing(false);
      e.target.value = "";
    }
  };

  const handleParsePasted = () => {
    const parsed = parseCsvOrTsvText(pasteText);
    if (parsed.errors.length > 0) {
      setWorkbook(null);
      setParseErrors(parsed.errors);
    } else {
      loadParsedContainer({
        format: parsed.format,
        sheets: [
          {
            sheetName: "Pasted Data",
            headers: parsed.headers,
            rows: parsed.rows,
          },
        ],
        warnings: [],
      });
    }
  };

  const handleSheetSelect = (idx: number) => {
    setSelectedSheetIndex(idx);
    const sh = workbook?.sheets[idx];
    if (sh) {
      const detected = autoDetectColumnMapping(sh.headers);
      setMapping(detected);
      const ids = extractDistinctSampleIds(sh, detected);
      setSelectedSampleId(ids[0] || "DEFAULT_SAMPLE");
      setConfirmUnitConversion(false);
    }
  };

  const handleApply = () => {
    if (!importSummary?.session) return;
    if (importSummary.errors.length > 0) return;
    if (importSummary.requiresUnitConversionConfirm) return;
    onApplyImportedSession(importSummary.session);
    onClose();
  };

  const baseName = buildExchangeBaseFilename(details);

  const handleDownloadInputsCsv = () => {
    const csv = exportInputsCsv(details, sieveData);
    triggerDownloadBlob(
      new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" }),
      `${baseName}_Inputs.csv`
    );
    onNotify(`Downloaded ${baseName}_Inputs.csv`);
  };

  const handleDownloadResultsCsv = () => {
    const csv = exportResultsCsv(details, calculation, exploreProfileId);
    triggerDownloadBlob(
      new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" }),
      `${baseName}_Results.csv`
    );
    onNotify(`Downloaded ${baseName}_Results.csv`);
  };

  const handleDownloadXlsx = async () => {
    setIsProcessing(true);
    try {
      const buf = await exportWorkbookXlsxBuffer({
        details,
        entries: sieveData,
        calc: calculation,
        selectedProfileId: exploreProfileId,
      });
      triggerDownloadBlob(
        new Blob([buf], {
          type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        }),
        `${baseName}.xlsx`
      );
      onNotify(`Downloaded ${baseName}.xlsx (Inputs, Results, Rules)`);
    } finally {
      setIsProcessing(false);
    }
  };

  const handleDownloadCsvTemplate = (filled: boolean) => {
    const csv = generateTemplateCsv(details.aggregateType, filled);
    const suffix = filled ? "Example" : "Blank_Template";
    triggerDownloadBlob(
      new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" }),
      `Sieve_${suffix}.csv`
    );
    onNotify(`Downloaded Sieve_${suffix}.csv`);
  };

  return (
    <div
      className="fixed inset-0 bg-black/80 z-50 flex items-center justify-center p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="spreadsheet-modal-title"
    >
      <div className="bg-[#141820] border border-[#f59e0b]/70 rounded-xl max-w-4xl w-full max-h-[88vh] flex flex-col shadow-2xl">
        <div className="px-5 py-4 border-b border-[#2d3748] flex items-center justify-between gap-4">
          <div>
            <h2
              id="spreadsheet-modal-title"
              className="text-base font-bold text-white uppercase tracking-wider"
            >
              Spreadsheet Import &amp; Export (CSV / XLSX)
            </h2>
            <p className="text-xs font-mono text-slate-400 mt-0.5">
              Local browser processing · No files uploaded to server
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close spreadsheet dialog"
            className="text-slate-400 hover:text-white px-2 py-1 rounded border border-transparent hover:border-[#2d3748] text-sm"
          >
            ✕
          </button>
        </div>

        {/* Segmented tabs */}
        <div className="px-5 pt-3 border-b border-[#2d3748] bg-[#0f131a] flex gap-2">
          <button
            type="button"
            onClick={() => setTab("import")}
            className={clsx(
              "px-4 py-2 text-xs font-mono font-semibold border-b-2 transition-colors",
              tab === "import"
                ? "border-[#f59e0b] text-[#f59e0b]"
                : "border-transparent text-slate-400 hover:text-white"
            )}
          >
            Import CSV / XLSX / Paste
          </button>
          <button
            type="button"
            onClick={() => setTab("export")}
            className={clsx(
              "px-4 py-2 text-xs font-mono font-semibold border-b-2 transition-colors",
              tab === "export"
                ? "border-[#f59e0b] text-[#f59e0b]"
                : "border-transparent text-slate-400 hover:text-white"
            )}
          >
            Export &amp; Starter Templates
          </button>
        </div>

        <div className="p-5 overflow-y-auto flex-1 space-y-5 text-xs">
          {tab === "import" ? (
            <>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="bg-[#0f131a] border border-[#2d3748] rounded-lg p-4 space-y-3">
                  <div className="font-mono font-semibold text-[#f59e0b]">
                    1. Upload CSV or Excel (.xlsx)
                  </div>
                  <label className="inline-flex items-center gap-2 bg-[#232840] hover:bg-[#2d3748] text-white font-mono px-4 py-2 rounded border border-[#2d3748] cursor-pointer transition-colors">
                    <span>{isProcessing ? "Reading..." : "Choose .csv or .xlsx File"}</span>
                    <input
                      type="file"
                      accept=".csv,.tsv,.txt,.xlsx"
                      onChange={handleFileChange}
                      className="hidden"
                    />
                  </label>
                  <p className="text-[11px] text-slate-400 leading-relaxed">
                    Max 5 MB, macro-free, formulas rejected. Preserves leading-zero Sample IDs and UTF-8 text.
                  </p>
                </div>

                <div className="bg-[#0f131a] border border-[#2d3748] rounded-lg p-4 space-y-2">
                  <div className="font-mono font-semibold text-[#f59e0b]">
                    Or Paste Rows from Excel / Sheets
                  </div>
                  <textarea
                    value={pasteText}
                    onChange={(e) => setPasteText(e.target.value)}
                    placeholder={"sample_id,aggregate_type,sample_mass_g,sieve_mm,retained_g\nQC-001,fine_natural,500,10,0"}
                    className="w-full h-24 bg-[#141820] border border-[#2d3748] rounded p-2 font-mono text-[11px] text-slate-200 focus:border-[#f59e0b] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleParsePasted}
                    disabled={!pasteText.trim()}
                    className="px-3 py-1.5 rounded bg-[#232840] hover:bg-[#2d3748] disabled:opacity-40 text-white font-mono border border-[#2d3748]"
                  >
                    Preview Pasted Table
                  </button>
                </div>
              </div>

              {parseErrors.length > 0 && (
                <div className="bg-red-950/50 border border-red-500/60 rounded-lg p-4 space-y-2 font-mono">
                  <div className="font-bold text-red-300">Import Rejected</div>
                  {parseErrors.map((err, i) => (
                    <div key={i} className="text-red-200 text-[11px]">
                      • {err.row ? `Row ${err.row}` : "File"}{err.column ? ` (${err.column})` : ""}:{" "}
                      {err.reason} <span className="text-slate-300">Fix: {err.suggestedFix}</span>
                    </div>
                  ))}
                </div>
              )}

              {workbook && activeSheet && (
                <div className="space-y-4">
                  {/* Worksheet & Sample selectors */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 bg-[#0f131a] border border-[#2d3748] rounded-lg p-4">
                    {workbook.sheets.length > 1 && (
                      <div>
                        <label className="block font-mono text-slate-300 mb-1">
                          Select Worksheet
                        </label>
                        <select
                          value={selectedSheetIndex}
                          onChange={(e) => handleSheetSelect(Number(e.target.value))}
                          className="w-full bg-[#1c2130] border border-[#2d3748] rounded px-3 py-2 text-white font-mono"
                        >
                          {workbook.sheets.map((sh, idx) => (
                            <option key={sh.sheetName} value={idx}>
                              {sh.sheetName} ({sh.rows.length} rows)
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    {distinctSamples.length > 1 && (
                      <div>
                        <label className="block font-mono text-amber-300 mb-1">
                          Multiple Sample IDs Found — Select One Complete Sample
                        </label>
                        <select
                          value={effectiveSampleId}
                          onChange={(e) => setSelectedSampleId(e.target.value)}
                          className="w-full bg-[#1c2130] border border-[#f59e0b] rounded px-3 py-2 text-white font-mono"
                        >
                          {distinctSamples.map((sid) => (
                            <option key={sid} value={sid}>
                              {sid}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>

                  {/* Column Mapping */}
                  <details className="bg-[#0f131a] border border-[#2d3748] rounded-lg p-4">
                    <summary className="cursor-pointer font-mono font-semibold text-slate-200 select-none">
                      Column Mapping ({activeSheet.headers.length} columns detected)
                    </summary>
                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3 mt-3">
                      {MAPPABLE_FIELDS.map((field) => (
                        <div key={field.key}>
                          <label className="block text-[11px] font-mono text-slate-400 mb-1">
                            {field.label} {field.required ? "*" : ""}
                          </label>
                          <select
                            value={mapping[field.key] ?? ""}
                            onChange={(e) =>
                              setMapping((prev) => ({
                                ...prev,
                                [field.key]:
                                  e.target.value === "" ? undefined : Number(e.target.value),
                              }))
                            }
                            className="w-full bg-[#1c2130] border border-[#2d3748] rounded px-2 py-1.5 text-xs text-white font-mono"
                          >
                            <option value="">(Unmapped)</option>
                            {activeSheet.headers.map((h, i) => (
                              <option key={`${h}-${i}`} value={i}>
                                {h || `Column ${i + 1}`}
                              </option>
                            ))}
                          </select>
                        </div>
                      ))}
                    </div>
                  </details>

                  {/* Preview Summary */}
                  {importSummary && (
                    <div className="bg-[#0f131a] border border-[#2d3748] rounded-lg p-4 space-y-3">
                      <div className="flex flex-wrap justify-between items-center gap-2 border-b border-[#2d3748] pb-2">
                        <span className="font-mono font-bold text-[#f59e0b]">
                          Import Preview
                        </span>
                        <span className="font-mono text-slate-400">
                          Rows: {importSummary.rowCount} · Units: {importSummary.detectedMassUnit} /{" "}
                          {importSummary.detectedSieveUnit}
                        </span>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 font-mono tabular-nums">
                        <div>
                          <div className="text-slate-400 text-[10px]">Sample ID</div>
                          <div className="text-white font-semibold">
                            {importSummary.sampleId === "DEFAULT_SAMPLE"
                              ? "(Uses form ID)"
                              : importSummary.sampleId}
                          </div>
                        </div>
                        <div>
                          <div className="text-slate-400 text-[10px]">Material</div>
                          <div className="text-white font-semibold">
                            {importSummary.aggregateType || "Unrecognized"}
                          </div>
                        </div>
                        <div>
                          <div className="text-slate-400 text-[10px]">Recovered / Target</div>
                          <div className="text-white font-semibold">
                            {importSummary.recoveredMassG.toFixed(1)} g /{" "}
                            {importSummary.sampleMassG ?? "—"} g
                          </div>
                        </div>
                        <div>
                          <div className="text-slate-400 text-[10px]">Discrepancy</div>
                          <div
                            className={clsx(
                              "font-semibold",
                              (importSummary.discrepancyPercent ?? 0) > 2
                                ? "text-red-400"
                                : "text-emerald-400"
                            )}
                          >
                            {importSummary.discrepancyPercent !== null
                              ? `${importSummary.discrepancyPercent.toFixed(2)}%`
                              : "—"}
                          </div>
                        </div>
                      </div>

                      {importSummary.unitConversionSummary && (
                        <label className="flex items-start gap-2 bg-amber-950/40 border border-amber-500/50 rounded p-3 text-amber-200 font-mono cursor-pointer">
                          <input
                            type="checkbox"
                            checked={confirmUnitConversion}
                            onChange={(e) => setConfirmUnitConversion(e.target.checked)}
                            className="mt-0.5 accent-[#f59e0b]"
                          />
                          <span>
                            <strong>Confirm unit conversion:</strong>{" "}
                            {importSummary.unitConversionSummary}
                          </span>
                        </label>
                      )}

                      {importSummary.warnings.length > 0 && (
                        <div className="bg-amber-950/30 border border-amber-500/40 rounded p-3 text-amber-200 font-mono space-y-1">
                          {importSummary.warnings.map((w, i) => (
                            <div key={i}>⚠ {w}</div>
                          ))}
                        </div>
                      )}

                      {importSummary.errors.length > 0 && (
                        <div className="bg-red-950/40 border border-red-500/60 rounded p-3 text-red-200 font-mono space-y-1.5 max-h-40 overflow-y-auto">
                          <div className="font-bold text-red-300">
                            {importSummary.errors.length} validation error(s) found:
                          </div>
                          {importSummary.errors.map((err, i) => (
                            <div key={i} className="text-[11px]">
                              • {err.row ? `Row ${err.row}` : "Sample"}{err.column ? ` [${err.column}]` : ""}:{" "}
                              {err.reason} <span className="text-slate-300">Suggested fix: {err.suggestedFix}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </>
          ) : (
            <div className="space-y-5">
              <div className="bg-[#0f131a] border border-[#2d3748] rounded-lg p-4 space-y-3">
                <div className="font-mono font-bold text-[#f59e0b]">
                  Export Current Test Data &amp; Calculated Results
                </div>
                <p className="text-slate-300">
                  Exports neutralize spreadsheet formula characters, preserve Sample IDs as text, and keep calculated numerics accurate.
                </p>
                <div className="flex flex-wrap gap-3">
                  <button
                    type="button"
                    onClick={handleDownloadXlsx}
                    disabled={isProcessing}
                    className="px-4 py-2 rounded bg-[#f59e0b] hover:bg-[#d97706] text-black font-semibold font-mono"
                  >
                    Export Excel (.xlsx — Inputs, Results, Rules)
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadInputsCsv}
                    className="px-4 py-2 rounded bg-[#232840] hover:bg-[#2d3748] text-white border border-[#2d3748] font-mono"
                  >
                    Export Raw Inputs (.csv)
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadResultsCsv}
                    className="px-4 py-2 rounded bg-[#232840] hover:bg-[#2d3748] text-white border border-[#2d3748] font-mono"
                  >
                    Export Results Summary (.csv)
                  </button>
                </div>
              </div>

              <div className="bg-[#0f131a] border border-[#2d3748] rounded-lg p-4 space-y-3">
                <div className="font-mono font-bold text-white">
                  Download Reusable CSV Templates ({details.aggregateType})
                </div>
                <div className="flex flex-wrap gap-3">
                  <button
                    type="button"
                    onClick={() => handleDownloadCsvTemplate(false)}
                    className="px-4 py-2 rounded bg-[#232840] hover:bg-[#2d3748] text-white border border-[#2d3748] font-mono"
                  >
                    Blank Template (.csv)
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDownloadCsvTemplate(true)}
                    className="px-4 py-2 rounded bg-[#232840] hover:bg-[#2d3748] text-amber-300 border border-[#f59e0b]/40 font-mono"
                  >
                    Filled Example (.csv)
                  </button>
                </div>
              </div>

              <div className="bg-[#0f131a] border border-[#2d3748] rounded-lg p-4 space-y-2">
                <div className="font-mono font-bold text-slate-200">
                  Supported Aggregate Import Codes
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 font-mono text-[11px]">
                  {Object.entries(AGGREGATE_IMPORT_CODE_MAP).map(([code, name]) => (
                    <div key={code} className="text-slate-300">
                      <code className="text-[#f59e0b]">{code}</code> → {name}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="px-5 py-3.5 border-t border-[#2d3748] flex justify-end gap-3 bg-[#0f131a] rounded-b-xl">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded bg-[#232840] hover:bg-[#2d3748] text-white border border-[#2d3748] text-xs font-mono"
          >
            Cancel
          </button>
          {tab === "import" && (
            <button
              type="button"
              onClick={handleApply}
              disabled={
                !importSummary ||
                !importSummary.session ||
                importSummary.errors.length > 0 ||
                importSummary.requiresUnitConversionConfirm
              }
              className="px-4 py-2 rounded bg-[#f59e0b] hover:bg-[#d97706] disabled:bg-[#2d3748] disabled:text-slate-400 text-black text-xs font-bold font-mono transition-colors"
            >
              Apply Imported Sample
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
