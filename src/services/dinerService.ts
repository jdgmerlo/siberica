import type {
  DinerSavedItemRecord,
  DinerUserProfile,
  PublicRecommendationPayload,
  ResolvedSibericaQrPayload,
} from '../types.ts';
import { apiRequest, type ApiRequester } from './apiClient.ts';

export interface DinerSessionPayload {
  user: DinerUserProfile;
  savedItems: DinerSavedItemRecord[];
}

export interface DinerGoogleClientConfig {
  enabled: boolean;
  apiKey?: string;
  authDomain?: string;
  projectId?: string;
  appId?: string;
}

export interface DinerServicePort {
  fetchSession(): Promise<DinerSessionPayload | null>;
  fetchGoogleConfig(): Promise<DinerGoogleClientConfig>;
  register(input: {
    displayName: string;
    email: string;
    password: string;
  }): Promise<DinerSessionPayload>;
  login(input: { email: string; password: string }): Promise<DinerSessionPayload>;
  loginWithGoogle(idToken: string): Promise<DinerSessionPayload>;
  logout(): Promise<void>;
  listSavedItems(): Promise<DinerSavedItemRecord[]>;
  saveItem(input: {
    branchId: number;
    productId?: number | null;
    note?: string;
  }): Promise<DinerSavedItemRecord>;
  updateSavedItemNote(id: number, note: string): Promise<DinerSavedItemRecord>;
  deleteSavedItem(id: number): Promise<{ deletedId: number }>;
  resolveQrToken(qrInput: string): Promise<ResolvedSibericaQrPayload>;
  fetchPublicRecommendation(shareCode: string): Promise<PublicRecommendationPayload>;
}

export function createDinerService(requester: ApiRequester = apiRequest): DinerServicePort {
  return {
    async fetchSession() {
      try {
        return await requester<DinerSessionPayload>('/api/diner/auth/me', {
          credentials: 'same-origin',
        });
      } catch {
        return null;
      }
    },

    async fetchGoogleConfig() {
      try {
        return await requester<DinerGoogleClientConfig>('/api/diner/auth/google-config', {
          credentials: 'same-origin',
        });
      } catch {
        return { enabled: false };
      }
    },

    async register(input) {
      return requester<DinerSessionPayload>('/api/diner/auth/register', {
        method: 'POST',
        body: input,
        credentials: 'same-origin',
        fallbackError: 'No se pudo crear tu cuenta.',
      });
    },

    async login(input) {
      return requester<DinerSessionPayload>('/api/diner/auth/login', {
        method: 'POST',
        body: input,
        credentials: 'same-origin',
        fallbackError: 'Correo o contraseña inválidos.',
      });
    },

    async loginWithGoogle(idToken) {
      return requester<DinerSessionPayload>('/api/diner/auth/google', {
        method: 'POST',
        body: { idToken },
        credentials: 'same-origin',
        fallbackError: 'No se pudo iniciar sesión con Google.',
      });
    },

    async logout() {
      try {
        await requester('/api/diner/auth/logout', {
          method: 'POST',
          credentials: 'same-origin',
        });
      } catch {
        // Ignore network errors while clearing cookie session
      }
    },

    async listSavedItems() {
      const data = await requester<{ items?: DinerSavedItemRecord[] }>('/api/diner/saved', {
        credentials: 'same-origin',
        fallbackError: 'No se pudieron cargar tus guardados.',
      });
      return Array.isArray(data?.items) ? data.items : [];
    },

    async saveItem(input) {
      const data = await requester<{ item: DinerSavedItemRecord }>('/api/diner/saved', {
        method: 'POST',
        body: input,
        credentials: 'same-origin',
        fallbackError: 'No se pudo guardar en tus favoritos.',
      });
      return data.item;
    },

    async updateSavedItemNote(id, note) {
      const data = await requester<{ item: DinerSavedItemRecord }>(
        `/api/diner/saved/${encodeURIComponent(String(id))}`,
        {
          method: 'PATCH',
          body: { note },
          credentials: 'same-origin',
          fallbackError: 'No se pudo guardar tu nota recomendada.',
        },
      );
      return data.item;
    },

    async deleteSavedItem(id) {
      return requester<{ deletedId: number }>(
        `/api/diner/saved/${encodeURIComponent(String(id))}`,
        {
          method: 'DELETE',
          credentials: 'same-origin',
          fallbackError: 'No se pudo quitar de tus guardados.',
        },
      );
    },

    async resolveQrToken(qrInput) {
      return requester<ResolvedSibericaQrPayload>('/api/diner/qr/resolve', {
        method: 'POST',
        body: { qrInput },
        credentials: 'same-origin',
        fallbackError: 'Este código QR no corresponde a un menú de restaurante asociado a SIBERICA.',
      });
    },

    async fetchPublicRecommendation(shareCode) {
      return requester<PublicRecommendationPayload>(
        `/api/public/recommendations/${encodeURIComponent(shareCode.trim())}`,
        {
          credentials: 'same-origin',
          fallbackError: 'Recomendación no encontrada o vencida.',
        },
      );
    },
  };
}

export const defaultDinerService = createDinerService();
