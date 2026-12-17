import { useMemo, useState } from "react";
import clsx from "clsx";
import {
  FINE_AG_ZONES,
  CA10_ZONES,
  CA20_ZONES,
  CA40_ZONES,
} from "../utils/sieveData";

type RefTab = "fine" | "coarse" | "formulas" | "faq";

const FINE_SIEVES = [
  { size: 10, label: "10.00 mm" },
  { size: 4.75, label: "4.75 mm" },
  { size: 2.36, label: "2.36 mm" },
  { size: 1.18, label: "1.18 mm" },
  { size: 0.6, label: "600 µm" },
  { size: 0.3, label: "300 µm" },
  { size: 0.15, label: "150 µm" },
];

const COARSE_SPEC_ROWS = [
  {
    nominal: "10 mm Single-Sized",
    sieves: [
      { label: "16.00 mm", size: 16 },
      { label: "12.50 mm", size: 12.5 },
      { label: "10.00 mm", size: 10 },
      { label: "4.75 mm", size: 4.75 },
    ],
    limits: CA10_ZONES[0].limits,
  },
  {
    nominal: "20 mm Single-Sized",
    sieves: [
      { label: "40.00 mm", size: 40 },
      { label: "20.00 mm", size: 20 },
      { label: "10.00 mm", size: 10 },
      { label: "4.75 mm", size: 4.75 },
    ],
    limits: CA20_ZONES[0].limits,
  },
  {
    nominal: "20 mm Graded",
    sieves: [
      { label: "40.00 mm", size: 40 },
      { label: "20.00 mm", size: 20 },
      { label: "10.00 mm", size: 10 },
      { label: "4.75 mm", size: 4.75 },
    ],
    limits: CA20_ZONES[1].limits,
  },
  {
    nominal: "40 mm Graded",
    sieves: [
      { label: "80.00 mm", size: 80 },
      { label: "63.00 mm", size: 63 },
      { label: "40.00 mm", size: 40 },
      { label: "20.00 mm", size: 20 },
      { label: "10.00 mm", size: 10 },
    ],
    limits: CA40_ZONES[1].limits,
  },
];

const FORMULAS = [
  {
    title: "1. Percentage Retained & Cumulative Passing",
    clause: "Test Method Reference: IS 2386 (Part I):1963 · Provisional",
    formula: "% Retained (i) = (m_i ÷ M) × 100  |  % Passing (i) = 100 − (100 × C_i ÷ M)",
    notes: "Evaluated on the original dry sample mass M without silent renormalization. Values above/below limits are verified against official standard texts before certification.",
  },
  {
    title: "2. Fineness Modulus (FM) of Fine Aggregate",
    clause: "Descriptive Index (4.75 mm to 150 µm series)",
    formula: "FM = Σ(Cumulative % Retained on 4.75, 2.36, 1.18, 0.600, 0.300, 0.150 mm) ÷ 100",
    notes: "Applies strictly to fine aggregate with complete readings; PAN is excluded. FM is descriptive only—the grading zone is never inferred from FM alone.",
  },
  {
    title: "3. Grading Limits & Exceptions Audit",
    clause: "Specification Reference: IS 383:2016 (Provisional Tables)",
    formula: "Base limits evaluated at each tested aperture; provisional exceptions displayed separately.",
    notes: "Exact amendment status, cumulative vs individual non-600 µm tolerance, Zone I/IV extreme-end rules, and M-Sand 150 µm allowances require review against an authorised BIS IS 383:2016 copy.",
  },
  {
    title: "4. Mass Reconciliation & Laboratory Policy",
    clause: "App Lab Quality Policy (0.5% / 2.0% Thresholds)",
    formula: "Diff = R − M  |  Abs Diff % = 100 × |R − M| ÷ M",
    notes: "≤ 0.5%: Ok · > 0.5% to ≤ 2.0%: Caution remark · > 2.0%: Blocks definitive grading verdict and clean final PDF. (0.5%/2.0% thresholds are app policy, not independent BIS clauses.)",
  },
];

const FAQS = [
  {
    q: "How is Fine Aggregate Grading Zone evaluated in this calculator?",
    a: "Fine aggregates (natural sand and manufactured/crushed sand) are compared against the Zone I–IV tables preserved in the versioned rules registry. Passing % at 600 µm and base limits across 10 mm down to 150 µm are shown alongside any provisional exceptions.",
  },
  {
    q: "Why are comparisons currently marked Provisional?",
    a: "No authorised BIS standard PDF is bundled inside this application workspace. Rather than guessing amendments or edge exceptions, the calculator separates test-method references (IS 2386 Part I), specification references (IS 383:2016), and app lab policies so an engineer can audit each rule version explicitly.",
  },
  {
    q: "Why does the CA-20-002 demo use 5,000 g while the form advises 25,000 g?",
    a: "CA-20-002 is a compact 5,000 g classroom/demo example, whereas the app's provisional minimum dry mass table for 20 mm nominal coarse aggregate is 25,000 g. Minimum-mass eligibility is reported as a separate advisory warning without suppressing balanced arithmetic.",
  },
  {
    q: "Can QC labs export watermark-free PDFs with custom logos and NABL signatory blocks?",
    a: "Yes. Claim 3 free watermark-free Pro trial reports immediately, or choose credit packs starting at ₹99 for 10 clean reports (Starter), ₹499 for 60 reports (Silver), ₹999 for 150 reports with Custom Lab Logo & Authorized Signatory block (Gold), or ₹2,999 for 600 reports (Platinum RMC).",
  },
  {
    q: "How does the Referral Program earn bonus report credits?",
    a: "Every Trial or Pro license key comes with a personal referral code (SIEVE-XXXX). When a colleague claims a free trial using your link, they get 5 free Pro reports (instead of 3) and you receive +2 bonus credits. When they buy any paid pack, they receive +10% extra reports and you automatically receive +10 bonus Pro reports.",
  },
];

interface ReferenceHubProps {
  onClaimTrialClick: () => void;
  onUpgradeClick: () => void;
  isPro: boolean;
}

export default function ReferenceHub({
  onClaimTrialClick,
  onUpgradeClick,
  isPro,
}: ReferenceHubProps) {
  const [activeTab, setActiveTab] = useState<RefTab>("fine");
  const [query, setQuery] = useState("");

  const normalizedQuery = query.trim().toLowerCase();

  const filteredFineSieves = useMemo(() => {
    if (!normalizedQuery) return FINE_SIEVES;
    return FINE_SIEVES.filter(
      (s) =>
        s.label.toLowerCase().includes(normalizedQuery) ||
        "zone i zone ii zone iii zone iv table 9 fine aggregate sand m-sand".includes(
          normalizedQuery
        )
    );
  }, [normalizedQuery]);

  const filteredCoarseSpecs = useMemo(() => {
    if (!normalizedQuery) return COARSE_SPEC_ROWS;
    return COARSE_SPEC_ROWS.filter(
      (row) =>
        row.nominal.toLowerCase().includes(normalizedQuery) ||
        row.sieves.some((s) => s.label.toLowerCase().includes(normalizedQuery))
    );
  }, [normalizedQuery]);

  const filteredFormulas = useMemo(() => {
    if (!normalizedQuery) return FORMULAS;
    return FORMULAS.filter(
      (f) =>
        f.title.toLowerCase().includes(normalizedQuery) ||
        f.clause.toLowerCase().includes(normalizedQuery) ||
        f.formula.toLowerCase().includes(normalizedQuery) ||
        f.notes.toLowerCase().includes(normalizedQuery)
    );
  }, [normalizedQuery]);

  const filteredFaqs = useMemo(() => {
    if (!normalizedQuery) return FAQS;
    return FAQS.filter(
      (item) =>
        item.q.toLowerCase().includes(normalizedQuery) ||
        item.a.toLowerCase().includes(normalizedQuery)
    );
  }, [normalizedQuery]);

  const hasMatches =
    (activeTab === "fine" && filteredFineSieves.length > 0) ||
    (activeTab === "coarse" && filteredCoarseSpecs.length > 0) ||
    (activeTab === "formulas" && filteredFormulas.length > 0) ||
    (activeTab === "faq" && filteredFaqs.length > 0);

  return (
    <section
      id="is-383-reference"
      aria-labelledby="reference-hub-heading"
      className="max-w-[1500px] mx-auto px-4 md:px-6 py-10"
    >
      <div className="bg-[#141820] border border-[#2d3748] rounded-lg overflow-hidden">
        {/* Top Bar */}
        <div className="p-5 md:p-6 border-b border-[#2d3748] flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div className="max-w-2xl">
            <p className="text-xs font-mono text-[#94a3b8] mb-1">
              IS 2386 (Part I):1963 · IS 383:2016 Standards Reference
            </p>
            <h2
              id="reference-hub-heading"
              className="text-lg md:text-xl font-bold text-white tracking-tight"
            >
              IS 383:2016 Grading Limits, Formulas &amp; QC Lab Guide
            </h2>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search sieve size, Zone II, FM, 20 mm..."
              aria-label="Search IS 383 grading reference"
              className="bg-[#0b0e14] border border-[#2d3748] rounded-lg px-3.5 py-2 text-xs font-mono text-white placeholder-slate-500 focus:outline-none focus:border-[#f59e0b] w-full sm:w-64"
            />

            {!isPro && (
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={onClaimTrialClick}
                  className="px-3.5 py-2 rounded-lg bg-[#f59e0b] hover:bg-[#d97706] text-black text-xs font-semibold transition-colors whitespace-nowrap"
                >
                  Claim 3 Free Pro Reports
                </button>
                <button
                  type="button"
                  onClick={onUpgradeClick}
                  className="px-3.5 py-2 rounded-lg bg-[#1c2130] hover:bg-[#232840] border border-[#2d3748] text-slate-200 text-xs font-medium transition-colors whitespace-nowrap"
                >
                  Pricing (From ₹99)
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Interactive Segmented Tabs */}
        <div className="px-5 md:px-6 pt-4 border-b border-[#2d3748] bg-[#0f131a] flex flex-wrap gap-1.5">
          {(
            [
              { id: "fine", label: "Fine Aggregate (Zones I–IV)" },
              { id: "coarse", label: "Coarse Aggregate (10 / 20 / 40 mm)" },
              { id: "formulas", label: "Formulas & Mass Balance" },
              { id: "faq", label: "Engineering FAQs" },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={clsx(
                "px-3.5 py-2 text-xs font-medium rounded-t-md border-b-2 transition-colors whitespace-nowrap",
                activeTab === tab.id
                  ? "border-[#f59e0b] text-[#f59e0b] bg-[#141820]"
                  : "border-transparent text-slate-400 hover:text-slate-200"
              )}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Body Content */}
        <div className="p-5 md:p-6">
          {!hasMatches ? (
            <div className="py-10 text-center space-y-3">
              <p className="text-sm text-slate-400">
                No reference entries matched &ldquo;{query}&rdquo; in this section.
              </p>
              <button
                type="button"
                onClick={() => setQuery("")}
                className="px-4 py-2 rounded-lg bg-[#1c2130] hover:bg-[#232840] border border-[#2d3748] text-xs font-medium text-white transition-colors"
              >
                Reset Search
              </button>
            </div>
          ) : activeTab === "fine" ? (
            <div className="space-y-4">
              <p className="text-sm text-[#94a3b8] leading-relaxed max-w-4xl">
                Cumulative percentage passing limits for natural river sand and manufactured crushed sand as per{" "}
                <strong className="text-slate-200">IS 383:2016 Table 9</strong>. The{" "}
                <span className="font-mono text-[#f59e0b]">600 µm</span> sieve strictly determines the grading zone with zero tolerance.
              </p>
              <div className="overflow-x-auto border border-[#2d3748] rounded-lg">
                <table className="w-full text-xs text-left font-mono tabular-nums">
                  <thead className="bg-[#1c2130] text-slate-300 border-b border-[#2d3748]">
                    <tr>
                      <th className="py-2.5 px-4">IS Sieve Aperture</th>
                      {FINE_AG_ZONES.map((z) => (
                        <th key={z.name} className="py-2.5 px-4 text-center">
                          {z.name} (% Passing)
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#2d3748] text-slate-300">
                    {filteredFineSieves.map((s) => (
                      <tr
                        key={s.size}
                        className={clsx(
                          "hover:bg-[#1c2130]/50 transition-colors",
                          s.size === 0.6 && "bg-amber-500/5"
                        )}
                      >
                        <td className="py-2.5 px-4 font-semibold text-white">
                          {s.label}
                          {s.size === 0.6 && (
                            <span className="ml-2 text-[11px] text-[#f59e0b] font-normal">
                              · Governing Sieve
                            </span>
                          )}
                        </td>
                        {FINE_AG_ZONES.map((z) => {
                          const lim = z.limits[s.size];
                          return (
                            <td key={z.name} className="py-2.5 px-4 text-center">
                              {lim ? `${lim[0]} – ${lim[1]}%` : "—"}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : activeTab === "coarse" ? (
            <div className="space-y-5">
              <p className="text-sm text-[#94a3b8] leading-relaxed max-w-4xl">
                Standard percentage passing envelopes for single-sized and graded coarse aggregates per{" "}
                <strong className="text-slate-200">IS 383:2016 Table 7</strong>, paired with minimum dry test sample weights per{" "}
                <strong className="text-slate-200">IS 2386 (Part I):1963</strong>.
              </p>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                {filteredCoarseSpecs.map((spec) => (
                  <div
                    key={spec.nominal}
                    className="border border-[#2d3748] rounded-lg overflow-hidden bg-[#10141d]"
                  >
                    <div className="px-4 py-3 bg-[#1c2130] border-b border-[#2d3748] flex items-center justify-between">
                      <h3 className="text-sm font-semibold text-white">
                        {spec.nominal}
                      </h3>
                      <span className="text-xs font-mono text-[#94a3b8]">
                        IS 383 Table 7
                      </span>
                    </div>
                    <table className="w-full text-xs font-mono tabular-nums">
                      <tbody className="divide-y divide-[#2d3748]/70 text-slate-300">
                        {spec.sieves.map((s) => {
                          const lim = spec.limits[s.size];
                          return (
                            <tr key={s.size}>
                              <td className="py-2 px-4 text-slate-200 font-medium">
                                {s.label}
                              </td>
                              <td className="py-2 px-4 text-right text-[#f59e0b]">
                                {lim ? `${lim[0]} – ${lim[1]}% passing` : "—"}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                ))}
              </div>
            </div>
          ) : activeTab === "formulas" ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              {filteredFormulas.map((item) => (
                <article
                  key={item.title}
                  className="border border-[#2d3748] rounded-lg p-4 bg-[#10141d] space-y-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-white">
                      {item.title}
                    </h3>
                    <span className="text-xs font-mono text-[#94a3b8]">
                      {item.clause}
                    </span>
                  </div>
                  <p className="font-mono text-xs text-[#f59e0b] bg-[#0b0e14] border border-[#2d3748] rounded px-3 py-2.5 leading-relaxed">
                    {item.formula}
                  </p>
                  <p className="text-xs text-[#94a3b8] leading-relaxed">
                    {item.notes}
                  </p>
                </article>
              ))}
            </div>
          ) : (
            <div className="divide-y divide-[#2d3748]">
              {filteredFaqs.map((faq) => (
                <article key={faq.q} className="py-4 first:pt-0 last:pb-0 space-y-1.5">
                  <h3 className="text-sm font-semibold text-white">{faq.q}</h3>
                  <p className="text-sm text-[#94a3b8] leading-relaxed max-w-4xl">
                    {faq.a}
                  </p>
                </article>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
