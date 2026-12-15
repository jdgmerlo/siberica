import type { TableStatus } from '../../types.ts';

export interface DraftOrderLine {
  key: string;
  productId: number;
  productName: string;
  quantity: number;
  unitPriceCents: number;
  variantId?: string;
  variantName?: string;
  modifierOptionIds: string[];
  modifiersSummary: string[];
  comboOptionIds?: string[];
  comboSummary?: string[];
  notes: string;
}

export const TABLE_STATUS_BADGE: Record<TableStatus, { label: string; classes: string }> = {
  available: { label: 'Libre', classes: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  browsing: { label: 'Mirando carta', classes: 'bg-cyan-50 text-cyan-800 border-cyan-200' },
  occupied: { label: 'Ocupada', classes: 'bg-sky-50 text-sky-700 border-sky-200' },
  attention_needed: {
    label: 'Requiere Mozo',
    classes: 'bg-amber-50 text-amber-800 border-amber-300',
  },
  reserved: { label: 'Reservada', classes: 'bg-violet-50 text-violet-800 border-violet-300' },
};
