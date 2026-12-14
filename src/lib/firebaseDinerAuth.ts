import { getApp, getApps, initializeApp } from 'firebase/app';
import { GoogleAuthProvider, getAuth, signInWithPopup } from 'firebase/auth';
import type { DinerGoogleClientConfig } from '../services/dinerService.ts';

const FIREBASE_DINER_APP_NAME = 'siberica-diner-google';

export async function signInWithFirebaseGooglePopup(
  config: DinerGoogleClientConfig,
): Promise<string> {
  if (!config.enabled || !config.apiKey || !config.authDomain || !config.projectId || !config.appId) {
    throw new Error('El acceso con Google no está configurado en este entorno.');
  }

  const existing = getApps().find((a) => a.name === FIREBASE_DINER_APP_NAME);
  const app = existing
    ? getApp(FIREBASE_DINER_APP_NAME)
    : initializeApp(
        {
          apiKey: config.apiKey,
          authDomain: config.authDomain,
          projectId: config.projectId,
          appId: config.appId,
        },
        FIREBASE_DINER_APP_NAME,
      );

  const auth = getAuth(app);
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });

  try {
    const credential = await signInWithPopup(auth, provider);
    const idToken = await credential.user.getIdToken(true);
    if (!idToken) {
      throw new Error('No se recibió el token de verificación de Google.');
    }
    return idToken;
  } catch (err) {
    const code = (err as { code?: string } | null)?.code || '';
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
      throw new Error('Cancelaste la ventana de acceso con Google.');
    }
    if (code === 'auth/popup-blocked') {
      throw new Error('Tu navegador bloqueó la ventana emergente de Google. Permití popups para continuar.');
    }
    if (code === 'auth/unauthorized-domain') {
      throw new Error(
        'Este dominio todavía no está autorizado para Google Sign-In. Ingresá con tu correo y contraseña.',
      );
    }
    throw err instanceof Error ? err : new Error('No se pudo completar el ingreso con Google.');
  }
}
