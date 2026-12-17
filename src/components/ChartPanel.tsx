import {
  CategoryScale,
  Chart as ChartJS,
  Filler,
  Legend,
  LinearScale,
  LineElement,
  LogarithmicScale,
  PointElement,
  Title,
  Tooltip as ChartTooltip,
} from "chart.js";
import clsx from "clsx";
import { useMemo, useRef, useState } from "react";
import { Line } from "react-chartjs-2";
import { CalculationResult, TestDetails } from "../types";

ChartJS.register(
  CategoryScale,
  LinearScale,
  LogarithmicScale,
  PointElement,
  LineElement,
  Filler,
  Title,
  ChartTooltip,
  Legend
);

interface ChartPanelProps {
  details: TestDetails;
  calculation: CalculationResult;
  exploreProfileId: string | null;
  onExploreProfileChange: (profileId: string) => void;
  onSetReportTarget: (profileId: string) => void;
  highlightedSieveId: string | null;
  onHighlightSieve: (sieveId: string | null) => void;
  onPngExported?: (filename: string) => void;
}

export function buildSafeChartFilename(details: TestDetails): string {
  const safeId = (details.sampleRef || "Sample")
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, "_")
    .replace(/^_+|_+$/g, "") || "Sample";
  const datePart = (details.dateOfTesting || new Date().toISOString().split("T")[0]).replace(
    /[^0-9-]/g,
    ""
  );
  return `PSD_${safeId}_${datePart}.png`;
}

/**
 * Generates an opaque, print-friendly high-contrast PNG data URL directly from the active CalculationResult snapshot.
 */
export function renderPrintFriendlyChartPng(params: {
  details: TestDetails;
  calculation: CalculationResult;
  exploreProfileId: string | null;
  width?: number;
  height?: number;
}): string {
  const { details, calculation, exploreProfileId, width = 1280, height = 740 } = params;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return "";

  // 1. Opaque print-friendly white background
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, height);

  const activeProfile =
    calculation.profileComparisons.find((p) => p.profileId === exploreProfileId) ||
    calculation.profileComparisons[0] ||
    null;

  const numericRows = calculation.rows
    .filter((r) => !r.isPan && typeof r.sieveSize === "number" && r.sieveSize > 0)
    .sort((a, b) => (a.sieveSize as number) - (b.sieveSize as number));

  const minX = numericRows.length > 0 ? Math.max(0.05, (numericRows[0].sieveSize as number) * 0.78) : 0.1;
  const maxX =
    numericRows.length > 0
      ? (numericRows[numericRows.length - 1].sieveSize as number) * 1.28
      : 100;

  // Header metadata band
  ctx.fillStyle = "#0f172a";
  ctx.font = "bold 20px monospace";
  ctx.fillText("PARTICLE SIZE DISTRIBUTION CURVE", 48, 40);

  ctx.fillStyle = "#334155";
  ctx.font = "13px monospace";
  const sampleLabel = details.sampleRef?.trim() || "UNASSIGNED DRAFT";
  const profileLabel = activeProfile
    ? `${activeProfile.profileName} (${activeProfile.standard})`
    : "No Profile";
  ctx.fillText(
    `Sample ID: ${sampleLabel}   |   Material: ${details.aggregateType}   |   Envelope: ${profileLabel}`,
    48,
    64
  );

  const statusTags: string[] = [
    `Status: ${calculation.qualityStatus}`,
    `Rules: ${calculation.ruleSetVersion} (Provisional)`,
    "Units: Aperture (mm) vs Passing (%)",
  ];
  if (details.isDemo) statusTags.unshift("DEMO — example data");
  if (!calculation.verdict.canIssueFinalReport) statusTags.push("DRAFT / NOT FINAL");
  ctx.fillStyle = calculation.blockingErrors.length > 0 ? "#b91c1c" : "#92400e";
  ctx.font = "bold 12px monospace";
  ctx.fillText(statusTags.join("   •   "), 48, 86);

  // Plot geometry
  const padL = 88;
  const padR = 48;
  const padT = 132;
  const padB = 96;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const logMin = Math.log10(minX);
  const logMax = Math.log10(maxX);
  const mapX = (x: number) =>
    padL + ((Math.log10(x) - logMin) / Math.max(1e-6, logMax - logMin)) * plotW;
  const mapY = (y: number) => padT + ((100 - y) / 100) * plotH;

  // Grid & axes
  ctx.strokeStyle = "#cbd5e1";
  ctx.lineWidth = 1;
  ctx.font = "12px monospace";
  ctx.fillStyle = "#475569";

  for (let yPct = 0; yPct <= 100; yPct += 10) {
    const py = mapY(yPct);
    ctx.beginPath();
    ctx.moveTo(padL, py);
    ctx.lineTo(padL + plotW, py);
    ctx.stroke();
    ctx.textAlign = "right";
    ctx.fillText(`${yPct}%`, padL - 10, py + 4);
  }

  for (const row of numericRows) {
    const size = row.sieveSize as number;
    const px = mapX(size);
    ctx.strokeStyle = "#e2e8f0";
    ctx.beginPath();
    ctx.moveTo(px, padT);
    ctx.lineTo(px, padT + plotH);
    ctx.stroke();

    ctx.fillStyle = "#1e293b";
    ctx.textAlign = "center";
    ctx.fillText(String(size), px, padT + plotH + 20);
  }

  // Border box
  ctx.strokeStyle = "#0f172a";
  ctx.lineWidth = 1.5;
  ctx.strokeRect(padL, padT, plotW, plotH);

  // Shaded envelope & boundary lines
  if (activeProfile) {
    const limitPts = numericRows
      .map((r) => {
        const d = activeProfile.sieveDetails[r.sieveId];
        return d && d.effectiveLimit
          ? { x: r.sieveSize as number, min: d.effectiveLimit[0], max: d.effectiveLimit[1] }
          : null;
      })
      .filter((p): p is { x: number; min: number; max: number } => p !== null);

    if (limitPts.length >= 2) {
      ctx.save();
      ctx.fillStyle = "rgba(37, 99, 235, 0.12)";
      ctx.beginPath();
      limitPts.forEach((p, i) => {
        if (i === 0) ctx.moveTo(mapX(p.x), mapY(p.max));
        else ctx.lineTo(mapX(p.x), mapY(p.max));
      });
      for (let i = limitPts.length - 1; i >= 0; i--) {
        ctx.lineTo(mapX(limitPts[i].x), mapY(limitPts[i].min));
      }
      ctx.closePath();
      ctx.fill();

      // Upper Limit (dashed)
      ctx.strokeStyle = "#1d4ed8";
      ctx.lineWidth = 1.8;
      ctx.setLineDash([8, 5]);
      ctx.beginPath();
      limitPts.forEach((p, i) => {
        if (i === 0) ctx.moveTo(mapX(p.x), mapY(p.max));
        else ctx.lineTo(mapX(p.x), mapY(p.max));
      });
      ctx.stroke();

      // Lower Limit (dotted)
      ctx.strokeStyle = "#0f766e";
      ctx.lineWidth = 1.8;
      ctx.setLineDash([3, 4]);
      ctx.beginPath();
      limitPts.forEach((p, i) => {
        if (i === 0) ctx.moveTo(mapX(p.x), mapY(p.min));
        else ctx.lineTo(mapX(p.x), mapY(p.min));
      });
      ctx.stroke();
      ctx.restore();
    }
  }

  // Test sample curve (solid strongest line)
  const samplePts = numericRows.filter((r) => r.cumulativePercentPassing !== null);
  if (samplePts.length > 0) {
    ctx.save();
    ctx.strokeStyle = "#0f172a";
    ctx.lineWidth = 3.2;
    ctx.setLineDash([]);
    ctx.beginPath();
    samplePts.forEach((r, idx) => {
      const px = mapX(r.sieveSize as number);
      const py = mapY(r.cumulativePercentPassing!);
      if (idx === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.stroke();

    for (const r of samplePts) {
      const px = mapX(r.sieveSize as number);
      const py = mapY(r.cumulativePercentPassing!);
      const detail = activeProfile?.sieveDetails[r.sieveId];
      const isFail = detail?.status === "fail";

      if (isFail) {
        // Accessible diamond/triangle marker for out-of-range point
        ctx.fillStyle = "#dc2626";
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(px, py - 8);
        ctx.lineTo(px + 7, py + 5);
        ctx.lineTo(px - 7, py + 5);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      } else {
        ctx.fillStyle = "#d97706";
        ctx.strokeStyle = "#0f172a";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(px, py, 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  // Axis labels
  ctx.fillStyle = "#0f172a";
  ctx.font = "bold 13px monospace";
  ctx.textAlign = "center";
  ctx.fillText("IS Sieve Aperture (mm, Log Scale — PAN excluded)", padL + plotW / 2, height - 36);

  ctx.save();
  ctx.translate(26, padT + plotH / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.fillText("Cumulative Passing (%)", 0, 0);
  ctx.restore();

  // Legend row
  ctx.font = "12px monospace";
  ctx.textAlign = "left";
  ctx.fillStyle = "#0f172a";
  ctx.fillText("Legend:  ── Test Sample   --- Upper Limit   ··· Lower Limit   ▲ Out of Range", padL, 114);
  ctx.fillStyle = "#64748b";
  ctx.font = "11px monospace";
  ctx.fillText("Interpolated lines are visual aids only; limits apply strictly at tested sieve apertures.", padL, height - 14);

  return canvas.toDataURL("image/png");
}

export default function ChartPanel({
  details,
  calculation,
  exploreProfileId,
  onExploreProfileChange,
  onSetReportTarget,
  highlightedSieveId,
  onHighlightSieve,
  onPngExported,
}: ChartPanelProps) {
  const chartRef = useRef<any>(null);
  const [showOverlayComparison, setShowOverlayComparison] = useState(false);

  const activeProfile = useMemo(() => {
    return (
      calculation.profileComparisons.find((p) => p.profileId === exploreProfileId) ||
      calculation.profileComparisons[0] ||
      null
    );
  }, [calculation.profileComparisons, exploreProfileId]);

  const numericRows = useMemo(() => {
    return calculation.rows
      .filter((r) => !r.isPan && typeof r.sieveSize === "number" && r.sieveSize > 0)
      .sort((a, b) => (a.sieveSize as number) - (b.sieveSize as number));
  }, [calculation.rows]);

  const axisRange = useMemo(() => {
    if (numericRows.length === 0) return { min: 0.1, max: 100 };
    const smallest = numericRows[0].sieveSize as number;
    const largest = numericRows[numericRows.length - 1].sieveSize as number;
    return {
      min: Number(Math.max(0.05, smallest * 0.78).toPrecision(3)),
      max: Number((largest * 1.25).toPrecision(3)),
    };
  }, [numericRows]);

  const activeTicks = useMemo(
    () => numericRows.map((r) => r.sieveSize as number),
    [numericRows]
  );

  const datasets = useMemo(() => {
    const out: any[] = [];

    const samplePoints = numericRows
      .filter((r) => r.cumulativePercentPassing !== null)
      .map((r) => {
        const detail = activeProfile?.sieveDetails[r.sieveId];
        return {
          x: r.sieveSize as number,
          y: r.cumulativePercentPassing as number,
          sieveId: r.sieveId,
          label: r.label,
          weightRetained: r.weightRetained,
          status: detail?.status ?? "unassessed",
          limit: detail?.effectiveLimit ?? null,
          deviationPp: detail?.deviationPp ?? null,
        };
      });

    out.push({
      label: "Test Sample",
      data: samplePoints,
      borderColor: "#f59e0b",
      backgroundColor: samplePoints.map((p) =>
        p.status === "fail" ? "#ef4444" : "#f59e0b"
      ),
      pointBorderColor: samplePoints.map((p) =>
        p.status === "fail" ? "#ffffff" : "#0d0f14"
      ),
      pointBorderWidth: 1.5,
      pointStyle: samplePoints.map((p) => (p.status === "fail" ? "triangle" : "circle")),
      pointRadius: samplePoints.map((p) =>
        p.sieveId === highlightedSieveId ? 8 : p.status === "fail" ? 6.5 : 4.5
      ),
      pointHoverRadius: 8,
      borderWidth: 3,
      fill: false,
      tension: 0.08,
      order: 1,
    });

    if (activeProfile) {
      const limitPoints = numericRows
        .map((r) => {
          const d = activeProfile.sieveDetails[r.sieveId];
          if (!d || !d.effectiveLimit) return null;
          return {
            x: r.sieveSize as number,
            min: d.effectiveLimit[0],
            max: d.effectiveLimit[1],
          };
        })
        .filter((p): p is { x: number; min: number; max: number } => p !== null);

      if (limitPoints.length > 0) {
        out.push({
          label: `${activeProfile.profileName} Upper Limit`,
          data: limitPoints.map((p) => ({ x: p.x, y: p.max })),
          borderColor: "rgba(56, 189, 248, 0.9)",
          borderWidth: 1.75,
          borderDash: [7, 4],
          pointRadius: 2.5,
          pointStyle: "rect",
          fill: "+1",
          backgroundColor: "rgba(56, 189, 248, 0.12)",
          tension: 0.08,
          order: 2,
        });
        out.push({
          label: `${activeProfile.profileName} Lower Limit`,
          data: limitPoints.map((p) => ({ x: p.x, y: p.min })),
          borderColor: "rgba(52, 211, 153, 0.9)",
          borderWidth: 1.75,
          borderDash: [2, 3],
          pointRadius: 2.5,
          pointStyle: "rectRot",
          fill: false,
          tension: 0.08,
          order: 3,
        });
      }
    }

    if (showOverlayComparison) {
      calculation.profileComparisons
        .filter((p) => p.profileId !== activeProfile?.profileId)
        .forEach((prof, idx) => {
          const pts = numericRows
            .map((r) => {
              const d = prof.sieveDetails[r.sieveId];
              return d?.effectiveLimit
                ? { x: r.sieveSize as number, min: d.effectiveLimit[0], max: d.effectiveLimit[1] }
                : null;
            })
            .filter((p): p is { x: number; min: number; max: number } => p !== null);
          if (pts.length === 0) return;
          const palette = ["rgba(167,139,250,0.45)", "rgba(244,114,182,0.45)", "rgba(148,163,184,0.45)"];
          const color = palette[idx % palette.length];
          out.push({
            label: `${prof.profileName} Upper Limit`,
            data: pts.map((p) => ({ x: p.x, y: p.max })),
            borderColor: color,
            borderWidth: 1.1,
            borderDash: [4, 4],
            pointRadius: 0,
            fill: false,
            tension: 0.08,
            order: 5,
          });
          out.push({
            label: `${prof.profileName} Lower Limit`,
            data: pts.map((p) => ({ x: p.x, y: p.min })),
            borderColor: color,
            borderWidth: 1.1,
            borderDash: [1, 3],
            pointRadius: 0,
            fill: false,
            tension: 0.08,
            order: 6,
          });
        });
    }

    return out;
  }, [numericRows, activeProfile, highlightedSieveId, showOverlayComparison, calculation.profileComparisons]);

  const options: any = useMemo(
    () => ({
      responsive: true,
      maintainAspectRatio: false,
      animation: false,
      interaction: { mode: "nearest", axis: "x", intersect: false },
      onHover: (_event: any, elements: any[]) => {
        if (elements && elements.length > 0) {
          const el = elements[0];
          const ds = datasets[el.datasetIndex];
          const pt = ds?.data?.[el.index];
          if (pt?.sieveId) {
            onHighlightSieve(pt.sieveId);
          }
        }
      },
      onClick: (_event: any, elements: any[]) => {
        if (elements && elements.length > 0) {
          const el = elements[0];
          const ds = datasets[el.datasetIndex];
          const pt = ds?.data?.[el.index];
          if (pt?.sieveId) {
            onHighlightSieve(pt.sieveId);
          }
        }
      },
      layout: { padding: { top: 10, right: 16, bottom: 8, left: 6 } },
      scales: {
        x: {
          type: "logarithmic",
          title: {
            display: true,
            text: "IS Sieve Aperture (mm, Log Scale — PAN Excluded)",
            color: "#cbd5e1",
            font: { family: "monospace", size: 11 },
          },
          min: axisRange.min,
          max: axisRange.max,
          afterBuildTicks: (axis: any) => {
            axis.ticks = activeTicks.map((v) => ({ value: v }));
          },
          grid: { color: "#1e293b" },
          ticks: {
            color: "#cbd5e1",
            autoSkip: false,
            maxRotation: 45,
            minRotation: 0,
            callback: (value: any) => {
              const num = Number(value);
              return activeTicks.some((t) => Math.abs(t - num) < 1e-4) ? String(num) : null;
            },
          },
        },
        y: {
          type: "linear",
          title: {
            display: true,
            text: "Cumulative Passing (%)",
            color: "#cbd5e1",
            font: { family: "monospace", size: 11 },
          },
          min: 0,
          max: 100,
          grid: { color: "#1e293b" },
          ticks: { color: "#94a3b8", stepSize: 10 },
        },
      },
      plugins: {
        legend: {
          labels: {
            color: "#e2e8f0",
            usePointStyle: true,
            boxWidth: 18,
            font: { family: "monospace", size: 11 },
          },
        },
        tooltip: {
          backgroundColor: "#0f172a",
          titleColor: "#f59e0b",
          bodyColor: "#e2e8f0",
          borderColor: "#334155",
          borderWidth: 1,
          callbacks: {
            title: (ctx: any[]) => {
              const raw = ctx[0]?.raw;
              return raw?.label ? `IS Sieve: ${raw.label}` : `Sieve: ${ctx[0]?.parsed?.x} mm`;
            },
            label: (ctx: any) => {
              const raw = ctx.raw;
              if (ctx.datasetIndex === 0 && raw) {
                const limitText = raw.limit ? `${raw.limit[0]}–${raw.limit[1]}%` : "No limit";
                const devText =
                  raw.status === "fail" && raw.deviationPp !== null
                    ? ` (OUTSIDE by ${raw.deviationPp.toFixed(2)} pp)`
                    : "";
                return `Passing: ${Number(ctx.parsed.y).toFixed(2)}% | Wt: ${raw.weightRetained ?? "—"} g | Limit: ${limitText}${devText}`;
              }
              return `${ctx.dataset.label}: ${Number(ctx.parsed.y).toFixed(1)}%`;
            },
          },
        },
      },
    }),
    [axisRange, activeTicks, datasets, onHighlightSieve]
  );

  const downloadChartPng = () => {
    const dataUrl = renderPrintFriendlyChartPng({
      details,
      calculation,
      exploreProfileId: activeProfile?.profileId ?? null,
    });
    if (!dataUrl) return;
    const filename = buildSafeChartFilename(details);
    const link = document.createElement("a");
    link.download = filename;
    link.href = dataUrl;
    link.click();
    onPngExported?.(filename);
  };

  const activeRow =
    numericRows.find((r) => r.sieveId === highlightedSieveId) ||
    numericRows[numericRows.length - 1] ||
    null;
  const activeDetail =
    activeRow && activeProfile ? activeProfile.sieveDetails[activeRow.sieveId] : null;

  const isExploringDifferentFromTarget =
    activeProfile &&
    details.targetProfileId &&
    activeProfile.profileId !== details.targetProfileId;

  return (
    <section
      aria-labelledby="psd-chart-heading"
      className="bg-[#141820] border border-[#2d3748] rounded-lg p-4 md:p-5 flex flex-col gap-3"
    >
      <div className="flex flex-wrap justify-between items-center gap-2 border-b border-[#2d3748] pb-2.5">
        <div>
          <h2
            id="psd-chart-heading"
            className="text-[#f59e0b] font-bold tracking-wider text-sm uppercase"
          >
            Particle Size Distribution Curve
          </h2>
          <p className="text-[11px] font-mono text-slate-400">
            Logarithmic aperture scale (mm) · Provisional {calculation.ruleSetVersion}
          </p>
        </div>
        <button
          type="button"
          onClick={downloadChartPng}
          className="text-xs text-[#e2e8f0] bg-[#232840] hover:bg-[#2d3748] border border-[#2d3748] px-3 py-1.5 rounded transition-colors flex items-center gap-1.5 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-[#f59e0b]"
        >
          <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth="2"
              d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4"
            />
          </svg>
          Export PNG
        </button>
      </div>

      {/* Warning banner ABOVE the graph whenever inputs/mass balance block grading */}
      {calculation.blockingErrors.length > 0 && (
        <div
          role="alert"
          className="bg-red-950/50 border border-red-500/60 rounded px-3 py-2 text-xs font-mono text-red-200"
        >
          <strong className="text-red-300">{calculation.qualityStatus}:</strong>{" "}
          {calculation.blockingErrors[0].message}
        </div>
      )}

      {/* Target & Overlay Controls ABOVE the plot */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-[#0f131a] border border-[#2d3748] rounded p-2.5 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="chart-profile-select" className="font-mono text-slate-300">
            Grading Envelope:
          </label>
          <select
            id="chart-profile-select"
            value={activeProfile?.profileId || ""}
            onChange={(e) => onExploreProfileChange(e.target.value)}
            className="bg-[#1c2130] border border-[#2d3748] focus:border-[#f59e0b] text-white rounded px-2.5 py-1.5 font-mono text-xs focus-visible:outline-none"
          >
            {calculation.profileComparisons.map((p) => (
              <option key={p.profileId} value={p.profileId}>
                {p.profileName}
                {p.profileId === details.targetProfileId ? " (Report Target)" : ""}
              </option>
            ))}
          </select>

          {isExploringDifferentFromTarget && activeProfile && (
            <button
              type="button"
              onClick={() => onSetReportTarget(activeProfile.profileId)}
              className="px-2.5 py-1 rounded bg-[#f59e0b]/20 hover:bg-[#f59e0b]/30 border border-[#f59e0b]/60 text-amber-200 font-mono text-[11px] transition-colors whitespace-nowrap"
            >
              Set as Report Target
            </button>
          )}
        </div>

        {calculation.profileComparisons.length > 1 && (
          <label className="inline-flex items-center gap-1.5 font-mono text-[11px] text-slate-300 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={showOverlayComparison}
              onChange={(e) => setShowOverlayComparison(e.target.checked)}
              className="accent-[#f59e0b]"
            />
            Show all bands
          </label>
        )}
      </div>

      {/* Plot Viewport */}
      <div
        className="h-[340px] md:h-[360px] relative bg-[#0c1018] border border-[#2d3748]/80 rounded p-2"
        id="psd-chart-container"
      >
        <Line ref={chartRef} data={{ datasets }} options={options} />
      </div>

      {/* Accessible keyboard & point inspection strip */}
      <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono">
        <span className="text-slate-400 mr-1">Inspect sieve:</span>
        {numericRows.map((row) => {
          const detail = activeProfile?.sieveDetails[row.sieveId];
          const isSelected = highlightedSieveId === row.sieveId;
          const isFail = detail?.status === "fail";
          return (
            <button
              key={row.sieveId}
              type="button"
              onClick={() =>
                onHighlightSieve(isSelected ? null : row.sieveId)
              }
              onFocus={() => onHighlightSieve(row.sieveId)}
              className={clsx(
                "px-2 py-1 rounded border transition-colors tabular-nums focus-visible:outline-2 focus-visible:outline-[#f59e0b]",
                isSelected
                  ? "bg-[#f59e0b] text-black border-[#f59e0b] font-bold"
                  : isFail
                    ? "bg-red-950/60 text-red-200 border-red-500/60 hover:border-red-400"
                    : "bg-[#1c2130] text-slate-300 border-[#2d3748] hover:border-slate-500"
              )}
            >
              {row.sieveSize}mm
              {isFail ? " ▲" : ""}
            </button>
          );
        })}
      </div>

      {/* Accessible readout + assessed count & exception list */}
      <div
        role="status"
        aria-live="polite"
        className="bg-[#0f131a] border border-[#2d3748] rounded px-3 py-2.5 text-xs font-mono space-y-1.5"
      >
        {activeRow && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-slate-200 tabular-nums">
            <span>
              <strong>{activeRow.label}</strong>: Wt{" "}
              {activeRow.weightRetained !== null ? `${activeRow.weightRetained} g` : "Blank"} ·
              Passing{" "}
              {activeRow.cumulativePercentPassing !== null
                ? `${activeRow.cumulativePercentPassing.toFixed(2)}%`
                : "Unassessed"}
            </span>
            <span className="text-slate-400">
              {activeDetail?.effectiveLimit
                ? `Limit ${activeDetail.effectiveLimit[0]}–${activeDetail.effectiveLimit[1]}% (${activeDetail.status.toUpperCase()})`
                : activeDetail?.status === "no_limit"
                  ? "No limit"
                  : activeDetail?.status || ""}
            </span>
          </div>
        )}

        {activeProfile && (
          <div className="text-[11px] text-slate-300 border-t border-[#2d3748]/70 pt-1.5">
            <span>
              Assessed sieves in <strong>{activeProfile.profileName}</strong>:{" "}
              {activeProfile.assessedSieveCount} ·{" "}
            </span>
            {activeProfile.exceptionsList.length > 0 ? (
              <span className="text-red-300">
                Out of range ({activeProfile.exceptionsList.length}):{" "}
                {activeProfile.exceptionsList
                  .map(
                    (ex) =>
                      `${ex.label} ${ex.measuredPassing.toFixed(1)}% (${ex.side} ${ex.limit[0]}–${ex.limit[1]}% by ${ex.deviationPp.toFixed(2)} pp)`
                  )
                  .join("; ")}
              </span>
            ) : calculation.verdict.canClaimDefinitiveConformance ? (
              <span className="text-emerald-300">
                All assessed sieves lie within base limits (provisional rules).
              </span>
            ) : (
              <span className="text-amber-300">
                Verdict suppressed until data quality checks pass.
              </span>
            )}
          </div>
        )}

        <div className="text-[10px] text-slate-400">
          Visual aid note: straight segments connect measured points only; specifications are evaluated strictly at standard apertures.
        </div>
      </div>
    </section>
  );
}
