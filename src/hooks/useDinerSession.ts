import { useCallback, useEffect, useMemo, useState } from 'react';
import { signInWithFirebaseGooglePopup } from '../lib/firebaseDinerAuth.ts';
import {
  defaultDinerService,
  type DinerGoogleClientConfig,
  type DinerServicePort,
} from '../services/dinerService.ts';
import type {
  DinerSavedItemRecord,
  DinerUserProfile,
  PublicRecommendationPayload,
  ResolvedSibericaQrPayload,
} from '../types.ts';

export function useDinerSession(dinerService: DinerServicePort = defaultDinerService) {
  const [dinerUser, setDinerUser] = useState<DinerUserProfile | null>(null);
  const [savedItems, setSavedItems] = useState<DinerSavedItemRecord[]>([]);
  const [hydrating, setHydrating] = useState(true);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [googleConfig, setGoogleConfig] = useState<DinerGoogleClientConfig>({ enabled: false });

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const [sessionRes, gCfg] = await Promise.all([
          dinerService.fetchSession(),
          dinerService.fetchGoogleConfig(),
        ]);
        if (!active) return;
        if (sessionRes?.user) {
          setDinerUser(sessionRes.user);
          setSavedItems(Array.isArray(sessionRes.savedItems) ? sessionRes.savedItems : []);
        } else {
          setDinerUser(null);
          setSavedItems([]);
        }
        setGoogleConfig(gCfg);
      } finally {
        if (active) setHydrating(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [dinerService]);

  const clearAuthError = useCallback(() => setAuthError(null), []);

  const login = useCallback(
    async (email: string, password: string) => {
      setAuthBusy(true);
      setAuthError(null);
      try {
        const data = await dinerService.login({ email, password });
        setDinerUser(data.user);
        setSavedItems(data.savedItems || []);
        return data;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Correo o contraseña inválidos.';
        setAuthError(msg);
        throw err;
      } finally {
        setAuthBusy(false);
      }
    },
    [dinerService],
  );

  const register = useCallback(
    async (displayName: string, email: string, password: string) => {
      setAuthBusy(true);
      setAuthError(null);
      try {
        const data = await dinerService.register({ displayName, email, password });
        setDinerUser(data.user);
        setSavedItems(data.savedItems || []);
        return data;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'No se pudo crear tu cuenta.';
        setAuthError(msg);
        throw err;
      } finally {
        setAuthBusy(false);
      }
    },
    [dinerService],
  );

  const loginWithGoogle = useCallback(async () => {
    setAuthBusy(true);
    setAuthError(null);
    try {
      const idToken = await signInWithFirebaseGooglePopup(googleConfig);
      const data = await dinerService.loginWithGoogle(idToken);
      setDinerUser(data.user);
      setSavedItems(data.savedItems || []);
      return data;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'No se pudo iniciar sesión con Google.';
      setAuthError(msg);
      throw err;
    } finally {
      setAuthBusy(false);
    }
  }, [dinerService, googleConfig]);

  const logout = useCallback(async () => {
    setAuthBusy(true);
    try {
      await dinerService.logout();
      setDinerUser(null);
      setSavedItems([]);
      setAuthError(null);
    } finally {
      setAuthBusy(false);
    }
  }, [dinerService]);

  const saveItem = useCallback(
    async (input: { branchId: number; productId?: number | null; note?: string }) => {
      const saved = await dinerService.saveItem(input);
      setSavedItems((prev) => {
        const filtered = prev.filter((item) => item.id !== saved.id);
        return [saved, ...filtered];
      });
      return saved;
    },
    [dinerService],
  );

  const updateSavedNote = useCallback(
    async (id: number, note: string) => {
      const updated = await dinerService.updateSavedItemNote(id, note);
      setSavedItems((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
      return updated;
    },
    [dinerService],
  );

  const removeSavedItem = useCallback(
    async (id: number) => {
      await dinerService.deleteSavedItem(id);
      setSavedItems((prev) => prev.filter((item) => item.id !== id));
    },
    [dinerService],
  );

  const resolveQrToken = useCallback(
    async (qrInput: string): Promise<ResolvedSibericaQrPayload> => {
      return dinerService.resolveQrToken(qrInput);
    },
    [dinerService],
  );

  const fetchRecommendation = useCallback(
    async (shareCode: string): Promise<PublicRecommendationPayload> => {
      return dinerService.fetchPublicRecommendation(shareCode);
    },
    [dinerService],
  );

  const savedBranchItems = useMemo(
    () => savedItems.filter((item) => item.itemType === 'restaurant'),
    [savedItems],
  );

  const savedDishItems = useMemo(
    () => savedItems.filter((item) => item.itemType === 'dish'),
    [savedItems],
  );

  const savedBranchIds = useMemo(
    () => savedBranchItems.map((item) => item.branchId),
    [savedBranchItems],
  );

  const findSavedBranchItem = useCallback(
    (branchId: number) =>
      savedItems.find((item) => item.itemType === 'restaurant' && item.branchId === branchId) ||
      null,
    [savedItems],
  );

  const findSavedDishItem = useCallback(
    (branchId: number, productId: number) =>
      savedItems.find(
        (item) =>
          item.itemType === 'dish' && item.branchId === branchId && item.productId === productId,
      ) || null,
    [savedItems],
  );

  const forceClearSession = useCallback(() => {
    setDinerUser(null);
    setSavedItems([]);
    setAuthError('Tu sesión expiró. Iniciá sesión nuevamente.');
  }, []);

  return {
    dinerUser,
    savedItems,
    savedBranchItems,
    savedDishItems,
    savedBranchIds,
    hydrating,
    authBusy,
    authError,
    googleEnabled: Boolean(googleConfig.enabled),
    clearAuthError,
    forceClearSession,
    login,
    register,
    loginWithGoogle,
    logout,
    saveItem,
    updateSavedNote,
    removeSavedItem,
    resolveQrToken,
    fetchRecommendation,
    findSavedBranchItem,
    findSavedDishItem,
  };
}
