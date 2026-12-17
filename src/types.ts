export type AggregateType =
  | "Fine Aggregate (Natural Sand)"
  | "Fine Aggregate (Manufactured / Crushed Sand)"
  | "Coarse Aggregate – 10 mm Nominal Size"
  | "Coarse Aggregate – 20 mm Nominal Size"
  | "Coarse Aggregate – 40 mm Nominal Size"
  | "All-In Aggregate – 20 mm"
  | "All-In Aggregate – 40 mm";

export type AggregateImportCode =
  | "fine_natural"
  | "fine_crushed"
  | "coarse_10"
  | "coarse_20"
  | "coarse_40"
  | "all_in_20"
  | "all_in_40";

export type SieveId = string;

export interface SieveDataEntry {
  sieveId?: SieveId;
  sieveSize: number | "pan";
  weightRetained: number | null;
  rawInput?: string;
}

export interface TestDetails {
  projectName: string;
  labAgency: string;
  sourceLocation: string;
  sampleRef: string;
  dateOfTesting: string;
  testedBy: string;
  checkedBy: string;
  aggregateType: AggregateType;
  sampleWeight: number | null;
  sampleWeightRaw?: string;
  targetProfileId?: string | null;
  specialNotes?: string;
  labLogo?: string; // Base64 data URL for custom lab branding (Pro perk)
  signatoryName?: string; // Authorized signatory name (Pro perk)
  signatoryDesignation?: string; // Signatory designation/title (Pro perk)
  isDemo?: boolean;
  demoKind?: "FA" | "CA" | null;
  demoEdited?: boolean;
}

export type RuleVerificationState =
  | "provisional_unverified"
  | "verified"
  | "rules_unavailable"
  | "test_only";

export type DecisionRoundingMode = "unrounded" | "half_up_1dp" | "half_up_integer";

export interface ProfileExceptionRule {
  sieveId: string;
  appliesToAggregateTypes: AggregateType[];
  adjustedLimit: [number, number];
  description: string;
  verificationState: RuleVerificationState;
}

export interface RuleProfile {
  id: string;
  name: string;
  standard: string;
  edition: string;
  clauseOrTable: string;
  aggregateTypes: AggregateType[];
  nominalSizeMm: number | null;
  units: "% passing";
  ruleVersion: string;
  verificationState: RuleVerificationState;
  limitsBySieve: Record<string, [number, number] | null>;
  exceptions: ProfileExceptionRule[];
  needsReviewNotes: string[];
}

export interface CalculatedSieveRow {
  sieveId: string;
  sieveSize: number | "pan";
  label: string;
  isPan: boolean;
  weightRetained: number | null;
  rawInput: string;
  percentRetained: number | null;
  cumulativeWeight: number | null;
  cumulativePercentRetained: number | null;
  cumulativePercentPassing: number | null;
  rowError: string | null;
}

export type MassDirection = "balanced" | "shortfall" | "excess" | "unavailable";

export type MassBalanceStatus = "ok" | "caution" | "blocking_error" | "invalid";

export interface MassReconciliation {
  originalMassG: number | null;
  recoveredMassG: number | null;
  signedDiffG: number | null;
  absDiffG: number | null;
  absDiffPercent: number | null;
  direction: MassDirection;
  status: MassBalanceStatus;
  minimumSampleMassG: number;
  minimumMassSourceNote: string;
  isBelowMinimumMass: boolean;
  extraPrecisionRecommended: boolean;
  cautionThresholdPercent: number;
  blockingThresholdPercent: number;
}

export interface FinenessModulusResult {
  applicable: boolean;
  value: number | null;
  sumCumulativeRetained: number | null;
  includedSieveIds: string[];
  classification: string;
  note: string;
}

export type SieveComparisonStatus =
  | "pass"
  | "fail"
  | "no_limit"
  | "unassessed"
  | "rules_unavailable";

export interface SieveComparisonDetail {
  sieveId: string;
  sieveSize: number;
  label: string;
  measuredPassing: number | null;
  baseLimit: [number, number] | null;
  effectiveLimit: [number, number] | null;
  status: SieveComparisonStatus;
  deviationPp: number | null;
  outOfRangeSide: "below" | "above" | null;
  exceptionNote: string | null;
}

export interface ProfileComparison {
  profileId: string;
  profileName: string;
  standard: string;
  edition: string;
  clauseOrTable: string;
  verificationState: RuleVerificationState;
  ruleVersion: string;
  assessedSieveCount: number;
  passedSieveCount: number;
  failedSieveCount: number;
  isBasePassing: boolean | null;
  isExceptionAdjustedPassing: boolean | null;
  hasProvisionalToleranceNote: boolean;
  provisionalToleranceDetails: string | null;
  sieveDetails: Record<string, SieveComparisonDetail>;
  exceptionsList: Array<{
    sieveId: string;
    label: string;
    measuredPassing: number;
    limit: [number, number];
    deviationPp: number;
    side: "below" | "above";
  }>;
}

export type QualityStatus =
  | "Within grading limits"
  | "Outside grading limits"
  | "Incomplete"
  | "Check mass balance"
  | "Invalid test"
  | "Rules unverified";

export interface ValidationIssue {
  code: string;
  severity: "error" | "warning";
  fieldId: string;
  sieveId?: string;
  message: string;
  reason: string;
}

export interface StandardReferenceInfo {
  name: string;
  role: string;
  status: string;
}

export interface CalculationResult {
  ruleSetVersion: string;
  decisionRounding: DecisionRoundingMode;
  calculationBasisNote: string;
  standards: {
    testMethod: StandardReferenceInfo;
    gradingSpec: StandardReferenceInfo;
    labPolicy: StandardReferenceInfo;
    needsEngineeringReview: string[];
  };
  rows: CalculatedSieveRow[];
  massReconciliation: MassReconciliation;
  finenessModulus: FinenessModulusResult;
  profileComparisons: ProfileComparison[];
  qualityStatus: QualityStatus;
  blockingErrors: ValidationIssue[];
  warnings: ValidationIssue[];
  verdict: {
    canClaimDefinitiveConformance: boolean;
    canIssueFinalReport: boolean;
    finalReportBlockers: string[];
    matchingProfileIds: string[];
    matchingProfileNames: string[];
    targetProfileId: string | null;
    targetProfileName: string | null;
    targetMatches: boolean | null;
    overallSummary: string;
    mismatchReason: string | null;
  };
}

// Legacy compatibility interface consumed by existing exports/helpers if needed
export interface ConformanceResult {
  profileId?: string;
  zoneName: string;
  isPassing: boolean;
  sieveResults: Record<number, { isPassing: boolean; value: number; limit: [number, number] | null }>;
}

export interface SavedTest {
  id: string;
  timestamp: number;
  details: TestDetails;
  sieveData: SieveDataEntry[];
  resultSummary: string;
  ruleVersion?: string;
  qualityStatus?: QualityStatus;
}

export interface SampleTemplate {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  aggregateType: AggregateType;
  sieveIds: string[];
  targetProfileId: string | null;
  units: "g";
  optionalLabDefaults?: {
    projectName?: string;
    labAgency?: string;
    sourceLocation?: string;
    defaultSampleWeight?: number | null;
  };
}

export interface PricingPlan {
  id: string;
  name: string;
  subheading: string;
  priceInr: number;
  amountPaise: number;
  credits: number;
  period: string;
  perReportText?: string;
  badge?: string;
  highlight?: boolean;
  color?: string;
  features: string[];
}

export interface ReferralStats {
  trialReferralsCount: number;
  paidReferralsCount: number;
  bonusCreditsEarned: number;
}

export interface CustomerContact {
  name?: string;
  email?: string;
  phone?: string;
  organization?: string;
  segment?: string;
}

export interface UserSubscription {
  isPro: boolean;
  planId: string;
  planName: string;
  licenseKey?: string;
  referralCode?: string;
  referredByCode?: string;
  referralStats?: ReferralStats;
  customer?: CustomerContact;
  creditsRemaining: number;
  totalCreditsPurchased: number;
  lastRenewedDate?: string;
  paymentId?: string;
  orderId?: string;
}

export interface LicenseInfo {
  key: string;
  planId: string;
  planName: string;
  creditsRemaining: number;
  totalCredits: number;
  referralCode?: string;
  referredByCode?: string;
  referralStats?: ReferralStats;
  customer?: CustomerContact;
  createdAt: string;
  lastUsedAt?: string;
  status: 'ACTIVE' | 'EXHAUSTED' | 'REVOKED';
}

export interface PaymentTransaction {
  id: string;
  timestamp: number;
  planId: string;
  planName: string;
  amountInr: number;
  paymentId: string;
  orderId: string;
  licenseKey?: string;
  creditsAdded: number;
  bonusCredits?: number;
  status: 'SUCCESS' | 'FAILED';
}

export interface TrialClaimPayload {
  name: string;
  email: string;
  phone: string;
  organization?: string;
  segment: string;
  referralCode?: string;
}

export interface AppTierState {
  isPro: boolean;
  planName: 'Free' | 'Pro Trial' | 'Starter Pack' | 'Silver Lab' | 'Gold Lab' | 'Platinum RMC' | string;
  creditsRemaining: number;
}
