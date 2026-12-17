import { useEffect, useState } from "react";
import {
  PricingPlan,
  UserSubscription,
  PaymentTransaction,
  LicenseInfo,
} from "../types";
import clsx from "clsx";
import {
  buildReferralUrl,
  buildWhatsAppReferralInviteUrl,
  buildWhatsAppSupportUrl,
} from "../utils/growthLinks";

interface SubscriptionModalProps {
  isOpen: boolean;
  initialTab?: "plans" | "license" | "referrals" | "history";
  onClose: () => void;
  subscription: UserSubscription;
  incomingReferralCode?: string;
  onSubscriptionUpdate: (
    newSub: UserSubscription,
    transaction?: PaymentTransaction
  ) => void;
  onOpenTrialModal: () => void;
  testedBy?: string;
  projectName?: string;
}

export const DEFAULT_PLANS: PricingPlan[] = [
  {
    id: "starter",
    name: "Starter Pack",
    subheading: "Students, Interns & Site Engineers",
    priceInr: 99,
    amountPaise: 9900,
    credits: 10,
    period: "pack",
    perReportText: "₹9.90 / report",
    badge: "Quick Start",
    highlight: false,
    color: "border-emerald-500/40 hover:border-emerald-400",
    features: [
      "10 Clean Pro PDF Reports (No Expiry)",
      "100% Watermark-Free Official Output",
      "High-Resolution Semi-Log PSD Curves",
      "IS 383:2016 Zone & Mass Balance Check",
      "Personal Referral Code (+10 Bonus Credits)",
    ],
  },
  {
    id: "silver",
    name: "Silver Lab",
    subheading: "Small QC Labs & Site Consultants",
    priceInr: 499,
    amountPaise: 49900,
    credits: 60,
    period: "pack",
    perReportText: "₹8.32 / report",
    badge: "Consultant",
    highlight: false,
    color: "border-slate-500/40 hover:border-slate-400",
    features: [
      "60 Clean Pro PDF Reports",
      "100% Watermark-Free Official Output",
      "High-Resolution PSD Particle Curves",
      "Full IS 383 & IS 2386 Compliance Engine",
      "Shareable Key Across Lab Workstations",
    ],
  },
  {
    id: "gold",
    name: "Gold Lab",
    subheading: "Private Testing Labs & QA Agencies",
    priceInr: 999,
    amountPaise: 99900,
    credits: 150,
    period: "pack",
    perReportText: "₹6.66 / report",
    badge: "Most Popular",
    highlight: true,
    color: "border-[#f59e0b]",
    features: [
      "150 Clean Pro PDF Reports",
      "Custom Laboratory Logo Header in PDF",
      "Authorized Signatory Name & Designation",
      "IS 2386 Mass Balance Auto-Verification",
      "Priority WhatsApp & Technical Support",
    ],
  },
  {
    id: "platinum",
    name: "Platinum RMC",
    subheading: "High-Volume RMC & NABL Labs",
    priceInr: 2999,
    amountPaise: 299900,
    credits: 600,
    period: "pack",
    perReportText: "₹4.99 / report",
    badge: "Best Value",
    highlight: false,
    color: "border-cyan-500/50 hover:border-cyan-400",
    features: [
      "600 Clean Pro PDF Reports (Lowest Cost)",
      "All Gold Lab Custom Branding Features",
      "NABL Accreditation Details Ready in PDF",
      "Multi-Engineer Team License Access",
      "Dedicated Priority WhatsApp Lab Support",
    ],
  },
];

export default function SubscriptionModal({
  isOpen,
  initialTab = "plans",
  onClose,
  subscription,
  incomingReferralCode = "",
  onSubscriptionUpdate,
  onOpenTrialModal,
  testedBy = "QC Engineer",
  projectName = "QC Material Lab",
}: SubscriptionModalProps) {
  const [loadingPlanId, setLoadingPlanId] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<
    "plans" | "license" | "referrals" | "history"
  >(initialTab);
  const [inputKey, setInputKey] = useState("");
  const [isVerifyingKey, setIsVerifyingKey] = useState(false);
  const [copiedKey, setCopiedKey] = useState(false);
  const [copiedRefLink, setCopiedRefLink] = useState(false);

  // Referral code applied during checkout
  const [checkoutReferral, setCheckoutReferral] = useState(incomingReferralCode);
  const [referralValidState, setReferralValidState] = useState<
    "idle" | "checking" | "valid" | "invalid"
  >("idle");
  const [referralValidationMsg, setReferralValidationMsg] = useState<
    string | null
  >(null);

  const [transactions, setTransactions] = useState<PaymentTransaction[]>(() => {
    try {
      const stored = localStorage.getItem("sieve_transactions");
      return stored ? JSON.parse(stored) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    if (isOpen) {
      setActiveTab(initialTab);
      setErrorMessage(null);
    }
  }, [isOpen, initialTab]);

  useEffect(() => {
    if (incomingReferralCode && !checkoutReferral) {
      setCheckoutReferral(incomingReferralCode);
      setReferralValidState("valid");
      setReferralValidationMsg(
        `Code ${incomingReferralCode} applied — +10% bonus reports included on checkout.`
      );
    }
  }, [incomingReferralCode]);

  if (!isOpen) return null;

  const handleCopyText = (text: string, which: "key" | "ref") => {
    navigator.clipboard.writeText(text);
    if (which === "key") {
      setCopiedKey(true);
      setTimeout(() => setCopiedKey(false), 2500);
    } else {
      setCopiedRefLink(true);
      setTimeout(() => setCopiedRefLink(false), 2500);
    }
  };

  const handleValidateReferral = async () => {
    const code = checkoutReferral.trim().toUpperCase();
    if (!code) {
      setReferralValidState("idle");
      setReferralValidationMsg(null);
      return;
    }
    if (
      subscription.referralCode &&
      code === subscription.referralCode.toUpperCase()
    ) {
      setReferralValidState("invalid");
      setReferralValidationMsg("You cannot apply your own referral code.");
      return;
    }

    setReferralValidState("checking");
    try {
      const res = await fetch(
        `/api/referral/validate?code=${encodeURIComponent(code)}`
      );
      const data = await res.json();
      if (data.valid) {
        setCheckoutReferral(data.code);
        setReferralValidState("valid");
        setReferralValidationMsg(
          `Verified! +10% bonus report credits will be added automatically on checkout.`
        );
      } else {
        setReferralValidState("invalid");
        setReferralValidationMsg(data.error || "Referral code not found.");
      }
    } catch {
      setReferralValidState("invalid");
      setReferralValidationMsg("Unable to verify referral code right now.");
    }
  };

  const handleActivateKey = async (keyToActivate?: string) => {
    const key = (keyToActivate || inputKey).trim().toUpperCase();
    if (!key) {
      setErrorMessage("Please enter a valid License Key.");
      return;
    }

    setErrorMessage(null);
    setSuccessMessage(null);
    setIsVerifyingKey(true);

    try {
      const res = await fetch("/api/license/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ licenseKey: key }),
      });

      const data = await res.json();

      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to verify license key.");
      }

      const lic: LicenseInfo = data.license;
      const isPro = lic.creditsRemaining > 0;

      const newSub: UserSubscription = {
        isPro,
        planId: lic.planId,
        planName: lic.planName,
        licenseKey: lic.key,
        referralCode: lic.referralCode,
        referredByCode: lic.referredByCode,
        referralStats: lic.referralStats,
        customer: lic.customer,
        creditsRemaining: lic.creditsRemaining,
        totalCreditsPurchased: lic.totalCredits,
        lastRenewedDate: lic.createdAt,
      };

      onSubscriptionUpdate(newSub);
      if (isPro) {
        setSuccessMessage(
          `License Key synced: ${lic.planName} (${lic.creditsRemaining} of ${lic.totalCredits} clean export credits remaining).`
        );
      } else {
        setErrorMessage(
          `License Key verified, but has 0 remaining credits (Exhausted). Purchase a new pack or share your referral code to earn bonus credits.`
        );
      }
      if (!keyToActivate) setInputKey("");
    } catch (err: any) {
      setErrorMessage(err.message || "Failed to activate license key.");
    } finally {
      setIsVerifyingKey(false);
    }
  };

  const handleSelectPlan = async (plan: PricingPlan) => {
    setErrorMessage(null);
    setSuccessMessage(null);
    setLoadingPlanId(plan.id);

    const activeRefCode =
      referralValidState === "valid"
        ? checkoutReferral.trim().toUpperCase()
        : checkoutReferral.trim().toUpperCase();

    try {
      if (typeof window === "undefined" || !(window as any).Razorpay) {
        throw new Error(
          "Razorpay Checkout script is not loaded. Please check your network or refresh the page."
        );
      }

      const orderRes = await fetch("/api/create-order", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          planId: plan.id,
          amount: plan.amountPaise,
          customReceipt: `sieve_${plan.id}_${Date.now().toString().slice(-6)}`,
          referralCode: activeRefCode || undefined,
          customer: subscription.customer,
        }),
      });

      if (!orderRes.ok) {
        const errData = await orderRes.json().catch(() => ({}));
        throw new Error(
          errData.error || `Order creation failed with status ${orderRes.status}`
        );
      }

      const orderData = await orderRes.json();
      let razorpayKey = String(
        (import.meta as any).env?.VITE_RAZORPAY_KEY_ID || ""
      ).trim();

      // Prefer server-configured public Key ID so frontend and backend always stay in sync
      try {
        const configRes = await fetch("/api/config/razorpay-key");
        if (configRes.ok) {
          const cfg = await configRes.json();
          if (cfg.key_id) razorpayKey = String(cfg.key_id).trim();
        }
      } catch {
        // fallback to VITE_RAZORPAY_KEY_ID if available
      }

      if (!razorpayKey) {
        throw new Error(
          "Razorpay public Key ID is not configured. Please set RAZORPAY_KEY_ID and VITE_RAZORPAY_KEY_ID."
        );
      }

      const prefill: Record<string, string> = {};
      const customerName = subscription.customer?.name || testedBy;
      if (customerName && !customerName.includes("Demo")) {
        prefill.name = customerName;
      }
      if (subscription.customer?.email) {
        prefill.email = subscription.customer.email;
      }
      if (subscription.customer?.phone) {
        prefill.contact = subscription.customer.phone;
      }

      const options = {
        key: razorpayKey,
        amount: orderData.amount,
        currency: orderData.currency || "INR",
        name: "IS Sieve Analysis Suite",
        description: `${plan.name} – ${plan.credits} Clean Pro Report Credits`,
        order_id: orderData.order_id || orderData.id,
        handler: async function (response: any) {
          try {
            setLoadingPlanId(plan.id);
            const verifyRes = await fetch("/api/verify-payment", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                razorpay_order_id: response.razorpay_order_id,
                razorpay_payment_id: response.razorpay_payment_id,
                razorpay_signature: response.razorpay_signature,
                planId: plan.id,
                referralCode: activeRefCode || undefined,
                currentLicenseKey: subscription.licenseKey,
                customer: subscription.customer,
              }),
            });

            const verifyData = await verifyRes.json();

            if (!verifyRes.ok || !verifyData.success) {
              throw new Error(
                verifyData.error || "Payment signature verification failed."
              );
            }

            const lic: LicenseInfo = verifyData.license;
            const issuedKey = verifyData.licenseKey || lic?.key;
            const issuedCredits = verifyData.credits || plan.credits;
            const bonusCredits = verifyData.bonusCredits || 0;

            const newSubscription: UserSubscription = {
              isPro: true,
              planId: plan.id,
              planName: plan.name,
              licenseKey: issuedKey,
              referralCode: lic?.referralCode || verifyData.referralCode,
              referredByCode: lic?.referredByCode,
              referralStats: lic?.referralStats || {
                trialReferralsCount: 0,
                paidReferralsCount: 0,
                bonusCreditsEarned: 0,
              },
              customer: lic?.customer || subscription.customer,
              creditsRemaining: issuedCredits,
              totalCreditsPurchased: issuedCredits,
              lastRenewedDate: new Date().toISOString(),
              paymentId: response.razorpay_payment_id,
              orderId: response.razorpay_order_id,
            };

            const newTx: PaymentTransaction = {
              id: Date.now().toString(),
              timestamp: Date.now(),
              planId: plan.id,
              planName: plan.name,
              amountInr: plan.priceInr,
              paymentId: response.razorpay_payment_id,
              orderId: response.razorpay_order_id,
              licenseKey: issuedKey,
              creditsAdded: issuedCredits,
              bonusCredits,
              status: "SUCCESS",
            };

            const updatedHistory = [newTx, ...transactions];
            setTransactions(updatedHistory);
            localStorage.setItem(
              "sieve_transactions",
              JSON.stringify(updatedHistory)
            );

            onSubscriptionUpdate(newSubscription, newTx);
            setSuccessMessage(
              bonusCredits > 0
                ? `Payment verified! License Key ${issuedKey} issued with ${issuedCredits} credits (includes +${bonusCredits} referral bonus).`
                : `Payment verified! License Key ${issuedKey} issued with ${issuedCredits} report credits.`
            );
            setActiveTab("license");
            setLoadingPlanId(null);
          } catch (verifyErr: any) {
            console.error("Verification error:", verifyErr);
            setErrorMessage(
              verifyErr.message ||
                "Payment verification failed. Please save your Payment ID and contact support."
            );
            setLoadingPlanId(null);
          }
        },
        prefill,
        notes: {
          project: projectName,
          plan: plan.name,
          referral: activeRefCode || "",
        },
        theme: {
          color: "#f59e0b",
        },
        modal: {
          ondismiss: function () {
            setLoadingPlanId(null);
            setErrorMessage("Payment checkout was dismissed before completion.");
          },
        },
      };

      const rzp = new (window as any).Razorpay(options);
      rzp.on("payment.failed", function (failResponse: any) {
        console.error("Razorpay Payment Failed:", failResponse.error);
        setErrorMessage(
          `Payment Failed: ${failResponse.error?.description || "Transaction was rejected or cancelled."}`
        );
        setLoadingPlanId(null);
      });
      rzp.open();
    } catch (err: any) {
      console.error("Checkout initiation error:", err);
      setErrorMessage(
        err.message || "Failed to initiate payment. Please try again."
      );
      setLoadingPlanId(null);
    }
  };

  const handleResetToFree = () => {
    const freeSub: UserSubscription = {
      isPro: false,
      planId: "free",
      planName: "Free",
      licenseKey: undefined,
      creditsRemaining: 0,
      totalCreditsPurchased: subscription.totalCreditsPurchased || 0,
    };
    onSubscriptionUpdate(freeSub);
    setSuccessMessage("Switched back to Free evaluation tier.");
  };

  const perReportEstimate = (planId: string) => {
    if (planId === "platinum") return "₹4.99";
    if (planId === "gold") return "₹6.66";
    if (planId === "silver") return "₹8.32";
    if (planId === "starter") return "₹9.90";
    if (planId === "trial") return "Free Trial";
    return "—";
  };

  const personalReferralUrl = subscription.referralCode
    ? buildReferralUrl(subscription.referralCode)
    : "";

  const b2bWhatsAppUrl = buildWhatsAppSupportUrl(
    `Hi, I am interested in IS Sieve Analysis Pro / NABL Lab licensing for our testing facility (${projectName || "QC Lab"}).`
  );

  return (
    <div className="fixed inset-0 bg-black/85 z-50 flex items-center justify-center p-3 md:p-6 backdrop-blur-md overflow-y-auto">
      <div className="bg-[#10141d] border border-[#2d3748] rounded-xl max-w-6xl w-full flex flex-col shadow-2xl overflow-hidden my-auto max-h-[92vh]">
        {/* Header */}
        <div className="bg-[#0b0e14] border-b border-[#2d3748] p-4 md:p-6 flex flex-col md:flex-row justify-between md:items-center gap-4">
          <div>
            <h2 className="text-lg md:text-xl font-bold text-white tracking-tight">
              Pro Report Credit Packs, License Keys &amp; Referrals
            </h2>
            <p className="text-xs text-[#94a3b8] font-mono mt-1">
              One-Time UPI / Card Packs · Instant License Key · Built for Indian QC Labs &amp; Engineers
            </p>
          </div>

          <div className="flex items-center gap-3">
            <div className="bg-[#1c2130] border border-[#2d3748] px-3.5 py-2 rounded-lg flex items-center gap-4 text-xs font-mono tabular-nums">
              <div>
                <span className="text-slate-400 block text-[11px]">Active Tier</span>
                <span className="font-semibold text-white">
                  {subscription.isPro ? subscription.planName : "Free Evaluation"}
                </span>
              </div>
              <div className="border-l border-[#2d3748] pl-4">
                <span className="text-slate-400 block text-[11px]">Balance</span>
                <span className="font-bold text-[#f59e0b]">
                  {subscription.isPro
                    ? `${subscription.creditsRemaining} Reports`
                    : "Watermarked"}
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close modal"
              className="text-[#94a3b8] hover:text-white transition-colors p-2 rounded-lg hover:bg-[#1c2130] text-sm font-mono"
            >
              ✕
            </button>
          </div>
        </div>

        {/* Tab Navigation */}
        <div className="flex flex-wrap border-b border-[#2d3748] bg-[#0d1017] px-4 md:px-6 text-xs font-mono">
          <button
            type="button"
            onClick={() => setActiveTab("plans")}
            className={clsx(
              "py-3 px-4 border-b-2 font-semibold transition-colors whitespace-nowrap",
              activeTab === "plans"
                ? "border-[#f59e0b] text-[#f59e0b]"
                : "border-transparent text-slate-400 hover:text-slate-200"
            )}
          >
            Credit Packs (4 Tiers)
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("license")}
            className={clsx(
              "py-3 px-4 border-b-2 font-semibold transition-colors whitespace-nowrap",
              activeTab === "license"
                ? "border-[#f59e0b] text-[#f59e0b]"
                : "border-transparent text-slate-400 hover:text-slate-200"
            )}
          >
            License Key
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("referrals")}
            className={clsx(
              "py-3 px-4 border-b-2 font-semibold transition-colors whitespace-nowrap",
              activeTab === "referrals"
                ? "border-[#f59e0b] text-[#f59e0b]"
                : "border-transparent text-slate-400 hover:text-slate-200"
            )}
          >
            Refer &amp; Earn (+10 Reports)
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("history")}
            className={clsx(
              "py-3 px-4 border-b-2 font-semibold transition-colors whitespace-nowrap",
              activeTab === "history"
                ? "border-[#f59e0b] text-[#f59e0b]"
                : "border-transparent text-slate-400 hover:text-slate-200"
            )}
          >
            Receipts ({transactions.length})
          </button>
        </div>

        {/* Alerts */}
        {errorMessage && (
          <div className="mx-6 mt-4 p-3 bg-red-950/60 border border-red-500/50 rounded-lg text-xs font-mono text-red-200 flex items-center justify-between gap-2">
            <span>{errorMessage}</span>
            <button
              type="button"
              onClick={() => setErrorMessage(null)}
              className="text-red-300 font-bold ml-2 shrink-0"
            >
              ✕
            </button>
          </div>
        )}

        {successMessage && (
          <div className="mx-6 mt-4 p-3 bg-emerald-950/60 border border-emerald-500/50 rounded-lg text-xs font-mono text-emerald-200 flex items-center justify-between gap-2">
            <span>{successMessage}</span>
            <button
              type="button"
              onClick={() => setSuccessMessage(null)}
              className="text-emerald-300 font-bold ml-2 shrink-0"
            >
              ✕
            </button>
          </div>
        )}

        {/* Modal Body */}
        <div className="p-4 md:p-6 overflow-y-auto flex-1 space-y-6">
          {activeTab === "plans" ? (
            <>
              {/* Top Action Strip: Free Trial + Referral Bonus Code */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                {!subscription.isPro && (
                  <div className="lg:col-span-6 bg-[#141824] border border-[#2d3748] rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <div className="text-xs font-semibold text-white">
                        Want to verify clean PDF output before paying?
                      </div>
                      <p className="text-xs text-[#94a3b8] mt-0.5">
                        Claim 3 free watermark-free Pro reports instantly — no payment needed.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenTrialModal();
                      }}
                      className="px-4 py-2 rounded-lg bg-[#f59e0b] hover:bg-[#d97706] text-black text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
                    >
                      Claim 3 Free Reports
                    </button>
                  </div>
                )}

                <div
                  className={clsx(
                    "bg-[#141824] border border-[#2d3748] rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3",
                    subscription.isPro ? "lg:col-span-12" : "lg:col-span-6"
                  )}
                >
                  <div className="flex-1 min-w-0">
                    <div className="text-xs font-semibold text-white">
                      Have a Colleague&apos;s Referral Code?
                    </div>
                    <p className="text-xs text-[#94a3b8] mt-0.5">
                      {referralValidationMsg ||
                        "Apply a SIEVE-XXXX code to get +10% bonus report credits free."}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <input
                      type="text"
                      value={checkoutReferral}
                      onChange={(e) => {
                        setCheckoutReferral(e.target.value.toUpperCase());
                        setReferralValidState("idle");
                        setReferralValidationMsg(null);
                      }}
                      placeholder="SIEVE-XXXX"
                      className="w-32 bg-[#0b0e14] border border-[#2d3748] rounded-lg px-3 py-2 text-xs font-mono uppercase text-amber-300 placeholder-slate-600 focus:outline-none focus:border-[#f59e0b]"
                    />
                    <button
                      type="button"
                      onClick={handleValidateReferral}
                      disabled={
                        referralValidState === "checking" ||
                        !checkoutReferral.trim()
                      }
                      className="px-3.5 py-2 rounded-lg bg-[#232840] hover:bg-[#2d3748] disabled:opacity-50 text-white text-xs font-medium border border-[#2d3748] transition-colors whitespace-nowrap"
                    >
                      {referralValidState === "checking"
                        ? "Checking..."
                        : referralValidState === "valid"
                          ? "Applied"
                          : "Apply"}
                    </button>
                  </div>
                </div>
              </div>

              {/* 4 Pricing Tier Cards */}
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
                {DEFAULT_PLANS.map((plan) => {
                  const isLoading = loadingPlanId === plan.id;
                  const bonusCount =
                    referralValidState === "valid"
                      ? Math.max(2, Math.round(plan.credits * 0.1))
                      : 0;

                  return (
                    <div
                      key={plan.id}
                      className={clsx(
                        "bg-[#151a24] border rounded-xl p-5 flex flex-col justify-between transition-colors",
                        plan.color,
                        plan.highlight ? "bg-[#171e2c]" : ""
                      )}
                    >
                      <div>
                        {/* Quiet 1-line kicker (Zero-pill discipline) */}
                        <div className="flex items-center justify-between text-xs font-mono mb-2">
                          <span
                            className={clsx(
                              "font-semibold",
                              plan.highlight ? "text-[#f59e0b]" : "text-slate-400"
                            )}
                          >
                            {plan.badge}
                          </span>
                          <span className="text-slate-400 tabular-nums">
                            {plan.perReportText}
                          </span>
                        </div>

                        <h3 className="text-base font-bold text-white tracking-tight">
                          {plan.name}
                        </h3>
                        <p className="text-xs text-[#94a3b8] mt-0.5 min-h-[32px]">
                          {plan.subheading}
                        </p>

                        <div className="my-4 pb-4 border-b border-[#2d3748]">
                          <div className="flex items-baseline gap-1 font-mono tabular-nums">
                            <span className="text-sm text-[#94a3b8]">₹</span>
                            <span className="text-3xl font-bold text-white">
                              {plan.priceInr.toLocaleString("en-IN")}
                            </span>
                            <span className="text-xs text-[#94a3b8] ml-1">
                              one-time
                            </span>
                          </div>
                          <div className="text-xs font-mono font-semibold text-[#f59e0b] mt-1.5 tabular-nums">
                            {plan.credits} Report Credits
                            {bonusCount > 0 && (
                              <span className="text-emerald-400 ml-1.5">
                                (+{bonusCount} bonus)
                              </span>
                            )}
                          </div>
                        </div>

                        <ul className="space-y-2 text-xs text-slate-300 mb-5">
                          {plan.features.map((feature, fIdx) => (
                            <li key={fIdx} className="flex items-start gap-2">
                              <span className="text-emerald-400 font-bold shrink-0">
                                ✓
                              </span>
                              <span className="leading-snug">{feature}</span>
                            </li>
                          ))}
                        </ul>
                      </div>

                      <div className="pt-3 border-t border-[#2d3748]/70">
                        <button
                          type="button"
                          onClick={() => handleSelectPlan(plan)}
                          disabled={isLoading}
                          className={clsx(
                            "w-full py-2.5 px-4 rounded-lg font-semibold text-xs transition-colors flex items-center justify-center gap-2 whitespace-nowrap",
                            plan.highlight
                              ? "bg-[#f59e0b] hover:bg-[#d97706] text-black"
                              : "bg-[#232840] hover:bg-[#2d3748] text-white border border-[#2d3748]",
                            isLoading ? "opacity-75 cursor-wait" : ""
                          )}
                        >
                          {isLoading ? (
                            <>
                              <span className="w-3.5 h-3.5 border-2 border-current border-t-transparent rounded-full animate-spin" />
                              Connecting Razorpay...
                            </>
                          ) : (
                            <>Pay ₹{plan.priceInr.toLocaleString("en-IN")} via UPI / Card</>
                          )}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Comparison Matrix */}
              <div className="bg-[#141820] border border-[#2d3748] rounded-xl p-5">
                <h4 className="text-xs font-mono font-semibold text-[#f59e0b] mb-3">
                  Tier Comparison Matrix
                </h4>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs font-mono tabular-nums text-left">
                    <thead className="border-b border-[#2d3748] text-slate-400">
                      <tr>
                        <th className="py-2 pr-4">Capability</th>
                        <th className="py-2 px-3 text-center">Free</th>
                        <th className="py-2 px-3 text-center text-emerald-300">
                          Starter (₹99)
                        </th>
                        <th className="py-2 px-3 text-center text-slate-200">
                          Silver (₹499)
                        </th>
                        <th className="py-2 px-3 text-center text-[#f59e0b]">
                          Gold (₹999)
                        </th>
                        <th className="py-2 px-3 text-center text-cyan-300">
                          Platinum (₹2,999)
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#2d3748]/50 text-slate-300">
                      <tr>
                        <td className="py-2.5 pr-4">Clean PDF Credits</td>
                        <td className="py-2.5 px-3 text-center text-slate-500">
                          Watermarked
                        </td>
                        <td className="py-2.5 px-3 text-center font-semibold text-white">
                          10
                        </td>
                        <td className="py-2.5 px-3 text-center font-semibold text-white">
                          60
                        </td>
                        <td className="py-2.5 px-3 text-center font-semibold text-white">
                          150
                        </td>
                        <td className="py-2.5 px-3 text-center font-semibold text-white">
                          600
                        </td>
                      </tr>
                      <tr>
                        <td className="py-2.5 pr-4">Cost Per Report</td>
                        <td className="py-2.5 px-3 text-center text-slate-500">₹0</td>
                        <td className="py-2.5 px-3 text-center">₹9.90</td>
                        <td className="py-2.5 px-3 text-center">₹8.32</td>
                        <td className="py-2.5 px-3 text-center text-[#f59e0b]">
                          ₹6.66
                        </td>
                        <td className="py-2.5 px-3 text-center text-cyan-300">
                          ₹4.99
                        </td>
                      </tr>
                      <tr>
                        <td className="py-2.5 pr-4">Watermark Removal</td>
                        <td className="py-2.5 px-3 text-center text-red-400">No</td>
                        <td className="py-2.5 px-3 text-center text-emerald-400">Yes</td>
                        <td className="py-2.5 px-3 text-center text-emerald-400">Yes</td>
                        <td className="py-2.5 px-3 text-center text-emerald-400">Yes</td>
                        <td className="py-2.5 px-3 text-center text-emerald-400">Yes</td>
                      </tr>
                      <tr>
                        <td className="py-2.5 pr-4">Custom Lab Logo &amp; Stamp</td>
                        <td className="py-2.5 px-3 text-center text-slate-600">—</td>
                        <td className="py-2.5 px-3 text-center text-slate-600">—</td>
                        <td className="py-2.5 px-3 text-center text-slate-600">—</td>
                        <td className="py-2.5 px-3 text-center text-emerald-400">
                          Included
                        </td>
                        <td className="py-2.5 px-3 text-center text-emerald-400">
                          Included
                        </td>
                      </tr>
                      <tr>
                        <td className="py-2.5 pr-4">Multi-Workstation Key</td>
                        <td className="py-2.5 px-3 text-center text-slate-600">—</td>
                        <td className="py-2.5 px-3 text-center text-emerald-400">Yes</td>
                        <td className="py-2.5 px-3 text-center text-emerald-400">Yes</td>
                        <td className="py-2.5 px-3 text-center text-emerald-400">Yes</td>
                        <td className="py-2.5 px-3 text-center text-emerald-400">
                          Priority
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>

              {subscription.isPro && (
                <div className="text-center pt-1">
                  <button
                    type="button"
                    onClick={handleResetToFree}
                    className="text-xs text-slate-400 hover:text-red-400 underline font-mono transition-colors"
                  >
                    Switch back to Free Watermarked Mode
                  </button>
                </div>
              )}
            </>
          ) : activeTab === "license" ? (
            <div className="space-y-6">
              {subscription.licenseKey ? (
                <div className="bg-[#141a29] border border-[#f59e0b]/50 rounded-xl p-6 space-y-5">
                  <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
                    <div>
                      <div className="text-xs font-mono text-[#94a3b8] mb-1">
                        Active License ·{" "}
                        <span
                          className={
                            subscription.creditsRemaining > 0
                              ? "text-emerald-400 font-semibold"
                              : "text-amber-400 font-semibold"
                          }
                        >
                          {subscription.creditsRemaining > 0
                            ? "VALID & ACTIVE"
                            : "EXHAUSTED"}
                        </span>
                      </div>
                      <div className="text-xl font-bold text-white">
                        {subscription.planName}
                      </div>
                    </div>

                    <div className="bg-[#0c1017] border border-[#2d3748] px-4 py-3 rounded-lg flex items-center gap-5 text-xs font-mono tabular-nums">
                      <div>
                        <div className="text-slate-400 text-[11px]">
                          Credits Remaining
                        </div>
                        <div className="text-base font-bold text-[#f59e0b]">
                          {subscription.creditsRemaining} /{" "}
                          {subscription.totalCreditsPurchased ||
                            subscription.creditsRemaining}
                        </div>
                      </div>
                      <div className="border-l border-[#2d3748] pl-5">
                        <div className="text-slate-400 text-[11px]">Unit Cost</div>
                        <div className="text-white font-semibold">
                          {perReportEstimate(subscription.planId)}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleActivateKey(subscription.licenseKey)}
                        disabled={isVerifyingKey}
                        className="border-l border-[#2d3748] pl-5 text-[#f59e0b] hover:text-amber-300 font-semibold transition-colors whitespace-nowrap"
                      >
                        {isVerifyingKey ? "Syncing..." : "Refresh Balance"}
                      </button>
                    </div>
                  </div>

                  <div className="bg-[#0b0e14] border border-[#2d3748] p-4 rounded-lg flex flex-col sm:flex-row justify-between items-center gap-3">
                    <div className="font-mono text-sm tracking-wider text-amber-300 font-bold select-all break-all">
                      {subscription.licenseKey}
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        handleCopyText(subscription.licenseKey!, "key")
                      }
                      className="bg-[#232840] hover:bg-[#2d3748] text-white px-4 py-2 rounded-lg text-xs font-semibold border border-[#2d3748] transition-colors shrink-0 whitespace-nowrap"
                    >
                      {copiedKey ? "Copied License Key" : "Copy License Key"}
                    </button>
                  </div>

                  <p className="text-xs text-[#94a3b8] leading-relaxed">
                    Team Access: Paste this License Key on any lab PC, laptop, or tablet to share your remaining report credits across shifts.
                  </p>
                </div>
              ) : (
                <div className="bg-[#151924] border border-[#2d3748] p-6 rounded-xl text-center space-y-3">
                  <h3 className="text-base font-bold text-white">
                    No Active Pro License Key on This Device
                  </h3>
                  <p className="text-xs text-[#94a3b8] max-w-md mx-auto">
                    Activate an existing license key below, claim 3 free Pro trial reports, or choose a Starter pack from ₹99.
                  </p>
                  <div className="flex flex-wrap justify-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenTrialModal();
                      }}
                      className="px-4 py-2 rounded-lg bg-[#f59e0b] hover:bg-[#d97706] text-black text-xs font-semibold transition-colors"
                    >
                      Claim 3 Free Reports
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveTab("plans")}
                      className="px-4 py-2 rounded-lg bg-[#232840] hover:bg-[#2d3748] text-white text-xs font-medium border border-[#2d3748] transition-colors"
                    >
                      View Packs (From ₹99)
                    </button>
                  </div>
                </div>
              )}

              <div className="bg-[#121620] border border-[#2d3748] rounded-xl p-5 space-y-3">
                <h4 className="text-sm font-bold text-white">
                  Activate or Switch License Key
                </h4>
                <p className="text-xs text-[#94a3b8]">
                  Enter your License Key (for example{" "}
                  <code className="text-amber-300 font-mono">
                    SIEVE-GOLD-91B4-32CA-84FE
                  </code>
                  ) to unlock your balance on this browser.
                </p>

                <div className="flex flex-col sm:flex-row gap-3">
                  <input
                    type="text"
                    value={inputKey}
                    onChange={(e) => setInputKey(e.target.value)}
                    placeholder="SIEVE-GOLD-XXXX-XXXX-XXXX"
                    className="flex-1 bg-[#0b0e14] border border-[#2d3748] rounded-lg px-4 py-2.5 text-sm font-mono text-white placeholder-slate-600 focus:outline-none focus:border-[#f59e0b]"
                  />
                  <button
                    type="button"
                    onClick={() => handleActivateKey()}
                    disabled={isVerifyingKey || !inputKey.trim()}
                    className="bg-[#f59e0b] hover:bg-[#d97706] disabled:opacity-50 text-black px-6 py-2.5 rounded-lg text-xs font-semibold transition-colors shrink-0 whitespace-nowrap"
                  >
                    {isVerifyingKey ? "Verifying..." : "Activate Key"}
                  </button>
                </div>
              </div>
            </div>
          ) : activeTab === "referrals" ? (
            <div className="space-y-6">
              {subscription.referralCode ? (
                <>
                  <div className="bg-[#141a29] border border-[#2d3748] rounded-xl p-6 space-y-5">
                    <div className="flex flex-col md:flex-row justify-between md:items-center gap-4">
                      <div>
                        <p className="text-xs font-mono text-[#f59e0b] mb-1">
                          Peer Referral Rewards
                        </p>
                        <h3 className="text-lg font-bold text-white">
                          Share With Civil Engineers &amp; Earn Unlimited Bonus Credits
                        </h3>
                        <p className="text-xs text-[#94a3b8] mt-1 max-w-2xl">
                          Colleagues using your link get <strong>5 free Pro reports</strong> on trial (instead of 3) or <strong>+10% extra credits</strong> on any paid pack. You automatically earn <strong>+2 credits</strong> per verified trial (up to 5) and <strong>+10 credits</strong> for every paid pack they purchase.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          subscription.licenseKey &&
                          handleActivateKey(subscription.licenseKey)
                        }
                        disabled={isVerifyingKey || !subscription.licenseKey}
                        className="px-4 py-2 rounded-lg bg-[#232840] hover:bg-[#2d3748] text-white text-xs font-medium border border-[#2d3748] transition-colors shrink-0 whitespace-nowrap"
                      >
                        {isVerifyingKey ? "Syncing..." : "Sync Referral Stats"}
                      </button>
                    </div>

                    {/* Referral Metrics Strip */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 font-mono tabular-nums">
                      <div className="bg-[#0b0e14] border border-[#2d3748] rounded-lg p-4">
                        <div className="text-xs text-[#94a3b8]">
                          Trial Signups Referred
                        </div>
                        <div className="text-2xl font-bold text-white mt-1">
                          {subscription.referralStats?.trialReferralsCount || 0}
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          +2 credits each (max 5)
                        </div>
                      </div>
                      <div className="bg-[#0b0e14] border border-[#2d3748] rounded-lg p-4">
                        <div className="text-xs text-[#94a3b8]">
                          Paid Lab Conversions
                        </div>
                        <div className="text-2xl font-bold text-emerald-400 mt-1">
                          {subscription.referralStats?.paidReferralsCount || 0}
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          +10 credits each (uncapped)
                        </div>
                      </div>
                      <div className="bg-[#0b0e14] border border-[#2d3748] rounded-lg p-4">
                        <div className="text-xs text-[#94a3b8]">
                          Bonus Reports Earned
                        </div>
                        <div className="text-2xl font-bold text-[#f59e0b] mt-1">
                          +{subscription.referralStats?.bonusCreditsEarned || 0}
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          Auto-added to active key
                        </div>
                      </div>
                    </div>

                    {/* Personal Share Link Box */}
                    <div className="bg-[#0b0e14] border border-[#2d3748] rounded-lg p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                      <div className="space-y-1 min-w-0">
                        <div className="text-xs text-[#94a3b8] font-mono">
                          Your Referral Code:{" "}
                          <strong className="text-[#f59e0b]">
                            {subscription.referralCode}
                          </strong>
                        </div>
                        <div className="text-xs font-mono text-slate-200 truncate select-all">
                          {personalReferralUrl}
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            handleCopyText(personalReferralUrl, "ref")
                          }
                          className="px-4 py-2 rounded-lg bg-[#232840] hover:bg-[#2d3748] text-white text-xs font-semibold border border-[#2d3748] transition-colors whitespace-nowrap"
                        >
                          {copiedRefLink ? "Copied Invite Link" : "Copy Invite Link"}
                        </button>
                        <a
                          href={buildWhatsAppReferralInviteUrl(
                            subscription.referralCode
                          )}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold transition-colors whitespace-nowrap"
                        >
                          Share Invite on WhatsApp
                        </a>
                      </div>
                    </div>
                  </div>
                </>
              ) : (
                <div className="bg-[#151924] border border-[#2d3748] rounded-xl p-8 text-center space-y-3">
                  <h3 className="text-base font-bold text-white">
                    Unlock Your Personal Referral Code
                  </h3>
                  <p className="text-xs text-[#94a3b8] max-w-lg mx-auto leading-relaxed">
                    Claim your 3 Free Pro Trial reports or purchase a ₹99 Starter pack to receive a personal referral link. Earn +2 credits per colleague trial and +10 free reports every time a referred QC lab purchases a pack.
                  </p>
                  <div className="flex flex-wrap justify-center gap-3 pt-2">
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenTrialModal();
                      }}
                      className="px-5 py-2.5 rounded-lg bg-[#f59e0b] hover:bg-[#d97706] text-black text-xs font-semibold transition-colors"
                    >
                      Claim 3 Free Reports &amp; Get Code
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveTab("plans")}
                      className="px-5 py-2.5 rounded-lg bg-[#232840] hover:bg-[#2d3748] text-white text-xs font-medium border border-[#2d3748] transition-colors"
                    >
                      View Credit Packs
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : (
            /* Transactions & Receipts Tab */
            <div className="space-y-4">
              <h3 className="text-sm font-mono font-semibold text-white">
                Payment Receipts &amp; Credit History
              </h3>

              {transactions.length === 0 ? (
                <div className="bg-[#141820] border border-[#2d3748] rounded-xl p-10 text-center font-mono text-slate-400 text-xs">
                  No paid transactions recorded on this browser yet. Choose a credit pack above starting at ₹99.
                </div>
              ) : (
                <div className="overflow-x-auto rounded-xl border border-[#2d3748]">
                  <table className="w-full text-xs font-mono tabular-nums text-left">
                    <thead className="bg-[#1c2130] text-slate-400 border-b border-[#2d3748]">
                      <tr>
                        <th className="p-3">Date &amp; Time</th>
                        <th className="p-3">Plan</th>
                        <th className="p-3">License Key</th>
                        <th className="p-3">Amount</th>
                        <th className="p-3">Credits</th>
                        <th className="p-3">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#2d3748] bg-[#141820]">
                      {transactions.map((tx) => (
                        <tr
                          key={tx.id}
                          className="hover:bg-[#1c2130]/50 transition-colors"
                        >
                          <td className="p-3 text-slate-300">
                            {new Date(tx.timestamp).toLocaleString()}
                          </td>
                          <td className="p-3 font-semibold text-white">
                            {tx.planName}
                          </td>
                          <td className="p-3 text-amber-300 text-[11px]">
                            {tx.licenseKey || "—"}
                          </td>
                          <td className="p-3 font-semibold text-[#f59e0b]">
                            ₹{tx.amountInr}
                          </td>
                          <td className="p-3 text-emerald-400">
                            +{tx.creditsAdded}
                            {tx.bonusCredits ? ` (incl. +${tx.bonusCredits} ref)` : ""}
                          </td>
                          <td className="p-3 text-emerald-400 font-semibold">
                            {tx.status}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="bg-[#0b0e14] border-t border-[#2d3748] p-4 flex flex-col sm:flex-row justify-between items-center gap-3 text-xs font-mono text-slate-400">
          <div className="flex flex-wrap items-center gap-3">
            <span>Razorpay UPI / Cards · 256-bit SSL</span>
            <span aria-hidden="true" className="text-slate-600">
              ·
            </span>
            <a
              href={b2bWhatsAppUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="text-emerald-400 hover:text-emerald-300 underline transition-colors"
            >
              WhatsApp Lab Sales &amp; Bulk NABL Inquiry
            </a>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="bg-[#232840] hover:bg-[#2d3748] text-white px-5 py-2 rounded-lg font-medium border border-[#2d3748] transition-colors whitespace-nowrap"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
