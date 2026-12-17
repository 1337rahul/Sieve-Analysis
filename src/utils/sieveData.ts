import { AggregateType } from '../types';

export const AGGREGATE_TYPES = [
  "Fine Aggregate (Natural Sand)",
  "Fine Aggregate (Manufactured / Crushed Sand)",
  "Coarse Aggregate – 10 mm Nominal Size",
  "Coarse Aggregate – 20 mm Nominal Size",
  "Coarse Aggregate – 40 mm Nominal Size",
  "All-In Aggregate – 20 mm",
  "All-In Aggregate – 40 mm"
] as const;

export const MIN_WEIGHTS_CA: Record<number, number> = {
  80: 100000,
  63: 100000,
  50: 100000,
  40: 50000,
  25: 50000,
  20: 25000,
  16: 25000,
  12.5: 12000,
  10: 6000,
  6.3: 3000,
};

export function getMinimumWeight(type: AggregateType): number {
  if (type.includes("Fine Aggregate")) return 200;
  if (type.includes("10 mm")) return 6000;
  if (type.includes("20 mm")) return 25000;
  if (type.includes("40 mm")) return 50000;
  return 5000;
}

export type SieveDefinition = {
  size: number | "pan";
  label: string;
};

export const SIEVE_SETS: Record<string, SieveDefinition[]> = {
  FA: [
    { size: 10, label: "10.00 mm" },
    { size: 4.75, label: "4.75 mm" },
    { size: 2.36, label: "2.36 mm" },
    { size: 1.18, label: "1.18 mm" },
    { size: 0.6, label: "0.600 mm" },
    { size: 0.3, label: "0.300 mm" },
    { size: 0.15, label: "0.150 mm" },
    { size: "pan", label: "PAN" },
  ],
  CA10: [
    { size: 16, label: "16.00 mm" },
    { size: 12.5, label: "12.50 mm" },
    { size: 10, label: "10.00 mm" },
    { size: 4.75, label: "4.75 mm" },
    { size: 2.36, label: "2.36 mm" },
    { size: "pan", label: "PAN" },
  ],
  CA20: [
    { size: 40, label: "40.00 mm" },
    { size: 20, label: "20.00 mm" },
    { size: 16, label: "16.00 mm" },
    { size: 12.5, label: "12.50 mm" },
    { size: 10, label: "10.00 mm" },
    { size: 4.75, label: "4.75 mm" },
    { size: 2.36, label: "2.36 mm" },
    { size: "pan", label: "PAN" },
  ],
  CA40: [
    { size: 80, label: "80.00 mm" },
    { size: 63, label: "63.00 mm" },
    { size: 40, label: "40.00 mm" },
    { size: 20, label: "20.00 mm" },
    { size: 16, label: "16.00 mm" },
    { size: 10, label: "10.00 mm" },
    { size: 4.75, label: "4.75 mm" },
    { size: "pan", label: "PAN" },
  ],
  ALL20: [
    { size: 40, label: "40.00 mm" },
    { size: 20, label: "20.00 mm" },
    { size: 10, label: "10.00 mm" },
    { size: 4.75, label: "4.75 mm" },
    { size: 2.36, label: "2.36 mm" },
    { size: 1.18, label: "1.18 mm" },
    { size: 0.6, label: "0.600 mm" },
    { size: 0.3, label: "0.300 mm" },
    { size: 0.15, label: "0.150 mm" },
    { size: "pan", label: "PAN" },
  ],
  ALL40: [
    { size: 80, label: "80.00 mm" },
    { size: 40, label: "40.00 mm" },
    { size: 20, label: "20.00 mm" },
    { size: 10, label: "10.00 mm" },
    { size: 4.75, label: "4.75 mm" },
    { size: 2.36, label: "2.36 mm" },
    { size: 1.18, label: "1.18 mm" },
    { size: 0.6, label: "0.600 mm" },
    { size: 0.3, label: "0.300 mm" },
    { size: 0.15, label: "0.150 mm" },
    { size: "pan", label: "PAN" },
  ],
};

export function getSieveSetForType(type: AggregateType): SieveDefinition[] {
  if (type.includes("Fine Aggregate")) return SIEVE_SETS.FA;
  if (type === "Coarse Aggregate – 10 mm Nominal Size") return SIEVE_SETS.CA10;
  if (type === "Coarse Aggregate – 20 mm Nominal Size") return SIEVE_SETS.CA20;
  if (type === "Coarse Aggregate – 40 mm Nominal Size") return SIEVE_SETS.CA40;
  if (type === "All-In Aggregate – 20 mm") return SIEVE_SETS.ALL20;
  if (type === "All-In Aggregate – 40 mm") return SIEVE_SETS.ALL40;
  return SIEVE_SETS.FA;
}

export type LimitRange = [number, number];

export type ZoneLimits = {
  name: string;
  limits: Record<number, LimitRange>;
};

export const FINE_AG_ZONES: ZoneLimits[] = [
  {
    name: "Zone I",
    limits: {
      10: [100, 100], 4.75: [90, 100], 2.36: [60, 95], 1.18: [30, 70], 0.6: [15, 34], 0.3: [5, 20], 0.15: [0, 10]
    }
  },
  {
    name: "Zone II",
    limits: {
      10: [100, 100], 4.75: [90, 100], 2.36: [75, 100], 1.18: [55, 90], 0.6: [35, 59], 0.3: [8, 30], 0.15: [0, 10]
    }
  },
  {
    name: "Zone III",
    limits: {
      10: [100, 100], 4.75: [90, 100], 2.36: [85, 100], 1.18: [75, 100], 0.6: [60, 79], 0.3: [12, 40], 0.15: [0, 10]
    }
  },
  {
    name: "Zone IV",
    limits: {
      10: [100, 100], 4.75: [95, 100], 2.36: [95, 100], 1.18: [90, 100], 0.6: [80, 100], 0.3: [15, 50], 0.15: [0, 15]
    }
  }
];

// For CA, we handle Single Sized and Graded as "Zones" for the comparison table.
export const CA10_ZONES: ZoneLimits[] = [
  {
    name: "Single Sized",
    limits: { 16: [100, 100], 12.5: [85, 100], 10: [0, 20], 4.75: [0, 5] }
  }
];

export const CA20_ZONES: ZoneLimits[] = [
  {
    name: "Single Sized",
    limits: { 40: [100, 100], 20: [85, 100], 10: [0, 20], 4.75: [0, 5] }
  },
  {
    name: "Graded",
    limits: { 40: [100, 100], 20: [95, 100], 10: [25, 55], 4.75: [0, 10] }
  }
];

export const CA40_ZONES: ZoneLimits[] = [
  {
    name: "Single Sized",
    limits: { 80: [100, 100], 63: [85, 100], 40: [0, 30], 20: [0, 5] }
  },
  {
    name: "Graded",
    limits: { 80: [100, 100], 63: [95, 100], 40: [30, 70], 20: [0, 35], 10: [0, 5] }
  }
];

export const ALL20_ZONES: ZoneLimits[] = [
  {
    name: "All-In 20mm",
    limits: { 40: [100, 100], 20: [95, 100], 4.75: [30, 50], 0.6: [10, 35], 0.15: [0, 6] }
  }
];

export const ALL40_ZONES: ZoneLimits[] = [
  {
    name: "All-In 40mm",
    limits: { 80: [100, 100], 40: [95, 100], 4.75: [25, 45], 0.6: [8, 30], 0.15: [0, 6] }
  }
];

export function getZonesForType(type: AggregateType): ZoneLimits[] {
  if (type.includes("Fine Aggregate")) return FINE_AG_ZONES;
  if (type === "Coarse Aggregate – 10 mm Nominal Size") return CA10_ZONES;
  if (type === "Coarse Aggregate – 20 mm Nominal Size") return CA20_ZONES;
  if (type === "Coarse Aggregate – 40 mm Nominal Size") return CA40_ZONES;
  if (type === "All-In Aggregate – 20 mm") return ALL20_ZONES;
  if (type === "All-In Aggregate – 40 mm") return ALL40_ZONES;
  return [];
}
