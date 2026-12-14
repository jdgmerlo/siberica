import type { FlashOfferDiscountType } from '../src/types.ts';

export interface EvaluableFlashOffer {
  id: number;
  tenantId: number;
  branchId: number | null;
  productId: number | null;
  title: string;
  discountType: string;
  discountPercent: number;
  originalPriceCents: number;
  flashPriceCents: number;
  totalUnits: number | null;
  claimedUnits: number;
  channel: string;
  startsAt: Date | string;
  endsAt: Date | string;
  isActive: boolean;
}

export interface FlashCartItemInput {
  productId: number;
  unitPriceCents: number;
  quantity: number;
}

export interface EvaluatedFlashOfferApplication {
  offerId: number;
  title: string;
  unitsClaimed: number;
  discountCents: number;
}

export function getRemainingFlashUnits(
  offer: Pick<EvaluableFlashOffer, 'totalUnits' | 'claimedUnits'>,
): number | null {
  if (offer.totalUnits === null || offer.totalUnits === undefined) return null;
  return Math.max(0, Number(offer.totalUnits) - Math.max(0, Number(offer.claimedUnits) || 0));
}

export function isFlashOfferCurrentlyLive(
  offer: EvaluableFlashOffer,
  options?: {
    channel?: 'dine_in' | 'delivery' | 'all';
    branchId?: number | null;
    now?: Date;
  },
): boolean {
  if (!offer.isActive) return false;
  const now = options?.now ?? new Date();
  const startsAt = offer.startsAt instanceof Date ? offer.startsAt : new Date(offer.startsAt);
  const endsAt = offer.endsAt instanceof Date ? offer.endsAt : new Date(offer.endsAt);

  if (!Number.isFinite(endsAt.getTime()) || now.getTime() >= endsAt.getTime()) {
    return false;
  }
  if (Number.isFinite(startsAt.getTime()) && now.getTime() < startsAt.getTime()) {
    return false;
  }

  const remaining = getRemainingFlashUnits(offer);
  if (remaining !== null && remaining <= 0) {
    return false;
  }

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

export function computeFlashOfferUnitPricing(
  offer: Pick<
    EvaluableFlashOffer,
    'discountType' | 'discountPercent' | 'originalPriceCents' | 'flashPriceCents'
  >,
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

export function formatFlashOfferBadgeLabel(
  offer: Pick<
    EvaluableFlashOffer,
    'discountType' | 'discountPercent' | 'originalPriceCents' | 'flashPriceCents' | 'totalUnits' | 'claimedUnits'
  >,
): string {
  const type = offer.discountType as FlashOfferDiscountType;
  let core = '';
  if (type === 'two_for_one') {
    core = '2x1 Flash';
  } else if (type === 'fixed_price' && offer.flashPriceCents > 0) {
    const pesos = Math.round(offer.flashPriceCents / 100);
    core = `Flash $${pesos.toLocaleString('es-AR')}`;
  } else {
    const pct = Math.max(1, Math.min(90, Math.round(Number(offer.discountPercent) || 0)));
    core = `${pct}% OFF Flash`;
  }

  const remaining = getRemainingFlashUnits(offer);
  if (remaining !== null) {
    return `${core} · Quedan ${remaining} u.`;
  }
  return core;
}

export function evaluateCartFlashOffers(params: {
  activeFlashOffers: EvaluableFlashOffer[];
  items: FlashCartItemInput[];
  channel: 'dine_in' | 'delivery';
  branchId?: number | null;
  now?: Date;
}): {
  totalFlashDiscountCents: number;
  appliedOffers: EvaluatedFlashOfferApplication[];
  summaryLabel: string;
} {
  const now = params.now ?? new Date();
  const liveOffers = params.activeFlashOffers.filter((o) =>
    isFlashOfferCurrentlyLive(o, {
      channel: params.channel,
      branchId: params.branchId,
      now,
    }),
  );

  if (liveOffers.length === 0 || params.items.length === 0) {
    return { totalFlashDiscountCents: 0, appliedOffers: [], summaryLabel: '' };
  }

  const totalOrderCents = params.items.reduce(
    (sum, item) => sum + Math.max(0, item.unitPriceCents) * Math.max(1, Math.floor(item.quantity)),
    0,
  );
  if (totalOrderCents <= 0) {
    return { totalFlashDiscountCents: 0, appliedOffers: [], summaryLabel: '' };
  }

  const remainingBudgetByOfferId = new Map<number, number | null>();
  for (const offer of liveOffers) {
    remainingBudgetByOfferId.set(offer.id, getRemainingFlashUnits(offer));
  }

  const appliedByOfferId = new Map<number, EvaluatedFlashOfferApplication>();
  let totalFlashDiscountCents = 0;

  // 1. Product-specific Flash Offers first (exact anti-merma item targeting)
  for (const item of params.items) {
    const qty = Math.max(1, Math.floor(Number(item.quantity) || 1));
    const unitPrice = Math.max(0, Math.round(Number(item.unitPriceCents) || 0));
    if (unitPrice <= 0) continue;

    const matchingProductOffers = liveOffers.filter((o) => o.productId === item.productId);
    if (matchingProductOffers.length === 0) continue;

    // Pick best discount offer for this product that still has quota left
    let bestOffer: EvaluableFlashOffer | null = null;
    let bestUnitDiscount = 0;
    for (const candidate of matchingProductOffers) {
      const budget = remainingBudgetByOfferId.get(candidate.id);
      if (budget !== null && budget !== undefined && budget <= 0) continue;

      if (candidate.discountType === 'two_for_one') {
        const pairs = Math.floor(qty / 2);
        if (pairs <= 0) continue;
        const effectiveUnitDiscount = Math.round((pairs * unitPrice) / qty);
        if (effectiveUnitDiscount > bestUnitDiscount) {
          bestUnitDiscount = effectiveUnitDiscount;
          bestOffer = candidate;
        }
      } else {
        const { discountPerUnitCents } = computeFlashOfferUnitPricing(candidate, unitPrice);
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

    let itemDiscountCents = 0;
    let unitsToClaim = eligibleQty;
    if (bestOffer.discountType === 'two_for_one') {
      const pairs = Math.floor(eligibleQty / 2);
      if (pairs <= 0) continue;
      itemDiscountCents = pairs * unitPrice;
      unitsToClaim = pairs * 2;
    } else {
      const { discountPerUnitCents } = computeFlashOfferUnitPricing(bestOffer, unitPrice);
      itemDiscountCents = discountPerUnitCents * eligibleQty;
      unitsToClaim = eligibleQty;
    }

    if (itemDiscountCents <= 0) continue;

    if (budget !== null && budget !== undefined) {
      remainingBudgetByOfferId.set(bestOffer.id, Math.max(0, budget - unitsToClaim));
    }
    totalFlashDiscountCents += itemDiscountCents;

    const prev = appliedByOfferId.get(bestOffer.id);
    if (prev) {
      prev.unitsClaimed += unitsToClaim;
      prev.discountCents += itemDiscountCents;
    } else {
      appliedByOfferId.set(bestOffer.id, {
        offerId: bestOffer.id,
        title: bestOffer.title,
        unitsClaimed: unitsToClaim,
        discountCents: itemDiscountCents,
      });
    }
  }

  // 2. Storewide Flash Offers (productId === null) on remaining subtotal if no product flash covered everything
  const remainingSubtotalCents = Math.max(0, totalOrderCents - totalFlashDiscountCents);
  if (remainingSubtotalCents > 0) {
    const storewideOffers = liveOffers.filter((o) => o.productId === null);
    let bestStoreOffer: EvaluableFlashOffer | null = null;
    let bestStoreDiscountCents = 0;

    for (const candidate of storewideOffers) {
      const budget = remainingBudgetByOfferId.get(candidate.id);
      if (budget !== null && budget !== undefined && budget <= 0) continue;

      let candidateDiscount = 0;
      if (candidate.discountType === 'two_for_one') {
        const unitPrices: number[] = [];
        for (const item of params.items) {
          const q = Math.max(1, Math.floor(Number(item.quantity) || 1));
          for (let i = 0; i < q; i += 1) {
            unitPrices.push(Math.max(0, item.unitPriceCents));
          }
        }
        if (unitPrices.length >= 2) {
          unitPrices.sort((a, b) => a - b);
          const freeCount = Math.floor(unitPrices.length / 2);
          candidateDiscount = Math.min(
            remainingSubtotalCents,
            unitPrices.slice(0, freeCount).reduce((s, p) => s + p, 0),
          );
        }
      } else if (candidate.discountType === 'fixed_price') {
        candidateDiscount = Math.min(
          remainingSubtotalCents,
          Math.max(0, Number(candidate.flashPriceCents) || 0),
        );
      } else {
        const pct = Math.max(1, Math.min(90, Math.round(Number(candidate.discountPercent) || 0)));
        candidateDiscount = Math.min(
          remainingSubtotalCents,
          Math.round((remainingSubtotalCents * pct) / 100),
        );
      }

      if (candidateDiscount > bestStoreDiscountCents) {
        bestStoreDiscountCents = candidateDiscount;
        bestStoreOffer = candidate;
      }
    }

    if (bestStoreOffer && bestStoreDiscountCents > 0) {
      totalFlashDiscountCents += bestStoreDiscountCents;
      appliedByOfferId.set(bestStoreOffer.id, {
        offerId: bestStoreOffer.id,
        title: bestStoreOffer.title,
        unitsClaimed: 1,
        discountCents: bestStoreDiscountCents,
      });
    }
  }

  const appliedOffers = Array.from(appliedByOfferId.values());
  const clampedTotal = Math.min(totalOrderCents, totalFlashDiscountCents);
  const summaryLabel =
    appliedOffers.length > 0 ? `FLASH: ${appliedOffers.map((a) => a.title).join(' + ')}`.slice(0, 60) : '';

  return {
    totalFlashDiscountCents: clampedTotal,
    appliedOffers,
    summaryLabel,
  };
}
