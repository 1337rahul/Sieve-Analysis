import React, { useEffect, useState } from "react";
import { UserSubscription } from "../types";

interface TrialLeadModalProps {
  isOpen: boolean;
  onClose: () => void;
  incomingReferralCode?: string;
  defaultName?: string;
  defaultOrganization?: string;
  onTrialActivated: (newSub: UserSubscription, message: string) => void;
  onOpenPricing: (initialTab?: "plans" | "license") => void;
}

const SEGMENTS = [
  "Private QC Lab",
  "RMC Batching Plant / NABL Lab",
  "Site / Highway Engineer",
  "Civil Engineering Student / Intern",
];

export default function TrialLeadModal({
  isOpen,
  onClose,
  incomingReferralCode = "",
  defaultName = "",
  defaultOrganization = "",
  onTrialActivated,
  onOpenPricing,
}: TrialLeadModalProps) {
  const [name, setName] = useState(defaultName);
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [organization, setOrganization] = useState(defaultOrganization);
  const [segment, setSegment] = useState(SEGMENTS[0]);
  const [referralCode, setReferralCode] = useState(incomingReferralCode);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [alreadyClaimed, setAlreadyClaimed] = useState(false);

  useEffect(() => {
    if (incomingReferralCode && !referralCode) {
      setReferralCode(incomingReferralCode);
    }
  }, [incomingReferralCode]);

  useEffect(() => {
    if (isOpen) {
      setErrorMessage(null);
      setAlreadyClaimed(false);
      if (!name && defaultName && !defaultName.includes("Demo")) {
        setName(defaultName);
      }
      if (!organization && defaultOrganization && !defaultOrganization.includes("Demo")) {
        setOrganization(defaultOrganization);
      }
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const hasReferral = referralCode.trim().length >= 5;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setAlreadyClaimed(false);

    const digits = phone.replace(/\D/g, "");
    if (name.trim().length < 2) {
      setErrorMessage("Please enter your full name.");
      return;
    }
    if (digits.length < 10) {
      setErrorMessage("Please enter a valid 10-digit WhatsApp / mobile number.");
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setErrorMessage("Please enter a valid email address.");
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await fetch("/api/trial/claim", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          email: email.trim(),
          phone: digits,
          organization: organization.trim(),
          segment,
          referralCode: referralCode.trim().toUpperCase() || undefined,
        }),
      });

      const data = await res.json();

      if (!res.ok || !data.success) {
        if (res.status === 409 || data.alreadyClaimed) {
          setAlreadyClaimed(true);
        }
        throw new Error(data.error || "Could not activate Free Pro Trial.");
      }

      const lic = data.license;
      const newSub: UserSubscription = {
        isPro: true,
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

      onTrialActivated(newSub, data.message || "Free Pro Trial activated!");
      onClose();
    } catch (err: any) {
      setErrorMessage(err.message || "Network error while activating trial.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/80 z-50 flex items-center justify-center p-4 backdrop-blur-sm overflow-y-auto">
      <div className="bg-[#10141d] border border-[#2d3748] rounded-xl max-w-lg w-full shadow-2xl overflow-hidden my-auto">
        {/* Header */}
        <div className="bg-[#0b0e14] border-b border-[#2d3748] px-6 py-4 flex items-start justify-between gap-4">
          <div>
            <p className="text-xs font-mono text-[#f59e0b] mb-1">
              Free Pro Trial · No Card Required
            </p>
            <h2 className="text-lg font-bold text-white tracking-tight">
              Claim {hasReferral ? "5" : "3"} Watermark-Free Pro PDF Reports
            </h2>
            <p className="text-xs text-[#94a3b8] mt-1">
              Test official clean reports, custom lab logos, and signatory stamps on your next sample.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close trial modal"
            className="text-[#94a3b8] hover:text-white p-1.5 rounded hover:bg-[#1c2130] transition-colors text-sm font-mono"
          >
            ✕
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {errorMessage && (
            <div className="p-3 bg-red-950/60 border border-red-500/50 rounded-lg text-xs text-red-200 space-y-2.5">
              <p className="font-mono">{errorMessage}</p>
              {alreadyClaimed && (
                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenPricing("license");
                    }}
                    className="px-3 py-1.5 rounded bg-[#1c2130] hover:bg-[#232840] border border-[#2d3748] text-white text-xs font-medium transition-colors"
                  >
                    Enter Existing Key
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenPricing("plans");
                    }}
                    className="px-3 py-1.5 rounded bg-[#f59e0b] hover:bg-[#d97706] text-black text-xs font-semibold transition-colors"
                  >
                    View ₹99 Starter Pack
                  </button>
                </div>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs text-slate-300 font-medium mb-1.5">
                Full Name <span className="text-[#f59e0b]">*</span>
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Eng. Rajesh Kulkarni"
                className="w-full bg-[#0b0e14] border border-[#2d3748] rounded-lg px-3.5 py-2.5 text-sm text-white placeholder-slate-600 focus:outline-none focus:border-[#f59e0b]"
              />
            </div>

            <div>
              <label className="block text-xs text-slate-300 font-medium mb-1.5">
                WhatsApp / Mobile <span className="text-[#f59e0b]">*</span>
              </label>
              <input
                type="tel"
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="9876543210"
                className="w-full bg-[#0b0e14] border border-[#2d3748] rounded-lg px-3.5 py-2.5 text-sm font-mono tabular-nums text-white placeholder-slate-600 focus:outline-none focus:border-[#f59e0b]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs text-slate-300 font-medium mb-1.5">
                Email Address <span className="text-[#f59e0b]">*</span>
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="qc@yourlab.com"
                className="w-full bg-[#0b0e14] border border-[#2d3748] rounded-lg px-3.5 py-2.5 text-sm text-white placeholder-slate-600 focus:outline-none focus:border-[#f59e0b]"
              />
            </div>

            <div>
              <label className="block text-xs text-slate-300 font-medium mb-1.5">
                Role / Segment
              </label>
              <select
                value={segment}
                onChange={(e) => setSegment(e.target.value)}
                className="w-full bg-[#0b0e14] border border-[#2d3748] rounded-lg px-3 py-2.5 text-sm text-white focus:outline-none focus:border-[#f59e0b]"
              >
                {SEGMENTS.map((seg) => (
                  <option key={seg} value={seg}>
                    {seg}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs text-slate-300 font-medium mb-1.5">
                Lab / Company / College
              </label>
              <input
                type="text"
                value={organization}
                onChange={(e) => setOrganization(e.target.value)}
                placeholder="Optional"
                className="w-full bg-[#0b0e14] border border-[#2d3748] rounded-lg px-3.5 py-2.5 text-sm text-white placeholder-slate-600 focus:outline-none focus:border-[#f59e0b]"
              />
            </div>

            <div>
              <label className="block text-xs text-slate-300 font-medium mb-1.5">
                Referral Code (Optional)
              </label>
              <input
                type="text"
                value={referralCode}
                onChange={(e) => setReferralCode(e.target.value.toUpperCase())}
                placeholder="SIEVE-XXXX (+2 Bonus)"
                className="w-full bg-[#0b0e14] border border-[#2d3748] rounded-lg px-3.5 py-2.5 text-sm font-mono uppercase text-amber-300 placeholder-slate-600 focus:outline-none focus:border-[#f59e0b]"
              />
            </div>
          </div>

          <div className="pt-2 border-t border-[#2d3748] flex flex-col sm:flex-row items-center justify-between gap-3">
            <p className="text-xs text-[#94a3b8]">
              Instant activation · Includes your personal referral code to earn more free credits.
            </p>
            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full sm:w-auto px-5 py-2.5 rounded-lg bg-[#f59e0b] hover:bg-[#d97706] disabled:opacity-60 text-black font-semibold text-sm transition-colors whitespace-nowrap shrink-0"
            >
              {isSubmitting ? "Activating Trial..." : "Unlock Free Pro Trial"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
