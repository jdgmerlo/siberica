import type { FlashOfferDiscountType, FlashOfferRecord } from '../types.ts';

export function getClientRemainingFlashUnits(
  offer: Pick<FlashOfferRecord, 'totalUnits' | 'claimedUnits'>,
): number | null {
  if (offer.totalUnits === null || offer.totalUnits === undefined) return null;
  return Math.max(0, Number(offer.totalUnits) - Math.max(0, Number(offer.claimedUnits) || 0));
}

export function isClientFlashOfferLive(
  offer: FlashOfferRecord,
  options?: {
    channel?: 'dine_in' | 'delivery' | 'all';
    branchId?: number | null;
    nowMs?: number;
  },
): boolean {
  if (!offer.isActive) return false;
  const nowMs = options?.nowMs ?? Date.now();
  const startsMs = Date.parse(offer.startsAt);
  const endsMs = Date.parse(offer.endsAt);

  if (!Number.isFinite(endsMs) || nowMs >= endsMs) return false;
  if (Number.isFinite(startsMs) && nowMs < startsMs) return false;

  const remaining = getClientRemainingFlashUnits(offer);
  if (remaining !== null && remaining <= 0) return false;

  const targetChannel = options?.channel ?? 'all';
  if (targetChannel !== 'all' && offer.channel !== 'all' && offer.channel !== targetChannel) {
    return false;
  }

  if (
    options?.branchId !== undefined &&
    options.branchId !== null &&
    offer.branchId !== null &&
    offer.branchId !== options.branchId
  ) {
    return false;
  }

  return true;
}

export function formatFlashCountdown(endsAtIso: string, nowMs = Date.now()): string {
  const endsMs = Date.parse(endsAtIso);
  if (!Number.isFinite(endsMs)) return '00:00';
  const diffSec = Math.max(0, Math.floor((endsMs - nowMs) / 1000));
  if (diffSec <= 0) return 'Finalizada';

  const hours = Math.floor(diffSec / 3600);
  const mins = Math.floor((diffSec % 3600) / 60);
  const secs = diffSec % 60;

  if (hours > 0) {
    return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function computeClientFlashUnitPricing(
  offer: Pick<FlashOfferRecord, 'discountType' | 'discountPercent' | 'flashPriceCents'>,
  regularUnitPriceCents: number,
): {
  flashUnitPriceCents: number;
  discountPerUnitCents: number;
} {
  const unitPrice = Math.max(0, Math.round(Number(regularUnitPriceCents) || 0));
  if (unitPrice <= 0) {
    return { flashUnitPriceCents: 0, discountPerUnitCents: 0 };
  }

  const type = offer.discountType as FlashOfferDiscountType;
  if (type === 'fixed_price') {
    const target = Math.max(0, Math.round(Number(offer.flashPriceCents) || 0));
    if (target >= unitPrice) {
      return { flashUnitPriceCents: unitPrice, discountPerUnitCents: 0 };
    }
    return {
      flashUnitPriceCents: target,
      discountPerUnitCents: unitPrice - target,
    };
  }

  if (type === 'two_for_one') {
    const discountPerUnit = Math.floor(unitPrice / 2);
    return {
      flashUnitPriceCents: unitPrice - discountPerUnit,
      discountPerUnitCents: discountPerUnit,
    };
  }

  const pct = Math.max(1, Math.min(90, Math.round(Number(offer.discountPercent) || 0)));
  const discountPerUnit = Math.round((unitPrice * pct) / 100);
  return {
    flashUnitPriceCents: Math.max(0, unitPrice - discountPerUnit),
    discountPerUnitCents: Math.min(unitPrice, discountPerUnit),
  };
}

export function formatClientFlashBadge(
  offer: Pick<FlashOfferRecord, 'discountType' | 'discountPercent' | 'flashPriceCents'>,
): string {
  if (offer.discountType === 'two_for_one') return '2x1 FLASH';
  if (offer.discountType === 'fixed_price' && offer.flashPriceCents > 0) {
    return `FLASH $${Math.round(offer.flashPriceCents / 100).toLocaleString('es-AR')}`;
  }
  return `${Math.max(1, Math.min(90, offer.discountPercent))}% OFF`;
}

export function getBestProductFlashOffer(
  flashOffers: FlashOfferRecord[],
  productId: number,
  regularUnitPriceCents: number,
  channel: 'dine_in' | 'delivery' | 'all',
  branchId?: number | null,
  nowMs = Date.now(),
): FlashOfferRecord | null {
  const candidates = (flashOffers || []).filter(
    (o) =>
      o.productId === productId &&
      isClientFlashOfferLive(o, { channel, branchId, nowMs }),
  );
  if (candidates.length === 0) return null;

  let best: FlashOfferRecord | null = null;
  let bestSaving = -1;
  for (const cand of candidates) {
    const { discountPerUnitCents } = computeClientFlashUnitPricing(cand, regularUnitPriceCents);
    if (discountPerUnitCents > bestSaving) {
      bestSaving = discountPerUnitCents;
      best = cand;
    }
  }
  return best;
}

export function evaluateClientCartFlashOffers(params: {
  flashOffers: FlashOfferRecord[];
  items: Array<{ productId: number; unitPriceCents: number; quantity: number }>;
  channel: 'dine_in' | 'delivery';
  branchId?: number | null;
  nowMs?: number;
}): {
  totalFlashDiscountCents: number;
  appliedTitles: string[];
} {
  const nowMs = params.nowMs ?? Date.now();
  const liveOffers = (params.flashOffers || []).filter((o) =>
    isClientFlashOfferLive(o, { channel: params.channel, branchId: params.branchId, nowMs }),
  );
  if (liveOffers.length === 0 || params.items.length === 0) {
    return { totalFlashDiscountCents: 0, appliedTitles: [] };
  }

  const totalOrderCents = params.items.reduce(
    (sum, it) => sum + Math.max(0, it.unitPriceCents) * Math.max(1, Math.floor(it.quantity)),
    0,
  );
  if (totalOrderCents <= 0) {
    return { totalFlashDiscountCents: 0, appliedTitles: [] };
  }

  const remainingBudgetByOfferId = new Map<number, number | null>();
  for (const offer of liveOffers) {
    remainingBudgetByOfferId.set(offer.id, getClientRemainingFlashUnits(offer));
  }

  let totalFlashDiscountCents = 0;
  const appliedTitles = new Set<string>();

  for (const item of params.items) {
    const qty = Math.max(1, Math.floor(Number(item.quantity) || 1));
    const unitPrice = Math.max(0, Math.round(Number(item.unitPriceCents) || 0));
    if (unitPrice <= 0) continue;

    const matching = liveOffers.filter((o) => o.productId === item.productId);
    if (matching.length === 0) continue;

    let bestOffer: FlashOfferRecord | null = null;
    let bestUnitDiscount = 0;
    for (const candidate of matching) {
      const budget = remainingBudgetByOfferId.get(candidate.id);
      if (budget !== null && budget !== undefined && budget <= 0) continue;

      if (candidate.discountType === 'two_for_one') {
        const pairs = Math.floor(qty / 2);
        if (pairs <= 0) continue;
        const effective = Math.round((pairs * unitPrice) / qty);
        if (effective > bestUnitDiscount) {
          bestUnitDiscount = effective;
          bestOffer = candidate;
        }
      } else {
        const { discountPerUnitCents } = computeClientFlashUnitPricing(candidate, unitPrice);
        if (discountPerUnitCents > bestUnitDiscount) {
          bestUnitDiscount = discountPerUnitCents;
          bestOffer = candidate;
        }
      }
    }

    if (!bestOffer || bestUnitDiscount <= 0) continue;

    const budget = remainingBudgetByOfferId.get(bestOffer.id);
    const eligibleQty =
      budget !== null && budget !== undefined ? Math.min(qty, budget) : qty;
    if (eligibleQty <= 0) continue;

    let itemDiscount = 0;
    let unitsToClaim = eligibleQty;
    if (bestOffer.discountType === 'two_for_one') {
      const pairs = Math.floor(eligibleQty / 2);
      if (pairs <= 0) continue;
      itemDiscount = pairs * unitPrice;
      unitsToClaim = pairs * 2;
    } else {
      const { discountPerUnitCents } = computeClientFlashUnitPricing(bestOffer, unitPrice);
      itemDiscount = discountPerUnitCents * eligibleQty;
    }

    if (itemDiscount <= 0) continue;
    if (budget !== null && budget !== undefined) {
      remainingBudgetByOfferId.set(bestOffer.id, Math.max(0, budget - unitsToClaim));
    }
    totalFlashDiscountCents += itemDiscount;
    appliedTitles.add(bestOffer.title);
  }

  const remainingSubtotal = Math.max(0, totalOrderCents - totalFlashDiscountCents);
  if (remainingSubtotal > 0) {
    const storewide = liveOffers.filter((o) => o.productId === null);
    let bestStore: FlashOfferRecord | null = null;
    let bestDiscount = 0;

    for (const cand of storewide) {
      const budget = remainingBudgetByOfferId.get(cand.id);
      if (budget !== null && budget !== undefined && budget <= 0) continue;

      let d = 0;
      if (cand.discountType === 'two_for_one') {
        const prices: number[] = [];
        for (const it of params.items) {
          const q = Math.max(1, Math.floor(Number(it.quantity) || 1));
          for (let i = 0; i < q; i += 1) prices.push(Math.max(0, it.unitPriceCents));
        }
        if (prices.length >= 2) {
          prices.sort((a, b) => a - b);
          const freeCount = Math.floor(prices.length / 2);
          d = Math.min(remainingSubtotal, prices.slice(0, freeCount).reduce((s, p) => s + p, 0));
        }
      } else if (cand.discountType === 'fixed_price') {
        d = Math.min(remainingSubtotal, Math.max(0, Number(cand.flashPriceCents) || 0));
      } else {
        const pct = Math.max(1, Math.min(90, Math.round(Number(cand.discountPercent) || 0)));
        d = Math.min(remainingSubtotal, Math.round((remainingSubtotal * pct) / 100));
      }

      if (d > bestDiscount) {
        bestDiscount = d;
        bestStore = cand;
      }
    }

    if (bestStore && bestDiscount > 0) {
      totalFlashDiscountCents += bestDiscount;
      appliedTitles.add(bestStore.title);
    }
  }

  return {
    totalFlashDiscountCents: Math.min(totalOrderCents, totalFlashDiscountCents),
    appliedTitles: Array.from(appliedTitles),
  };
}
