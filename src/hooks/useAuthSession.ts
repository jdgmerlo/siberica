import { useCallback, useEffect, useState } from 'react';
import { defaultAuthService, type AuthServicePort } from '../services/authService.ts';
import type { AuthUserSummary, MembershipSummary } from '../types.ts';

export function useAuthSession(authService: AuthServicePort = defaultAuthService) {
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [authUser, setAuthUser] = useState<AuthUserSummary | null>(null);
  const [memberships, setMemberships] = useState<MembershipSummary[]>([]);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authHydrating, setAuthHydrating] = useState(true);
  const [systemVersion, setSystemVersion] = useState<string>('1.0.0');

  useEffect(() => {
    let active = true;
    void authService.fetchSaasPublicInfo().then((data) => {
      if (active && data?.systemVersion) {
        setSystemVersion(String(data.systemVersion));
      }
    });
    return () => {
      active = false;
    };
  }, [authService]);

  useEffect(() => {
    let active = true;
    void authService
      .fetchCurrentSession()
      .then((data) => {
        if (!active || !data?.token || !data?.user) return;
        setAuthToken(data.token);
        setAuthUser(data.user);
        setMemberships(data.memberships || []);
        setAuthError(null);
      })
      .finally(() => {
        if (active) setAuthHydrating(false);
      });
    return () => {
      active = false;
    };
  }, [authService]);

  const handleLogin = useCallback(
    async (email: string, password: string) => {
      setAuthError(null);
      try {
        const data = await authService.login(email, password);
        setAuthToken(data.token);
        setAuthUser(data.user);
        setMemberships(data.memberships || []);
        setAuthHydrating(false);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Correo o contraseña inválidos.';
        setAuthError(msg);
        throw new Error(msg);
      }
    },
    [authService],
  );

  const handleLogout = useCallback(() => {
    const tokenToRevoke = authToken;
    setAuthToken(null);
    setAuthUser(null);
    setMemberships([]);
    setAuthError(null);
    setAuthHydrating(false);
    void authService.logout(tokenToRevoke);
  }, [authService, authToken]);

  const handleSwitchSession = useCallback(
    (token: string, user: AuthUserSummary, nextMemberships: MembershipSummary[]) => {
      setAuthToken(token);
      setAuthUser(user);
      setMemberships(nextMemberships);
      setAuthError(null);
      setAuthHydrating(false);
    },
    [],
  );

  return {
    authToken,
    authUser,
    memberships,
    authError,
    authHydrating,
    systemVersion,
    handleLogin,
    handleLogout,
    handleSwitchSession,
  };
}
