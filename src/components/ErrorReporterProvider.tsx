import { AlertOctagon, Bug, CheckCircle2, Send, X } from 'lucide-react';
import {
  Component,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ErrorInfo,
  type ReactNode,
} from 'react';
import type { ErrorReportSeverity, ErrorReportSourceApp } from '../types.ts';

export interface ErrorReporterContextState {
  tenantId: number | null;
  tenantName: string | null;
  sourceApp: ErrorReportSourceApp;
  authToken: string | null;
  qrSessionId: string | null;
}

export interface CapturedErrorEntry {
  id: string;
  message: string;
  stackTrace: string;
  severity: ErrorReportSeverity;
  timestamp: string;
  reportedId: number | null;
  reporting: boolean;
  reportFailed: string | null;
}

interface ErrorReporterContextValue {
  context: ErrorReporterContextState;
  setReporterContext: (patch: Partial<ErrorReporterContextState>) => void;
  captureError: (
    message: string,
    opts?: { severity?: ErrorReportSeverity; stackTrace?: string; silent?: boolean },
  ) => void;
  reportErrorNow: (input: {
    message: string;
    severity?: ErrorReportSeverity;
    stackTrace?: string;
    userNotes?: string;
  }) => Promise<{ id: number; tenantName: string }>;
  dismissActiveError: () => void;
}

const DEFAULT_CTX: ErrorReporterContextState = {
  tenantId: null,
  tenantName: null,
  sourceApp: 'portal',
  authToken: null,
  qrSessionId: null,
};

const ErrorReporterContext = createContext<ErrorReporterContextValue | null>(null);

function isBenignDevNoise(message: string): boolean {
  const lower = message.toLowerCase();
  return (
    (lower.includes('vite') && lower.includes('websocket')) ||
    lower.includes('websocket connection to') ||
    lower.includes('websocket is already in closing or closed state') ||
    lower.includes('websocket is closed before the connection is established') ||
    lower.includes('[hmr]') ||
    lower.includes('workbox') ||
    lower.includes('resizeobserver loop') ||
    lower.includes('download the react devtools')
  );
}

function formatArgsToString(args: unknown[]): { message: string; stackTrace: string } {
  let stackTrace = '';
  const parts = args.map((arg) => {
    if (arg instanceof Error) {
      if (!stackTrace && arg.stack) stackTrace = arg.stack;
      return arg.message || arg.name;
    }
    if (typeof arg === 'string') return arg;
    try {
      return JSON.stringify(arg);
    } catch {
      return String(arg);
    }
  });
  return {
    message: parts.join(' ').trim().slice(0, 500) || 'Error de consola sin detalle',
    stackTrace: stackTrace.slice(0, 2000),
  };
}

class ReactErrorBoundary extends Component<
  {
    onBoundaryError: (error: Error, info: ErrorInfo) => void;
    onReportCrash: (error: Error, stack: string) => Promise<{ id: number } | null>;
    children: ReactNode;
  },
  { hasError: boolean; error: Error | null; stack: string; reportedId: number | null; busy: boolean }
> {
  constructor(props: {
    onBoundaryError: (error: Error, info: ErrorInfo) => void;
    onReportCrash: (error: Error, stack: string) => Promise<{ id: number } | null>;
    children: ReactNode;
  }) {
    super(props);
    this.state = { hasError: false, error: null, stack: '', reportedId: null, busy: false };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    const stack = `${error.stack || ''}\n${info.componentStack || ''}`.trim().slice(0, 2000);
    this.setState({ stack });
    this.props.onBoundaryError(error, info);
  }

  render() {
    if (!this.state.hasError || !this.state.error) {
      return this.props.children;
    }

    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="w-full max-w-md rounded-2xl border border-red-200 bg-white p-6 shadow-sm space-y-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-red-50 text-red-700">
              <AlertOctagon className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-base font-extrabold text-slate-900">
                Ocurrió un error inesperado en la pantalla
              </h1>
              <p className="text-xs text-slate-500">
                Podés enviar el reporte directo al sistema con el detalle del restaurante.
              </p>
            </div>
          </div>

          <div className="rounded-xl border border-red-100 bg-red-50 p-3 text-xs font-mono text-red-800 break-words">
            {this.state.error.message || 'Error de renderizado'}
          </div>

          {this.state.reportedId ? (
            <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              Reporte #{this.state.reportedId} guardado para revisión de soporte.
            </div>
          ) : (
            <button
              type="button"
              disabled={this.state.busy}
              onClick={async () => {
                if (!this.state.error) return;
                this.setState({ busy: true });
                const res = await this.props.onReportCrash(this.state.error, this.state.stack);
                this.setState({ busy: false, reportedId: res?.id ?? null });
              }}
              className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl bg-red-700 px-4 py-2 text-sm font-semibold text-white hover:bg-red-800 disabled:opacity-50"
            >
              <Bug className="h-4 w-4" />
              {this.state.busy ? 'Enviando reporte...' : 'Reportar error'}
            </button>
          )}

          <button
            type="button"
            onClick={() => window.location.reload()}
            className="min-h-[40px] w-full rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            Recargar aplicación
          </button>
        </div>
      </div>
    );
  }
}

export function ErrorReporterProvider({ children }: { children: ReactNode }) {
  const [context, setContext] = useState<ErrorReporterContextState>(DEFAULT_CTX);
  const contextRef = useRef<ErrorReporterContextState>(DEFAULT_CTX);
  contextRef.current = context;

  const [activeError, setActiveError] = useState<CapturedErrorEntry | null>(null);
  const [userNotes, setUserNotes] = useState('');
  const reportingSelfRef = useRef(false);

  const setReporterContext = useCallback((patch: Partial<ErrorReporterContextState>) => {
    setContext((prev) => {
      const next = { ...prev, ...patch };
      if (
        prev.tenantId === next.tenantId &&
        prev.tenantName === next.tenantName &&
        prev.sourceApp === next.sourceApp &&
        prev.authToken === next.authToken &&
        prev.qrSessionId === next.qrSessionId
      ) {
        return prev;
      }
      return next;
    });
  }, []);

  const reportErrorNow = useCallback(
    async (input: {
      message: string;
      severity?: ErrorReportSeverity;
      stackTrace?: string;
      userNotes?: string;
    }) => {
      const ctx = contextRef.current;
      reportingSelfRef.current = true;
      try {
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (ctx.authToken) {
          headers.Authorization = `Bearer ${ctx.authToken}`;
        }
        const res = await fetch('/api/error-reports', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            tenantId: ctx.tenantId,
            qrSessionId: ctx.qrSessionId,
            sourceApp: ctx.sourceApp,
            severity: input.severity || 'error',
            message: input.message,
            stackTrace: input.stackTrace || '',
            urlPath: `${window.location.pathname}${window.location.search}`,
            userNotes: input.userNotes || '',
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || 'No se pudo enviar el reporte.');
        }
        return data.report as { id: number; tenantName: string };
      } finally {
        reportingSelfRef.current = false;
      }
    },
    [],
  );

  const captureError = useCallback(
    (
      message: string,
      opts?: { severity?: ErrorReportSeverity; stackTrace?: string; silent?: boolean },
    ) => {
      const clean = String(message || '').trim().slice(0, 500);
      if (!clean || isBenignDevNoise(clean) || opts?.silent) return;
      setUserNotes('');
      setActiveError({
        id: `err-${Date.now()}`,
        message: clean,
        stackTrace: (opts?.stackTrace || '').slice(0, 2000),
        severity: opts?.severity || 'error',
        timestamp: new Date().toISOString(),
        reportedId: null,
        reporting: false,
        reportFailed: null,
      });
    },
    [],
  );

  useEffect(() => {
    const origConsoleError = console.error;

    console.error = (...args: unknown[]) => {
      origConsoleError.apply(console, args);
      if (reportingSelfRef.current) return;
      const { message, stackTrace } = formatArgsToString(args);
      if (isBenignDevNoise(message)) return;
      // Avoid recursive triggers from React dev warnings that aren't runtime errors
      if (message.startsWith('Warning:')) return;
      window.setTimeout(() => {
        setUserNotes('');
        setActiveError({
          id: `cerr-${Date.now()}`,
          message,
          stackTrace,
          severity: 'console_error',
          timestamp: new Date().toISOString(),
          reportedId: null,
          reporting: false,
          reportFailed: null,
        });
      }, 0);
    };

    const onWindowError = (event: ErrorEvent) => {
      const msg = event.message || event.error?.message || 'Error inesperado en la aplicación';
      if (isBenignDevNoise(msg)) return;
      captureError(msg, {
        severity: 'fatal',
        stackTrace: event.error?.stack || `${event.filename || ''}:${event.lineno || 0}`,
      });
    };

    const onUnhandledRejection = (event: PromiseRejectionEvent) => {
      const reason = event.reason;
      const msg =
        reason instanceof Error
          ? reason.message
          : typeof reason === 'string'
            ? reason
            : 'Promesa rechazada sin capturar';
      if (isBenignDevNoise(msg)) return;
      captureError(msg, {
        severity: 'error',
        stackTrace: reason instanceof Error ? reason.stack || '' : '',
      });
    };

    window.addEventListener('error', onWindowError);
    window.addEventListener('unhandledrejection', onUnhandledRejection);

    return () => {
      console.error = origConsoleError;
      window.removeEventListener('error', onWindowError);
      window.removeEventListener('unhandledrejection', onUnhandledRejection);
    };
  }, [captureError]);

  const handleSendFloatingReport = async () => {
    if (!activeError || activeError.reporting || activeError.reportedId) return;
    setActiveError((prev) => (prev ? { ...prev, reporting: true, reportFailed: null } : null));
    try {
      const saved = await reportErrorNow({
        message: activeError.message,
        severity: activeError.severity,
        stackTrace: activeError.stackTrace,
        userNotes: userNotes.trim(),
      });
      setActiveError((prev) =>
        prev ? { ...prev, reporting: false, reportedId: saved.id } : null,
      );
    } catch (err) {
      setActiveError((prev) =>
        prev
          ? {
              ...prev,
              reporting: false,
              reportFailed: err instanceof Error ? err.message : 'Error enviando reporte.',
            }
          : null,
      );
    }
  };

  const contextValue = useMemo<ErrorReporterContextValue>(
    () => ({
      context,
      setReporterContext,
      captureError,
      reportErrorNow,
      dismissActiveError: () => setActiveError(null),
    }),
    [context, setReporterContext, captureError, reportErrorNow],
  );

  return (
    <ErrorReporterContext.Provider value={contextValue}>
      <ReactErrorBoundary
        onBoundaryError={() => {
          // Recorded inside ErrorBoundary state; user can send directly with Reportar error
        }}
        onReportCrash={async (err, stack) => {
          try {
            return await reportErrorNow({
              message: err.message || 'Crash de interfaz',
              severity: 'fatal',
              stackTrace: stack,
            });
          } catch {
            return null;
          }
        }}
      >
        {children}
      </ReactErrorBoundary>

      {activeError && (
        <div
          role="alert"
          className="fixed bottom-4 right-4 z-50 w-[calc(100vw-2rem)] max-w-sm rounded-2xl border border-red-200/90 bg-white p-4 shadow-[0_14px_40px_-10px_rgba(15,23,42,0.18)] space-y-2.5"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-red-50 text-red-700 border border-red-200/70">
                <AlertOctagon className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <p className="font-display text-xs font-extrabold text-slate-900">
                  {activeError.severity === 'console_error'
                    ? 'Error de consola detectado'
                    : 'Error detectado en la aplicación'}
                </p>
                <p className="truncate text-[11px] text-slate-500">
                  {context.tenantName || 'Plataforma Global'} · {context.sourceApp}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setActiveError(null)}
              className="rounded-xl p-1 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600"
              aria-label="Cerrar alerta de error"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <p className="rounded-xl border border-red-100 bg-red-50/70 px-3 py-2 text-xs text-red-800 break-words line-clamp-4">
            {activeError.message}
          </p>

          {activeError.reportedId ? (
            <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>Reporte #{activeError.reportedId} enviado a soporte técnico.</span>
            </div>
          ) : (
            <div className="space-y-2">
              <input
                type="text"
                value={userNotes}
                onChange={(e) => setUserNotes(e.target.value)}
                placeholder="Detalle opcional (qué estabas haciendo)..."
                className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2 text-xs text-slate-900 transition-colors focus:border-blue-700 focus:bg-white focus:outline-none"
              />
              {activeError.reportFailed && (
                <p className="text-[11px] font-medium text-red-600">{activeError.reportFailed}</p>
              )}
              <button
                type="button"
                disabled={activeError.reporting}
                onClick={() => void handleSendFloatingReport()}
                className="inline-flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-xl bg-red-700 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-red-800 disabled:opacity-50"
              >
                <Send className="h-3.5 w-3.5" />
                {activeError.reporting ? 'Enviando reporte...' : 'Reportar error'}
              </button>
            </div>
          )}
        </div>
      )}
    </ErrorReporterContext.Provider>
  );
}

export function useErrorReporter(): ErrorReporterContextValue {
  const ctx = useContext(ErrorReporterContext);
  if (!ctx) {
    throw new Error('useErrorReporter debe usarse dentro de ErrorReporterProvider');
  }
  return ctx;
}

export function InlineErrorAlert({
  message,
  dark = false,
  onClear,
}: {
  message: string;
  dark?: boolean;
  onClear?: () => void;
}) {
  const { reportErrorNow } = useErrorReporter();
  const [sending, setSending] = useState(false);
  const [reportedId, setReportedId] = useState<number | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);

  useEffect(() => {
    setReportedId(null);
    setSendError(null);
  }, [message]);

  const handleReport = async () => {
    setSending(true);
    setSendError(null);
    try {
      const saved = await reportErrorNow({ message, severity: 'error' });
      setReportedId(saved.id);
    } catch (err) {
      setSendError(err instanceof Error ? err.message : 'No se pudo enviar.');
    } finally {
      setSending(false);
    }
  };

  return (
    <div
      className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-sm ${
        dark
          ? 'border-red-800/80 bg-red-950/70 text-red-200'
          : 'border-red-200/90 bg-red-50/90 text-red-700'
      }`}
    >
      <div className="min-w-0 flex-1">
        <p className="break-words text-xs font-medium sm:text-sm">{message}</p>
        {sendError && <p className="mt-1 text-xs opacity-80">{sendError}</p>}
      </div>

      <div className="flex items-center gap-2 shrink-0">
        {reportedId ? (
          <span className="inline-flex items-center gap-1 rounded-xl border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-800">
            <CheckCircle2 className="h-3.5 w-3.5" />
            Reportado #{reportedId}
          </span>
        ) : (
          <button
            type="button"
            disabled={sending}
            onClick={() => void handleReport()}
            className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-xl px-3 py-1 text-xs font-semibold transition-colors ${
              dark
                ? 'bg-red-700 text-white hover:bg-red-600'
                : 'bg-red-700 text-white hover:bg-red-800'
            } disabled:opacity-50`}
          >
            <Bug className="h-3.5 w-3.5" />
            {sending ? 'Enviando...' : 'Reportar error'}
          </button>
        )}
        {onClear && (
          <button
            type="button"
            onClick={onClear}
            className="rounded-xl p-1 opacity-70 transition-opacity hover:opacity-100"
            aria-label="Ocultar error"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>
    </div>
  );
}
