import { AggregateType, SampleTemplate, TestDetails } from "../types";
import { getDefaultTargetProfileId, STACK_BY_AGGREGATE } from "./rulesRegistry";

export const TEMPLATES_STORAGE_KEY = "sieve_templates_v1";

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function resolveStorage(customStorage?: StorageLike): StorageLike | null {
  if (customStorage) return customStorage;
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

export function loadTemplates(customStorage?: StorageLike): {
  templates: SampleTemplate[];
  error: string | null;
} {
  const storage = resolveStorage(customStorage);
  if (!storage) {
    return {
      templates: [],
      error: "Browser local storage is unavailable; templates cannot be persisted.",
    };
  }
  try {
    const raw = storage.getItem(TEMPLATES_STORAGE_KEY);
    if (!raw) return { templates: [], error: null };
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return { templates: [], error: "Stored template data was invalid and skipped." };
    }
    const sanitized: SampleTemplate[] = parsed.filter(
      (t) =>
        t &&
        typeof t.id === "string" &&
        typeof t.name === "string" &&
        typeof t.aggregateType === "string" &&
        t.aggregateType in STACK_BY_AGGREGATE
    );
    return { templates: sanitized, error: null };
  } catch (err) {
    return {
      templates: [],
      error: err instanceof Error ? err.message : "Failed to read saved templates.",
    };
  }
}

export function persistTemplates(
  templates: SampleTemplate[],
  customStorage?: StorageLike
): { ok: boolean; error: string | null } {
  const storage = resolveStorage(customStorage);
  if (!storage) {
    return {
      ok: false,
      error: "Local storage is unavailable in this browser environment.",
    };
  }
  try {
    storage.setItem(TEMPLATES_STORAGE_KEY, JSON.stringify(templates));
    return { ok: true, error: null };
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Error
          ? `Could not save template to local storage: ${err.message}`
          : "Could not save template to local storage (quota or privacy restriction).",
    };
  }
}

export function buildTemplateFromCurrentSetup(params: {
  name: string;
  details: TestDetails;
  includeLabDefaults?: boolean;
}): SampleTemplate {
  const now = Date.now();
  const type: AggregateType = params.details.aggregateType;
  const stack = STACK_BY_AGGREGATE[type];

  // Strictly exclude sampleRef, weights, results, dates, notes, testedBy, checkedBy, logos, and signatures!
  const optionalLabDefaults = params.includeLabDefaults
    ? {
        projectName: params.details.projectName?.trim() || undefined,
        labAgency: params.details.labAgency?.trim() || undefined,
        sourceLocation: params.details.sourceLocation?.trim() || undefined,
        defaultSampleWeight:
          params.details.sampleWeight && params.details.sampleWeight > 0
            ? params.details.sampleWeight
            : null,
      }
    : {
        defaultSampleWeight:
          params.details.sampleWeight && params.details.sampleWeight > 0
            ? params.details.sampleWeight
            : null,
      };

  return {
    id: `tpl_${now}_${Math.random().toString(36).slice(2, 7)}`,
    name: params.name.trim() || `${type} Setup`,
    createdAt: now,
    updatedAt: now,
    aggregateType: type,
    sieveIds: stack.map((s) => s.sieveId),
    targetProfileId:
      params.details.targetProfileId || getDefaultTargetProfileId(type),
    units: "g",
    optionalLabDefaults,
  };
}

export function duplicateTemplateRecord(
  original: SampleTemplate
): SampleTemplate {
  const now = Date.now();
  return {
    ...original,
    id: `tpl_${now}_${Math.random().toString(36).slice(2, 7)}`,
    name: `${original.name} (Copy)`,
    createdAt: now,
    updatedAt: now,
  };
}
