import type { messageDeliveries, promotions } from '../schema.ts';
import type {
  MessageDeliveryRecord,
  PromotionRecord,
  PromotionType,
} from '../../types.ts';

export function serializePromotion(row: typeof promotions.$inferSelect): PromotionRecord {
  return {
    ...row,
    type: (row.type as PromotionType) || 'percent_discount',
    channel: (row.channel as PromotionRecord['channel']) || 'all',
    daysOfWeekJson: Array.isArray(row.daysOfWeekJson) ? row.daysOfWeekJson : [0, 1, 2, 3, 4, 5, 6],
    createdAt: row.createdAt.toISOString(),
  };
}

export function serializeMessageDelivery(
  row: typeof messageDeliveries.$inferSelect,
): MessageDeliveryRecord {
  return {
    ...row,
    channel: row.channel === 'whatsapp' ? 'whatsapp' : 'email',
    status: (row.status as MessageDeliveryRecord['status']) || 'simulated',
    createdAt: row.createdAt.toISOString(),
  };
}
