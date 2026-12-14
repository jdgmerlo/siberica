/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect } from 'react';
import { CustomerApp } from './components/CustomerApp.tsx';
import { ErrorReporterProvider, useErrorReporter } from './components/ErrorReporterProvider.tsx';
import { ExecutivePulseApp } from './components/ExecutivePulseApp.tsx';
import { KitchenKDSApp } from './components/KitchenKDSApp.tsx';
import { LegalDocsPage } from './components/LegalDocsPage.tsx';
import { OfflineIndicator } from './components/OfflineIndicator.tsx';
import { OwnerApp } from './components/OwnerApp.tsx';
import { PortalHomeView } from './components/PortalHomeView.tsx';
import { PWAUpdateBanner } from './components/PWAUpdateBanner.tsx';
import { PublicDeliveryStoreApp } from './components/PublicDeliveryStoreApp.tsx';
import { PublicVenueApp } from './components/PublicVenueApp.tsx';
import { QuieroComerApp } from './components/QuieroComerApp.tsx';
import { RestaurantAdminApp } from './components/RestaurantAdminApp.tsx';
import { SaasLandingApp, type OnboardingAuthSuccessPayload } from './components/SaasLandingApp.tsx';
import { SibericaLogo } from './components/SibericaLogo.tsx';
import { WaiterKitchenApp } from './components/WaiterKitchenApp.tsx';
import { useAuthSession } from './hooks/useAuthSession.ts';
import { useSpaRouter } from './hooks/useSpaRouter.ts';

function AppContent() {
  const { route, navigate } = useSpaRouter();
  const {
    authToken,
    authUser,
    memberships,
    authError,
    authHydrating,
    systemVersion,
    handleLogin,
    handleLogout,
    handleSwitchSession,
  } = useAuthSession();

  const { setReporterContext } = useErrorReporter();

  useEffect(() => {
    if (route.kind === 'portal' || route.kind === 'saas' || route.kind === 'comer') {
      setReporterContext({
        sourceApp: 'portal',
        tenantId: null,
        tenantName:
          route.kind === 'comer'
            ? 'SIBERICA Go'
            : route.kind === 'saas'
              ? 'SIBERICA Comercial'
              : 'Portal SIBERICA',
        authToken: null,
        qrSessionId: null,
      });
    }
  }, [route.kind, setReporterContext]);

  const handleOnboardingAuthComplete = useCallback(
    (
      payload: OnboardingAuthSuccessPayload,
      options?: { openImport?: boolean; initialRoute?: 'admin' | 'waiter' },
    ) => {
      handleSwitchSession(payload.token, payload.user, payload.memberships);
      const targetUrl =
        options?.initialRoute === 'waiter'
          ? `/waiter?tenantId=${payload.tenant.id}`
          : options?.openImport
            ? `/admin?tenantId=${payload.tenant.id}&tab=menu&openImport=1`
            : `/admin?tenantId=${payload.tenant.id}`;
      navigate(targetUrl);
    },
    [handleSwitchSession, navigate],
  );

  if (route.kind === 'comer') {
    return (
      <>
        <QuieroComerApp />
        <OfflineIndicator />
      </>
    );
  }

  if (route.kind === 'legal') {
    return (
      <>
        <LegalDocsPage initialDoc={route.doc} onBack={() => navigate('/')} />
        <OfflineIndicator />
      </>
    );
  }

  if (route.kind === 'saas') {
    return (
      <>
        <SaasLandingApp onAuthComplete={handleOnboardingAuthComplete} />
        <OfflineIndicator />
      </>
    );
  }

  if (route.kind === 'qr') {
    return (
      <>
        <CustomerApp initialQrToken={route.qrToken} />
        <OfflineIndicator />
      </>
    );
  }

  if (route.kind === 'waitlist' || route.kind === 'reserve') {
    return (
      <>
        <PublicVenueApp
          slug={route.slug}
          isLegacyWaitlistPath={route.kind === 'waitlist'}
        />
        <OfflineIndicator />
      </>
    );
  }

  if (route.kind === 'store') {
    return (
      <>
        <PublicDeliveryStoreApp slug={route.slug} />
        <OfflineIndicator />
      </>
    );
  }

  if (
    authHydrating &&
    !authToken &&
    (route.kind === 'waiter' ||
      route.kind === 'kitchen' ||
      route.kind === 'admin' ||
      route.kind === 'pulso')
  ) {
    return (
      <div
        className={`min-h-screen flex flex-col items-center justify-center p-6 ${
          route.kind === 'kitchen' ? 'bg-[#090d16] text-slate-100' : 'bg-[#F3F6FA] text-[#061B36]'
        }`}
      >
        <div
          className={`flex flex-col items-center gap-4 rounded-2xl border px-8 py-7 text-center shadow-sm ${
            route.kind === 'kitchen'
              ? 'border-slate-800 bg-slate-900/95 text-slate-100'
              : 'border-[#DCE5F0] bg-white text-[#061B36]'
          }`}
        >
          <SibericaLogo variant={route.kind === 'kitchen' ? 'dark' : 'light'} size="md" />
          <div className="h-6 w-6 animate-spin rounded-full border-2 border-blue-600 border-t-transparent" />
          <p className={`text-xs font-semibold ${route.kind === 'kitchen' ? 'text-slate-300' : 'text-slate-600'}`}>
            Verificando sesión activa...
          </p>
        </div>
        <OfflineIndicator />
      </div>
    );
  }

  if (route.kind === 'waiter') {
    return (
      <>
        <WaiterKitchenApp
          initialTenantId={route.tenantId}
          authToken={authToken}
          authUser={authUser}
          memberships={memberships}
          authError={authError}
          onLogin={handleLogin}
          onLogout={handleLogout}
          onSwitchSession={handleSwitchSession}
        />
        <OfflineIndicator />
      </>
    );
  }

  if (route.kind === 'kitchen') {
    return (
      <>
        <KitchenKDSApp
          initialTenantId={route.tenantId}
          authToken={authToken}
          authUser={authUser}
          memberships={memberships}
          authError={authError}
          onLogin={handleLogin}
          onLogout={handleLogout}
          onSwitchSession={handleSwitchSession}
        />
        <OfflineIndicator />
      </>
    );
  }

  if (route.kind === 'admin') {
    return (
      <>
        <RestaurantAdminApp
          initialTenantId={route.tenantId}
          authToken={authToken}
          authUser={authUser}
          memberships={memberships}
          authError={authError}
          onLogin={handleLogin}
          onLogout={handleLogout}
          onSwitchSession={handleSwitchSession}
        />
        <OfflineIndicator />
      </>
    );
  }

  if (route.kind === 'pulso') {
    return (
      <>
        <ExecutivePulseApp
          initialTenantId={route.tenantId}
          authToken={authToken}
          authUser={authUser}
          memberships={memberships}
          authError={authError}
          onLogin={handleLogin}
          onLogout={handleLogout}
          onSwitchSession={handleSwitchSession}
        />
        <OfflineIndicator />
      </>
    );
  }

  if (route.kind === 'owner') {
    return (
      <>
        <OwnerApp />
        <OfflineIndicator />
      </>
    );
  }

  return <PortalHomeView systemVersion={systemVersion} />;
}

export default function App() {
  return (
    <ErrorReporterProvider>
      <PWAUpdateBanner />
      <AppContent />
    </ErrorReporterProvider>
  );
}
