import jsQR from 'jsqr';
import {
  Camera,
  CheckCircle2,
  QrCode,
  RefreshCw,
  ShieldAlert,
  UserCheck,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import type { DinerUserProfile, ResolvedSibericaQrPayload } from '../../types.ts';

interface BarcodeDetectorLike {
  detect(source: ImageBitmapSource): Promise<Array<{ rawValue?: string }>>;
}

interface DinerQrScannerModalProps {
  isOpen: boolean;
  onClose: () => void;
  dinerUser: DinerUserProfile | null;
  onOpenAuth: () => void;
  onResolveQr: (qrInput: string) => Promise<ResolvedSibericaQrPayload>;
  onNavigateToQr?: (resolved: ResolvedSibericaQrPayload) => void;
}

export function DinerQrScannerModal({
  isOpen,
  onClose,
  dinerUser,
  onOpenAuth,
  onResolveQr,
  onNavigateToQr,
}: DinerQrScannerModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const resolvingRef = useRef(false);
  const lastScannedRef = useRef('');

  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [manualInput, setManualInput] = useState('');
  const [resolving, setResolving] = useState(false);
  const [resolveError, setResolveError] = useState<string | null>(null);
  const [resolvedMatch, setResolvedMatch] = useState<ResolvedSibericaQrPayload | null>(null);

  const stopCamera = useCallback(() => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
  }, []);

  const navigateSafely = useCallback(
    (resolved: ResolvedSibericaQrPayload) => {
      stopCamera();
      if (onNavigateToQr) {
        onNavigateToQr(resolved);
        onClose();
        return;
      }
      if (resolved.redirectPath.startsWith('/qr/')) {
        window.location.assign(resolved.redirectPath);
      }
    },
    [onClose, onNavigateToQr, stopCamera],
  );

  const handleResolveCandidate = useCallback(
    async (rawQr: string) => {
      const clean = rawQr.trim();
      if (!clean || resolvingRef.current) return;
      resolvingRef.current = true;
      setResolving(true);
      setResolveError(null);
      try {
        const match = await onResolveQr(clean);
        setResolvedMatch(match);
        stopCamera();
        window.setTimeout(() => {
          navigateSafely(match);
        }, 350);
      } catch (err) {
        setResolveError(
          err instanceof Error
            ? err.message
            : 'Este código QR no corresponde a un menú de restaurante asociado a SIBERICA.',
        );
      } finally {
        resolvingRef.current = false;
        setResolving(false);
      }
    },
    [navigateSafely, onResolveQr, stopCamera],
  );

  const startCamera = useCallback(async () => {
    if (!dinerUser) return;
    stopCamera();
    setCameraError(null);
    setResolveError(null);
    lastScannedRef.current = '';

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      !navigator.mediaDevices.getUserMedia
    ) {
      setCameraError(
        'Este navegador no habilita acceso a la cámara. Ingresá el token o enlace QR manualmente abajo.',
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      });
      streamRef.current = stream;
      setCameraActive(true);
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }

      const BarcodeDetectorCtor = (
        window as unknown as {
          BarcodeDetector?: new (opts?: { formats?: string[] }) => BarcodeDetectorLike;
        }
      ).BarcodeDetector;
      const detector = BarcodeDetectorCtor
        ? new BarcodeDetectorCtor({ formats: ['qr_code'] })
        : null;

      let lastTickAt = 0;

      const scanFrame = async (now: number) => {
        if (!streamRef.current) return;
        const video = videoRef.current;
        if (video && video.readyState >= 2 && now - lastTickAt >= 180 && !resolvingRef.current) {
          lastTickAt = now;
          let detectedText = '';

          if (detector) {
            try {
              const found = await detector.detect(video);
              detectedText = found[0]?.rawValue?.trim() || '';
            } catch {
              detectedText = '';
            }
          }

          if (!detectedText && canvasRef.current && video.videoWidth > 0 && video.videoHeight > 0) {
            const canvas = canvasRef.current;
            const targetW = Math.min(640, video.videoWidth);
            const targetH = Math.round((video.videoHeight / video.videoWidth) * targetW);
            canvas.width = targetW;
            canvas.height = targetH;
            const ctx = canvas.getContext('2d', { willReadFrequently: true });
            if (ctx) {
              ctx.drawImage(video, 0, 0, targetW, targetH);
              const img = ctx.getImageData(0, 0, targetW, targetH);
              const code = jsQR(img.data, img.width, img.height, {
                inversionAttempts: 'dontInvert',
              });
              if (code?.data) {
                detectedText = code.data.trim();
              }
            }
          }

          if (detectedText && detectedText !== lastScannedRef.current) {
            lastScannedRef.current = detectedText;
            void handleResolveCandidate(detectedText);
            return;
          }
        }
        rafRef.current = window.requestAnimationFrame((t) => void scanFrame(t));
      };

      rafRef.current = window.requestAnimationFrame((t) => void scanFrame(t));
    } catch {
      stopCamera();
      setCameraError(
        'No pudimos acceder a la cámara (permiso denegado o sin cámara disponible). Podés pegar el código o enlace QR manualmente.',
      );
    }
  }, [dinerUser, handleResolveCandidate, stopCamera]);

  useEffect(() => {
    if (!isOpen) {
      stopCamera();
      setResolvedMatch(null);
      setResolveError(null);
      setCameraError(null);
      return;
    }
    if (dinerUser) {
      void startCamera();
    }
    return () => {
      stopCamera();
    };
  }, [isOpen, dinerUser, startCamera, stopCamera]);

  if (!isOpen) return null;

  const handleManualSubmit = (e: FormEvent) => {
    e.preventDefault();
    void handleResolveCandidate(manualInput);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-[#061B36]/65 p-0 backdrop-blur-xs sm:items-center sm:p-4"
      onClick={() => {
        stopCamera();
        onClose();
      }}
    >
      <div
        className="max-h-[92vh] w-full max-w-md overflow-y-auto rounded-t-3xl bg-white shadow-2xl sm:rounded-3xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mx-auto mt-2.5 h-1.5 w-10 rounded-full bg-slate-300 sm:hidden" />
        <div className="flex items-center justify-between gap-3 border-b border-[#DCE5F0] px-5 py-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#061B36] text-amber-400">
              <QrCode className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <p className="text-[11px] font-bold uppercase tracking-wider text-blue-700">
                Mesa SIBERICA
              </p>
              <h2 className="truncate font-display text-base font-extrabold text-[#061B36]">
                Escanear QR de restaurante
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              stopCamera();
              onClose();
            }}
            aria-label="Cerrar escáner QR"
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#DCE5F0] text-slate-600 hover:bg-slate-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {!dinerUser ? (
            <div className="space-y-4 rounded-2xl border border-[#DCE5F0] bg-[#F8FAFC] p-5 text-center">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#061B36] text-sky-400">
                <UserCheck className="h-6 w-6" />
              </div>
              <div className="space-y-1.5">
                <h3 className="font-display text-base font-extrabold text-[#061B36]">
                  Iniciá sesión para usar el escáner QR
                </h3>
                <p className="text-xs leading-relaxed text-slate-600">
                  Cuando escaneás desde tu cuenta SIBERICA validamos que el QR pertenezca a un
                  restaurante oficial de la red y guardamos tus platos favoritos en tu perfil.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenAuth();
                }}
                className="inline-flex min-h-[46px] w-full items-center justify-center rounded-xl bg-[#061B36] px-4 text-sm font-extrabold text-white hover:bg-slate-800"
              >
                Iniciar sesión o crear cuenta
              </button>
            </div>
          ) : (
            <>
              <div className="overflow-hidden rounded-2xl border border-[#DCE5F0] bg-slate-950">
                <div className="relative aspect-[4/3] w-full flex items-center justify-center">
                  <video
                    ref={videoRef}
                    playsInline
                    muted
                    className={`h-full w-full object-cover ${cameraActive ? 'block' : 'hidden'}`}
                  />
                  <canvas ref={canvasRef} className="hidden" />
                  {!cameraActive && (
                    <div className="flex flex-col items-center justify-center gap-3 p-6 text-center text-slate-300">
                      <Camera className="h-8 w-8 text-amber-400" />
                      <p className="text-xs leading-relaxed">
                        {cameraError || 'Activá la cámara trasera para leer el QR de la mesa.'}
                      </p>
                      <button
                        type="button"
                        onClick={() => void startCamera()}
                        className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-amber-500 px-4 text-xs font-extrabold text-[#061B36] hover:bg-amber-400"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        Activar cámara
                      </button>
                    </div>
                  )}
                  {cameraActive && (
                    <div className="pointer-events-none absolute inset-6 rounded-2xl border-2 border-amber-400/80 shadow-[0_0_0_9999px_rgba(6,27,54,0.35)]" />
                  )}
                </div>
              </div>

              {resolvedMatch && (
                <div className="space-y-2 rounded-2xl border border-emerald-300 bg-emerald-50 p-4">
                  <div className="flex items-center gap-2 text-xs font-extrabold text-emerald-900">
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" />
                    <span>QR verificado · {resolvedMatch.tenantName}</span>
                  </div>
                  <p className="text-xs text-emerald-800">
                    {resolvedMatch.branchName} · Mesa{' '}
                    <span className="font-mono font-bold">{resolvedMatch.tableCode}</span>
                  </p>
                  <button
                    type="button"
                    onClick={() => navigateSafely(resolvedMatch)}
                    className="inline-flex min-h-[42px] w-full items-center justify-center rounded-xl bg-emerald-700 px-4 text-xs font-extrabold text-white hover:bg-emerald-800"
                  >
                    Abrir Carta de la Mesa
                  </button>
                </div>
              )}

              {resolveError && (
                <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-800">
                  <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-red-700" />
                  <span>{resolveError}</span>
                </div>
              )}

              <form onSubmit={handleManualSubmit} className="space-y-2.5 border-t border-slate-100 pt-3">
                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-slate-700">
                    O ingresá el token / enlace del QR manualmente
                  </span>
                  <input
                    type="text"
                    value={manualInput}
                    onChange={(e) => setManualInput(e.target.value)}
                    placeholder="Ej: qr-1-m-01-... o /qr/..."
                    className="min-h-[44px] w-full rounded-xl border border-[#DCE5F0] bg-[#F8FAFC] px-3.5 font-mono text-xs text-[#061B36] focus:border-blue-700 focus:bg-white focus:outline-none"
                  />
                </label>
                <button
                  type="submit"
                  disabled={resolving || !manualInput.trim()}
                  className="inline-flex min-h-[44px] w-full items-center justify-center rounded-xl bg-[#061B36] px-4 text-xs font-extrabold text-white hover:bg-slate-800 disabled:opacity-50"
                >
                  {resolving ? 'Verificando mesa en SIBERICA...' : 'Validar y abrir carta'}
                </button>
              </form>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
