import type { PromotionRecord } from '../types.ts';

const WEEKDAY_MAP: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

export function getClientArgentinaTimeParts(date = new Date()): {
  dayOfWeek: number;
  hour: number;
} {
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
    return { dayOfWeek: date.getDay(), hour: date.getHours() };
  }
}

export function isClientPromotionActiveNow(
  promo: PromotionRecord,
  channel: 'dine_in' | 'delivery',
  now = new Date(),
): boolean {
  if (!promo.isActive) return false;
  if (promo.channel !== 'all' && promo.channel !== channel) return false;
  const { dayOfWeek, hour } = getClientArgentinaTimeParts(now);
  const days = Array.isArray(promo.daysOfWeekJson) ? promo.daysOfWeekJson : [];
  if (days.length > 0 && !days.includes(dayOfWeek)) return false;

  const start = Math.max(0, Math.min(23, Number(promo.startHour ?? 0)));
  const end = Math.max(0, Math.min(23, Number(promo.endHour ?? 23)));
  return start <= end ? hour >= start && hour <= end : hour >= start || hour <= end;
}

export function getActiveAutoPromotions(
  promotions: PromotionRecord[],
  channel: 'dine_in' | 'delivery',
  now = new Date(),
): PromotionRecord[] {
  return (promotions || []).filter(
    (p) => p.code.trim() === '' && isClientPromotionActiveNow(p, channel, now),
  );
}

export function previewPromotionDiscount(params: {
  promotions: PromotionRecord[];
  channel: 'dine_in' | 'delivery';
  subtotalCents: number;
  items: Array<{ unitPriceCents: number; quantity: number }>;
  promoCode?: string;
  deliveryFeeCents?: number;
}): {
  matchedPromo: PromotionRecord | null;
  discountCents: number;
  freeDelivery: boolean;
} {
  const { promotions, channel, subtotalCents, items, promoCode, deliveryFeeCents = 0 } = params;
  const cleanCode = String(promoCode || '').trim().toUpperCase();
  const now = new Date();

  const calc = (promo: PromotionRecord) => {
    if (subtotalCents < promo.minOrderCents || subtotalCents <= 0) {
      return { discountCents: 0, freeDelivery: false };
    }
    if (promo.type === 'free_delivery') {
      return { discountCents: 0, freeDelivery: deliveryFeeCents > 0 };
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
        return {
          discountCents: Math.min(
            subtotalCents,
            unitPrices.slice(0, freeCount).reduce((s, p) => s + p, 0),
          ),
          freeDelivery: false,
        };
      }
    }
    return { discountCents: 0, freeDelivery: false };
  };

  if (cleanCode) {
    const codePromo = promotions.find(
      (p) => p.code.toUpperCase() === cleanCode && isClientPromotionActiveNow(p, channel, now),
    );
    if (!codePromo) return { matchedPromo: null, discountCents: 0, freeDelivery: false };
    const res = calc(codePromo);
    return { matchedPromo: res.discountCents > 0 || res.freeDelivery ? codePromo : null, ...res };
  }

  let best: PromotionRecord | null = null;
  let bestDiscount = 0;
  let bestFree = false;
  for (const promo of getActiveAutoPromotions(promotions, channel, now)) {
    const res = calc(promo);
    const benefit = res.discountCents + (res.freeDelivery ? deliveryFeeCents : 0);
    const bestBenefit = bestDiscount + (bestFree ? deliveryFeeCents : 0);
    if (benefit > bestBenefit) {
      best = promo;
      bestDiscount = res.discountCents;
      bestFree = res.freeDelivery;
    }
  }
  return { matchedPromo: best, discountCents: bestDiscount, freeDelivery: bestFree };
}
