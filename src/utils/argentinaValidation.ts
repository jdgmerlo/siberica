const ALLOWED_CUIT_PREFIXES = new Set(['20', '23', '24', '27', '30', '33', '34']);
const CUIT_WEIGHTS = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2] as const;

export function normalizeCuitDigits(raw: string | null | undefined): string {
  return String(raw || '').replace(/\D+/g, '').slice(0, 11);
}

export function formatCuit(raw: string | null | undefined): string {
  const digits = normalizeCuitDigits(raw);
  if (digits.length === 11) {
    return `${digits.slice(0, 2)}-${digits.slice(2, 10)}-${digits.slice(10)}`;
  }
  return digits;
}

export type CuitValidationResult =
  | { valid: true; digits: string; formatted: string }
  | { valid: false; error: string };

export function validateArgentineCuit(raw: string | null | undefined): CuitValidationResult {
  const rawOnlyDigits = String(raw || '').replace(/\D+/g, '');
  if (rawOnlyDigits.length !== 11) {
    return {
      valid: false,
      error: 'Ingresá un CUIT válido de 11 dígitos (ej: 30-71234567-1).',
    };
  }

  const prefix = rawOnlyDigits.slice(0, 2);
  if (!ALLOWED_CUIT_PREFIXES.has(prefix)) {
    return {
      valid: false,
      error:
        'El CUIT debe comenzar con un prefijo válido de ARCA/AFIP (20, 23, 24, 27, 30, 33 o 34).',
    };
  }

  if (/^(\d)\1{10}$/.test(rawOnlyDigits) || rawOnlyDigits.slice(2, 10) === '00000000') {
    return {
      valid: false,
      error: 'El CUIT ingresado no corresponde a una identificación fiscal válida.',
    };
  }

  let sum = 0;
  for (let i = 0; i < 10; i += 1) {
    sum += Number(rawOnlyDigits[i]) * CUIT_WEIGHTS[i]!;
  }
  const rem = sum % 11;
  const expectedDigit = rem === 0 ? 0 : 11 - rem;
  if (expectedDigit >= 10 || Number(rawOnlyDigits[10]) !== expectedDigit) {
    return {
      valid: false,
      error: 'El CUIT ingresado es inválido (dígito verificador incorrecto). Revisá los 11 números.',
    };
  }

  return {
    valid: true,
    digits: rawOnlyDigits,
    formatted: formatCuit(rawOnlyDigits),
  };
}

/**
 * Strips international/local Argentine prefixes (`+54`, `9`, `0`, `15`) to produce
 * a canonical phone key for anti-multiaccount deduplication.
 * Examples that all produce `1145678901`:
 * - `+54 9 11 4567-8901`
 * - `54 11 4567-8901`
 * - `011 15 4567-8901`
 * - `1145678901`
 */
export function canonicalizePhoneForUniqueness(raw: string | null | undefined): string {
  let digits = String(raw || '').replace(/\D+/g, '');
  if (!digits) return '';

  if (digits.startsWith('00') && digits.length > 10) {
    digits = digits.slice(2);
  }

  let wasArgentina = false;
  if (digits.startsWith('549') && digits.length >= 13) {
    digits = digits.slice(3);
    wasArgentina = true;
  } else if (digits.startsWith('54') && digits.length >= 12) {
    digits = digits.slice(2);
    wasArgentina = true;
  }

  if (digits.startsWith('0') && digits.length >= 11) {
    digits = digits.slice(1);
    wasArgentina = true;
  }

  // Strip local mobile `15` prefix inside 12-digit Argentine format (area + 15 + subscriber = 10 + 2 digits)
  if (digits.length === 12) {
    if (digits.startsWith('1115')) {
      digits = `11${digits.slice(4)}`;
      wasArgentina = true;
    } else if (/^[2-9]\d{2}15\d{7}$/.test(digits)) {
      digits = `${digits.slice(0, 3)}${digits.slice(5)}`;
      wasArgentina = true;
    } else if (/^[2-9]\d{3}15\d{6}$/.test(digits)) {
      digits = `${digits.slice(0, 4)}${digits.slice(6)}`;
      wasArgentina = true;
    }
  }

  // Handle already-10-digit Argentine numbers cleanly
  if (wasArgentina && digits.startsWith('0') && digits.length === 11) {
    digits = digits.slice(1);
  }

  return digits;
}

const OBVIOUS_DUMMY_PHONES = new Set([
  '12345678',
  '123456789',
  '1234567890',
  '0123456789',
  '9876543210',
  '1112345678',
  '1100000000',
]);

export type PhoneValidationResult =
  | { valid: true; canonicalKey: string; storagePhone: string }
  | { valid: false; error: string };

export function validateOnboardingPhone(raw: string | null | undefined): PhoneValidationResult {
  const rawDigits = String(raw || '').replace(/\D+/g, '');
  if (rawDigits.length < 8 || rawDigits.length > 15) {
    return {
      valid: false,
      error:
        'Ingresá un número de teléfono o WhatsApp válido (entre 8 y 15 dígitos con código de área).',
    };
  }

  const canonicalKey = canonicalizePhoneForUniqueness(rawDigits);
  if (canonicalKey.length < 8 || canonicalKey.length > 15) {
    return {
      valid: false,
      error:
        'El número de teléfono ingresado no tiene la longitud mínima válida con código de área.',
    };
  }

  if (/^(\d)\1+$/.test(canonicalKey) || OBVIOUS_DUMMY_PHONES.has(canonicalKey)) {
    return {
      valid: false,
      error: 'Ingresá un teléfono o WhatsApp comercial real (no secuencias de prueba).',
    };
  }

  // Store E.164-friendly digits for Argentina 10-digit numbers so WhatsApp links work immediately
  const isArgentineTenDigit =
    canonicalKey.length === 10 &&
    (canonicalKey.startsWith('11') || /^[2-9]\d{9}$/.test(canonicalKey));
  const storagePhone = isArgentineTenDigit ? `549${canonicalKey}` : rawDigits;

  return {
    valid: true,
    canonicalKey,
    storagePhone,
  };
}
