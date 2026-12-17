import { CalculatedSieveRow, TestDetails } from "../types";
import { classifyFM } from "./calculations";

export const PUBLIC_APP_URL = "https://sieveanalysis.rahulbevinagidad.com";

export function buildReferralUrl(referralCode?: string): string {
  const base = PUBLIC_APP_URL;
  if (!referralCode || !referralCode.trim()) return base;
  return `${base}/?ref=${encodeURIComponent(referralCode.trim().toUpperCase())}`;
}

export function getSupportWhatsAppNumber(): string {
  const raw = (import.meta as any).env?.VITE_SUPPORT_WHATSAPP || "";
  return String(raw).replace(/\D/g, "");
}

export function buildWhatsAppSupportUrl(customMessage?: string): string {
  const phone = getSupportWhatsAppNumber();
  const message =
    customMessage ||
    "Hi, I am interested in IS Sieve Analysis Pro / NABL Lab licensing for our testing laboratory. Please share details.";
  const encoded = encodeURIComponent(message);
  if (phone.length >= 10) {
    return `https://wa.me/${phone}?text=${encoded}`;
  }
  return `https://wa.me/?text=${encoded}`;
}

export function buildWhatsAppReferralInviteUrl(referralCode: string): string {
  const shareUrl = buildReferralUrl(referralCode);
  const message = [
    "IS 2386 & IS 383:2016 Sieve Analysis Calculator + PDF Report Generator",
    "",
    "Run instant Fine & Coarse Aggregate grading checks, Fineness Modulus, and PSD curves online.",
    `Use my invite link to unlock 5 FREE watermark-free Pro PDF reports (2 bonus reports):`,
    shareUrl,
    `Referral Code: ${referralCode}`,
  ].join("\n");
  return `https://wa.me/?text=${encodeURIComponent(message)}`;
}

export function buildWhatsAppReportShareUrl(params: {
  details: TestDetails;
  overallResult: string;
  fm: number;
  totalRetained: number;
  diffPercent: number;
  calculatedRows: CalculatedSieveRow[];
  referralCode?: string;
}): string {
  const { details, overallResult, fm, totalRetained, diffPercent, referralCode } = params;
  const isFine = details.aggregateType.includes("Fine Aggregate");
  const shareLink = buildReferralUrl(referralCode);

  const lines = [
    "*IS SIEVE ANALYSIS SUMMARY (IS 2386 / IS 383:2016)*",
    `Project: ${details.projectName || "Aggregate Gradation Test"}`,
    details.sampleRef ? `Sample Ref: ${details.sampleRef}` : null,
    details.labAgency ? `Lab / Agency: ${details.labAgency}` : null,
    `Material: ${details.aggregateType}`,
    `Date: ${details.dateOfTesting || "-"}`,
    "",
    `Result: *${overallResult}*`,
    `Sample Weight: ${details.sampleWeight} g | Retained: ${totalRetained.toFixed(1)} g (Diff: ${diffPercent.toFixed(2)}%)`,
    isFine ? `Fineness Modulus (FM): ${fm.toFixed(2)} (${classifyFM(fm)})` : null,
    "",
    `Generated with IS Sieve Analysis Suite: ${shareLink}`,
  ].filter(Boolean);

  return `https://wa.me/?text=${encodeURIComponent(lines.join("\n"))}`;
}
