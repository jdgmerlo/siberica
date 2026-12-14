export function formatDistanceLabelLike(km: number | null): string {
  if (km === null || !Number.isFinite(km)) return '';
  if (km < 1) return `${Math.max(50, Math.round(km * 1000))} m`;
  return `${km.toFixed(1)} km`;
}
