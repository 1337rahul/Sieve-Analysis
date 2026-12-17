import React, { useState } from "react";
import { AggregateType, CalculationResult, TestDetails } from "../types";
import { getMinimumSampleMassInfo } from "../utils/rulesRegistry";
import { AGGREGATE_TYPES } from "../utils/sieveData";

interface TestDetailsFormProps {
  details: TestDetails;
  calculation: CalculationResult;
  onChange: (key: keyof TestDetails, value: string | number | null | undefined) => void;
  onAggregateTypeRequest: (nextType: AggregateType) => void;
  onSampleWeightInputChange: (raw: string) => void;
  isPro?: boolean;
  onUpgradeClick?: () => void;
}

export default function TestDetailsForm({
  details,
  calculation,
  onChange,
  onAggregateTypeRequest,
  onSampleWeightInputChange,
  isPro = false,
  onUpgradeClick,
}: TestDetailsFormProps) {
  const [logoError, setLogoError] = useState<string | null>(null);
  const minInfo = getMinimumSampleMassInfo(details.aggregateType);
  const massError = calculation.blockingErrors.find(
    (e) => e.fieldId === "sample-weight-input" && e.code === "INVALID_SAMPLE_MASS"
  );
  const isUnderweight = calculation.massReconciliation.isBelowMinimumMass;

  const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    setLogoError(null);
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith("image/")) {
      setLogoError("Please select a PNG or JPEG image file.");
      return;
    }

    if (file.size > 2 * 1024 * 1024) {
      setLogoError("Logo file is larger than 2 MB. Please choose a smaller image.");
      return;
    }

    const reader = new FileReader();
    reader.onload = (uploadEvent) => {
      const result = uploadEvent.target?.result as string;
      if (result) {
        onChange("labLogo", result);
      }
    };
    reader.readAsDataURL(file);
  };

  const sampleWeightValue =
    details.sampleWeightRaw !== undefined
      ? details.sampleWeightRaw
      : details.sampleWeight !== null && details.sampleWeight !== undefined
        ? String(details.sampleWeight)
        : "";

  return (
    <section
      aria-labelledby="test-details-heading"
      className="bg-[#141820] border border-[#2d3748] rounded-lg p-5 mb-6"
    >
      <div className="flex flex-wrap justify-between items-center gap-2 mb-4 border-b border-[#2d3748] pb-2">
        <h2
          id="test-details-heading"
          className="text-[#f59e0b] font-bold tracking-wider text-sm uppercase"
        >
          Test Details
        </h2>
        {isPro ? (
          <span className="text-[11px] font-mono font-bold text-[#f59e0b]">
            ★ Pro Branding Active
          </span>
        ) : (
          <button
            onClick={onUpgradeClick}
            type="button"
            className="text-[11px] font-mono text-slate-300 hover:text-[#f59e0b] transition-colors bg-[#1c2130] px-2.5 py-1 rounded border border-[#2d3748] focus-visible:outline-2 focus-visible:outline-[#f59e0b]"
          >
            Pro Branding (Logo &amp; Signatory)
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        <div>
          <label
            htmlFor="project-name-input"
            className="block text-xs text-[#94a3b8] font-mono mb-1"
          >
            Project Name
          </label>
          <input
            id="project-name-input"
            type="text"
            className="w-full bg-[#1c2130] border border-[#2d3748] rounded px-3 py-2 text-sm text-[#e2e8f0] focus:border-[#f59e0b] focus:outline-none transition-colors"
            value={details.projectName}
            onChange={(e) => onChange("projectName", e.target.value)}
          />
        </div>

        <div>
          <label
            htmlFor="lab-agency-input"
            className="block text-xs text-[#94a3b8] font-mono mb-1"
          >
            Lab / Testing Agency
          </label>
          <input
            id="lab-agency-input"
            type="text"
            className="w-full bg-[#1c2130] border border-[#2d3748] rounded px-3 py-2 text-sm text-[#e2e8f0] focus:border-[#f59e0b] focus:outline-none transition-colors"
            value={details.labAgency}
            onChange={(e) => onChange("labAgency", e.target.value)}
          />
        </div>

        <div>
          <label
            htmlFor="source-location-input"
            className="block text-xs text-[#94a3b8] font-mono mb-1"
          >
            Sample Source
          </label>
          <input
            id="source-location-input"
            type="text"
            className="w-full bg-[#1c2130] border border-[#2d3748] rounded px-3 py-2 text-sm text-[#e2e8f0] focus:border-[#f59e0b] focus:outline-none transition-colors"
            value={details.sourceLocation}
            onChange={(e) => onChange("sourceLocation", e.target.value)}
          />
        </div>

        <div>
          <label
            htmlFor="sample-ref-input"
            className="block text-xs text-[#94a3b8] font-mono mb-1"
          >
            Sample Reference / ID <span className="text-[#f59e0b]">*</span>
          </label>
          <input
            id="sample-ref-input"
            type="text"
            placeholder="e.g. QC-001"
            aria-required="true"
            className="w-full bg-[#1c2130] border border-[#2d3748] rounded px-3 py-2 text-sm text-[#e2e8f0] focus:border-[#f59e0b] focus:outline-none transition-colors font-mono"
            value={details.sampleRef}
            onChange={(e) => onChange("sampleRef", e.target.value)}
          />
        </div>

        <div>
          <label
            htmlFor="test-date-input"
            className="block text-xs text-[#94a3b8] font-mono mb-1"
          >
            Date of Testing <span className="text-[#f59e0b]">*</span>
          </label>
          <input
            id="test-date-input"
            type="date"
            aria-required="true"
            className="w-full bg-[#1c2130] border border-[#2d3748] rounded px-3 py-2 text-sm text-[#e2e8f0] focus:border-[#f59e0b] focus:outline-none transition-colors font-mono"
            value={details.dateOfTesting}
            onChange={(e) => onChange("dateOfTesting", e.target.value)}
          />
        </div>

        <div>
          <label
            htmlFor="tested-by-input"
            className="block text-xs text-[#94a3b8] font-mono mb-1"
          >
            Tested By
          </label>
          <input
            id="tested-by-input"
            type="text"
            className="w-full bg-[#1c2130] border border-[#2d3748] rounded px-3 py-2 text-sm text-[#e2e8f0] focus:border-[#f59e0b] focus:outline-none transition-colors"
            value={details.testedBy}
            onChange={(e) => onChange("testedBy", e.target.value)}
          />
        </div>

        <div>
          <label
            htmlFor="checked-by-input"
            className="block text-xs text-[#94a3b8] font-mono mb-1"
          >
            Checked By
          </label>
          <input
            id="checked-by-input"
            type="text"
            className="w-full bg-[#1c2130] border border-[#2d3748] rounded px-3 py-2 text-sm text-[#e2e8f0] focus:border-[#f59e0b] focus:outline-none transition-colors"
            value={details.checkedBy}
            onChange={(e) => onChange("checkedBy", e.target.value)}
          />
        </div>
      </div>

      <div className="mt-5 grid grid-cols-1 md:grid-cols-2 gap-4 pt-4 border-t border-[#2d3748]">
        <div>
          <label
            htmlFor="aggregate-type-select"
            className="block text-xs text-[#f59e0b] font-mono mb-1"
          >
            Aggregate Type (IS 383:2016 Provisional)
          </label>
          <select
            id="aggregate-type-select"
            className="w-full bg-[#1c2130] border border-[#f59e0b] rounded px-3 py-2 text-sm text-[#e2e8f0] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#f59e0b] transition-colors"
            value={details.aggregateType}
            onChange={(e) =>
              onAggregateTypeRequest(e.target.value as AggregateType)
            }
          >
            {AGGREGATE_TYPES.map((type) => (
              <option key={type} value={type}>
                {type}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label
            htmlFor="sample-weight-input"
            className="block text-xs text-[#f59e0b] font-mono mb-1"
          >
            Original Dry Sample Mass M (g) <span className="text-red-400">*</span>
          </label>
          <input
            id="sample-weight-input"
            type="text"
            inputMode="decimal"
            aria-required="true"
            aria-invalid={Boolean(massError)}
            aria-describedby="sample-weight-help"
            placeholder="e.g. 500"
            className={`w-full bg-[#1c2130] border rounded px-3 py-2 text-lg text-[#e2e8f0] font-mono tabular-nums focus:outline-none transition-colors ${
              massError
                ? "border-red-500 text-red-300"
                : isUnderweight
                  ? "border-amber-500 text-amber-200"
                  : "border-[#f59e0b]"
            }`}
            value={sampleWeightValue}
            onChange={(e) => onSampleWeightInputChange(e.target.value)}
          />
          <p id="sample-weight-help" className="text-[11px] font-mono text-slate-400 mt-1">
            {massError ? (
              <span className="text-red-400">{massError.message}</span>
            ) : (
              minInfo.note
            )}
          </p>
        </div>
      </div>

      {/* PRO BRANDING CONFIGURATION */}
      <div className="mt-5 border-t border-[#2d3748] pt-4">
        <details className="group bg-[#11141c] border border-[#2d3748] rounded-lg p-3 open:border-[#f59e0b]/50 transition-colors">
          <summary className="flex items-center justify-between cursor-pointer list-none select-none text-xs font-mono">
            <span className="flex items-center gap-2 text-slate-300 font-bold group-open:text-[#f59e0b]">
              <span className="text-[#f59e0b]">★</span> Pro Custom Branding &amp; Signatory Settings
            </span>
            <span className="text-slate-500 group-open:rotate-180 transition-transform text-xs">
              ▼
            </span>
          </summary>

          <div className="mt-4 pt-3 border-t border-[#2d3748] space-y-4">
            <div className="text-xs text-slate-400 font-mono">
              Customize your official lab letterhead, authorized signatory name, and designation for clean Pro PDF reports.
            </div>

            {logoError && (
              <div className="text-xs font-mono text-red-300 bg-red-950/50 border border-red-500/50 rounded p-2">
                {logoError}
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="bg-[#1c2130] border border-[#2d3748] p-3 rounded">
                <label className="block text-xs text-[#f59e0b] font-mono mb-2">
                  Custom Lab Logo (Header)
                </label>
                {details.labLogo ? (
                  <div className="flex items-center gap-3">
                    <div className="w-16 h-12 bg-white rounded p-1 flex items-center justify-center border border-slate-400 overflow-hidden">
                      <img
                        src={details.labLogo}
                        alt="Lab Logo"
                        className="max-h-full max-w-full object-contain"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => onChange("labLogo", undefined)}
                      className="text-xs text-red-400 hover:text-red-300 underline font-mono"
                    >
                      Remove Logo
                    </button>
                  </div>
                ) : (
                  <div>
                    <label className="inline-flex items-center gap-2 bg-[#232840] hover:bg-[#2d3748] text-white text-xs font-mono py-1.5 px-3 rounded cursor-pointer border border-[#2d3748] transition-colors">
                      <span>Upload Logo (PNG/JPG)</span>
                      <input
                        type="file"
                        accept="image/png, image/jpeg"
                        onChange={handleLogoUpload}
                        className="hidden"
                      />
                    </label>
                    <span className="block text-[10px] text-slate-400 font-mono mt-1">
                      PNG or JPEG (max 2 MB)
                    </span>
                  </div>
                )}
              </div>

              <div className="bg-[#1c2130] border border-[#2d3748] p-3 rounded space-y-2">
                <label className="block text-xs text-[#f59e0b] font-mono">
                  Authorized Signatory Details
                </label>
                <input
                  type="text"
                  placeholder="Signatory Name (e.g. Dr. A. Sharma)"
                  className="w-full bg-[#141820] border border-[#2d3748] rounded px-2.5 py-1.5 text-xs text-[#e2e8f0] focus:border-[#f59e0b] focus:outline-none font-sans"
                  value={details.signatoryName || ""}
                  onChange={(e) => onChange("signatoryName", e.target.value)}
                />
                <input
                  type="text"
                  placeholder="Designation (e.g. Head Quality Control)"
                  className="w-full bg-[#141820] border border-[#2d3748] rounded px-2.5 py-1.5 text-xs text-[#e2e8f0] focus:border-[#f59e0b] focus:outline-none font-sans"
                  value={details.signatoryDesignation || ""}
                  onChange={(e) => onChange("signatoryDesignation", e.target.value)}
                />
              </div>
            </div>
          </div>
        </details>
      </div>

      <div className="mt-5 border-t border-[#2d3748] pt-4">
        <div className="flex justify-between items-center mb-1">
          <label
            htmlFor="special-notes-input"
            className="block text-xs text-[#f59e0b] font-mono"
          >
            Special Notes / Observations (for Reference &amp; PDF)
          </label>
          <span
            className={`text-[10px] font-mono tabular-nums ${
              (details.specialNotes || "").length >= 300
                ? "text-red-400 font-bold"
                : "text-slate-400"
            }`}
          >
            {(details.specialNotes || "").length} / 300 chars
          </span>
        </div>
        <textarea
          id="special-notes-input"
          className="w-full bg-[#1c2130] border border-[#2d3748] rounded px-3 py-2 text-sm text-[#e2e8f0] focus:border-[#f59e0b] focus:outline-none transition-colors h-20 resize-none font-sans"
          placeholder="Type any observations, plant conditions, weather details, or lab remarks..."
          value={details.specialNotes || ""}
          onChange={(e) => {
            const sanitized = e.target.value.replace(/[<>\\]/g, "").slice(0, 300);
            onChange("specialNotes", sanitized);
          }}
        />
      </div>

      {isUnderweight && (
        <div className="mt-3 bg-amber-950/40 border border-amber-500/50 rounded p-2.5 text-xs text-amber-200 font-mono">
          <strong>Sample Mass Advisory:</strong> Entered mass ({details.sampleWeight} g) is below the configured {minInfo.minimumMassG.toLocaleString()} g minimum threshold ({minInfo.note}).
        </div>
      )}
    </section>
  );
}
