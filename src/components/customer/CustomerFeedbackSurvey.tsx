import { ExternalLink, Star } from 'lucide-react';
import type { GuestFeedbackRecord, Tenant } from '../../types.ts';

interface CustomerFeedbackSurveyProps {
  tenant: Tenant;
  guestFeedback: GuestFeedbackRecord | null;
  fbSelectedRating: number;
  fbComment: string;
  fbGuestName: string;
  fbBusy: boolean;
  fbMapsUrl: string;
  fbCommentSaved: boolean;
  safeExternalUrl: (raw?: string | null) => string | null;
  onSubmitFeedback: (ratingValue: number, overrideComment?: string, overrideName?: string) => void;
  onChangeGuestName: (val: string) => void;
  onChangeComment: (val: string) => void;
}

export function CustomerFeedbackSurvey({
  tenant,
  guestFeedback,
  fbSelectedRating,
  fbComment,
  fbGuestName,
  fbBusy,
  fbMapsUrl,
  fbCommentSaved,
  safeExternalUrl,
  onSubmitFeedback,
  onChangeGuestName,
  onChangeComment,
}: CustomerFeedbackSurveyProps) {
  const mapsReviewUrl = safeExternalUrl(fbMapsUrl || tenant.googleMapsReviewUrl);

  return (
    <div
      id="qr-quick-feedback-card"
      className="mt-4 rounded-xl border border-amber-200 bg-amber-50/60 p-4 space-y-3"
    >
      <div>
        <h3 className="text-xs font-extrabold text-slate-900">
          ¿Cómo estuvo tu experiencia en {tenant.name}?
        </h3>
        <p className="mt-0.5 text-[11px] text-slate-600">
          Calificá en 1 toque antes de salir.
        </p>
      </div>

      <div className="flex items-center justify-between gap-1.5">
        {[1, 2, 3, 4, 5].map((star) => {
          const active = (fbSelectedRating || guestFeedback?.rating || 0) >= star;
          return (
            <button
              key={star}
              type="button"
              disabled={fbBusy}
              onClick={() => onSubmitFeedback(star)}
              aria-label={`${star} estrellas`}
              className={`flex min-h-[44px] flex-1 items-center justify-center rounded-xl border transition-colors ${
                active
                  ? 'border-amber-400 bg-amber-400 text-slate-950'
                  : 'border-slate-200 bg-white text-slate-400 hover:border-amber-300 hover:text-amber-500'
              }`}
            >
              <Star className={`h-5 w-5 ${active ? 'fill-current' : ''}`} />
            </button>
          );
        })}
      </div>

      {guestFeedback && guestFeedback.rating >= 4 && (
        <div className="rounded-xl border border-emerald-200 bg-white p-3 space-y-2 text-xs">
          <p className="font-bold text-emerald-900">
            ¡Gracias por tus {guestFeedback.rating} estrellas! Nos alegra que hayas disfrutado.
          </p>
          {mapsReviewUrl && (
            <a
              href={mapsReviewUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-xl bg-blue-700 px-3 text-xs font-bold text-white hover:bg-blue-800"
            >
              Dejar tu reseña en Google Maps
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          )}
        </div>
      )}

      {guestFeedback && guestFeedback.rating <= 3 && (
        <div className="rounded-xl border border-red-200 bg-white p-3 space-y-2.5 text-xs">
          <p className="font-bold text-red-900">
            Lamentamos que no haya sido 5 estrellas. Avisamos en privado al encargado de turno.
          </p>
          <input
            type="text"
            value={fbGuestName}
            onChange={(e) => onChangeGuestName(e.target.value)}
            placeholder="Tu nombre (opcional)"
            className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
          />
          <textarea
            rows={2}
            value={fbComment}
            onChange={(e) => onChangeComment(e.target.value)}
            placeholder="¿Qué pasó? Contanos en privado para resolverlo ahora..."
            className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
          />
          <button
            type="button"
            disabled={fbBusy}
            onClick={() => onSubmitFeedback(guestFeedback.rating, fbComment, fbGuestName)}
            className="min-h-[38px] w-full rounded-lg bg-slate-900 px-3 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
          >
            {fbCommentSaved ? 'Mensaje enviado al encargado ✓' : 'Enviar detalle privado'}
          </button>
        </div>
      )}
    </div>
  );
}
