import express from "express";
import path from "path";
import fs from "fs";
import crypto from "crypto";
import dotenv from "dotenv";
import Razorpay from "razorpay";
import { createServer as createViteServer } from "vite";

dotenv.config();

const PORT = 3000;
const CANONICAL_URL =
  process.env.CANONICAL_APP_URL || "https://sieveanalysis.rahulbevinagidad.com";

// Persistent on-disk storage paths
const DATA_DIR = path.join(process.cwd(), "data");
const LICENSES_FILE = path.join(DATA_DIR, "licenses.json");
const LEADS_FILE = path.join(DATA_DIR, "leads.json");

const MAX_TRIAL_REFERRAL_BONUSES = 5;
const TRIAL_BASE_CREDITS = 3;
const TRIAL_REFERRED_BONUS = 2;
const REFERRER_TRIAL_BONUS = 2;
const REFERRER_PAID_BONUS = 10;

interface ReferralStats {
  trialReferralsCount: number;
  paidReferralsCount: number;
  bonusCreditsEarned: number;
}

interface CustomerContact {
  name?: string;
  email?: string;
  phone?: string;
  organization?: string;
  segment?: string;
}

interface LicenseRecord {
  key: string;
  planId: string;
  planName: string;
  totalCredits: number;
  creditsRemaining: number;
  referralCode: string;
  referredByCode?: string;
  referralStats: ReferralStats;
  customer?: CustomerContact;
  createdAt: string;
  lastUsedAt?: string;
  paymentId?: string;
  orderId?: string;
  status: "ACTIVE" | "EXHAUSTED" | "REVOKED";
  history?: Array<{ timestamp: string; note: string; remainingAfter: number }>;
}

interface LeadRecord {
  id: string;
  name: string;
  email: string;
  phone: string;
  organization: string;
  segment: string;
  referredByCode?: string;
  issuedTrialKey: string;
  createdAt: string;
}

// In-memory caches synced with disk
let licensesCache: Record<string, LicenseRecord> = {};
let leadsCache: LeadRecord[] = [];

function normalizePhone(raw: string): string {
  const digits = (raw || "").replace(/\D/g, "");
  if (digits.length > 10 && digits.startsWith("91")) {
    return digits.slice(-10);
  }
  return digits;
}

function normalizeEmail(raw: string): string {
  return (raw || "").trim().toLowerCase();
}

function generateReferralCode(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  for (let attempt = 0; attempt < 25; attempt++) {
    let suffix = "";
    const bytes = crypto.randomBytes(4);
    for (let i = 0; i < 4; i++) {
      suffix += alphabet[bytes[i] % alphabet.length];
    }
    const candidate = `SIEVE-${suffix}`;
    const exists = Object.values(licensesCache).some(
      (lic) => lic.referralCode === candidate
    );
    if (!exists) return candidate;
  }
  return `SIEVE-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
}

function generateLicenseKey(planId: string): string {
  const prefixMap: Record<string, string> = {
    trial: "TRIAL",
    starter: "STRT",
    silver: "SLVR",
    gold: "GOLD",
    platinum: "PLAT",
  };
  const prefix = prefixMap[planId] || "PRO";
  const part1 = crypto.randomBytes(2).toString("hex").toUpperCase();
  const part2 = crypto.randomBytes(2).toString("hex").toUpperCase();
  const checksum = crypto.randomBytes(2).toString("hex").toUpperCase();
  return `SIEVE-${prefix}-${part1}-${part2}-${checksum}`;
}

function findLicenseByReferralCode(code?: string): LicenseRecord | undefined {
  if (!code || typeof code !== "string") return undefined;
  const normalized = code.trim().toUpperCase();
  if (!normalized) return undefined;
  return Object.values(licensesCache).find(
    (lic) => lic.referralCode === normalized && lic.status !== "REVOKED"
  );
}

function initDataStores() {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }

    if (fs.existsSync(LICENSES_FILE)) {
      const data = fs.readFileSync(LICENSES_FILE, "utf-8");
      const parsed = JSON.parse(data || "{}");
      let needsSave = false;
      for (const [k, rec] of Object.entries<any>(parsed)) {
        if (!rec.referralCode) {
          rec.referralCode = generateReferralCode();
          needsSave = true;
        }
        if (!rec.referralStats) {
          rec.referralStats = {
            trialReferralsCount: 0,
            paidReferralsCount: 0,
            bonusCreditsEarned: 0,
          };
          needsSave = true;
        }
        licensesCache[k] = rec as LicenseRecord;
      }
      if (needsSave) saveLicenses();
    } else {
      licensesCache = {};
      fs.writeFileSync(LICENSES_FILE, JSON.stringify(licensesCache, null, 2), "utf-8");
    }

    if (fs.existsSync(LEADS_FILE)) {
      const leadRaw = fs.readFileSync(LEADS_FILE, "utf-8");
      leadsCache = JSON.parse(leadRaw || "[]");
    } else {
      leadsCache = [];
      fs.writeFileSync(LEADS_FILE, JSON.stringify(leadsCache, null, 2), "utf-8");
    }
  } catch (err) {
    console.error("Error initializing data stores:", err);
  }
}

function saveLicenses() {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(LICENSES_FILE, JSON.stringify(licensesCache, null, 2), "utf-8");
  } catch (err) {
    console.error("Error saving licenses to disk:", err);
  }
}

function saveLeads() {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(LEADS_FILE, JSON.stringify(leadsCache, null, 2), "utf-8");
  } catch (err) {
    console.error("Error saving leads to disk:", err);
  }
}

initDataStores();

// Strict environment-based Razorpay initialization (no hardcoded secrets)
const getRazorpayInstance = () => {
  const key_id = (process.env.RAZORPAY_KEY_ID || "").trim();
  const key_secret = (process.env.RAZORPAY_KEY_SECRET || "").trim();

  if (!key_id || !key_secret) {
    const err = new Error(
      "Razorpay credentials (RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET) are not configured on the server."
    ) as Error & { statusCode?: number };
    err.statusCode = 401;
    throw err;
  }

  return new Razorpay({
    key_id,
    key_secret,
  });
};

export const PLANS = [
  {
    id: "starter",
    name: "Starter Pack",
    subheading: "Students, Interns & Site Engineers",
    priceInr: 99,
    amountPaise: 9900,
    credits: 10,
    period: "pack",
    perReportText: "₹9.90 / report",
    badge: "QUICK START",
    highlight: false,
    color: "from-emerald-400 to-emerald-200",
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
    badge: "CONSULTANT",
    highlight: false,
    color: "from-slate-400 to-slate-200",
    features: [
      "60 Clean Pro PDF Reports",
      "100% Watermark-Free Output",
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
    badge: "MOST POPULAR",
    highlight: true,
    color: "from-amber-400 to-amber-200",
    features: [
      "150 Clean Pro PDF Reports",
      "Custom Lab Logo & Official Letterhead",
      "Authorized Signatory Name & Designation",
      "Grading Comparison & Non-Conformance Alerts",
      "Priority WhatsApp & Technical Support",
    ],
  },
  {
    id: "platinum",
    name: "Platinum RMC",
    subheading: "High-Volume RMC Plants & NABL Labs",
    priceInr: 2999,
    amountPaise: 299900,
    credits: 600,
    period: "pack",
    perReportText: "₹4.99 / report",
    badge: "BEST VALUE",
    highlight: false,
    color: "from-cyan-400 to-blue-300",
    features: [
      "600 Clean Pro PDF Reports (Lowest Cost)",
      "All Gold Lab Custom Branding Features",
      "NABL Accreditation Details Ready in PDF",
      "Multi-Engineer Team License Access",
      "Dedicated Priority WhatsApp Lab Support",
    ],
  },
];

function serializeLicense(record: LicenseRecord) {
  const isExhausted = record.creditsRemaining <= 0;
  return {
    key: record.key,
    planId: record.planId,
    planName: record.planName,
    totalCredits: record.totalCredits,
    creditsRemaining: record.creditsRemaining,
    referralCode: record.referralCode,
    referredByCode: record.referredByCode,
    referralStats: record.referralStats || {
      trialReferralsCount: 0,
      paidReferralsCount: 0,
      bonusCreditsEarned: 0,
    },
    customer: record.customer,
    status: isExhausted ? "EXHAUSTED" : record.status,
    createdAt: record.createdAt,
    lastUsedAt: record.lastUsedAt,
  };
}

async function startServer() {
  const app = express();
  app.use(express.json());

  // --- SEO Crawler Endpoints ---
  app.get("/robots.txt", (_req, res) => {
    res.type("text/plain").send(
      [
        "User-agent: *",
        "Allow: /",
        "Disallow: /api/",
        `Sitemap: ${CANONICAL_URL.replace(/\/$/, "")}/sitemap.xml`,
      ].join("\n")
    );
  });

  app.get("/sitemap.xml", (_req, res) => {
    const base = CANONICAL_URL.replace(/\/$/, "");
    const today = new Date().toISOString().split("T")[0];
    res.type("application/xml").send(`<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url>
    <loc>${base}/</loc>
    <lastmod>${today}</lastmod>
    <changefreq>weekly</changefreq>
    <priority>1.0</priority>
  </url>
</urlset>`);
  });

  // --- API Endpoints ---

  // 1. Health check
  app.get("/api/health", (_req, res) => {
    res.json({ status: "ok", timestamp: new Date().toISOString() });
  });

  // 2. Get available subscription plans
  app.get("/api/plans", (_req, res) => {
    res.json({ success: true, plans: PLANS });
  });

  // 3. Get Public Razorpay Key ID (never exposes KEY_SECRET)
  app.get("/api/config/razorpay-key", (_req, res) => {
    const key_id = (
      process.env.RAZORPAY_KEY_ID ||
      process.env.VITE_RAZORPAY_KEY_ID ||
      ""
    ).trim();

    if (!key_id) {
      return res.status(500).json({
        error: "Razorpay Key ID is not configured on the server.",
      });
    }

    return res.json({ key_id });
  });

  // 4. Validate Referral Code
  app.get("/api/referral/validate", (req, res) => {
    const rawCode = String(req.query.code || "").trim().toUpperCase();
    if (!rawCode) {
      return res.status(400).json({ valid: false, error: "Referral code is empty." });
    }
    const referrer = findLicenseByReferralCode(rawCode);
    if (!referrer) {
      return res.json({ valid: false, error: "Referral code not found." });
    }
    return res.json({
      valid: true,
      code: referrer.referralCode,
      planName: referrer.planName,
      trialBonus: TRIAL_REFERRED_BONUS,
      purchaseBonusPercent: 10,
    });
  });

  // 5. Claim 3 Free Pro Watermark-Free Trial Reports (Lead Capture + Deduplication)
  app.post("/api/trial/claim", (req, res) => {
    try {
      const { name, email, phone, organization, segment, referralCode } = req.body || {};

      const cleanName = String(name || "").trim();
      const cleanEmail = normalizeEmail(String(email || ""));
      const cleanPhone = normalizePhone(String(phone || ""));
      const cleanOrg = String(organization || "").trim();
      const cleanSegment = String(segment || "QC Lab / Engineer").trim();
      const cleanRef = String(referralCode || "").trim().toUpperCase();

      if (!cleanName || cleanName.length < 2) {
        return res.status(400).json({
          success: false,
          error: "Please enter your full name.",
        });
      }

      if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        return res.status(400).json({
          success: false,
          error: "Please enter a valid email address.",
        });
      }

      if (!cleanPhone || cleanPhone.length < 10) {
        return res.status(400).json({
          success: false,
          error: "Please enter a valid 10-digit WhatsApp / mobile number.",
        });
      }

      // Deduplicate by email or phone
      const existingLead = leadsCache.find(
        (l) => l.email === cleanEmail || l.phone === cleanPhone
      );

      if (existingLead) {
        return res.status(409).json({
          success: false,
          alreadyClaimed: true,
          error:
            "A Free Pro Trial has already been claimed with this email or WhatsApp number. Enter your existing trial key or grab the ₹99 Starter Pack for 10 clean reports.",
        });
      }

      // Check referral code if supplied
      const referrer = findLicenseByReferralCode(cleanRef);
      const grantedCredits = referrer
        ? TRIAL_BASE_CREDITS + TRIAL_REFERRED_BONUS
        : TRIAL_BASE_CREDITS;

      const trialKey = generateLicenseKey("trial");
      const ownReferralCode = generateReferralCode();
      const now = new Date().toISOString();

      const licenseRecord: LicenseRecord = {
        key: trialKey,
        planId: "trial",
        planName: "Pro Trial",
        totalCredits: grantedCredits,
        creditsRemaining: grantedCredits,
        referralCode: ownReferralCode,
        referredByCode: referrer ? referrer.referralCode : undefined,
        referralStats: {
          trialReferralsCount: 0,
          paidReferralsCount: 0,
          bonusCreditsEarned: 0,
        },
        customer: {
          name: cleanName,
          email: cleanEmail,
          phone: cleanPhone,
          organization: cleanOrg || undefined,
          segment: cleanSegment,
        },
        createdAt: now,
        status: "ACTIVE",
        history: [
          {
            timestamp: now,
            note: referrer
              ? `Free Pro Trial claimed (+${TRIAL_REFERRED_BONUS} referral bonus via ${referrer.referralCode})`
              : "Free Pro Trial claimed (3 watermark-free reports)",
            remainingAfter: grantedCredits,
          },
        ],
      };

      licensesCache[trialKey] = licenseRecord;

      // Credit referrer (with anti-abuse cap on free trial referrals)
      let referrerRewarded = false;
      if (referrer) {
        if (!referrer.referralStats) {
          referrer.referralStats = {
            trialReferralsCount: 0,
            paidReferralsCount: 0,
            bonusCreditsEarned: 0,
          };
        }
        if (referrer.referralStats.trialReferralsCount < MAX_TRIAL_REFERRAL_BONUSES) {
          referrer.creditsRemaining += REFERRER_TRIAL_BONUS;
          referrer.totalCredits += REFERRER_TRIAL_BONUS;
          referrer.referralStats.trialReferralsCount += 1;
          referrer.referralStats.bonusCreditsEarned += REFERRER_TRIAL_BONUS;
          if (referrer.status === "EXHAUSTED" && referrer.creditsRemaining > 0) {
            referrer.status = "ACTIVE";
          }
          if (!referrer.history) referrer.history = [];
          referrer.history.push({
            timestamp: now,
            note: `Referral reward: +${REFERRER_TRIAL_BONUS} credits (colleague trial signup)`,
            remainingAfter: referrer.creditsRemaining,
          });
          referrerRewarded = true;
        }
      }

      const leadRecord: LeadRecord = {
        id: `lead_${Date.now().toString(36)}_${crypto.randomBytes(2).toString("hex")}`,
        name: cleanName,
        email: cleanEmail,
        phone: cleanPhone,
        organization: cleanOrg,
        segment: cleanSegment,
        referredByCode: referrer ? referrer.referralCode : undefined,
        issuedTrialKey: trialKey,
        createdAt: now,
      };

      leadsCache.unshift(leadRecord);
      saveLicenses();
      saveLeads();

      return res.json({
        success: true,
        message: referrer
          ? `Pro Trial unlocked with ${grantedCredits} watermark-free reports (includes +${TRIAL_REFERRED_BONUS} referral bonus)!`
          : `Pro Trial unlocked with ${grantedCredits} watermark-free reports!`,
        licenseKey: trialKey,
        referralCode: ownReferralCode,
        referralApplied: Boolean(referrer),
        referrerRewarded,
        license: serializeLicense(licenseRecord),
      });
    } catch (err: any) {
      console.error("Trial claim error:", err);
      return res.status(500).json({
        success: false,
        error: err.message || "Failed to activate free trial.",
      });
    }
  });

  // 6. Create Razorpay Order
  app.post("/api/create-order", async (req, res) => {
    try {
      const {
        planId,
        amount,
        currency,
        receipt: requestedReceipt,
        customReceipt,
        referralCode,
        customer,
      } = req.body || {};
      const selectedPlan = PLANS.find((p) => p.id === planId);

      // Amount in paise (server-authoritative when a known planId is selected)
      const rawAmount = selectedPlan ? selectedPlan.amountPaise : Number(amount);

      if (!Number.isFinite(rawAmount) || rawAmount < 100) {
        return res.status(400).json({
          error: "Invalid amount. Minimum transaction amount is 100 paise (₹1.00).",
        });
      }

      const razorpay = getRazorpayInstance();
      const receipt =
        String(customReceipt || requestedReceipt || "").trim() ||
        `rcpt_${selectedPlan ? selectedPlan.id : "plan"}_${Date.now().toString().slice(-8)}`;

      const cleanRef = String(referralCode || "").trim().toUpperCase();
      const orderCurrency = String(currency || "INR").trim().toUpperCase();

      const options = {
        amount: Math.round(rawAmount),
        currency: orderCurrency,
        receipt: receipt.slice(0, 40),
        notes: {
          planId: selectedPlan ? selectedPlan.id : "custom",
          planName: selectedPlan ? selectedPlan.name : "Custom Plan",
          credits: selectedPlan ? selectedPlan.credits : 0,
          referralCode: cleanRef || "",
          customerEmail: customer?.email || "",
          customerPhone: customer?.phone || "",
        },
      };

      const order = await razorpay.orders.create(options);

      return res.json({
        order_id: order.id,
        id: order.id,
        amount: order.amount,
        currency: order.currency,
        planId: selectedPlan?.id || "custom",
        planName: selectedPlan?.name || "Custom Plan",
        credits: selectedPlan?.credits || 10,
      });
    } catch (error: any) {
      const statusCode = error?.statusCode || error?.status;
      const apiDesc =
        error?.error?.description || error?.message || "Failed to initiate Razorpay order";
      console.error("Razorpay order creation error:", apiDesc);

      if (
        statusCode === 401 ||
        String(apiDesc).toLowerCase().includes("authentication failed")
      ) {
        return res.status(401).json({
          error: "Razorpay authentication failed. Please verify RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET.",
        });
      }

      return res.status(500).json({
        error: apiDesc,
      });
    }
  });

  // 7. Verify Razorpay Payment Signature, Issue License Key & Apply Referral Bonuses
  app.post("/api/verify-payment", (req, res) => {
    try {
      const {
        razorpay_order_id,
        razorpay_payment_id,
        razorpay_signature,
        planId,
        referralCode,
        currentLicenseKey,
        customer,
      } = req.body;

      if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
        return res.status(400).json({
          success: false,
          error: "Missing required payment verification parameters (order_id, payment_id, signature).",
        });
      }

      const key_secret = (process.env.RAZORPAY_KEY_SECRET || "").trim();
      if (!key_secret) {
        return res.status(500).json({
          success: false,
          error: "Razorpay Key Secret is not configured on the server.",
        });
      }

      const generatedSignature = crypto
        .createHmac("sha256", key_secret)
        .update(`${razorpay_order_id}|${razorpay_payment_id}`)
        .digest("hex");

      const sigA = Buffer.from(generatedSignature, "utf-8");
      const sigB = Buffer.from(String(razorpay_signature), "utf-8");
      const isSignatureValid =
        sigA.length === sigB.length && crypto.timingSafeEqual(sigA, sigB);

      if (!isSignatureValid) {
        console.warn(`Payment signature mismatch for Order: ${razorpay_order_id}, Payment: ${razorpay_payment_id}`);
        return res.status(400).json({
          success: false,
          error: "Payment signature verification failed. Invalid signature.",
        });
      }

      const plan = PLANS.find((p) => p.id === planId) || PLANS[0];
      const cleanRef = String(referralCode || "").trim().toUpperCase();
      const referrer = findLicenseByReferralCode(cleanRef);

      // Prevent self-referral if the buyer already holds the referrer license
      const existingBuyerLicense = currentLicenseKey
        ? licensesCache[String(currentLicenseKey).trim().toUpperCase()]
        : undefined;
      const validReferrer =
        referrer && (!existingBuyerLicense || referrer.key !== existingBuyerLicense.key)
          ? referrer
          : undefined;

      const buyerBonusCredits = validReferrer
        ? Math.max(2, Math.round(plan.credits * 0.1))
        : 0;
      const totalCreditsIssued = plan.credits + buyerBonusCredits;

      const newLicenseKey = generateLicenseKey(plan.id);
      const ownReferralCode = generateReferralCode();
      const now = new Date().toISOString();

      const licenseRecord: LicenseRecord = {
        key: newLicenseKey,
        planId: plan.id,
        planName: plan.name,
        totalCredits: totalCreditsIssued,
        creditsRemaining: totalCreditsIssued,
        referralCode: ownReferralCode,
        referredByCode: validReferrer ? validReferrer.referralCode : undefined,
        referralStats: {
          trialReferralsCount: 0,
          paidReferralsCount: 0,
          bonusCreditsEarned: 0,
        },
        customer: customer
          ? {
              name: customer.name ? String(customer.name).trim() : undefined,
              email: customer.email ? normalizeEmail(String(customer.email)) : undefined,
              phone: customer.phone ? normalizePhone(String(customer.phone)) : undefined,
              organization: customer.organization
                ? String(customer.organization).trim()
                : undefined,
            }
          : undefined,
        createdAt: now,
        paymentId: razorpay_payment_id,
        orderId: razorpay_order_id,
        status: "ACTIVE",
        history: [
          {
            timestamp: now,
            note: validReferrer
              ? `Purchased ${plan.name} (${plan.credits} + ${buyerBonusCredits} referral bonus via ${validReferrer.referralCode})`
              : `License created upon payment (Order: ${razorpay_order_id})`,
            remainingAfter: totalCreditsIssued,
          },
        ],
      };

      licensesCache[newLicenseKey] = licenseRecord;

      // Credit referrer +10 bonus credits on paid conversion (uncapped)
      if (validReferrer) {
        if (!validReferrer.referralStats) {
          validReferrer.referralStats = {
            trialReferralsCount: 0,
            paidReferralsCount: 0,
            bonusCreditsEarned: 0,
          };
        }
        validReferrer.creditsRemaining += REFERRER_PAID_BONUS;
        validReferrer.totalCredits += REFERRER_PAID_BONUS;
        validReferrer.referralStats.paidReferralsCount += 1;
        validReferrer.referralStats.bonusCreditsEarned += REFERRER_PAID_BONUS;
        if (validReferrer.status === "EXHAUSTED" && validReferrer.creditsRemaining > 0) {
          validReferrer.status = "ACTIVE";
        }
        if (!validReferrer.history) validReferrer.history = [];
        validReferrer.history.push({
          timestamp: now,
          note: `Paid referral reward: +${REFERRER_PAID_BONUS} credits (${plan.name} purchase)`,
          remainingAfter: validReferrer.creditsRemaining,
        });
      }

      saveLicenses();

      return res.json({
        success: true,
        message: validReferrer
          ? `Payment verified! Issued ${totalCreditsIssued} credits (includes +${buyerBonusCredits} referral bonus).`
          : "Payment verified successfully and License Key issued",
        order_id: razorpay_order_id,
        payment_id: razorpay_payment_id,
        licenseKey: newLicenseKey,
        referralCode: ownReferralCode,
        bonusCredits: buyerBonusCredits,
        license: serializeLicense(licenseRecord),
        planId: plan.id,
        planName: plan.name,
        credits: totalCreditsIssued,
        timestamp: now,
      });
    } catch (error: any) {
      console.error("Error verifying payment signature:", error);
      return res.status(500).json({
        success: false,
        error: error.message || "Internal server error during payment verification",
      });
    }
  });

  // 8. Verify License Key Balance, Validity & Live Referral Stats
  app.post("/api/license/verify", (req, res) => {
    try {
      const { licenseKey } = req.body;
      if (!licenseKey || typeof licenseKey !== "string") {
        return res.status(400).json({
          success: false,
          error: "Please provide a valid License Key.",
        });
      }

      const normalizedKey = licenseKey.trim().toUpperCase();
      const record = licensesCache[normalizedKey];

      if (!record) {
        return res.status(404).json({
          success: false,
          valid: false,
          error: "License Key not found. Please double-check your key or purchase a pack.",
        });
      }

      if (record.status === "REVOKED") {
        return res.status(403).json({
          success: false,
          valid: false,
          error: "This License Key has been revoked. Please contact support.",
        });
      }

      return res.json({
        success: true,
        valid: true,
        license: serializeLicense(record),
      });
    } catch (err: any) {
      return res.status(500).json({
        success: false,
        error: err.message || "Failed to verify license key",
      });
    }
  });

  // 9. Consume 1 Credit from License Key (Server-authoritative for PDF export)
  app.post("/api/license/consume", (req, res) => {
    try {
      const { licenseKey, testInfo } = req.body;
      if (!licenseKey || typeof licenseKey !== "string") {
        return res.status(400).json({
          success: false,
          error: "License Key is required to export a Pro report.",
        });
      }

      const normalizedKey = licenseKey.trim().toUpperCase();
      const record = licensesCache[normalizedKey];

      if (!record) {
        return res.status(404).json({
          success: false,
          error: "Invalid License Key. Could not authenticate Pro export.",
        });
      }

      if (record.status === "REVOKED") {
        return res.status(403).json({
          success: false,
          error: "This License Key is revoked.",
        });
      }

      if (record.creditsRemaining <= 0) {
        record.status = "EXHAUSTED";
        saveLicenses();
        return res.status(400).json({
          success: false,
          error: "License Quota Exhausted! You have 0 report credits remaining. Please renew or purchase a new pack.",
          creditsRemaining: 0,
          status: "EXHAUSTED",
        });
      }

      // Deduct 1 credit
      record.creditsRemaining -= 1;
      record.lastUsedAt = new Date().toISOString();
      if (record.creditsRemaining === 0) {
        record.status = "EXHAUSTED";
      }

      if (!record.history) record.history = [];
      record.history.push({
        timestamp: new Date().toISOString(),
        note: `Generated PDF report: ${testInfo?.projectName || "Aggregate Test"}`,
        remainingAfter: record.creditsRemaining,
      });

      saveLicenses();

      return res.json({
        success: true,
        message: "1 report credit consumed successfully",
        creditsRemaining: record.creditsRemaining,
        totalCredits: record.totalCredits,
        planId: record.planId,
        planName: record.planName,
        referralCode: record.referralCode,
        referralStats: record.referralStats,
        isPro: record.creditsRemaining > 0,
        status: record.status,
      });
    } catch (err: any) {
      return res.status(500).json({
        success: false,
        error: err.message || "Failed to consume report credit",
      });
    }
  });

  // 10. Protected Admin Lead Export (CSV or JSON) for WhatsApp Follow-Up
  app.get("/api/admin/leads", (req, res) => {
    const adminSecret = process.env.ADMIN_LEADS_SECRET;
    if (!adminSecret) {
      return res.status(503).json({
        error: "ADMIN_LEADS_SECRET is not configured on the server.",
      });
    }

    const providedSecret = String(
      req.headers["x-admin-secret"] || req.query.secret || ""
    );

    const a = Buffer.from(adminSecret, "utf-8");
    const b = Buffer.from(providedSecret, "utf-8");
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return res.status(401).json({ error: "Unauthorized" });
    }

    if (req.query.format === "csv") {
      const header = "CreatedAt,Name,Phone,Email,Organization,Segment,ReferredBy,TrialKey";
      const rows = leadsCache.map((l) =>
        [
          l.createdAt,
          l.name,
          l.phone,
          l.email,
          l.organization,
          l.segment,
          l.referredByCode || "",
          l.issuedTrialKey,
        ]
          .map((val) => `"${String(val || "").replace(/"/g, '""')}"`)
          .join(",")
      );
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader("Content-Disposition", "attachment; filename=sieve_leads.csv");
      return res.send([header, ...rows].join("\n"));
    }

    return res.json({
      success: true,
      count: leadsCache.length,
      leads: leadsCache,
    });
  });

  // --- Vite Dev & Production Middleware ---
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Sieve Analysis Server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
