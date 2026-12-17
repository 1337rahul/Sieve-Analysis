import {
  AggregateType,
  CalculationResult,
  SieveDataEntry,
  TestDetails,
} from "../types";
import {
  AGGREGATE_IMPORT_CODE_MAP,
  AGGREGATE_TYPE_TO_IMPORT_CODE,
  getDefaultTargetProfileId,
  getMinimumSampleMassInfo,
  getProfilesForAggregateType,
  normalizeApertureToken,
  parseAggregateTypeInput,
  RULES_VERSION,
  STACK_BY_AGGREGATE,
} from "./rulesRegistry";
import { TestSessionState } from "./sampleSession";

export const MAX_SPREADSHEET_FILE_BYTES = 5 * 1024 * 1024; // 5 MB
export const MAX_XLSX_EXPANDED_BYTES = 20 * 1024 * 1024; // 20 MB
export const MAX_SPREADSHEET_ROWS = 5000;
export const MAX_XLSX_SHEETS = 20;

export type CanonicalImportField =
  | "sample_id"
  | "aggregate_type"
  | "sample_mass_g"
  | "sieve_mm"
  | "retained_g"
  | "project"
  | "lab"
  | "source"
  | "test_date"
  | "tested_by"
  | "checked_by"
  | "notes"
  | "target_profile"
  | "mass_unit"
  | "sieve_unit";

export interface SpreadsheetParseError {
  row: number | null;
  column: string | null;
  reason: string;
  suggestedFix: string;
}

export interface ParsedSheetGrid {
  sheetName: string;
  headers: string[];
  rows: Array<{
    rowNumber: number;
    cells: string[];
    numericHints?: boolean[];
  }>;
}

export interface ParsedWorkbookContainer {
  format: "csv" | "tsv" | "xlsx";
  sheets: ParsedSheetGrid[];
  warnings: string[];
}

export type ColumnMapping = Partial<Record<CanonicalImportField, number>>;

export interface ImportSampleSummary {
  sampleId: string;
  aggregateTypeRaw: string;
  aggregateType: AggregateType | null;
  sampleMassRaw: string;
  sampleMassG: number | null;
  detectedMassUnit: "g" | "kg" | "ambiguous";
  detectedSieveUnit: "mm" | "um" | "mixed_explicit";
  requiresUnitConversionConfirm: boolean;
  unitConversionSummary: string | null;
  rowCount: number;
  recoveredMassG: number;
  discrepancyG: number | null;
  discrepancyPercent: number | null;
  session: TestSessionState | null;
  errors: SpreadsheetParseError[];
  warnings: string[];
}

const FORMULA_START_REGEX = /^[\s\u0000-\u001F]*[=+\-@\t\r]/;

/**
 * Neutralize spreadsheet formula injection including leading whitespace and control characters.
 */
export function sanitizeSpreadsheetText(value: unknown): string {
  const str = String(value ?? "");
  if (!str) return "";
  // Strip C0 control chars except tab/LF/CR for clean readability, then guard leading trigger chars
  const cleaned = str.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "");
  if (FORMULA_START_REGEX.test(cleaned)) {
    return `'${cleaned}`;
  }
  return cleaned;
}

export function escapeCsvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "number") {
    return Number.isFinite(value) ? String(value) : "";
  }
  const safe = sanitizeSpreadsheetText(value);
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function parseCsvOrTsvText(
  rawText: string,
  delimiterOverride?: "," | "\t"
): { headers: string[]; rows: Array<{ rowNumber: number; cells: string[] }>; errors: SpreadsheetParseError[]; format: "csv" | "tsv" } {
  const text = rawText.replace(/^\uFEFF/, "");
  if (!text.trim()) {
    return {
      headers: [],
      rows: [],
      format: delimiterOverride === "\t" ? "tsv" : "csv",
      errors: [
        {
          row: 1,
          column: null,
          reason: "The file or pasted text is empty.",
          suggestedFix: "Provide headers and at least one sieve measurement row.",
        },
      ],
    };
  }

  const firstLine = text.split(/\r?\n/)[0] || "";
  const format: "csv" | "tsv" =
    delimiterOverride === "\t" ||
    (!delimiterOverride && firstLine.includes("\t") && !firstLine.includes(","))
      ? "tsv"
      : "csv";
  const delimiter = format === "tsv" ? "\t" : ",";

  const parsedRows: string[][] = [];
  let currentRow: string[] = [];
  let currentCell = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        currentCell += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        currentCell += ch;
      }
    } else {
      if (ch === '"' && currentCell === "") {
        inQuotes = true;
      } else if (ch === delimiter) {
        currentRow.push(currentCell);
        currentCell = "";
      } else if (ch === "\r" && next === "\n") {
        currentRow.push(currentCell);
        parsedRows.push(currentRow);
        currentRow = [];
        currentCell = "";
        i += 1;
      } else if (ch === "\n" || ch === "\r") {
        currentRow.push(currentCell);
        parsedRows.push(currentRow);
        currentRow = [];
        currentCell = "";
      } else {
        currentCell += ch;
      }
    }
  }

  if (inQuotes) {
    return {
      headers: [],
      rows: [],
      format,
      errors: [
        {
          row: parsedRows.length + 1,
          column: null,
          reason: "Unclosed double quote in CSV/text input.",
          suggestedFix: 'Ensure every quoted text cell has a matching closing ".',
        },
      ],
    };
  }

  if (currentCell !== "" || currentRow.length > 0) {
    currentRow.push(currentCell);
    parsedRows.push(currentRow);
  }

  const nonEmptyRows = parsedRows
    .map((r, idx) => ({ rowNumber: idx + 1, cells: r }))
    .filter((r) => r.cells.some((c) => c.trim() !== ""));

  if (nonEmptyRows.length === 0) {
    return {
      headers: [],
      rows: [],
      format,
      errors: [
        {
          row: 1,
          column: null,
          reason: "No non-empty rows found.",
          suggestedFix: "Include column headers and measurement rows.",
        },
      ],
    };
  }

  if (nonEmptyRows.length > MAX_SPREADSHEET_ROWS) {
    return {
      headers: [],
      rows: [],
      format,
      errors: [
        {
          row: MAX_SPREADSHEET_ROWS,
          column: null,
          reason: `Row count (${nonEmptyRows.length}) exceeds maximum safe limit (${MAX_SPREADSHEET_ROWS}).`,
          suggestedFix: "Split large workbooks into smaller single-sample files.",
        },
      ],
    };
  }

  // Check if user pasted 2-column sieve + weight directly from Excel without headers
  const firstCells = nonEmptyRows[0].cells.map((c) => c.trim());
  const firstLooksLikeSieve =
    firstCells.length >= 2 &&
    firstCells.length <= 3 &&
    normalizeApertureToken(firstCells[0]) !== null &&
    /^[+-]?\d*(\.\d+)?$/.test(firstCells[1]);

  if (firstLooksLikeSieve) {
    return {
      headers: ["sieve_mm", "retained_g"],
      rows: nonEmptyRows.map((r) => ({
        rowNumber: r.rowNumber,
        cells: [r.cells[0] ?? "", r.cells[1] ?? ""],
      })),
      errors: [],
      format,
    };
  }

  const headers = nonEmptyRows[0].cells.map((h) => h.trim());
  const dataRows = nonEmptyRows.slice(1);

  return { headers, rows: dataRows, errors: [], format };
}

function decodeXmlEntities(str: string): string {
  return str
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/&#(\d+);/g, (_, num) => String.fromCharCode(Number(num)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) =>
      String.fromCharCode(parseInt(hex, 16))
    );
}

function encodeXmlEntities(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function colRefToIndex(colLetters: string): number {
  let col = 0;
  for (let i = 0; i < colLetters.length; i++) {
    col = col * 26 + (colLetters.charCodeAt(i) - 64);
  }
  return col - 1;
}

function indexToColLetters(idx: number): string {
  let n = idx + 1;
  let out = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

function extractXmlTagText(xmlFragment: string, tagName: string): string {
  const regex = new RegExp(`<${tagName}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tagName}>`, "g");
  const parts: string[] = [];
  let match: RegExpExecArray | null;
  while ((match = regex.exec(xmlFragment)) !== null) {
    parts.push(decodeXmlEntities(match[1]));
  }
  return parts.join("");
}

/**
 * Safe, lazy-loaded XLSX workbook parser with macro, formula, size, and external link guards.
 */
export async function parseXlsxBuffer(
  buffer: ArrayBuffer | Uint8Array
): Promise<{ workbook: ParsedWorkbookContainer | null; errors: SpreadsheetParseError[] }> {
  const byteLength =
    buffer instanceof ArrayBuffer ? buffer.byteLength : buffer.byteLength;
  if (byteLength > MAX_SPREADSHEET_FILE_BYTES) {
    return {
      workbook: null,
      errors: [
        {
          row: null,
          column: null,
          reason: `Workbook file size (${(byteLength / 1024 / 1024).toFixed(2)} MB) exceeds 5 MB limit.`,
          suggestedFix: "Save only the required sieve sheet(s) into a smaller .xlsx file.",
        },
      ],
    };
  }

  let JSZipMod: any;
  try {
    JSZipMod = (await import("jszip")).default;
  } catch (err) {
    return {
      workbook: null,
      errors: [
        {
          row: null,
          column: null,
          reason: "Spreadsheet library could not be loaded.",
          suggestedFix: err instanceof Error ? err.message : "Retry or import as UTF-8 CSV.",
        },
      ],
    };
  }

  let zip: any;
  try {
    zip = await JSZipMod.loadAsync(buffer);
  } catch {
    return {
      workbook: null,
      errors: [
        {
          row: null,
          column: null,
          reason: "Corrupt or unreadable .xlsx workbook archive.",
          suggestedFix: "Re-save the workbook as a standard Excel (.xlsx) or UTF-8 CSV file.",
        },
      ],
    };
  }

  const fileNames = Object.keys(zip.files);

  // Reject macros immediately
  const macroEntry = fileNames.find(
    (name) =>
      /vbaProject\.bin$/i.test(name) ||
      /\.bin$/i.test(name) ||
      name.toLowerCase().includes("macros")
  );
  if (macroEntry) {
    return {
      workbook: null,
      errors: [
        {
          row: null,
          column: null,
          reason: `Macro-enabled content detected (${macroEntry}). Macros are blocked for security.`,
          suggestedFix: "Save the workbook as a macro-free .xlsx or CSV file and re-import.",
        },
      ],
    };
  }

  const contentTypesFile = zip.file("[Content_Types].xml");
  if (contentTypesFile) {
    const ctXml = await contentTypesFile.async("string");
    if (/macroEnabled|vbaProject/i.test(ctXml)) {
      return {
        workbook: null,
        errors: [
          {
            row: null,
            column: null,
            reason: "Workbook declares macro-enabled content types, which are rejected.",
            suggestedFix: "Export as standard macro-free .xlsx or UTF-8 CSV.",
          },
        ],
      };
    }
  }

  const warnings: string[] = [];
  if (fileNames.some((n) => n.startsWith("xl/externalLinks"))) {
    warnings.push("External workbook links were detected and ignored.");
  }

  const workbookFile = zip.file("xl/workbook.xml");
  if (!workbookFile) {
    return {
      workbook: null,
      errors: [
        {
          row: null,
          column: null,
          reason: "Invalid .xlsx structure: missing xl/workbook.xml.",
          suggestedFix: "Verify the file is a valid .xlsx spreadsheet.",
        },
      ],
    };
  }

  const workbookXml = await workbookFile.async("string");
  const relsFile = zip.file("xl/_rels/workbook.xml.rels");
  const relsXml = relsFile ? await relsFile.async("string") : "";

  const relMap = new Map<string, string>();
  const relRegex = /<Relationship\b([^>]*?)\/?>/g;
  let relMatch: RegExpExecArray | null;
  while ((relMatch = relRegex.exec(relsXml)) !== null) {
    const attrs = relMatch[1];
    const idM = /Id="([^"]+)"/.exec(attrs);
    const targetM = /Target="([^"]+)"/.exec(attrs);
    const modeM = /TargetMode="([^"]+)"/.exec(attrs);
    if (modeM && modeM[1].toLowerCase() === "external") {
      warnings.push("External relationship link ignored.");
      continue;
    }
    if (idM && targetM) {
      let target = targetM[1].replace(/^\/+/, "");
      if (!target.startsWith("xl/")) target = `xl/${target}`;
      relMap.set(idM[1], target);
    }
  }

  // Shared strings
  const sharedStrings: string[] = [];
  const ssFile = zip.file("xl/sharedStrings.xml");
  if (ssFile) {
    const ssXml = await ssFile.async("string");
    if (ssXml.length > MAX_XLSX_EXPANDED_BYTES) {
      return {
        workbook: null,
        errors: [
          {
            row: null,
            column: null,
            reason: "Expanded shared strings XML exceeds 20 MB limit.",
            suggestedFix: "Reduce workbook size and re-import.",
          },
        ],
      };
    }
    const siRegex = /<si\b[^>]*>([\s\S]*?)<\/si>/g;
    let siMatch: RegExpExecArray | null;
    while ((siMatch = siRegex.exec(ssXml)) !== null) {
      sharedStrings.push(extractXmlTagText(siMatch[1], "t"));
    }
  }

  // Sheets list
  const sheetDefs: Array<{ name: string; path: string }> = [];
  const sheetRegex = /<sheet\b([^>]*?)\/?>/g;
  let shMatch: RegExpExecArray | null;
  while ((shMatch = sheetRegex.exec(workbookXml)) !== null) {
    const attrs = shMatch[1];
    const nameM = /name="([^"]+)"/.exec(attrs);
    const ridM = /r:id="([^"]+)"/.exec(attrs);
    if (nameM && ridM) {
      const target = relMap.get(ridM[1]);
      if (target) {
        sheetDefs.push({
          name: decodeXmlEntities(nameM[1]),
          path: target,
        });
      }
    }
  }

  if (sheetDefs.length === 0) {
    return {
      workbook: null,
      errors: [
        {
          row: null,
          column: null,
          reason: "No worksheets found in the workbook.",
          suggestedFix: "Ensure at least one sheet with sieve data exists.",
        },
      ],
    };
  }

  if (sheetDefs.length > MAX_XLSX_SHEETS) {
    return {
      workbook: null,
      errors: [
        {
          row: null,
          column: null,
          reason: `Workbook contains ${sheetDefs.length} sheets (limit: ${MAX_XLSX_SHEETS}).`,
          suggestedFix: "Remove unused sheets and re-upload.",
        },
      ],
    };
  }

  let totalExpandedBytes = 0;
  const parsedSheets: ParsedSheetGrid[] = [];

  for (const sDef of sheetDefs) {
    const sheetFile = zip.file(sDef.path);
    if (!sheetFile) continue;
    const sheetXml: string = await sheetFile.async("string");
    totalExpandedBytes += sheetXml.length;
    if (totalExpandedBytes > MAX_XLSX_EXPANDED_BYTES) {
      return {
        workbook: null,
        errors: [
          {
            row: null,
            column: null,
            reason: "Expanded workbook XML exceeds 20 MB limit.",
            suggestedFix: "Trim unused cells/sheets and try again.",
          },
        ],
      };
    }

    const rowRegex = /<row\b([^>]*)>([\s\S]*?)<\/row>/g;
    const cellRegex = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
    const rawGrid: Array<{ rowNumber: number; cells: string[]; numericHints: boolean[] }> = [];
    let maxCol = 0;

    let rMatch: RegExpExecArray | null;
    while ((rMatch = rowRegex.exec(sheetXml)) !== null) {
      if (rawGrid.length >= MAX_SPREADSHEET_ROWS) {
        return {
          workbook: null,
          errors: [
            {
              row: MAX_SPREADSHEET_ROWS,
              column: null,
              reason: `Sheet "${sDef.name}" exceeds ${MAX_SPREADSHEET_ROWS} rows.`,
              suggestedFix: "Split workbook rows below the 5,000-row limit.",
            },
          ],
        };
      }
      const rAttrs = rMatch[1];
      const rNumM = /r="(\d+)"/.exec(rAttrs);
      const rowNumber = rNumM ? Number(rNumM[1]) : rawGrid.length + 1;
      const rBody = rMatch[2];

      const rowMap = new Map<number, { value: string; isNumeric: boolean }>();
      let cMatch: RegExpExecArray | null;
      cellRegex.lastIndex = 0;
      while ((cMatch = cellRegex.exec(rBody)) !== null) {
        const cAttrs = cMatch[1];
        const cBody = cMatch[2] || "";
        const refM = /r="([A-Z]+)(\d+)"/.exec(cAttrs);
        const typeM = /\bt="([^"]+)"/.exec(cAttrs);
        const colIdx = refM ? colRefToIndex(refM[1]) : rowMap.size;
        const colLabel = refM ? refM[1] : indexToColLetters(colIdx);
        const cellType = typeM ? typeM[1] : "n";

        if (colIdx > maxCol) maxCol = colIdx;

        // Reject formula cells immediately!
        if (/<f\b/.test(cBody)) {
          return {
            workbook: null,
            errors: [
              {
                row: rowNumber,
                column: colLabel,
                reason: `Formula cell detected in sheet "${sDef.name}" at ${colLabel}${rowNumber}. Formula cells are blocked.`,
                suggestedFix: "Paste values only (no Excel formulas) before importing.",
              },
            ],
          };
        }

        let val = "";
        let isNumeric = false;
        if (cellType === "s") {
          const idxStr = extractXmlTagText(cBody, "v");
          const sIdx = Number(idxStr);
          val = Number.isInteger(sIdx) && sharedStrings[sIdx] !== undefined ? sharedStrings[sIdx] : "";
        } else if (cellType === "inlineStr") {
          val = extractXmlTagText(cBody, "t");
        } else if (cellType === "str" || cellType === "e") {
          val = extractXmlTagText(cBody, "v");
        } else if (cellType === "b") {
          val = extractXmlTagText(cBody, "v") === "1" ? "TRUE" : "FALSE";
        } else {
          val = extractXmlTagText(cBody, "v");
          isNumeric = val !== "";
        }

        rowMap.set(colIdx, { value: val, isNumeric });
      }

      const cells: string[] = [];
      const numericHints: boolean[] = [];
      for (let ci = 0; ci <= maxCol; ci++) {
        const entry = rowMap.get(ci);
        cells.push(entry?.value ?? "");
        numericHints.push(entry?.isNumeric ?? false);
      }

      if (cells.some((c) => c.trim() !== "")) {
        rawGrid.push({ rowNumber, cells, numericHints });
      }
    }

    if (rawGrid.length > 0) {
      const headers = rawGrid[0].cells.map((h) => h.trim());
      const rows = rawGrid.slice(1).map((r) => ({
        rowNumber: r.rowNumber,
        cells: headers.map((_, ci) => r.cells[ci] ?? ""),
        numericHints: headers.map((_, ci) => r.numericHints[ci] ?? false),
      }));
      parsedSheets.push({
        sheetName: sDef.name,
        headers,
        rows,
      });
    } else {
      parsedSheets.push({
        sheetName: sDef.name,
        headers: [],
        rows: [],
      });
    }
  }

  return {
    workbook: {
      format: "xlsx",
      sheets: parsedSheets,
      warnings,
    },
    errors: [],
  };
}

export function autoDetectColumnMapping(headers: string[]): ColumnMapping {
  const mapping: ColumnMapping = {};
  const aliases: Array<[CanonicalImportField, RegExp]> = [
    ["sample_id", /^(sample[_\s-]*id|sample[_\s-]*ref|id)$/i],
    ["aggregate_type", /^(aggregate[_\s-]*type|material|material[_\s-]*code)$/i],
    ["sample_mass_g", /^(sample[_\s-]*(mass|weight)[_\s-]*(g|kg)?|initial[_\s-]*mass)$/i],
    ["sieve_mm", /^(sieve[_\s-]*(mm|um|size|aperture)?|is[_\s-]*sieve|aperture)$/i],
    ["retained_g", /^(retained[_\s-]*(g|kg|mass|weight)?|wt\.?\s*ret\.?(\s*\(g\))?|weight[_\s-]*retained)$/i],
    ["project", /^(project|project[_\s-]*name)$/i],
    ["lab", /^(lab|lab[_\s-]*agency|laboratory)$/i],
    ["source", /^(source|source[_\s-]*location|quarry)$/i],
    ["test_date", /^(test[_\s-]*date|date[_\s-]*of[_\s-]*testing|date)$/i],
    ["tested_by", /^(tested[_\s-]*by)$/i],
    ["checked_by", /^(checked[_\s-]*by)$/i],
    ["notes", /^(notes|special[_\s-]*notes|remarks)$/i],
    ["target_profile", /^(target[_\s-]*profile|target[_\s-]*zone|target)$/i],
    ["mass_unit", /^(mass[_\s-]*unit|weight[_\s-]*unit|unit)$/i],
    ["sieve_unit", /^(sieve[_\s-]*unit|aperture[_\s-]*unit)$/i],
  ];

  headers.forEach((header, idx) => {
    const clean = header.trim();
    for (const [field, pattern] of aliases) {
      if (mapping[field] === undefined && pattern.test(clean)) {
        mapping[field] = idx;
      }
    }
  });

  return mapping;
}

export function extractDistinctSampleIds(
  sheet: ParsedSheetGrid,
  mapping: ColumnMapping
): string[] {
  const sidIdx = mapping.sample_id;
  if (sidIdx === undefined) return ["DEFAULT_SAMPLE"];
  const seen = new Set<string>();
  const ordered: string[] = [];
  for (const row of sheet.rows) {
    const val = (row.cells[sidIdx] ?? "").trim();
    if (val && !seen.has(val)) {
      seen.add(val);
      ordered.push(val);
    }
  }
  return ordered.length > 0 ? ordered : ["DEFAULT_SAMPLE"];
}

export function validateAndBuildImportSample(params: {
  sheet: ParsedSheetGrid;
  mapping: ColumnMapping;
  selectedSampleId: string;
  fallbackAggregateType?: AggregateType;
  fallbackSampleMassG?: number | null;
  confirmUnitConversion?: boolean;
}): ImportSampleSummary {
  const {
    sheet,
    mapping,
    selectedSampleId,
    fallbackAggregateType,
    fallbackSampleMassG,
    confirmUnitConversion = false,
  } = params;

  const errors: SpreadsheetParseError[] = [];
  const warnings: string[] = [];

  if (mapping.sieve_mm === undefined) {
    errors.push({
      row: 1,
      column: null,
      reason: "Required column 'sieve_mm' (Sieve Size) is not mapped.",
      suggestedFix: "Map the column containing sieve apertures (e.g., 4.75, 0.600, PAN).",
    });
  }
  if (mapping.retained_g === undefined) {
    errors.push({
      row: 1,
      column: null,
      reason: "Required column 'retained_g' (Retained Weight) is not mapped.",
      suggestedFix: "Map the column containing mass retained per sieve.",
    });
  }

  if (errors.length > 0) {
    return {
      sampleId: selectedSampleId,
      aggregateTypeRaw: "",
      aggregateType: null,
      sampleMassRaw: "",
      sampleMassG: null,
      detectedMassUnit: "g",
      detectedSieveUnit: "mm",
      requiresUnitConversionConfirm: false,
      unitConversionSummary: null,
      rowCount: sheet.rows.length,
      recoveredMassG: 0,
      discrepancyG: null,
      discrepancyPercent: null,
      session: null,
      errors,
      warnings,
    };
  }

  const getCell = (cells: string[], field: CanonicalImportField): string => {
    const idx = mapping[field];
    return idx !== undefined ? (cells[idx] ?? "").trim() : "";
  };

  // Filter rows belonging to selected sample
  const sampleRows =
    mapping.sample_id !== undefined
      ? sheet.rows.filter((r) => getCell(r.cells, "sample_id") === selectedSampleId)
      : sheet.rows;

  // Check for blank sample_id rows when sample_id column exists
  if (mapping.sample_id !== undefined) {
    sheet.rows.forEach((r) => {
      const sid = getCell(r.cells, "sample_id");
      if (!sid) {
        errors.push({
          row: r.rowNumber,
          column: sheet.headers[mapping.sample_id!] || "sample_id",
          reason: "Missing sample_id in multi-row table.",
          suggestedFix: "Fill sample_id on every row so groups are unambiguous.",
        });
      }
    });
  }

  if (sampleRows.length === 0) {
    errors.push({
      row: null,
      column: "sample_id",
      reason: `No rows found matching sample "${selectedSampleId}".`,
      suggestedFix: "Select a valid sample ID from the list.",
    });
  }

  // Unit inspection
  const massHeader =
    mapping.sample_mass_g !== undefined ? sheet.headers[mapping.sample_mass_g] || "" : "";
  const retHeader =
    mapping.retained_g !== undefined ? sheet.headers[mapping.retained_g] || "" : "";
  const sieveHeader =
    mapping.sieve_mm !== undefined ? sheet.headers[mapping.sieve_mm] || "" : "";

  let detectedMassUnit: "g" | "kg" | "ambiguous" = "g";
  let detectedSieveUnit: "mm" | "um" | "mixed_explicit" = "mm";

  const explicitMassUnits = new Set<string>();
  if (/\bkg\b/i.test(massHeader) || /\bkg\b/i.test(retHeader)) explicitMassUnits.add("kg");
  if (/\b(g|grams?)\b/i.test(massHeader) || /\b(g|grams?)\b/i.test(retHeader)) explicitMassUnits.add("g");

  for (const r of sampleRows) {
    const mu = getCell(r.cells, "mass_unit").toLowerCase();
    if (mu) {
      if (mu === "g" || mu === "gram" || mu === "grams") explicitMassUnits.add("g");
      else if (mu === "kg" || mu === "kilogram" || mu === "kilograms") explicitMassUnits.add("kg");
      else {
        errors.push({
          row: r.rowNumber,
          column: "mass_unit",
          reason: `Unsupported mass unit "${mu}".`,
          suggestedFix: "Use grams (g) or kilograms (kg).",
        });
        detectedMassUnit = "ambiguous";
      }
    }
    const rawMassCell = getCell(r.cells, "sample_mass_g");
    const rawRetCell = getCell(r.cells, "retained_g");
    if (/\bkg\b/i.test(rawMassCell) || /\bkg\b/i.test(rawRetCell)) explicitMassUnits.add("kg");
    if (/\b(lb|lbs|oz|mg)\b/i.test(rawMassCell) || /\b(lb|lbs|oz|mg)\b/i.test(rawRetCell)) {
      errors.push({
        row: r.rowNumber,
        column: "retained_g",
        reason: "Unsupported imperial/ambiguous mass unit detected.",
        suggestedFix: "Convert mass values to grams (g) or kilograms (kg).",
      });
      detectedMassUnit = "ambiguous";
    }
  }

  if (explicitMassUnits.size > 1) {
    errors.push({
      row: null,
      column: "mass_unit",
      reason: "Conflicting mass units (both kg and g) detected in the same sample.",
      suggestedFix: "Use a single consistent mass unit across the sample.",
    });
    detectedMassUnit = "ambiguous";
  } else if (explicitMassUnits.has("kg")) {
    detectedMassUnit = "kg";
  }

  const defaultSieveUnit: "mm" | "um" = /(µm|μm|\bum\b|micron)/i.test(sieveHeader) ? "um" : "mm";
  if (defaultSieveUnit === "um") detectedSieveUnit = "um";

  // Metadata consistency check across rows for same sample
  const metaFields: Array<CanonicalImportField> = [
    "aggregate_type",
    "sample_mass_g",
    "project",
    "lab",
    "source",
    "test_date",
    "tested_by",
    "checked_by",
    "notes",
    "target_profile",
  ];
  const resolvedMeta: Record<string, string> = {};

  for (const field of metaFields) {
    const colIdx = mapping[field];
    if (colIdx === undefined) continue;
    const colName = sheet.headers[colIdx] || field;
    for (const r of sampleRows) {
      const val = getCell(r.cells, field);
      if (!val) continue;
      if (resolvedMeta[field] === undefined) {
        resolvedMeta[field] = val;
      } else if (resolvedMeta[field] !== val) {
        errors.push({
          row: r.rowNumber,
          column: colName,
          reason: `Conflicting "${field}" values within sample "${selectedSampleId}" ("${resolvedMeta[field]}" vs "${val}").`,
          suggestedFix: `Ensure all rows for ${selectedSampleId} carry identical metadata.`,
        });
      }
    }
  }

  // Resolve Aggregate Type
  const aggregateTypeRaw = resolvedMeta.aggregate_type || "";
  let aggregateType: AggregateType | null = null;
  if (aggregateTypeRaw) {
    aggregateType = parseAggregateTypeInput(aggregateTypeRaw);
    if (!aggregateType) {
      errors.push({
        row: sampleRows[0]?.rowNumber ?? null,
        column: mapping.aggregate_type !== undefined ? sheet.headers[mapping.aggregate_type] : "aggregate_type",
        reason: `Unrecognized aggregate_type "${aggregateTypeRaw}".`,
        suggestedFix: `Use a supported code (${Object.keys(AGGREGATE_IMPORT_CODE_MAP).join(", ")}) or full aggregate name.`,
      });
    }
  } else if (fallbackAggregateType) {
    aggregateType = fallbackAggregateType;
    warnings.push(`No aggregate_type column provided; using active material "${fallbackAggregateType}".`);
  } else {
    errors.push({
      row: null,
      column: "aggregate_type",
      reason: "Missing aggregate_type.",
      suggestedFix: `Include aggregate_type column (e.g. fine_natural, coarse_20).`,
    });
  }

  // Resolve Sample Mass M
  const massMultiplier = detectedMassUnit === "kg" ? 1000 : 1;
  const sampleMassRaw = resolvedMeta.sample_mass_g || (fallbackSampleMassG ? String(fallbackSampleMassG) : "");
  let sampleMassG: number | null = null;

  if (!sampleMassRaw) {
    errors.push({
      row: null,
      column: "sample_mass_g",
      reason: "Missing original sample_mass_g.",
      suggestedFix: "Include positive original dry sample mass in grams.",
    });
  } else {
    const cleanedNum = sampleMassRaw.replace(/\s*(kg|g|grams?)\s*$/i, "").trim();
    const parsedM = Number(cleanedNum);
    if (!Number.isFinite(parsedM) || parsedM <= 0) {
      errors.push({
        row: sampleRows[0]?.rowNumber ?? null,
        column: "sample_mass_g",
        reason: `Invalid sample_mass_g "${sampleMassRaw}". Must be > 0.`,
        suggestedFix: "Enter a positive numeric sample mass in grams.",
      });
    } else {
      sampleMassG = parsedM * massMultiplier;
    }
  }

  // Validate ISO date if provided
  const testDate = resolvedMeta.test_date || new Date().toISOString().split("T")[0];
  if (resolvedMeta.test_date && !/^\d{4}-\d{2}-\d{2}$/.test(resolvedMeta.test_date)) {
    errors.push({
      row: sampleRows[0]?.rowNumber ?? null,
      column: "test_date",
      reason: `Date "${resolvedMeta.test_date}" is not in ISO YYYY-MM-DD format.`,
      suggestedFix: "Format test_date as YYYY-MM-DD (e.g., 2026-10-19).",
    });
  }

  // Parse sieve rows and validate against expected stack
  const expectedStack = aggregateType ? STACK_BY_AGGREGATE[aggregateType] : [];
  const expectedIds = new Set(expectedStack.map((d) => d.sieveId));
  const seenSieveIds = new Set<string>();
  const parsedEntriesById = new Map<string, SieveDataEntry>();
  let recoveredMassG = 0;

  for (const r of sampleRows) {
    const rawSieve = getCell(r.cells, "sieve_mm");
    const rowSieveUnitRaw = getCell(r.cells, "sieve_unit").toLowerCase();
    const rowUnit: "mm" | "um" =
      rowSieveUnitRaw.includes("um") || rowSieveUnitRaw.includes("µm")
        ? "um"
        : defaultSieveUnit;

    if (/(µm|μm|\bum\b)/i.test(rawSieve) && defaultSieveUnit === "mm") {
      detectedSieveUnit = "mixed_explicit";
    }

    const token = normalizeApertureToken(rawSieve, rowUnit);
    if (!token) {
      errors.push({
        row: r.rowNumber,
        column: sieveHeader || "sieve_mm",
        reason: `Unrecognized sieve aperture "${rawSieve}".`,
        suggestedFix: "Use standard IS sieve sizes in mm (e.g., 4.75, 0.600, 600 µm) or PAN.",
      });
      continue;
    }

    if (seenSieveIds.has(token.sieveId)) {
      errors.push({
        row: r.rowNumber,
        column: sieveHeader || "sieve_mm",
        reason:
          token.sieveId === "pan"
            ? "Multiple PAN rows detected for the same sample."
            : `Duplicate aperture "${rawSieve}" maps to the same sieve (${token.sieveId === "0.6" ? "0.600 mm / 600 µm" : token.sieveId + " mm"}).`,
        suggestedFix: "Combine or remove duplicate sieve rows so each aperture appears once.",
      });
      continue;
    }
    seenSieveIds.add(token.sieveId);

    if (aggregateType && !expectedIds.has(token.sieveId)) {
      errors.push({
        row: r.rowNumber,
        column: sieveHeader || "sieve_mm",
        reason: `Aperture "${rawSieve}" is not part of the "${aggregateType}" sieve stack.`,
        suggestedFix: `Check aggregate_type or update sieve stack rows to match ${aggregateType}.`,
      });
      continue;
    }

    const rawRet = getCell(r.cells, "retained_g");
    if (rawRet === "") {
      errors.push({
        row: r.rowNumber,
        column: retHeader || "retained_g",
        reason: `Blank retained mass for sieve "${rawSieve}".`,
        suggestedFix: "Enter 0 for zero retained mass rather than leaving the cell blank.",
      });
      continue;
    }

    const cleanedRet = rawRet.replace(/\s*(kg|g|grams?)\s*$/i, "").trim();
    const parsedRet = Number(cleanedRet);
    if (!Number.isFinite(parsedRet) || parsedRet < 0) {
      errors.push({
        row: r.rowNumber,
        column: retHeader || "retained_g",
        reason: `Invalid retained mass "${rawRet}" (must be >= 0).`,
        suggestedFix: "Enter a non-negative numeric mass.",
      });
      continue;
    }

    const weightG = parsedRet * massMultiplier;
    recoveredMassG += weightG;
    parsedEntriesById.set(token.sieveId, {
      sieveId: token.sieveId,
      sieveSize: token.size,
      weightRetained: weightG,
      rawInput: String(weightG),
    });
  }

  // Ensure all required stack sieves are present
  if (aggregateType) {
    for (const def of expectedStack) {
      if (!parsedEntriesById.has(def.sieveId)) {
        errors.push({
          row: null,
          column: sieveHeader || "sieve_mm",
          reason: `Missing required row for "${def.label}" (${def.sieveId}) in ${aggregateType}.`,
          suggestedFix: `Add a row for ${def.sieveId === "pan" ? "PAN" : def.sieveId} (use retained_g = 0 if empty).`,
        });
      }
    }
  }

  const requiresUnitConversionConfirm =
    (detectedMassUnit === "kg" || detectedSieveUnit === "um" || detectedSieveUnit === "mixed_explicit") &&
    !confirmUnitConversion;

  const unitNotes: string[] = [];
  if (detectedMassUnit === "kg") unitNotes.push("Mass values in kg will be converted to g (× 1000).");
  if (detectedSieveUnit === "um") unitNotes.push("Sieve apertures in µm will be normalized to mm (÷ 1000).");
  if (detectedSieveUnit === "mixed_explicit") unitNotes.push("Explicit µm sieve labels (e.g. 600 µm) will be normalized to mm.");

  const discrepancyG = sampleMassG !== null ? recoveredMassG - sampleMassG : null;
  const discrepancyPercent =
    sampleMassG !== null && sampleMassG > 0 && discrepancyG !== null
      ? (Math.abs(discrepancyG) / sampleMassG) * 100
      : null;

  if (discrepancyPercent !== null && discrepancyPercent > 2) {
    warnings.push(
      `Mass discrepancy is ${discrepancyPercent.toFixed(2)}% (> 2% blocking policy). Sample can open only as a flagged draft.`
    );
  }

  let session: TestSessionState | null = null;
  if (errors.length === 0 && aggregateType && sampleMassG !== null) {
    const orderedRows = expectedStack.map((def) => parsedEntriesById.get(def.sieveId)!);
    const profiles = getProfilesForAggregateType(aggregateType);
    const requestedTargetRaw = (resolvedMeta.target_profile || "").trim().toLowerCase();
    const matchedProfile = profiles.find(
      (p) =>
        p.id.toLowerCase() === requestedTargetRaw ||
        p.name.toLowerCase() === requestedTargetRaw
    );
    const targetProfileId =
      matchedProfile?.id ?? getDefaultTargetProfileId(aggregateType);

    if (resolvedMeta.target_profile && !matchedProfile) {
      warnings.push(
        `Target profile "${resolvedMeta.target_profile}" did not match "${aggregateType}"; defaulted to ${profiles.find((p) => p.id === targetProfileId)?.name || "standard profile"}.`
      );
    }

    const details: TestDetails = {
      projectName: resolvedMeta.project || "",
      labAgency: resolvedMeta.lab || "",
      sourceLocation: resolvedMeta.source || "",
      sampleRef: selectedSampleId === "DEFAULT_SAMPLE" ? "" : selectedSampleId,
      dateOfTesting: testDate,
      testedBy: resolvedMeta.tested_by || "",
      checkedBy: resolvedMeta.checked_by || "",
      aggregateType,
      sampleWeight: sampleMassG,
      sampleWeightRaw: String(sampleMassG),
      targetProfileId,
      specialNotes: (resolvedMeta.notes || "").slice(0, 300),
      isDemo: false,
      demoKind: null,
      demoEdited: false,
    };

    session = {
      details,
      sieveData: orderedRows,
      exploreProfileId: targetProfileId,
      isDirty: true,
    };
  }

  return {
    sampleId: selectedSampleId,
    aggregateTypeRaw,
    aggregateType,
    sampleMassRaw,
    sampleMassG,
    detectedMassUnit,
    detectedSieveUnit,
    requiresUnitConversionConfirm,
    unitConversionSummary: unitNotes.length > 0 ? unitNotes.join(" ") : null,
    rowCount: sampleRows.length,
    recoveredMassG,
    discrepancyG,
    discrepancyPercent,
    session,
    errors,
    warnings,
  };
}

export function generateTemplateCsv(
  aggregateType: AggregateType,
  filledExample: boolean
): string {
  const code = AGGREGATE_TYPE_TO_IMPORT_CODE[aggregateType];
  const stack = STACK_BY_AGGREGATE[aggregateType];
  const headers = [
    "sample_id",
    "aggregate_type",
    "sample_mass_g",
    "sieve_mm",
    "retained_g",
    "project",
    "lab",
    "source",
    "test_date",
    "tested_by",
    "checked_by",
    "notes",
  ];

  const today = new Date().toISOString().split("T")[0];
  let sampleMass = aggregateType.includes("Fine Aggregate")
    ? 500
    : aggregateType.includes("20 mm") && aggregateType.includes("Coarse")
      ? 5000
      : getMinimumSampleMassInfo(aggregateType).minimumMassG;

  const exampleWeightsById: Record<string, number> =
    aggregateType.includes("Fine Aggregate")
      ? { "10": 0, "4.75": 10, "2.36": 35, "1.18": 55, "0.6": 105, "0.3": 175, "0.15": 100, pan: 20 }
      : aggregateType === "Coarse Aggregate – 20 mm Nominal Size"
        ? { "40": 0, "20": 350, "16": 1500, "12.5": 1850, "10": 1000, "4.75": 250, "2.36": 0, pan: 50 }
        : {};

  const rows = stack.map((def, idx) => {
    const sieveToken = def.sieveId === "pan" ? "PAN" : def.sieveId === "0.6" ? "0.600" : def.sieveId === "0.3" ? "0.300" : def.sieveId === "0.15" ? "0.150" : def.sieveId;
    let retainedVal: string | number = "";
    if (filledExample) {
      if (exampleWeightsById[def.sieveId] !== undefined) {
        retainedVal = exampleWeightsById[def.sieveId];
      } else {
        // Construct balanced synthetic distribution summing to sampleMass
        const evenShare = Math.floor(sampleMass / stack.length);
        retainedVal =
          idx === stack.length - 1
            ? sampleMass - evenShare * (stack.length - 1)
            : evenShare;
      }
    }

    return [
      filledExample ? "QC-001" : "SAMPLE-001",
      code,
      sampleMass,
      sieveToken,
      retainedVal,
      filledExample ? "Highway Bridge Package" : "",
      filledExample ? "Central QC Lab" : "",
      filledExample ? "Crusher Plant" : "",
      today,
      filledExample ? "Lab Technician" : "",
      filledExample ? "QC Engineer" : "",
      filledExample ? "Template example row" : "",
    ]
      .map((cell) => escapeCsvCell(cell))
      .join(",");
  });

  return [headers.join(","), ...rows].join("\n");
}

export function exportInputsCsv(details: TestDetails, entries: SieveDataEntry[]): string {
  const code = AGGREGATE_TYPE_TO_IMPORT_CODE[details.aggregateType];
  const headers = [
    "sample_id",
    "aggregate_type",
    "sample_mass_g",
    "sieve_mm",
    "retained_g",
    "project",
    "lab",
    "source",
    "test_date",
    "tested_by",
    "checked_by",
    "notes",
    "target_profile",
  ];

  const rows = entries.map((entry) => {
    const sid =
      entry.sieveSize === "pan"
        ? "PAN"
        : entry.sieveSize === 0.6
          ? "0.600"
          : entry.sieveSize === 0.3
            ? "0.300"
            : entry.sieveSize === 0.15
              ? "0.150"
              : String(entry.sieveSize);
    return [
      details.sampleRef || "",
      code,
      details.sampleWeight ?? "",
      sid,
      entry.weightRetained ?? "",
      details.projectName || "",
      details.labAgency || "",
      details.sourceLocation || "",
      details.dateOfTesting || "",
      details.testedBy || "",
      details.checkedBy || "",
      details.specialNotes || "",
      details.targetProfileId || "",
    ]
      .map((cell) => escapeCsvCell(cell))
      .join(",");
  });

  return [headers.join(","), ...rows].join("\n");
}

export function exportResultsCsv(
  details: TestDetails,
  calc: CalculationResult,
  selectedProfileId?: string | null
): string {
  const activeProfile =
    calc.profileComparisons.find((p) => p.profileId === (selectedProfileId || details.targetProfileId)) ||
    calc.profileComparisons[0] ||
    null;

  const lines: string[] = [];
  lines.push(
    ["Sample ID", details.sampleRef || "-", "Material", details.aggregateType, "Rule Version", calc.ruleSetVersion]
      .map(escapeCsvCell)
      .join(",")
  );
  lines.push(
    [
      "Quality Status",
      calc.qualityStatus,
      "Target Profile",
      activeProfile?.profileName || "-",
      "Original Mass (g)",
      calc.massReconciliation.originalMassG ?? "-",
      "Recovered Mass (g)",
      calc.massReconciliation.recoveredMassG ?? "-",
      "Diff (g)",
      calc.massReconciliation.signedDiffG ?? "-",
      "Abs Diff (%)",
      calc.massReconciliation.absDiffPercent !== null
        ? calc.massReconciliation.absDiffPercent.toFixed(2)
        : "-",
    ]
      .map(escapeCsvCell)
      .join(",")
  );
  lines.push("");
  lines.push(
    [
      "sieve_label",
      "sieve_mm",
      "retained_g",
      "retained_pct",
      "cum_retained_pct",
      "passing_pct",
      "limit_min_pct",
      "limit_max_pct",
      "row_status",
      "deviation_pp",
    ]
      .map(escapeCsvCell)
      .join(",")
  );

  for (const row of calc.rows) {
    const comp = !row.isPan && activeProfile ? activeProfile.sieveDetails[row.sieveId] : null;
    lines.push(
      [
        row.label,
        row.isPan ? "PAN" : row.sieveSize,
        row.weightRetained ?? "",
        row.percentRetained !== null ? Number(row.percentRetained.toFixed(4)) : "",
        row.cumulativePercentRetained !== null ? Number(row.cumulativePercentRetained.toFixed(4)) : "",
        row.cumulativePercentPassing !== null ? Number(row.cumulativePercentPassing.toFixed(4)) : "",
        comp?.effectiveLimit ? comp.effectiveLimit[0] : comp?.status === "no_limit" ? "No limit" : "",
        comp?.effectiveLimit ? comp.effectiveLimit[1] : "",
        comp?.status || (row.isPan ? "PAN" : ""),
        comp?.deviationPp !== null && comp?.deviationPp !== undefined ? Number(comp.deviationPp.toFixed(4)) : "",
      ]
        .map(escapeCsvCell)
        .join(",")
    );
  }

  return lines.join("\n");
}

function buildSheetXml(rows: Array<Array<string | number | null | undefined>>): string {
  const rowXml = rows
    .map((cells, rIdx) => {
      const rNum = rIdx + 1;
      const cellXml = cells
        .map((val, cIdx) => {
          if (val === null || val === undefined || val === "") return "";
          const ref = `${indexToColLetters(cIdx)}${rNum}`;
          if (typeof val === "number" && Number.isFinite(val)) {
            return `<c r="${ref}" t="n"><v>${val}</v></c>`;
          }
          const safeText = sanitizeSpreadsheetText(val);
          return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${encodeXmlEntities(safeText)}</t></is></c>`;
        })
        .filter(Boolean)
        .join("");
      return `<row r="${rNum}">${cellXml}</row>`;
    })
    .join("");

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rowXml}</sheetData></worksheet>`;
}

/**
 * Generates a multi-sheet .xlsx workbook (Inputs, Results, Rules) lazily via JSZip.
 * Numeric measurements stay numeric (t="n") while user text is stored in safe inlineStr cells.
 */
export async function exportWorkbookXlsxBuffer(params: {
  details: TestDetails;
  entries: SieveDataEntry[];
  calc: CalculationResult;
  selectedProfileId?: string | null;
}): Promise<Uint8Array> {
  const { details, entries, calc, selectedProfileId } = params;
  const JSZipMod = (await import("jszip")).default;
  const zip = new JSZipMod();

  const code = AGGREGATE_TYPE_TO_IMPORT_CODE[details.aggregateType];
  const activeProfile =
    calc.profileComparisons.find((p) => p.profileId === (selectedProfileId || details.targetProfileId)) ||
    calc.profileComparisons[0] ||
    null;

  // Sheet 1: Inputs (strictly re-importable)
  const inputsRows: Array<Array<string | number | null | undefined>> = [
    [
      "sample_id",
      "aggregate_type",
      "sample_mass_g",
      "sieve_mm",
      "retained_g",
      "project",
      "lab",
      "source",
      "test_date",
      "tested_by",
      "checked_by",
      "notes",
      "target_profile",
    ],
    ...entries.map((entry) => {
      const sieveText =
        entry.sieveSize === "pan"
          ? "PAN"
          : entry.sieveSize === 0.6
            ? "0.600"
            : entry.sieveSize === 0.3
              ? "0.300"
              : entry.sieveSize === 0.15
                ? "0.150"
                : String(entry.sieveSize);
      return [
        details.sampleRef || "",
        code,
        details.sampleWeight ?? null,
        sieveText,
        entry.weightRetained ?? null,
        details.projectName || "",
        details.labAgency || "",
        details.sourceLocation || "",
        details.dateOfTesting || "",
        details.testedBy || "",
        details.checkedBy || "",
        details.specialNotes || "",
        details.targetProfileId || "",
      ];
    }),
  ];

  // Sheet 2: Results
  const resultsRows: Array<Array<string | number | null | undefined>> = [
    ["Sample ID", details.sampleRef || "-", "Material", details.aggregateType],
    ["Quality Status", calc.qualityStatus, "Verdict", calc.verdict.overallSummary],
    [
      "Selected Target",
      activeProfile?.profileName || "-",
      "Fineness Modulus",
      calc.finenessModulus.applicable && calc.finenessModulus.value !== null
        ? Number(calc.finenessModulus.value.toFixed(4))
        : "N/A",
    ],
    [
      "Original Mass (g)",
      calc.massReconciliation.originalMassG,
      "Recovered Mass (g)",
      calc.massReconciliation.recoveredMassG,
    ],
    [
      "Signed Diff R-M (g)",
      calc.massReconciliation.signedDiffG,
      "Abs Diff (%)",
      calc.massReconciliation.absDiffPercent !== null
        ? Number(calc.massReconciliation.absDiffPercent.toFixed(4))
        : null,
    ],
    [],
    [
      "IS Sieve",
      "Aperture (mm)",
      "Wt Retained (g)",
      "% Retained",
      "Cum. % Retained",
      "Cum. % Passing",
      "Limit Min (%)",
      "Limit Max (%)",
      "Sieve Status",
      "Out-of-Range (pp)",
    ],
    ...calc.rows.map((row) => {
      const comp = !row.isPan && activeProfile ? activeProfile.sieveDetails[row.sieveId] : null;
      return [
        row.label,
        row.isPan ? "PAN" : row.sieveSize,
        row.weightRetained,
        row.percentRetained !== null ? Number(row.percentRetained.toFixed(4)) : null,
        row.cumulativePercentRetained !== null
          ? Number(row.cumulativePercentRetained.toFixed(4))
          : null,
        row.cumulativePercentPassing !== null
          ? Number(row.cumulativePercentPassing.toFixed(4))
          : null,
        comp?.effectiveLimit ? comp.effectiveLimit[0] : comp?.status === "no_limit" ? "No limit" : null,
        comp?.effectiveLimit ? comp.effectiveLimit[1] : null,
        comp?.status || (row.isPan ? "PAN" : ""),
        comp?.deviationPp !== null && comp?.deviationPp !== undefined
          ? Number(comp.deviationPp.toFixed(4))
          : null,
      ];
    }),
  ];

  // Sheet 3: Rules
  const rulesRows: Array<Array<string | number | null | undefined>> = [
    ["Calculation Rule Version", calc.ruleSetVersion],
    ["Decision Rounding Policy", calc.decisionRounding],
    ["Calculation Basis", calc.calculationBasisNote],
    ["Test Method Reference", calc.standards.testMethod.name, calc.standards.testMethod.status],
    ["Grading Specification Reference", calc.standards.gradingSpec.name, calc.standards.gradingSpec.status],
    ["Laboratory Mass Policy", calc.standards.labPolicy.name, calc.standards.labPolicy.status],
    ["Demo Record Flag", details.isDemo ? "YES (Example Data)" : "NO"],
    [],
    ["Profile Name", "Standard", "Clause / Table", "Verification State", "Profile Result"],
    ...calc.profileComparisons.map((p) => [
      p.profileName,
      p.standard,
      p.clauseOrTable,
      p.verificationState,
      p.isExceptionAdjustedPassing === null
        ? "UNASSESSED"
        : p.isExceptionAdjustedPassing
          ? "WITHIN LIMITS"
          : "OUTSIDE LIMITS",
    ]),
    [],
    ["Engineering Review Items"],
    ...calc.standards.needsEngineeringReview.map((note) => [note]),
  ];

  const sheets = [
    { name: "Inputs", rows: inputsRows },
    { name: "Results", rows: resultsRows },
    { name: "Rules", rows: rulesRows },
  ];

  zip.file(
    "[Content_Types].xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  ${sheets
    .map(
      (_, i) =>
        `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
    )
    .join("")}
</Types>`
  );

  zip.file(
    "_rels/.rels",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`
  );

  zip.file(
    "xl/workbook.xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    ${sheets
      .map(
        (s, i) =>
          `<sheet name="${encodeXmlEntities(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`
      )
      .join("")}
  </sheets>
</workbook>`
  );

  zip.file(
    "xl/_rels/workbook.xml.rels",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${sheets
    .map(
      (_, i) =>
        `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`
    )
    .join("")}
</Relationships>`
  );

  sheets.forEach((s, i) => {
    zip.file(`xl/worksheets/sheet${i + 1}.xml`, buildSheetXml(s.rows));
  });

  return zip.generateAsync({ type: "uint8array" });
}
