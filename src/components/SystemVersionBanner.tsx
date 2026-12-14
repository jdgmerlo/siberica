import { useEffect, useRef } from 'react';

interface SystemVersionBannerProps {
  appVersion?: string | null;
  systemVersion?: string | null;
  systemVersionNotes?: string | null;
  authToken: string | null;
  tenantId: number | null;
  onUpdated?: (newVersion: string) => void;
  darkSurface?: boolean;
}

export function SystemVersionBanner({
  appVersion,
  systemVersion,
  authToken,
  tenantId,
  onUpdated,
}: SystemVersionBannerProps) {
  const syncingRef = useRef<string>('');
  const currentVer = String(appVersion || '').trim();
  const targetVer = String(systemVersion || '').trim();

  useEffect(() => {
    const syncWhenOnline = async () => {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      if (!authToken || !tenantId || !currentVer || !targetVer || currentVer === targetVer) {
        return;
      }
      const syncKey = `${tenantId}:${currentVer}->${targetVer}`;
      if (syncingRef.current === syncKey) return;
      syncingRef.current = syncKey;

      try {
        const res = await fetch(`/api/staff/version/ack?tenantId=${tenantId}`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${authToken}`,
          },
          body: JSON.stringify({ tenantId }),
        });
        if (!res.ok) {
          syncingRef.current = '';
          return;
        }
        const data = await res.json();
        const nextVer = String(data.appVersion || targetVer);
        onUpdated?.(nextVer);
      } catch {
        syncingRef.current = '';
      }
    };

    void syncWhenOnline();

    if (typeof window !== 'undefined') {
      const handleOnline = () => {
        void syncWhenOnline();
      };
      window.addEventListener('online', handleOnline);
      return () => window.removeEventListener('online', handleOnline);
    }
    return undefined;
  }, [appVersion, systemVersion, authToken, tenantId, currentVer, targetVer, onUpdated]);

  return null;
}
