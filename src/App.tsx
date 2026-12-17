import clsx from "clsx";
import React, { useEffect, useMemo, useRef, useState } from "react";
import ChartPanel from "./components/ChartPanel";
import ReferenceHub from "./components/ReferenceHub";
import SieveRowVisualizer from "./components/SieveRowVisualizer";
import SpreadsheetModal from "./components/SpreadsheetModal";
import SubscriptionModal from "./components/SubscriptionModal";
import TemplatesModal from "./components/TemplatesModal";
import TestDetailsForm from "./components/TestDetailsForm";
import TrialLeadModal from "./components/TrialLeadModal";
import {
  AggregateType,
  PaymentTransaction,
  SampleTemplate,
  SavedTest,
  TestDetails,
  UserSubscription,
} from "./types";
import { evaluateSieveAnalysis } from "./utils/calculations";
import {
  buildWhatsAppReportShareUrl,
  buildWhatsAppSupportUrl,
} from "./utils/growthLinks";
import {
  createReportSnapshot,
  generatePdfReportFromSnapshot,
} from "./utils/PdfGenerator";
import { getProfilesForAggregateType, RULES_VERSION } from "./utils/rulesRegistry";
import {
  analyzeAggregateTransition,
  applyAggregateTypeChange,
  applyTemplateToSession,
  clearDemoIdentityKeepMeasurements,
  createBlankTestState,
  createDemoCAState,
  createDemoFAState,
  restoreSavedTestToSession,
  TestSessionState,
} from "./utils/sampleSession";
import {
  buildTemplateFromCurrentSetup,
  duplicateTemplateRecord,
  loadTemplates,
  persistTemplates,
} from "./utils/templatesStorage";

type PendingConfirmAction =
  | { kind: "demo_fa" }
  | { kind: "demo_ca" }
  | { kind: "new_test" }
  | { kind: "load_archive"; test: SavedTest }
  | { kind: "apply_template"; template: SampleTemplate }
  | { kind: "apply_import"; imported: TestSessionState }
  | {
      kind: "change_aggregate";
      nextType: AggregateType;
      incompatibleLabels: string[];
    };

export default function App() {
  const [session, setSession] = useState<TestSessionState>(() => {
    try {
      if (!localStorage.getItem("demo_loaded")) {
        localStorage.setItem("demo_loaded", "true");
        return createDemoFAState();
      }
    } catch {
      // fallback cleanly if localStorage is restricted
    }
    return createBlankTestState();
  });

  const { details, sieveData, exploreProfileId, isDirty } = session;

  const [savedTests, setSavedTests] = useState<SavedTest[]>(() => {
    try {
      const saved = localStorage.getItem("sieve_archive");
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const initialTemplatesState = useMemo(() => loadTemplates(), []);
  const [templates, setTemplates] = useState<SampleTemplate[]>(
    initialTemplatesState.templates
  );
  const [templateStorageError, setTemplateStorageError] = useState<string | null>(
    initialTemplatesState.error
  );

  const [highlightedSieveId, setHighlightedSieveId] = useState<string | null>(null);
  const [showSaved, setShowSaved] = useState(false);
  const [showTemplates, setShowTemplates] = useState(false);
  const [spreadsheetModal, setSpreadsheetModal] = useState<{
    open: boolean;
    tab: "import" | "export";
    pasteText?: string;
  }>({ open: false, tab: "import" });

  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirmAction | null>(
    null
  );
  const [draftPromptOpen, setDraftPromptOpen] = useState(false);
  const [archiveNotice, setArchiveNotice] = useState<string | null>(null);

  const [showProModal, setShowProModal] = useState(false);
  const [proModalTab, setProModalTab] = useState<
    "plans" | "license" | "referrals" | "history"
  >("plans");
  const [showTrialModal, setShowTrialModal] = useState(false);
  const [renewalPromptMessage, setRenewalPromptMessage] = useState<string | null>(
    null
  );
  const [showPostExportHint, setShowPostExportHint] = useState(false);

  const [incomingReferralCode, setIncomingReferralCode] = useState<string>(() => {
    try {
      return localStorage.getItem("sieve_incoming_ref") || "";
    } catch {
      return "";
    }
  });
  const [dismissedRefBanner, setDismissedRefBanner] = useState(false);
  const [subscription, setSubscription] = useState<UserSubscription>(() => {
    try {
      const stored = localStorage.getItem("sieve_subscription");
      if (stored) return JSON.parse(stored);
      const isProLegacy = localStorage.getItem("sieve_is_pro") === "true";
      return {
        isPro: isProLegacy,
        planId: isProLegacy ? "gold" : "free",
        planName: isProLegacy ? "Gold Lab" : "Free",
        creditsRemaining: isProLegacy ? 100 : 0,
        totalCreditsPurchased: isProLegacy ? 100 : 0,
      };
    } catch {
      return {
        isPro: false,
        planId: "free",
        planName: "Free",
        creditsRemaining: 0,
        totalCreditsPurchased: 0,
      };
    }
  });

  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const weightInputRefs = useRef<Record<string, HTMLInputElement | null>>({});

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage(null);
    }, 4500);
  };

  const openPricingModal = (
    tab: "plans" | "license" | "referrals" | "history" = "plans"
  ) => {
    setProModalTab(tab);
    setShowProModal(true);
  };

  const handleSubscriptionUpdate = (
    newSub: UserSubscription,
    _tx?: PaymentTransaction,
    silent: boolean = false
  ) => {
    setSubscription(newSub);
    try {
      localStorage.setItem("sieve_subscription", JSON.stringify(newSub));
      localStorage.setItem("sieve_is_pro", newSub.isPro ? "true" : "false");
    } catch {
      // ignore storage failure
    }
    if (!silent) {
      showToast(
        `${newSub.planName} active · Available credits: ${newSub.creditsRemaining}`
      );
    }
  };

  // Parse incoming ?ref=CODE and sync license balance once on mount
  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const urlRef = (params.get("ref") || "").trim().toUpperCase();
      if (urlRef) {
        fetch(`/api/referral/validate?code=${encodeURIComponent(urlRef)}`)
          .then((r) => r.json())
          .then((data) => {
            if (data.valid && data.code) {
              setIncomingReferralCode(data.code);
              try {
                localStorage.setItem("sieve_incoming_ref", data.code);
              } catch {
                // ignore
              }
            }
          })
          .catch(() => {});
      }
    } catch {
      // ignore
    }

    if (subscription.licenseKey) {
      fetch("/api/license/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ licenseKey: subscription.licenseKey }),
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (data?.success && data.license) {
            const lic = data.license;
            handleSubscriptionUpdate(
              {
                ...subscription,
                isPro: lic.creditsRemaining > 0,
                planId: lic.planId,
                planName: lic.planName,
                referralCode: lic.referralCode,
                referredByCode: lic.referredByCode,
                referralStats: lic.referralStats,
                customer: lic.customer || subscription.customer,
                creditsRemaining: lic.creditsRemaining,
                totalCreditsPurchased: lic.totalCredits,
              },
              undefined,
              true
            );
          }
        })
        .catch(() => {});
    }
  }, []);

  // Deterministic Calculation Engine
  const calculation = useMemo(
    () => evaluateSieveAnalysis(details, sieveData),
    [details, sieveData]
  );

  // Guarded Atomic State Transitions
  const executeImmediateStateLoad = (next: TestSessionState, toast?: string) => {
    setSession(next);
    setHighlightedSieveId(null);
    setArchiveNotice(null);
    if (toast) showToast(toast);
  };

  const requestSessionSwitch = (action: PendingConfirmAction) => {
    if (isDirty) {
      setPendingConfirm(action);
      return;
    }
    if (action.kind === "demo_fa") {
      executeImmediateStateLoad(createDemoFAState(), "Loaded Fine Aggregate Demo (FA-001).");
    } else if (action.kind === "demo_ca") {
      executeImmediateStateLoad(createDemoCAState(), "Loaded Coarse Aggregate Demo (CA-20-002).");
    } else if (action.kind === "new_test") {
      executeImmediateStateLoad(
        createBlankTestState(details.aggregateType, undefined, {
          labLogo: details.labLogo,
          signatoryName: details.signatoryName,
          signatoryDesignation: details.signatoryDesignation,
        }),
        "Started a fresh blank test record."
      );
    } else if (action.kind === "load_archive") {
      const restored = restoreSavedTestToSession(action.test);
      executeImmediateStateLoad(restored.session);
      setArchiveNotice(restored.ruleMismatchNotice);
      setShowSaved(false);
      showToast(
        `Loaded archived test: ${action.test.details.sampleRef || action.test.details.projectName || "Untitled"}`
      );
    } else if (action.kind === "apply_template") {
      executeImmediateStateLoad(
        applyTemplateToSession(action.template, undefined, {
          labLogo: details.labLogo,
          signatoryName: details.signatoryName,
          signatoryDesignation: details.signatoryDesignation,
        }),
        `Applied template: ${action.template.name}`
      );
      setShowTemplates(false);
    } else if (action.kind === "apply_import") {
      executeImmediateStateLoad(
        {
          ...action.imported,
          details: {
            ...action.imported.details,
            labLogo: details.labLogo,
            signatoryName: details.signatoryName,
            signatoryDesignation: details.signatoryDesignation,
          },
        },
        `Imported sample ${action.imported.details.sampleRef || "record"}.`
      );
    }
  };

  const handleAggregateTypeRequest = (nextType: AggregateType) => {
    if (nextType === details.aggregateType) return;
    const analysis = analyzeAggregateTransition(session, nextType);
    if (analysis.hasAnyEnteredWeights || isDirty) {
      setPendingConfirm({
        kind: "change_aggregate",
        nextType,
        incompatibleLabels: analysis.incompatibleSievesWithData.map(
          (i) => `${i.label} (${i.weightRetained} g)`
        ),
      });
      return;
    }
    setSession((prev) => applyAggregateTypeChange(prev, nextType, "reset_blank"));
  };

  const confirmPendingAction = (
    aggregateMode: "preserve_matching" | "reset_blank" = "preserve_matching"
  ) => {
    if (!pendingConfirm) return;
    const act = pendingConfirm;
    setPendingConfirm(null);

    if (act.kind === "demo_fa") {
      executeImmediateStateLoad(createDemoFAState(), "Loaded Fine Aggregate Demo (FA-001).");
    } else if (act.kind === "demo_ca") {
      executeImmediateStateLoad(createDemoCAState(), "Loaded Coarse Aggregate Demo (CA-20-002).");
    } else if (act.kind === "new_test") {
      executeImmediateStateLoad(
        createBlankTestState(details.aggregateType, undefined, {
          labLogo: details.labLogo,
          signatoryName: details.signatoryName,
          signatoryDesignation: details.signatoryDesignation,
        }),
        "Started a fresh blank test record."
      );
    } else if (act.kind === "load_archive") {
      const restored = restoreSavedTestToSession(act.test);
      executeImmediateStateLoad(restored.session);
      setArchiveNotice(restored.ruleMismatchNotice);
      setShowSaved(false);
      showToast(
        `Loaded archived test: ${act.test.details.sampleRef || act.test.details.projectName || "Untitled"}`
      );
    } else if (act.kind === "apply_template") {
      executeImmediateStateLoad(
        applyTemplateToSession(act.template, undefined, {
          labLogo: details.labLogo,
          signatoryName: details.signatoryName,
          signatoryDesignation: details.signatoryDesignation,
        }),
        `Applied template: ${act.template.name}`
      );
      setShowTemplates(false);
    } else if (act.kind === "apply_import") {
      executeImmediateStateLoad(
        {
          ...act.imported,
          details: {
            ...act.imported.details,
            labLogo: details.labLogo,
            signatoryName: details.signatoryName,
            signatoryDesignation: details.signatoryDesignation,
          },
        },
        `Imported sample ${act.imported.details.sampleRef || "record"}.`
      );
    } else if (act.kind === "change_aggregate") {
      setSession((prev) =>
        applyAggregateTypeChange(prev, act.nextType, aggregateMode)
      );
      showToast(`Switched material to ${act.nextType}.`);
    }
  };

  // Field Handlers (preserve cursor, decimal input, explicit 0 vs blank, and demo taint guard)
  const handleDetailChange = (
    key: keyof TestDetails,
    value: string | number | null | undefined
  ) => {
    setSession((prev) => ({
      ...prev,
      isDirty: true,
      details: {
        ...prev.details,
        [key]: value,
        demoEdited: prev.details.isDemo ? true : prev.details.demoEdited,
      },
    }));
  };

  const handleSampleWeightInputChange = (raw: string) => {
    const trimmed = raw.trim();
    let parsed: number | null = null;
    if (trimmed !== "") {
      const n = Number(trimmed);
      parsed = Number.isFinite(n) ? n : Number.NaN;
    }
    setSession((prev) => ({
      ...prev,
      isDirty: true,
      details: {
        ...prev.details,
        sampleWeight: parsed,
        sampleWeightRaw: raw,
        demoEdited: prev.details.isDemo ? true : prev.details.demoEdited,
      },
    }));
  };

  const handleWeightRawChange = (sieveId: string, raw: string) => {
    const trimmed = raw.trim();
    let parsed: number | null = null;
    if (trimmed !== "") {
      const n = Number(trimmed);
      parsed = Number.isFinite(n) ? n : Number.NaN;
    }
    setSession((prev) => ({
      ...prev,
      isDirty: true,
      details: {
        ...prev.details,
        demoEdited: prev.details.isDemo ? true : prev.details.demoEdited,
      },
      sieveData: prev.sieveData.map((row) =>
        (row.sieveId || String(row.sieveSize)) === sieveId
          ? { ...row, weightRetained: parsed, rawInput: raw }
          : row
      ),
    }));
  };

  const handleWeightKeyDown = (
    e: React.KeyboardEvent<HTMLInputElement>,
    idx: number
  ) => {
    if (e.key === "Enter") {
      e.preventDefault();
      const nextRow = calculation.rows[idx + 1];
      if (nextRow) {
        weightInputRefs.current[nextRow.sieveId]?.focus();
      }
    }
  };

  const handleTablePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const text = e.clipboardData.getData("text");
    if (text && (text.includes("\t") || text.includes("\n"))) {
      e.preventDefault();
      setSpreadsheetModal({ open: true, tab: "import", pasteText: text });
      showToast(
        "Multi-row spreadsheet paste detected — review columns and click Apply Imported Sample."
      );
    }
  };

  const clearWeightsOnly = () => {
    setSession((prev) => ({
      ...prev,
      isDirty: true,
      details: {
        ...prev.details,
        demoEdited: prev.details.isDemo ? true : prev.details.demoEdited,
      },
      sieveData: prev.sieveData.map((row) => ({
        ...row,
        weightRetained: null,
        rawInput: "",
      })),
    }));
    showToast("Cleared retained sieve weights.");
  };

  const focusFirstErrorField = () => {
    const first = calculation.blockingErrors[0];
    if (!first) return;
    const el = document.getElementById(first.fieldId);
    if (el) {
      el.focus();
      el.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  };

  // Archives Management (Preserves old records cleanly)
  const saveTestToArchive = () => {
    const newTest: SavedTest = {
      id: Date.now().toString(),
      timestamp: Date.now(),
      details: JSON.parse(JSON.stringify(details)),
      sieveData: JSON.parse(JSON.stringify(sieveData)),
      resultSummary: calculation.verdict.overallSummary,
      ruleVersion: calculation.ruleSetVersion,
      qualityStatus: calculation.qualityStatus,
    };
    const updated = [newTest, ...savedTests].slice(0, 50);
    setSavedTests(updated);
    try {
      localStorage.setItem("sieve_archive", JSON.stringify(updated));
      setSession((prev) => ({ ...prev, isDirty: false }));
      showToast("Saved test snapshot to local Archive.");
    } catch {
      showToast("Could not write to browser localStorage.");
    }
  };

  const deleteSavedTest = (id: string) => {
    const updated = savedTests.filter((t) => t.id !== id);
    setSavedTests(updated);
    try {
      localStorage.setItem("sieve_archive", JSON.stringify(updated));
    } catch {
      // ignore
    }
    showToast("Deleted archived test.");
  };

  // Templates CRUD
  const updateTemplatesList = (nextList: SampleTemplate[], successToast?: string) => {
    setTemplates(nextList);
    const res = persistTemplates(nextList);
    setTemplateStorageError(res.error);
    if (res.ok && successToast) showToast(successToast);
    if (!res.ok && res.error) showToast(res.error);
  };

  const handleCreateTemplate = (name: string, includeLabDefaults: boolean) => {
    const tpl = buildTemplateFromCurrentSetup({
      name,
      details,
      includeLabDefaults,
    });
    updateTemplatesList([tpl, ...templates], `Saved template "${tpl.name}".`);
  };

  const handleRenameTemplate = (id: string, newName: string) => {
    updateTemplatesList(
      templates.map((t) =>
        t.id === id ? { ...t, name: newName, updatedAt: Date.now() } : t
      ),
      "Renamed template."
    );
  };

  const handleDuplicateTemplate = (id: string) => {
    const orig = templates.find((t) => t.id === id);
    if (!orig) return;
    const copy = duplicateTemplateRecord(orig);
    updateTemplatesList([copy, ...templates], `Duplicated "${orig.name}".`);
  };

  const handleDeleteTemplate = (id: string) => {
    updateTemplatesList(
      templates.filter((t) => t.id !== id),
      "Template deleted."
    );
  };

  // PDF Report Generation (with click-time immutable snapshot + draft/demo/final protection)
  const executePdfExport = async (forceDraft: boolean) => {
    setDraftPromptOpen(false);
    const snapshot = createReportSnapshot({
      details,
      calculation,
      selectedProfileId: exploreProfileId,
      isPro: subscription.isPro && !forceDraft ? true : subscription.isPro,
      forceDraft,
      referralCode: subscription.referralCode,
    });

    if (snapshot.isDraft) {
      const filename = await generatePdfReportFromSnapshot(snapshot);
      showToast(`Labelled Draft/Demo PDF downloaded (${filename}).`);
      return;
    }

    // Final clean report path for Pro / Free users
    if (subscription.isPro && subscription.licenseKey) {
      try {
        const res = await fetch("/api/license/consume", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            licenseKey: subscription.licenseKey,
            testInfo: {
              projectName: details.projectName,
              sampleWeight: details.sampleWeight,
              aggregateType: details.aggregateType,
            },
          }),
        });
        const data = await res.json();
        if (res.ok && data.success) {
          const updatedSub: UserSubscription = {
            ...subscription,
            creditsRemaining: data.creditsRemaining,
            referralCode: data.referralCode || subscription.referralCode,
            referralStats: data.referralStats || subscription.referralStats,
            isPro: data.creditsRemaining > 0,
          };
          handleSubscriptionUpdate(updatedSub, undefined, true);
          const cleanSnap = { ...snapshot, isPro: true, referralCode: updatedSub.referralCode };
          await generatePdfReportFromSnapshot(cleanSnap);
          showToast(`Clean Pro Report generated (${data.creditsRemaining} credits left).`);
          return;
        } else {
          setRenewalPromptMessage(
            data.error || "You have 0 report credits remaining on your license key."
          );
          return;
        }
      } catch {
        // fallback cleanly if offline
      }
    }

    if (subscription.isPro) {
      if (subscription.creditsRemaining > 0) {
        const remaining = subscription.creditsRemaining - 1;
        handleSubscriptionUpdate(
          { ...subscription, creditsRemaining: remaining, isPro: remaining > 0 },
          undefined,
          true
        );
        await generatePdfReportFromSnapshot(snapshot);
        showToast(`Clean Pro Report generated (${remaining} credits left).`);
      } else {
        setRenewalPromptMessage("You have 0 report credits remaining in your plan.");
      }
      return;
    }

    await generatePdfReportFromSnapshot({ ...snapshot, isPro: false });
    setShowPostExportHint(true);
    showToast("Free Evaluation PDF generated (with background watermark).");
  };

  const handleGenerateReportClick = async () => {
    if (!calculation.verdict.canIssueFinalReport) {
      setDraftPromptOpen(true);
      return;
    }
    await executePdfExport(false);
  };

  const downloadWatermarkedFallback = async () => {
    setRenewalPromptMessage(null);
    const snap = createReportSnapshot({
      details,
      calculation,
      selectedProfileId: exploreProfileId,
      isPro: false,
      referralCode: subscription.referralCode,
    });
    await generatePdfReportFromSnapshot(snap);
    setShowPostExportHint(true);
    showToast("Free Evaluation PDF generated (with watermark).");
  };

  const whatsAppReportUrl = useMemo(() => {
    return buildWhatsAppReportShareUrl({
      details: { ...details, sampleWeight: details.sampleWeight ?? 0 },
      overallResult: calculation.verdict.overallSummary,
      fm: calculation.finenessModulus.value ?? 0,
      totalRetained: calculation.massReconciliation.recoveredMassG ?? 0,
      diffPercent: calculation.massReconciliation.absDiffPercent ?? 0,
      calculatedRows: calculation.rows.map((r) => ({
        ...r,
        weightRetained: r.weightRetained ?? 0,
        percentRetained: r.percentRetained ?? 0,
        cumulativePercentRetained: r.cumulativePercentRetained ?? 0,
        cumulativePercentPassing: r.cumulativePercentPassing ?? 0,
      })),
      referralCode: subscription.referralCode,
    });
  }, [details, calculation, subscription.referralCode]);

  const mr = calculation.massReconciliation;
  const profilesForType = getProfilesForAggregateType(details.aggregateType);
  const diffPrecision = mr.extraPrecisionRecommended ? 4 : 2;

  return (
    <div className="min-h-screen bg-[#0d0f14] text-[#e2e8f0] font-sans overflow-x-hidden">
      {/* DESIGNER TOP BAND */}
      <div className="bg-[#0b0c10] border-b border-[#2d3748]/60 py-3 px-4 md:px-6">
        <div className="max-w-7xl mx-auto flex flex-col items-center justify-center font-mono text-center">
          <a
            href="https://rahulbevinagidad.com/"
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-2 group text-white hover:text-[#f59e0b] font-bold text-sm md:text-base tracking-[0.15em] uppercase transition-colors py-0.5"
            style={{ textDecoration: "none" }}
          >
            <span className="w-2 h-2 bg-[#fb5c10] inline-block shrink-0" />
            <span className="font-semibold">DESIGNED BY RAAHUL</span>
            <span className="text-[#fb5c10] font-bold">&gt;</span>
          </a>
        </div>
      </div>

      {/* HEADER */}
      <div className="h-1 bg-[#f59e0b] w-full" />
      <header className="bg-[#141820] border-b border-[#2d3748] py-3.5 px-4 md:px-6 sticky top-0 z-40">
        <div className="max-w-7xl mx-auto flex flex-col md:flex-row justify-between items-start md:items-center gap-3">
          <div>
            <h1 className="text-lg md:text-2xl font-bold tracking-tight text-white flex items-center flex-wrap">
              SIEVE ANALYSIS <span className="text-[#f59e0b] mx-1.5">&amp;</span> PSD
              CALCULATOR
            </h1>
            <p className="text-[11px] text-[#94a3b8] font-mono mt-0.5">
              Method: IS 2386 (Part I):1963 · Spec: IS 383:2016 (Provisional {RULES_VERSION})
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => openPricingModal("plans")}
              className={clsx(
                "text-xs px-3 py-2 rounded font-mono font-semibold border transition-colors whitespace-nowrap shrink-0",
                subscription.isPro
                  ? "bg-amber-500/15 text-[#f59e0b] border-[#f59e0b]/70 hover:bg-amber-500/25"
                  : "bg-[#f59e0b] text-black border-[#f59e0b] hover:bg-[#d97706]"
              )}
            >
              {subscription.isPro
                ? `${subscription.planName} · ${subscription.creditsRemaining} left`
                : "Pro Packs (From ₹99)"}
            </button>

            {!subscription.isPro ? (
              <button
                type="button"
                onClick={() => setShowTrialModal(true)}
                className="text-xs border border-[#f59e0b]/50 bg-[#1c2130] hover:border-[#f59e0b] text-amber-300 px-3 py-2 rounded font-mono font-medium transition-colors whitespace-nowrap shrink-0"
              >
                3 Free Pro Reports
              </button>
            ) : (
              <button
                type="button"
                onClick={() => openPricingModal("referrals")}
                className="text-xs border border-emerald-500/40 bg-[#1c2130] hover:border-emerald-400 text-emerald-300 px-3 py-2 rounded font-mono font-medium transition-colors whitespace-nowrap shrink-0"
              >
                Refer &amp; Earn +10
              </button>
            )}

            <button
              type="button"
              onClick={() => requestSessionSwitch({ kind: "demo_fa" })}
              className="text-xs border border-[#2d3748] bg-[#1c2130] hover:border-[#f59e0b] text-[#e2e8f0] px-3 py-2 rounded transition-colors whitespace-nowrap shrink-0"
            >
              Demo FA
            </button>
            <button
              type="button"
              onClick={() => requestSessionSwitch({ kind: "demo_ca" })}
              className="text-xs border border-[#2d3748] bg-[#1c2130] hover:border-[#f59e0b] text-[#e2e8f0] px-3 py-2 rounded transition-colors whitespace-nowrap shrink-0"
            >
              Demo CA
            </button>
            <button
              type="button"
              onClick={() => requestSessionSwitch({ kind: "new_test" })}
              className="text-xs border border-[#2d3748] bg-[#1c2130] hover:border-sky-400 text-sky-200 px-3 py-2 rounded transition-colors whitespace-nowrap shrink-0"
            >
              Start New Test
            </button>
            <button
              type="button"
              onClick={clearWeightsOnly}
              className="text-xs border border-red-900/50 hover:bg-red-900/30 text-red-300 px-3 py-2 rounded transition-colors whitespace-nowrap shrink-0"
            >
              Clear All
            </button>
            <button
              type="button"
              onClick={() => setShowSaved(true)}
              className="text-xs bg-[#232840] hover:bg-[#2d3748] text-white px-3 py-2 rounded border border-[#2d3748] transition-colors whitespace-nowrap shrink-0"
            >
              Archives
            </button>
          </div>
        </div>
      </header>

      {/* INCOMING REFERRAL BANNER */}
      {incomingReferralCode && !subscription.isPro && !dismissedRefBanner && (
        <div className="bg-emerald-950/50 border-b border-emerald-500/40 py-2.5 px-4 md:px-6 text-xs font-mono text-emerald-200">
          <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3">
            <span>
              Colleague invite code <strong className="text-white">{incomingReferralCode}</strong> applied — claim <strong>5 free Pro reports</strong> on trial or <strong>+10% bonus reports</strong> on any pack.
            </span>
            <div className="flex items-center gap-3 shrink-0">
              <button
                type="button"
                onClick={() => setShowTrialModal(true)}
                className="text-[#f59e0b] hover:text-amber-300 underline font-semibold whitespace-nowrap"
              >
                Claim 5 Free Reports
              </button>
              <button
                type="button"
                onClick={() => setDismissedRefBanner(true)}
                aria-label="Dismiss referral notice"
                className="text-slate-400 hover:text-white"
              >
                ✕
              </button>
            </div>
          </div>
        </div>
      )}

      {/* DEMO RECORD BANNER */}
      {details.isDemo && (
        <div className="bg-amber-950/50 border-b border-[#f59e0b]/50 py-2 px-4 md:px-6 text-xs font-mono text-amber-200">
          <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-2">
            <span>
              <strong>DEMO — example data{details.demoEdited ? " (Edited)" : ""}:</strong>{" "}
              Reports remain marked DEMO while example project/signatory details are active.
            </span>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() =>
                  executeImmediateStateLoad(
                    clearDemoIdentityKeepMeasurements(session),
                    "Cleared example project & signatory details while keeping your measurements."
                  )
                }
                className="text-[#f59e0b] hover:text-amber-300 underline font-semibold whitespace-nowrap"
              >
                Clear Example Details &amp; Keep Weights
              </button>
              <button
                type="button"
                onClick={() => requestSessionSwitch({ kind: "new_test" })}
                className="text-sky-300 hover:text-sky-200 underline whitespace-nowrap"
              >
                Start Blank Test
              </button>
            </div>
          </div>
        </div>
      )}

      {archiveNotice && (
        <div className="bg-sky-950/40 border-b border-sky-500/40 py-2 px-4 md:px-6 text-xs font-mono text-sky-200 text-center">
          {archiveNotice}
        </div>
      )}

      {/* MAIN CONTENT */}
      <main className="max-w-[1500px] mx-auto p-4 md:p-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* LEFT COLUMN */}
        <div className="lg:col-span-6 flex flex-col min-w-0">
          <TestDetailsForm
            details={details}
            calculation={calculation}
            onChange={handleDetailChange}
            onAggregateTypeRequest={handleAggregateTypeRequest}
            onSampleWeightInputChange={handleSampleWeightInputChange}
            isPro={subscription.isPro}
            onUpgradeClick={() => openPricingModal("plans")}
          />

          <section
            aria-labelledby="sieve-entry-heading"
            className="bg-[#141820] border border-[#2d3748] rounded-lg p-4 md:p-5 mb-6"
          >
            <div className="flex flex-wrap justify-between items-center gap-2 mb-3 border-b border-[#2d3748] pb-2.5">
              <div>
                <h2
                  id="sieve-entry-heading"
                  className="text-[#f59e0b] font-bold tracking-wider text-sm uppercase"
                >
                  Sieve Weight Entry
                </h2>
                <p className="text-[11px] font-mono text-slate-400">
                  Enter 0 for a measured zero · Blank rows stay incomplete · Paste rows from Excel
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSpreadsheetModal({ open: true, tab: "import" })}
                  className="text-xs px-2.5 py-1.5 rounded bg-[#232840] hover:bg-[#2d3748] text-white border border-[#2d3748] font-mono whitespace-nowrap"
                >
                  Import
                </button>
                <button
                  type="button"
                  onClick={() => setSpreadsheetModal({ open: true, tab: "export" })}
                  className="text-xs px-2.5 py-1.5 rounded bg-[#232840] hover:bg-[#2d3748] text-white border border-[#2d3748] font-mono whitespace-nowrap"
                >
                  Export &amp; CSV Templates
                </button>
                <button
                  type="button"
                  onClick={() => setShowTemplates(true)}
                  className="text-xs px-2.5 py-1.5 rounded bg-[#1c2130] hover:border-[#f59e0b] text-amber-200 border border-[#2d3748] font-mono whitespace-nowrap"
                >
                  Templates ({templates.length})
                </button>
              </div>
            </div>

            {/* Compact Live Mass & Quality Summary Strip */}
            <div className="mb-4 bg-[#0f131a] border border-[#2d3748] rounded p-3 space-y-2">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs font-mono tabular-nums">
                <div>
                  <span className="text-slate-400 block text-[10px]">Original Mass (M)</span>
                  <strong className="text-white">
                    {mr.originalMassG !== null ? `${mr.originalMassG} g` : "Invalid"}
                  </strong>
                </div>
                <div>
                  <span className="text-slate-400 block text-[10px]">Recovered (R)</span>
                  <strong className="text-white">
                    {mr.recoveredMassG !== null ? `${mr.recoveredMassG.toFixed(1)} g` : "—"}
                  </strong>
                </div>
                <div>
                  <span className="text-slate-400 block text-[10px]">Difference (R − M)</span>
                  <strong
                    className={clsx(
                      mr.status === "blocking_error" || mr.status === "invalid"
                        ? "text-red-400"
                        : mr.status === "caution"
                          ? "text-amber-300"
                          : "text-emerald-300"
                    )}
                  >
                    {mr.signedDiffG !== null && mr.absDiffPercent !== null
                      ? `${mr.signedDiffG > 0 ? "+" : ""}${mr.signedDiffG.toFixed(1)} g (${mr.absDiffPercent.toFixed(diffPrecision)}% ${mr.direction})`
                      : "—"}
                  </strong>
                </div>
                <div>
                  <span className="text-slate-400 block text-[10px]">Quality Status</span>
                  <strong
                    className={clsx(
                      calculation.qualityStatus === "Within grading limits"
                        ? "text-emerald-300"
                        : calculation.qualityStatus === "Outside grading limits"
                          ? "text-amber-300"
                          : "text-red-300"
                    )}
                  >
                    {calculation.qualityStatus}
                  </strong>
                </div>
              </div>

              <div className="h-2 bg-[#1c2130] rounded-full overflow-hidden flex border border-[#2d3748]">
                <div
                  className={clsx(
                    "h-full transition-all duration-300 motion-reduce:transition-none",
                    mr.status === "blocking_error" || mr.status === "invalid"
                      ? "bg-red-500"
                      : mr.status === "caution"
                        ? "bg-amber-500"
                        : "bg-emerald-500"
                  )}
                  style={{
                    width: `${
                      mr.originalMassG && mr.recoveredMassG !== null
                        ? Math.min((mr.recoveredMassG / mr.originalMassG) * 100, 100)
                        : 0
                    }%`,
                  }}
                />
              </div>

              {calculation.blockingErrors.length > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-red-300 pt-1">
                  <span>✖ {calculation.blockingErrors[0].message}</span>
                  <button
                    type="button"
                    onClick={focusFirstErrorField}
                    className="underline text-[#f59e0b] hover:text-amber-300"
                  >
                    Focus first error
                  </button>
                </div>
              )}
              {calculation.warnings.length > 0 && (
                <div className="text-[11px] font-mono text-amber-200 space-y-0.5">
                  {calculation.warnings.map((w) => (
                    <div key={w.code}>⚠ {w.message}</div>
                  ))}
                </div>
              )}
            </div>

            {/* Sieve Input Table with sticky Sieve column for narrow viewports */}
            <div className="overflow-x-auto rounded border border-[#2d3748]">
              <table className="w-full text-xs text-left">
                <thead className="bg-[#1c2130] text-[#94a3b8] border-b border-[#2d3748]">
                  <tr>
                    <th className="p-2 w-28 text-center border-r border-[#2d3748]">
                      Visual Stack
                    </th>
                    <th className="p-2 font-mono border-r border-[#2d3748] sticky left-0 bg-[#1c2130] z-10 min-w-[110px]">
                      IS Sieve
                    </th>
                    <th className="p-2 font-mono border-r border-[#2d3748] min-w-[105px]">
                      Wt Ret. (g)
                    </th>
                    <th className="p-2 font-mono border-r border-[#2d3748] text-right">
                      % Ret.
                    </th>
                    <th className="p-2 font-mono border-r border-[#2d3748] text-right">
                      Cum. % Ret.
                    </th>
                    <th className="p-2 font-mono text-right">Passing %</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#2d3748] font-mono tabular-nums">
                  {calculation.rows.map((row, idx) => {
                    const isHighlighted = highlightedSieveId === row.sieveId;
                    const errId = `sieve-err-${row.sieveId}`;
                    return (
                      <tr
                        key={row.sieveId}
                        className={clsx(
                          "transition-colors h-[75px]",
                          isHighlighted
                            ? "bg-amber-500/10"
                            : "hover:bg-[#1c2130]/50"
                        )}
                      >
                        <td className="p-0 border-r border-[#2d3748] overflow-hidden align-middle bg-[#0a0d14]/30">
                          <SieveRowVisualizer
                            sieveSize={row.sieveSize}
                            weightRetained={row.weightRetained}
                            totalSampleWeight={details.sampleWeight}
                            isCoarse={
                              details.aggregateType.includes("Coarse") ||
                              details.aggregateType.includes("All-In")
                            }
                            rowIndex={idx}
                            totalRows={calculation.rows.length}
                          />
                        </td>
                        <td className="p-2 border-r border-[#2d3748] font-bold text-slate-200 sticky left-0 bg-[#141820] z-10">
                          <label htmlFor={`sieve-input-${row.sieveId}`}>
                            {row.label}
                          </label>
                        </td>
                        <td className="p-1.5 border-r border-[#2d3748] align-middle">
                          <input
                            ref={(el) => {
                              weightInputRefs.current[row.sieveId] = el;
                            }}
                            id={`sieve-input-${row.sieveId}`}
                            type="text"
                            inputMode="decimal"
                            aria-label={`${row.label} retained mass in grams`}
                            aria-invalid={Boolean(row.rowError)}
                            aria-describedby={row.rowError ? errId : undefined}
                            placeholder="blank"
                            className={clsx(
                              "w-full rounded px-2 py-2 text-right font-mono text-sm focus:outline-none focus:ring-1",
                              row.rowError
                                ? "bg-red-950/50 border border-red-500 text-red-200 focus:ring-red-400"
                                : "bg-[#1c2130] border border-[#2d3748] focus:bg-[#232840] focus:ring-[#f59e0b] text-white"
                            )}
                            value={row.rawInput}
                            onChange={(e) =>
                              handleWeightRawChange(row.sieveId, e.target.value)
                            }
                            onKeyDown={(e) => handleWeightKeyDown(e, idx)}
                            onPaste={handleTablePaste}
                            onFocus={() => setHighlightedSieveId(row.sieveId)}
                          />
                          {row.rowError && (
                            <div
                              id={errId}
                              className="text-[10px] text-red-300 mt-1 leading-tight"
                            >
                              {row.rowError}
                            </div>
                          )}
                        </td>
                        <td className="p-2 border-r border-[#2d3748] text-right text-slate-300">
                          {row.percentRetained !== null
                            ? row.percentRetained.toFixed(2)
                            : "—"}
                        </td>
                        <td className="p-2 border-r border-[#2d3748] text-right text-slate-300">
                          {row.cumulativePercentRetained !== null
                            ? row.cumulativePercentRetained.toFixed(2)
                            : "—"}
                        </td>
                        <td className="p-2 text-right font-bold text-amber-400">
                          {row.isPan
                            ? "—"
                            : row.cumulativePercentPassing !== null
                              ? row.cumulativePercentPassing.toFixed(2)
                              : "—"}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </div>

        {/* RIGHT COLUMN */}
        <div className="lg:col-span-6 flex flex-col gap-6 min-w-0">
          <ChartPanel
            details={details}
            calculation={calculation}
            exploreProfileId={exploreProfileId}
            onExploreProfileChange={(pid) =>
              setSession((prev) => ({ ...prev, exploreProfileId: pid }))
            }
            onSetReportTarget={(pid) => {
              setSession((prev) => ({
                ...prev,
                exploreProfileId: pid,
                isDirty: true,
                details: { ...prev.details, targetProfileId: pid },
              }));
              const pName = profilesForType.find((p) => p.id === pid)?.name;
              if (pName) showToast(`Set "${pName}" as the report target.`);
            }}
            highlightedSieveId={highlightedSieveId}
            onHighlightSieve={setHighlightedSieveId}
            onPngExported={(fn) => showToast(`Exported PNG chart: ${fn}`)}
          />

          {/* SIDE-BY-SIDE COMPARISON TABLE */}
          <section
            aria-labelledby="comparison-table-heading"
            className="bg-[#141820] border border-[#2d3748] rounded-lg p-4 md:p-5"
          >
            <div className="flex flex-wrap justify-between items-center gap-2 mb-3 border-b border-[#2d3748] pb-2">
              <div>
                <h2
                  id="comparison-table-heading"
                  className="text-[#f59e0b] font-bold tracking-wider text-sm uppercase"
                >
                  Grading Comparison Table
                </h2>
                <p className="text-[11px] font-mono text-slate-400">
                  Click a profile header to preview its band on the plot without editing the sample.
                </p>
              </div>
              {details.targetProfileId && (
                <span className="text-[11px] font-mono text-slate-300">
                  Report Target:{" "}
                  <strong className="text-[#f59e0b]">
                    {profilesForType.find((p) => p.id === details.targetProfileId)
                      ?.name || "—"}
                  </strong>
                </span>
              )}
            </div>

            {calculation.profileComparisons.length > 0 ? (
              <div className="overflow-x-auto rounded border border-[#2d3748]">
                <table className="w-full text-xs text-left">
                  <thead className="bg-[#1c2130] text-[#94a3b8] border-b border-[#2d3748]">
                    <tr>
                      <th className="py-2 px-3 font-mono border-r border-[#2d3748] sticky left-0 bg-[#1c2130] z-10">
                        IS Sieve
                      </th>
                      <th className="py-2 px-3 font-mono border-r border-[#2d3748] text-center">
                        Passing %
                      </th>
                      {calculation.profileComparisons.map((prof) => {
                        const isExplored = prof.profileId === exploreProfileId;
                        const isTarget = prof.profileId === details.targetProfileId;
                        return (
                          <th
                            key={prof.profileId}
                            className="py-2 px-3 font-mono border-r border-[#2d3748] text-center"
                          >
                            <button
                              type="button"
                              onClick={() =>
                                setSession((prev) => ({
                                  ...prev,
                                  exploreProfileId: prof.profileId,
                                }))
                              }
                              className={clsx(
                                "w-full px-2 py-1 rounded transition-colors font-semibold whitespace-nowrap",
                                isExplored
                                  ? "bg-[#f59e0b]/20 text-[#f59e0b] border border-[#f59e0b]/60"
                                  : "hover:text-white hover:bg-[#232840]"
                              )}
                            >
                              {prof.profileName}
                              {isTarget ? " ★" : ""}
                            </button>
                          </th>
                        );
                      })}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#2d3748] font-mono tabular-nums">
                    {calculation.rows
                      .filter((r) => !r.isPan)
                      .map((row) => {
                        const isHighlighted = highlightedSieveId === row.sieveId;
                        return (
                          <tr
                            key={row.sieveId}
                            onMouseEnter={() => setHighlightedSieveId(row.sieveId)}
                            onMouseLeave={() => setHighlightedSieveId(null)}
                            className={clsx(
                              "transition-colors",
                              isHighlighted
                                ? "bg-amber-500/15"
                                : "hover:bg-[#1c2130]/50"
                            )}
                          >
                            <td className="py-2 px-3 border-r border-[#2d3748] text-slate-200 font-semibold sticky left-0 bg-[#141820] z-10">
                              {row.label}
                            </td>
                            <td className="py-2 px-3 border-r border-[#2d3748] text-center font-bold text-white">
                              {row.cumulativePercentPassing !== null
                                ? `${row.cumulativePercentPassing.toFixed(1)}%`
                                : "—"}
                            </td>

                            {calculation.profileComparisons.map((prof) => {
                              const res = prof.sieveDetails[row.sieveId];
                              if (!res || res.status === "no_limit") {
                                return (
                                  <td
                                    key={prof.profileId}
                                    className="py-2 px-3 border-r border-[#2d3748] text-center text-slate-400 text-[11px]"
                                  >
                                    No limit
                                  </td>
                                );
                              }
                              if (res.status === "unassessed" || res.status === "rules_unavailable") {
                                return (
                                  <td
                                    key={prof.profileId}
                                    className="py-2 px-3 border-r border-[#2d3748] text-center text-amber-300 text-[11px]"
                                  >
                                    {res.effectiveLimit
                                      ? `${res.effectiveLimit[0]}–${res.effectiveLimit[1]}% · `
                                      : ""}
                                    {res.status === "rules_unavailable" ? "Unverified" : "Unassessed"}
                                  </td>
                                );
                              }
                              return (
                                <td
                                  key={prof.profileId}
                                  className="py-2 px-3 border-r border-[#2d3748] text-center"
                                >
                                  <div className="flex flex-col items-center justify-center">
                                    <span className="text-[10px] text-slate-400">
                                      {res.effectiveLimit![0]} – {res.effectiveLimit![1]}%
                                    </span>
                                    {res.status === "pass" ? (
                                      <span className="text-emerald-400 font-bold">
                                        ✓ Within
                                      </span>
                                    ) : (
                                      <span className="text-red-400 font-bold">
                                        ▲ -{res.deviationPp?.toFixed(2)} pp
                                      </span>
                                    )}
                                  </div>
                                </td>
                              );
                            })}
                          </tr>
                        );
                      })}
                  </tbody>
                  <tfoot className="bg-[#1c2130] border-t-2 border-[#2d3748] font-mono">
                    <tr>
                      <td
                        colSpan={2}
                        className="py-3 px-3 font-bold text-right text-slate-200"
                      >
                        BASE ASSESSMENT
                      </td>
                      {calculation.profileComparisons.map((prof) => (
                        <td
                          key={`res-${prof.profileId}`}
                          className="py-3 px-3 text-center border-l border-[#2d3748] font-bold"
                        >
                          {!calculation.verdict.canClaimDefinitiveConformance ||
                          prof.isExceptionAdjustedPassing === null ? (
                            <span className="text-amber-300 font-normal">
                              SUPPRESSED
                            </span>
                          ) : prof.isExceptionAdjustedPassing ? (
                            <span className="text-emerald-400">WITHIN</span>
                          ) : (
                            <span className="text-slate-400 font-normal">
                              OUTSIDE
                            </span>
                          )}
                        </td>
                      ))}
                    </tr>
                  </tfoot>
                </table>
              </div>
            ) : (
              <div className="text-sm text-slate-400 font-mono py-4 text-center">
                No grading profiles defined for this material.
              </div>
            )}

            {/* Separate provisional exception & review notes */}
            {calculation.profileComparisons.some((p) => p.hasProvisionalToleranceNote) && (
              <div className="mt-3 text-[11px] font-mono text-amber-200 bg-amber-950/30 border border-amber-500/40 rounded p-2.5 space-y-1">
                {calculation.profileComparisons
                  .filter((p) => p.provisionalToleranceDetails)
                  .map((p) => (
                    <div key={p.profileId}>
                      <strong>{p.profileName} Provisional Tolerance Note:</strong>{" "}
                      {p.provisionalToleranceDetails}
                    </div>
                  ))}
              </div>
            )}
          </section>
        </div>
      </main>

      {/* BOTTOM RESULTS & EXPORT SUMMARY */}
      <div className="bg-[#141820] border-t border-[#2d3748] p-4 md:p-6 mt-6">
        <div className="max-w-7xl mx-auto">
          <div className="flex flex-wrap justify-between items-center gap-2 mb-4">
            <h2 className="text-[#f59e0b] font-bold tracking-wider text-sm uppercase">
              Calculated Results Summary
            </h2>
            <span className="text-xs font-mono text-slate-400">
              {calculation.calculationBasisNote}
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-start">
            {/* Numeric Summary Card */}
            <div className="bg-[#1c2130] border border-[#2d3748] p-4 rounded grid grid-cols-2 gap-4 text-sm font-mono tabular-nums">
              <div>
                <div className="text-[#94a3b8] mb-1 text-xs">
                  Original / Recovered Mass
                </div>
                <div className="text-lg font-bold text-white">
                  {mr.originalMassG ?? "—"} g /{" "}
                  {mr.recoveredMassG !== null ? `${mr.recoveredMassG.toFixed(1)} g` : "—"}
                </div>
              </div>
              <div>
                <div className="text-[#94a3b8] mb-1 text-xs">
                  Signed Diff (R − M)
                </div>
                <div
                  className={clsx(
                    "text-lg font-bold",
                    mr.status === "blocking_error" || mr.status === "invalid"
                      ? "text-red-400"
                      : mr.status === "caution"
                        ? "text-amber-300"
                        : "text-emerald-300"
                  )}
                >
                  {mr.signedDiffG !== null && mr.absDiffPercent !== null ? (
                    <>
                      {mr.signedDiffG > 0 ? "+" : ""}
                      {mr.signedDiffG.toFixed(1)} g{" "}
                      <span className="text-xs opacity-85">
                        ({mr.absDiffPercent.toFixed(diffPrecision)}% {mr.direction})
                      </span>
                    </>
                  ) : (
                    "—"
                  )}
                </div>
              </div>

              <div className="col-span-2 border-t border-[#2d3748] pt-3 grid grid-cols-2 gap-4">
                <div>
                  <div className="text-[#94a3b8] mb-1 text-xs">
                    Fineness Modulus (FM)
                  </div>
                  <div className="text-2xl font-bold text-sky-400">
                    {calculation.finenessModulus.applicable
                      ? calculation.finenessModulus.value !== null
                        ? calculation.finenessModulus.value.toFixed(2)
                        : "Incomplete"
                      : "N/A"}
                  </div>
                  {calculation.finenessModulus.applicable &&
                    calculation.finenessModulus.sumCumulativeRetained !== null && (
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        Sum = {calculation.finenessModulus.sumCumulativeRetained.toFixed(2)} ÷ 100
                      </div>
                    )}
                </div>
                <div>
                  <div className="text-[#94a3b8] mb-1 text-xs">
                    Descriptive Grain Class
                  </div>
                  <div className="text-base font-bold text-white tracking-tight">
                    {calculation.finenessModulus.classification}
                  </div>
                  <div className="text-[11px] text-slate-400 mt-0.5">
                    Zone is never inferred from FM alone
                  </div>
                </div>
              </div>
            </div>

            {/* Verdict & Primary Export Actions */}
            <div className="flex flex-col gap-4 self-stretch">
              <div
                className={clsx(
                  "flex-1 border p-5 rounded flex flex-col items-center justify-center text-center gap-1.5",
                  calculation.qualityStatus === "Within grading limits"
                    ? "bg-emerald-950/30 border-emerald-500/50"
                    : calculation.qualityStatus === "Outside grading limits"
                      ? "bg-amber-950/30 border-amber-500/50"
                      : "bg-red-950/30 border-red-500/50"
                )}
              >
                <div className="text-xs font-mono text-slate-300 uppercase tracking-widest">
                  Data Quality: {calculation.qualityStatus}
                </div>
                <strong
                  className={clsx(
                    "text-lg md:text-xl tracking-tight block",
                    calculation.qualityStatus === "Within grading limits"
                      ? "text-emerald-300"
                      : calculation.qualityStatus === "Outside grading limits"
                        ? "text-amber-200"
                        : "text-red-300"
                  )}
                >
                  {calculation.verdict.overallSummary}
                </strong>
                {calculation.verdict.mismatchReason && (
                  <p className="text-xs font-mono text-red-200 mt-1">
                    {calculation.verdict.mismatchReason}
                  </p>
                )}
              </div>

              <div className="flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={handleGenerateReportClick}
                  className={clsx(
                    "flex-1 min-w-[200px] font-bold py-3 px-4 rounded text-sm uppercase tracking-wider flex items-center justify-center transition-colors whitespace-nowrap",
                    calculation.verdict.canIssueFinalReport
                      ? "bg-[#f59e0b] hover:bg-[#d97706] text-black shadow-lg"
                      : "bg-[#232840] hover:bg-[#2d3748] text-amber-300 border border-[#f59e0b]/60"
                  )}
                >
                  {calculation.verdict.canIssueFinalReport
                    ? "Generate Test Report (PDF)"
                    : "Export Draft / Check PDF"}
                </button>

                {calculation.verdict.canClaimDefinitiveConformance ? (
                  <a
                    href={whatsAppReportUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="bg-emerald-700 hover:bg-emerald-600 text-white font-semibold py-3 px-4 rounded text-sm tracking-wide flex items-center justify-center transition-colors whitespace-nowrap shrink-0"
                  >
                    Share on WhatsApp
                  </a>
                ) : (
                  <button
                    type="button"
                    onClick={() =>
                      showToast(
                        "Resolve incomplete or blocking errors before sharing a grading result."
                      )
                    }
                    className="bg-[#232840] text-slate-400 border border-[#2d3748] font-semibold py-3 px-4 rounded text-sm cursor-not-allowed whitespace-nowrap shrink-0"
                  >
                    Share on WhatsApp
                  </button>
                )}

                <button
                  type="button"
                  onClick={saveTestToArchive}
                  className="bg-[#232840] hover:bg-[#2d3748] text-white border border-[#2d3748] font-bold py-3 px-4 rounded text-sm uppercase tracking-wider transition-colors whitespace-nowrap shrink-0"
                >
                  Save Draft
                </button>
              </div>

              {showPostExportHint && !subscription.isPro && (
                <div className="bg-[#181f2c] border border-[#f59e0b]/50 rounded px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                  <div className="text-slate-200">
                    <strong className="text-white">
                      Need a clean watermark-free PDF for client submission?
                    </strong>{" "}
                    Claim 3 free Pro reports or unlock 10 reports for ₹99.
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setShowTrialModal(true)}
                      className="px-3 py-1.5 rounded bg-[#f59e0b] hover:bg-[#d97706] text-black font-semibold whitespace-nowrap"
                    >
                      Claim 3 Free Reports
                    </button>
                    <button
                      type="button"
                      onClick={() => openPricingModal("plans")}
                      className="px-3 py-1.5 rounded bg-[#232840] hover:bg-[#2d3748] text-white border border-[#2d3748] font-medium whitespace-nowrap"
                    >
                      ₹99 Starter
                    </button>
                  </div>
                </div>
              )}

              {/* License Status Strip */}
              <div className="bg-[#0b0e14] border border-[#2d3748] rounded px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
                <div className="text-slate-300">
                  {subscription.isPro ? (
                    <>
                      <strong className="text-white">{subscription.planName}</strong>
                      <span aria-hidden="true" className="mx-2 text-slate-600">·</span>
                      <span className="text-[#f59e0b] font-semibold tabular-nums">
                        {subscription.creditsRemaining} clean exports left
                      </span>
                    </>
                  ) : (
                    <>
                      Free Tier · Watermarked PDF ·{" "}
                      <button
                        type="button"
                        onClick={() => setShowTrialModal(true)}
                        className="text-amber-300 hover:text-[#f59e0b] underline font-semibold"
                      >
                        Claim 3 Free Pro Reports
                      </button>
                    </>
                  )}
                </div>

                <div className="flex items-center gap-3 shrink-0">
                  {subscription.isPro && (
                    <button
                      type="button"
                      onClick={() => openPricingModal("referrals")}
                      className="text-emerald-400 hover:text-emerald-300 underline font-semibold"
                    >
                      Refer &amp; Earn
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      openPricingModal(subscription.isPro ? "license" : "plans")
                    }
                    className="text-[#f59e0b] hover:text-amber-300 underline font-semibold"
                  >
                    {subscription.isPro ? "Manage Key" : "Upgrade / Enter Key"}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <ReferenceHub
        isPro={subscription.isPro}
        onClaimTrialClick={() => setShowTrialModal(true)}
        onUpgradeClick={() => openPricingModal("plans")}
      />

      {/* FOOTER BAND */}
      <footer className="bg-[#0b0c10] border-t border-[#2d3748]/60 py-6 px-4 md:px-6 mt-4">
        <div className="max-w-7xl mx-auto flex flex-col md:flex-row items-center justify-between gap-4 font-mono text-xs text-slate-400">
          <a
            href="https://rahulbevinagidad.com/"
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-2 group text-white hover:text-[#f59e0b] font-bold text-sm tracking-[0.15em] uppercase transition-colors py-0.5"
            style={{ textDecoration: "none" }}
          >
            <span className="w-2 h-2 bg-[#fb5c10] inline-block shrink-0" />
            <span className="font-semibold">DESIGNED BY RAAHUL</span>
            <span className="text-[#fb5c10] font-bold">&gt;</span>
          </a>

          <div className="flex flex-wrap items-center justify-center gap-4">
            <button
              type="button"
              onClick={() => openPricingModal("plans")}
              className="hover:text-white transition-colors"
            >
              Pricing (From ₹99)
            </button>
            <span aria-hidden="true" className="text-slate-600">·</span>
            <button
              type="button"
              onClick={() => openPricingModal("referrals")}
              className="hover:text-white transition-colors"
            >
              Refer &amp; Earn
            </button>
            <span aria-hidden="true" className="text-slate-600">·</span>
            <a
              href={buildWhatsAppSupportUrl()}
              target="_blank"
              rel="noopener noreferrer"
              className="text-emerald-400 hover:text-emerald-300 transition-colors"
            >
              WhatsApp Lab Support &amp; NABL Bulk Licensing
            </a>
          </div>
        </div>
      </footer>

      {/* UNSAVED EDITS / AGGREGATE SWITCH CONFIRM MODAL */}
      {pendingConfirm && (
        <div
          className="fixed inset-0 bg-black/80 z-[60] flex items-center justify-center p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-[#141820] border border-[#f59e0b] rounded-xl max-w-lg w-full p-5 shadow-2xl space-y-4">
            <h3 className="text-base font-bold text-white">
              {pendingConfirm.kind === "change_aggregate"
                ? "Confirm Aggregate Type Change"
                : "Replace Current Unsaved Changes?"}
            </h3>

            {pendingConfirm.kind === "change_aggregate" ? (
              <div className="text-xs text-slate-300 space-y-2 leading-relaxed">
                <p>
                  Switching to <strong className="text-white">{pendingConfirm.nextType}</strong> changes the sieve aperture stack.
                  Retained masses are matched strictly by aperture size—never moved to a different sieve opening.
                </p>
                {pendingConfirm.incompatibleLabels.length > 0 && (
                  <div className="bg-amber-950/40 border border-amber-500/50 rounded p-2.5 text-amber-200 font-mono">
                    Incompatible rows that do not exist in the new stack will be dropped:{" "}
                    {pendingConfirm.incompatibleLabels.join(", ")}
                  </div>
                )}
                <div className="flex flex-wrap justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setPendingConfirm(null)}
                    className="px-3 py-2 rounded bg-[#232840] text-slate-200 font-mono"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => confirmPendingAction("reset_blank")}
                    className="px-3 py-2 rounded bg-[#1c2130] border border-[#2d3748] text-white font-mono"
                  >
                    Start Blank Stack
                  </button>
                  <button
                    type="button"
                    onClick={() => confirmPendingAction("preserve_matching")}
                    className="px-3 py-2 rounded bg-[#f59e0b] text-black font-bold font-mono"
                  >
                    Keep Matching Sieves
                  </button>
                </div>
              </div>
            ) : (
              <div className="text-xs text-slate-300 space-y-3 leading-relaxed">
                <p>
                  You have unsaved edits in the active workspace. Loading a new test or demo will replace them.
                </p>
                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setPendingConfirm(null)}
                    className="px-4 py-2 rounded bg-[#232840] text-slate-200 font-mono"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => confirmPendingAction()}
                    className="px-4 py-2 rounded bg-[#f59e0b] text-black font-bold font-mono"
                  >
                    Replace &amp; Continue
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* DRAFT / BLOCKED FINAL REPORT PROMPT MODAL */}
      {draftPromptOpen && (
        <div
          className="fixed inset-0 bg-black/80 z-[60] flex items-center justify-center p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-[#141820] border border-red-500/70 rounded-xl max-w-lg w-full p-5 shadow-2xl space-y-4">
            <h3 className="text-base font-bold text-white">
              Final Report Blocked — Draft Output Available
            </h3>
            <p className="text-xs text-slate-300">
              A clean final test report cannot be issued yet for the following reason(s):
            </p>
            <ul className="text-xs font-mono text-red-200 space-y-1 bg-red-950/40 border border-red-500/40 rounded p-3">
              {calculation.verdict.finalReportBlockers.map((b, i) => (
                <li key={i}>• {b}</li>
              ))}
            </ul>
            <div className="flex flex-wrap justify-end gap-2 pt-2 text-xs font-mono">
              <button
                type="button"
                onClick={() => {
                  setDraftPromptOpen(false);
                  focusFirstErrorField();
                }}
                className="px-3.5 py-2 rounded bg-[#232840] text-white border border-[#2d3748]"
              >
                Return &amp; Fix Fields
              </button>
              <button
                type="button"
                onClick={() => executePdfExport(true)}
                className="px-3.5 py-2 rounded bg-[#f59e0b] text-black font-bold"
              >
                Download Labelled Draft PDF
              </button>
            </div>
          </div>
        </div>
      )}

      {/* SPREADSHEET IMPORT / EXPORT MODAL */}
      <SpreadsheetModal
        isOpen={spreadsheetModal.open}
        initialTab={spreadsheetModal.tab}
        initialPasteText={spreadsheetModal.pasteText}
        onClose={() =>
          setSpreadsheetModal((prev) => ({ ...prev, open: false, pasteText: undefined }))
        }
        details={details}
        sieveData={sieveData}
        calculation={calculation}
        exploreProfileId={exploreProfileId}
        onApplyImportedSession={(imported) =>
          requestSessionSwitch({ kind: "apply_import", imported })
        }
        onNotify={showToast}
      />

      {/* TEMPLATES MODAL */}
      <TemplatesModal
        isOpen={showTemplates}
        onClose={() => setShowTemplates(false)}
        templates={templates}
        storageError={templateStorageError}
        currentDetails={details}
        onCreateTemplate={handleCreateTemplate}
        onRenameTemplate={handleRenameTemplate}
        onDuplicateTemplate={handleDuplicateTemplate}
        onDeleteTemplate={handleDeleteTemplate}
        onApplyTemplate={(template) =>
          requestSessionSwitch({ kind: "apply_template", template })
        }
      />

      {/* ARCHIVE MODAL */}
      {showSaved && (
        <div
          className="fixed inset-0 bg-black/80 z-50 flex items-center justify-center p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-[#141820] border border-[#f59e0b] rounded-lg max-w-3xl w-full max-h-[80vh] flex flex-col shadow-2xl">
            <div className="p-4 border-b border-[#2d3748] flex justify-between items-center">
              <h2 className="text-white font-bold uppercase tracking-widest">
                Local Archive (Saved Records &amp; Drafts)
              </h2>
              <button
                type="button"
                onClick={() => setShowSaved(false)}
                aria-label="Close archives"
                className="text-[#94a3b8] hover:text-white transition-colors"
              >
                ✕
              </button>
            </div>
            <div className="p-4 overflow-y-auto flex-1">
              {savedTests.length === 0 ? (
                <div className="text-center py-10 text-slate-400 font-mono text-sm">
                  No saved tests found. Save a test first.
                </div>
              ) : (
                <ul className="space-y-3">
                  {savedTests.map((test) => (
                    <li
                      key={test.id}
                      className="bg-[#1c2130] border border-[#2d3748] rounded p-3 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4"
                    >
                      <div>
                        <div className="flex items-center gap-2 mb-1">
                          <div className="text-[#f59e0b] font-bold text-sm">
                            {test.details.sampleRef || "Unnamed"}
                          </div>
                          <div className="text-xs text-slate-400 font-mono">
                            {new Date(test.timestamp).toLocaleString()}
                          </div>
                          {test.ruleVersion && (
                            <div className="text-[11px] text-slate-400 font-mono">
                              · {test.ruleVersion}
                            </div>
                          )}
                        </div>
                        <div className="text-xs text-white max-w-md truncate">
                          {test.details.projectName || "No project"} ·{" "}
                          {test.details.aggregateType}
                        </div>
                        <div className="text-xs font-mono mt-1 font-bold text-slate-300">
                          {test.resultSummary || "Saved"}
                        </div>
                      </div>
                      <div className="flex gap-2 w-full sm:w-auto">
                        <button
                          type="button"
                          onClick={() =>
                            requestSessionSwitch({ kind: "load_archive", test })
                          }
                          className="flex-1 sm:flex-none border border-[#2d3748] bg-[#232840] hover:bg-[#2d3748] text-white px-3 py-1.5 text-xs rounded"
                        >
                          Open
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteSavedTest(test.id)}
                          className="border border-red-900/50 text-red-400 hover:bg-red-900/30 px-3 py-1.5 text-xs rounded"
                        >
                          Del
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div className="p-4 border-t border-[#2d3748] text-xs text-slate-400 font-mono text-center">
              Saved in your browser&apos;s localStorage (max 50). Opening an older record recalculates under current rules without modifying the original archive.
            </div>
          </div>
        </div>
      )}

      {/* CREDITS EXHAUSTED / RENEWAL MODAL */}
      {renewalPromptMessage && (
        <div className="fixed inset-0 bg-black/80 z-50 flex items-center justify-center p-4 backdrop-blur-sm">
          <div className="bg-[#10141d] border border-[#2d3748] rounded-xl max-w-md w-full p-6 shadow-2xl space-y-4">
            <div>
              <p className="text-xs font-mono text-[#f59e0b] mb-1">
                Report Credit Quota Reached
              </p>
              <h3 className="text-base font-bold text-white">
                Top Up Clean Report Credits
              </h3>
              <p className="text-xs text-[#94a3b8] mt-1.5 leading-relaxed">
                {renewalPromptMessage}
              </p>
            </div>
            <div className="flex flex-col gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => {
                  setRenewalPromptMessage(null);
                  openPricingModal("plans");
                }}
                className="w-full py-2.5 px-4 rounded-lg bg-[#f59e0b] hover:bg-[#d97706] text-black text-xs font-semibold"
              >
                Buy ₹99 Starter Pack or Lab Plan
              </button>
              <button
                type="button"
                onClick={() => {
                  setRenewalPromptMessage(null);
                  openPricingModal("license");
                }}
                className="w-full py-2.5 px-4 rounded-lg bg-[#232840] hover:bg-[#2d3748] text-white border border-[#2d3748] text-xs font-medium"
              >
                Enter Another License Key
              </button>
              <button
                type="button"
                onClick={downloadWatermarkedFallback}
                className="w-full py-2 px-4 rounded-lg text-slate-400 hover:text-white text-xs font-mono"
              >
                Download Free Watermarked PDF Instead
              </button>
            </div>
          </div>
        </div>
      )}

      {/* FREE PRO TRIAL MODAL */}
      <TrialLeadModal
        isOpen={showTrialModal}
        onClose={() => setShowTrialModal(false)}
        incomingReferralCode={incomingReferralCode}
        defaultName={details.testedBy}
        defaultOrganization={details.labAgency}
        onTrialActivated={(newSub, msg) => {
          handleSubscriptionUpdate(newSub, undefined, true);
          setShowPostExportHint(false);
          showToast(msg);
        }}
        onOpenPricing={(tab) => openPricingModal(tab || "plans")}
      />

      {/* PRO / SUBSCRIPTION & REFERRAL MODAL */}
      <SubscriptionModal
        isOpen={showProModal}
        initialTab={proModalTab}
        onClose={() => setShowProModal(false)}
        subscription={subscription}
        incomingReferralCode={incomingReferralCode}
        onSubscriptionUpdate={handleSubscriptionUpdate}
        onOpenTrialModal={() => setShowTrialModal(true)}
        testedBy={details.testedBy}
        projectName={details.projectName}
      />

      {/* TOAST NOTIFICATION */}
      {toastMessage && (
        <div className="fixed bottom-6 right-6 z-50 bg-[#141820] border border-[#f59e0b] text-white px-4 py-3 rounded-lg shadow-2xl flex items-center gap-3 font-mono text-xs max-w-sm">
          <span>{toastMessage}</span>
          <button
            type="button"
            onClick={() => setToastMessage(null)}
            aria-label="Dismiss notification"
            className="text-slate-400 hover:text-white ml-2 text-xs font-bold shrink-0"
          >
            ✕
          </button>
        </div>
      )}
    </div>
  );
}
