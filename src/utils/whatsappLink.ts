export function sanitizeWhatsAppDigits(rawPhone: string | null | undefined): string {
  const digits = String(rawPhone || '').replace(/\D+/g, '');
  if (!digits) return '';
  if (digits.startsWith('00')) return digits.slice(2);
  // Normalize Argentine local numbers (e.g. 011..., 11..., 15...) when user enters 10-11 digits without 54
  if (digits.startsWith('0') && digits.length >= 10) {
    return `549${digits.slice(1)}`;
  }
  if (!digits.startsWith('54') && digits.length === 10) {
    return `549${digits}`;
  }
  return digits;
}

export function buildWhatsAppUrl(
  rawPhone: string | null | undefined,
  text?: string,
): string | null {
  const digits = sanitizeWhatsAppDigits(rawPhone);
  if (digits.length < 8) return null;
  const query = text && text.trim() ? `?text=${encodeURIComponent(text.trim())}` : '';
  return `https://wa.me/${digits}${query}`;
}
