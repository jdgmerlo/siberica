import type {
  Category,
  FlashOfferRecord,
  Product,
  PublicDiscoveryFlashHappyHour,
  PublicDiscoveryOffer,
  PublicDiscoveryVenue,
} from '../types.ts';
import { apiRequest, type ApiRequester } from './apiClient.ts';

export interface DiscoveryFeedQuery {
  lat?: number;
  lng?: number;
  radiusKm?: number;
  geoOnly?: boolean;
  onlyOffers?: boolean;
  onlyAvailableTables?: boolean;
  q?: string;
  cuisine?: string;
}

export interface VenueDetailPayload {
  tenant: {
    id: number;
    name: string;
    slug: string;
    city: string;
    isFreeTier?: boolean;
    publicBookingEnabled: boolean;
    deliveryEnabled: boolean;
    pickupEnabled: boolean;
  };
  branch: {
    id: number;
    name: string;
    address: string;
    phone: string;
    cuisineTag: string;
    discoveryBio: string;
    coverImageUrl: string;
    latitude: number | null;
    longitude: number | null;
    availableTablesCount: number;
    totalTablesCount: number;
    occupancyPct?: number;
    flashHappyHour?: PublicDiscoveryFlashHappyHour | null;
  };
  activeFlashOffers?: FlashOfferRecord[];
  activeOffers: PublicDiscoveryOffer[];
  categories: Category[];
  products: Product[];
}

export interface QuickBookingPayload {
  branchId: number;
  customerName: string;
  customerPhone: string;
  partySize: number;
  reservedFor: string;
  notes: string;
}

export interface QuickBookingResponse {
  reservation?: {
    tableCode?: string;
    reservedFor?: string;
  };
  table?: {
    code?: string;
  };
}

export interface DiscoveryServicePort {
  listVenues(query: DiscoveryFeedQuery): Promise<PublicDiscoveryVenue[]>;
  getVenueDetail(slug: string, branchId: number): Promise<VenueDetailPayload>;
  createQuickBooking(slug: string, payload: QuickBookingPayload): Promise<QuickBookingResponse>;
}

export function createDiscoveryService(requester: ApiRequester = apiRequest): DiscoveryServicePort {
  return {
    async listVenues(query) {
      const params = new URLSearchParams();
      if (typeof query.lat === 'number' && typeof query.lng === 'number') {
        params.set('lat', String(query.lat));
        params.set('lng', String(query.lng));
        if (typeof query.radiusKm === 'number' && query.radiusKm > 0) {
          params.set('radiusKm', String(query.radiusKm));
        }
      }
      if (query.geoOnly) params.set('geoOnly', '1');
      if (query.onlyOffers) params.set('onlyOffers', '1');
      if (query.onlyAvailableTables) params.set('onlyAvailableTables', '1');
      if (query.q?.trim()) params.set('q', query.q.trim());
      if (query.cuisine && query.cuisine !== 'Todos') params.set('cuisine', query.cuisine);

      const data = await requester<{ venues?: PublicDiscoveryVenue[] }>(
        `/api/diner/go/venues?${params.toString()}`,
        {
          credentials: 'same-origin',
          fallbackError: 'No se pudieron cargar los restaurantes abiertos.',
        },
      );
      return Array.isArray(data?.venues) ? data.venues : [];
    },

    async getVenueDetail(slug, branchId) {
      return requester<VenueDetailPayload>(
        `/api/diner/go/venues/${encodeURIComponent(slug)}?branchId=${branchId}`,
        {
          credentials: 'same-origin',
          fallbackError: 'No se pudo cargar la carta del restaurante.',
        },
      );
    },

    async createQuickBooking(slug, payload) {
      return requester<QuickBookingResponse>(
        `/api/diner/go/venues/${encodeURIComponent(slug)}/quick-book`,
        {
          method: 'POST',
          body: payload,
          credentials: 'same-origin',
          fallbackError: 'No se pudo confirmar tu mesa ahora.',
        },
      );
    },
  };
}

export const defaultDiscoveryService = createDiscoveryService();
