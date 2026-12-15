import type { BrainKdsShieldLevel } from '../src/types.ts';

export function roundUpToStepCents(rawCents: number, stepPesos = 100): number {
  const safeRaw = Math.max(100, Math.round(rawCents));
  const safeStepCents = Math.max(100, Math.round(Math.max(1, stepPesos)) * 100);
  return Math.ceil(safeRaw / safeStepCents) * safeStepCents;
}

export function computeProductMargin(
  priceCents: number,
  costCents: number,
): { marginCents: number; marginPct: number | null } {
  const safePrice = Math.max(0, Math.round(priceCents));
  const safeCost = Math.max(0, Math.round(costCents));
  if (safePrice <= 0) {
    return { marginCents: 0, marginPct: null };
  }
  const marginCents = safePrice - safeCost;
  const marginPct = Math.round((marginCents / safePrice) * 100);
  return { marginCents, marginPct };
}

export function computeSuggestedPriceCents(
  costCents: number,
  minTargetMarginPct: number,
  roundingStepPesos = 100,
): number {
  const safeCost = Math.max(0, Math.round(costCents));
  if (safeCost <= 0) return 0;
  const clampedMargin = Math.max(5, Math.min(85, Math.round(minTargetMarginPct)));
  const rawTargetCents = safeCost / (1 - clampedMargin / 100);
  return roundUpToStepCents(rawTargetCents, roundingStepPesos);
}

export function computeProtectedFlashDiscountPct(params: {
  priceCents: number;
  costCents: number;
  minProtectedMarginPct: number;
  maxDiscountPct: number;
}): {
  feasible: boolean;
  discountPercent: number;
  flashPriceCents: number;
  resultingMarginPct: number;
} {
  const priceCents = Math.max(0, Math.round(params.priceCents));
  const costCents = Math.max(0, Math.round(params.costCents));
  const minMargin = Math.max(5, Math.min(80, Math.round(params.minProtectedMarginPct)));
  const maxDiscount = Math.max(5, Math.min(70, Math.round(params.maxDiscountPct)));

  if (priceCents <= 0 || costCents <= 0 || costCents >= priceCents) {
    return {
      feasible: false,
      discountPercent: 0,
      flashPriceCents: priceCents,
      resultingMarginPct: 0,
    };
  }

  let bestDiscount = 0;
  let bestFlashPriceCents = priceCents;
  let bestMarginPct = 0;

  for (let pct = maxDiscount; pct >= 5; pct -= 1) {
    const candidatePriceCents = Math.max(100, priceCents - Math.round((priceCents * pct) / 100));
    const marginPct = Math.round(((candidatePriceCents - costCents) / candidatePriceCents) * 100);
    if (marginPct >= minMargin) {
      bestDiscount = pct;
      bestFlashPriceCents = candidatePriceCents;
      bestMarginPct = marginPct;
      break;
    }
  }

  if (bestDiscount < 5) {
    return {
      feasible: false,
      discountPercent: 0,
      flashPriceCents: priceCents,
      resultingMarginPct: Math.round(((priceCents - costCents) / priceCents) * 100),
    };
  }

  return {
    feasible: true,
    discountPercent: bestDiscount,
    flashPriceCents: bestFlashPriceCents,
    resultingMarginPct: bestMarginPct,
  };
}

export function evaluateKdsLoadState(params: {
  activeQueueCount: number;
  warningThreshold: number;
  criticalThreshold: number;
}): BrainKdsShieldLevel {
  const load = Math.max(0, Math.round(params.activeQueueCount));
  const warning = Math.max(2, Math.round(params.warningThreshold));
  const critical = Math.max(warning + 1, Math.round(params.criticalThreshold));
  if (load >= critical) return 'critical';
  if (load >= warning) return 'warning';
  return 'normal';
}

export function isBrowsingTimedOut(
  browsingStartedAt: Date | string | null | undefined,
  now: Date,
  timeoutMinutes: number,
): boolean {
  if (!browsingStartedAt) return false;
  const startedMs = new Date(browsingStartedAt).getTime();
  if (!Number.isFinite(startedMs)) return false;
  const thresholdMs = Math.max(2, Math.round(timeoutMinutes)) * 60_000;
  return now.getTime() - startedMs >= thresholdMs;
}

export function isPaidTableReadyForRelease(params: {
  tableStatus: string;
  lastPaidOrderUpdatedAt: Date | string | null | undefined;
  now: Date;
  autoReleaseMinutes: number;
}): boolean {
  if (params.tableStatus !== 'occupied') return false;
  if (!params.lastPaidOrderUpdatedAt) return false;
  const paidMs = new Date(params.lastPaidOrderUpdatedAt).getTime();
  if (!Number.isFinite(paidMs)) return false;
  const thresholdMs = Math.max(2, Math.round(params.autoReleaseMinutes)) * 60_000;
  return params.now.getTime() - paidMs >= thresholdMs;
}
