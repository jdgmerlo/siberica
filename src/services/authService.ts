import type { AuthUserSummary, MembershipSummary } from '../types.ts';
import { apiRequest, type ApiRequester } from './apiClient.ts';

export interface AuthSessionResponse {
  token: string;
  user: AuthUserSummary;
  memberships: MembershipSummary[];
}

export interface SaasPublicInfoResponse {
  systemVersion?: string;
}

export interface AuthServicePort {
  fetchSaasPublicInfo(): Promise<SaasPublicInfoResponse | null>;
  fetchCurrentSession(): Promise<Partial<AuthSessionResponse> | null>;
  login(email: string, password: string): Promise<AuthSessionResponse>;
  logout(token?: string | null): Promise<void>;
}

export function createAuthService(requester: ApiRequester = apiRequest): AuthServicePort {
  return {
    async fetchSaasPublicInfo() {
      try {
        return await requester<SaasPublicInfoResponse>('/api/public/saas-info');
      } catch {
        return null;
      }
    },

    async fetchCurrentSession() {
      try {
        return await requester<Partial<AuthSessionResponse>>('/api/auth/me', {
          credentials: 'same-origin',
        });
      } catch {
        return null;
      }
    },

    async login(email: string, password: string) {
      return requester<AuthSessionResponse>('/api/auth/login', {
        method: 'POST',
        body: { email, password },
        credentials: 'same-origin',
        fallbackError: 'Correo o contraseña inválidos.',
      });
    },

    async logout(token?: string | null) {
      try {
        await requester('/api/auth/logout', {
          method: 'POST',
          token: token || undefined,
          credentials: 'same-origin',
        });
      } catch {
        // Ignore network errors when clearing cookie session
      }
    },
  };
}

export const defaultAuthService = createAuthService();
