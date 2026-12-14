import type { OrderItemJson } from '../src/db/schema.ts';

export interface EvaluablePromotion {
  id: number;
  name: string;
  code: string;
  type: string;
  value: number;
  minOrderCents: number;
  daysOfWeekJson: number[];
  startHour: number;
  endHour: number;
  channel: string;
  isActive: boolean;
  usageCount: number;
}

const WEEKDAY_MAP: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

export function getArgentinaTimeParts(date = new Date()): { dayOfWeek: number; hour: number } {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/Argentina/Buenos_Aires',
      weekday: 'short',
      hour: '2-digit',
      hour12: false,
    }).formatToParts(date);
    const weekdayStr = parts.find((p) => p.type === 'weekday')?.value || '';
    const hourStr = parts.find((p) => p.type === 'hour')?.value || '';
    const parsedHour = Number(hourStr);
    return {
      dayOfWeek: WEEKDAY_MAP[weekdayStr] ?? date.getDay(),
      hour: Number.isFinite(parsedHour) ? parsedHour % 24 : date.getHours(),
    };
  } catch {
    return {
      dayOfWeek: date.getDay(),
      hour: date.getHours(),
    };
  }
}

export function isPromotionActiveAtTime(
  promo: EvaluablePromotion,
  targetChannel: 'dine_in' | 'delivery',
  nowDate = new Date(),
): boolean {
  if (!promo.isActive) return false;
  if (promo.channel !== 'all' && promo.channel !== targetChannel) return false;

  const { dayOfWeek, hour } = getArgentinaTimeParts(nowDate);
  const days = Array.isArray(promo.daysOfWeekJson) ? promo.daysOfWeekJson : [];
  if (days.length > 0 && !days.includes(dayOfWeek)) {
    return false;
  }

  const startHour = Math.max(0, Math.min(23, Number(promo.startHour ?? 0)));
  const endHour = Math.max(0, Math.min(23, Number(promo.endHour ?? 23)));
  if (startHour <= endHour) {
    return hour >= startHour && hour <= endHour;
  }
  return hour >= startHour || hour <= endHour;
}

export function calculatePromotionDiscount(params: {
  promo: EvaluablePromotion;
  subtotalCents: number;
  deliveryFeeCents?: number;
  items?: Array<Pick<OrderItemJson, 'unitPriceCents' | 'quantity'>>;
}): { discountCents: number; freeDelivery: boolean } {
  const { promo, subtotalCents, items } = params;
  if (subtotalCents < promo.minOrderCents || subtotalCents <= 0) {
    return { discountCents: 0, freeDelivery: false };
  }

  if (promo.type === 'free_delivery') {
    return { discountCents: 0, freeDelivery: (params.deliveryFeeCents || 0) > 0 };
  }
  if (promo.type === 'percent_discount') {
    const pct = Math.min(90, Math.max(1, Number(promo.value) || 0));
    return { discountCents: Math.round((subtotalCents * pct) / 100), freeDelivery: false };
  }
  if (promo.type === 'fixed_discount') {
    return {
      discountCents: Math.min(subtotalCents, Math.max(0, Number(promo.value) || 0) * 100),
      freeDelivery: false,
    };
  }
  if (promo.type === 'happy_hour_2x1') {
    if (Array.isArray(items) && items.length > 0) {
      const unitPrices: number[] = [];
      for (const it of items) {
        const q = Math.max(1, Math.floor(Number(it.quantity) || 1));
        for (let i = 0; i < q; i += 1) {
          unitPrices.push(Math.max(0, Number(it.unitPriceCents) || 0));
        }
      }
      if (unitPrices.length >= 2) {
        unitPrices.sort((a, b) => a - b);
        const freeCount = Math.floor(unitPrices.length / 2);
        const discountCents = unitPrices.slice(0, freeCount).reduce((sum, p) => sum + p, 0);
        return { discountCents: Math.min(subtotalCents, discountCents), freeDelivery: false };
      }
      return { discountCents: 0, freeDelivery: false };
    }
    return { discountCents: Math.round(subtotalCents * 0.5), freeDelivery: false };
  }

  return { discountCents: 0, freeDelivery: false };
}

export function resolveBestPromotion(params: {
  activePromos: EvaluablePromotion[];
  targetChannel: 'dine_in' | 'delivery';
  subtotalCents: number;
  deliveryFeeCents?: number;
  items?: Array<Pick<OrderItemJson, 'unitPriceCents' | 'quantity'>>;
  promoCode?: string;
  nowDate?: Date;
}): {
  matchedPromo: EvaluablePromotion | null;
  discountCents: number;
  freeDelivery: boolean;
  appliedLabel: string;
} {
  const cleanCode = String(params.promoCode || '').trim().toUpperCase();
  const now = params.nowDate || new Date();

  if (cleanCode) {
    const codePromo = params.activePromos.find(
      (p) =>
        p.isActive &&
        p.code.toUpperCase() === cleanCode &&
        (p.channel === 'all' || p.channel === params.targetChannel) &&
        isPromotionActiveAtTime(p, params.targetChannel, now),
    );
    if (!codePromo) {
      return { matchedPromo: null, discountCents: 0, freeDelivery: false, appliedLabel: '' };
    }
    const calc = calculatePromotionDiscount({
      promo: codePromo,
      subtotalCents: params.subtotalCents,
      deliveryFeeCents: params.deliveryFeeCents,
      items: params.items,
    });
    if (calc.discountCents <= 0 && !calc.freeDelivery) {
      return { matchedPromo: null, discountCents: 0, freeDelivery: false, appliedLabel: '' };
    }
    return {
      matchedPromo: codePromo,
      discountCents: calc.discountCents,
      freeDelivery: calc.freeDelivery,
      appliedLabel: codePromo.code || codePromo.name,
    };
  }

  let bestPromo: EvaluablePromotion | null = null;
  let bestDiscountCents = 0;
  let bestFreeDelivery = false;

  for (const promo of params.activePromos) {
    if (promo.code.trim() !== '') continue;
    if (!isPromotionActiveAtTime(promo, params.targetChannel, now)) continue;
    const calc = calculatePromotionDiscount({
      promo,
      subtotalCents: params.subtotalCents,
      deliveryFeeCents: params.deliveryFeeCents,
      items: params.items,
    });
    const effectiveBenefit =
      calc.discountCents + (calc.freeDelivery ? Math.max(0, params.deliveryFeeCents || 0) : 0);
    const bestBenefit =
      bestDiscountCents + (bestFreeDelivery ? Math.max(0, params.deliveryFeeCents || 0) : 0);
    if (effectiveBenefit > bestBenefit) {
      bestPromo = promo;
      bestDiscountCents = calc.discountCents;
      bestFreeDelivery = calc.freeDelivery;
    }
  }

  return {
    matchedPromo: bestPromo,
    discountCents: bestDiscountCents,
    freeDelivery: bestFreeDelivery,
    appliedLabel: bestPromo ? bestPromo.name : '',
  };
}
