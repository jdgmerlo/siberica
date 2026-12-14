import type { GeocodeLookupResult, GeocoderPort } from '../ports/index.ts';

export class GeocoderError extends Error {
  readonly httpStatus: number;
  constructor(message: string, httpStatus: number) {
    super(message);
    this.httpStatus = httpStatus;
  }
}

export class NominatimGeocoderAdapter implements GeocoderPort {
  async geocodeAddress(address: string): Promise<GeocodeLookupResult> {
    const nominatimUrl = new URL('https://nominatim.openstreetmap.org/search');
    nominatimUrl.searchParams.set('format', 'jsonv2');
    nominatimUrl.searchParams.set('limit', '1');
    nominatimUrl.searchParams.set('addressdetails', '1');
    nominatimUrl.searchParams.set('accept-language', 'es');
    nominatimUrl.searchParams.set('q', address);

    const osmRes = await fetch(nominatimUrl.toString(), {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'User-Agent': 'SIBERICA-SaaS/1.0 (https://siberica.app)',
      },
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
    });

    if (osmRes.status === 429) {
      throw new GeocoderError(
        'Demasiadas consultas seguidas al buscador gratuito OpenStreetMap. Esperá unos segundos, tocá el mapa o usá "Mi GPS actual".',
        429,
      );
    }
    if (!osmRes.ok) {
      throw new GeocoderError(
        'No se pudo consultar el buscador OpenStreetMap en este momento. Podés elegir el pin en el mapa.',
        502,
      );
    }

    const osmRows = (await osmRes.json().catch(() => [])) as Array<{
      lat?: string;
      lon?: string;
      display_name?: string;
      place_id?: number;
    }>;
    const firstResult = Array.isArray(osmRows) ? osmRows[0] : undefined;
    const lat = firstResult?.lat !== undefined ? Number(firstResult.lat) : NaN;
    const lng = firstResult?.lon !== undefined ? Number(firstResult.lon) : NaN;

    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      throw new GeocoderError(
        'No encontramos esa dirección exacta. Probá agregando ciudad y provincia (ej: Av. Corrientes 1234, Buenos Aires) o mové el pin directamente en el mapa.',
        404,
      );
    }

    return {
      latitude: Math.round(lat * 1_000_000) / 1_000_000,
      longitude: Math.round(lng * 1_000_000) / 1_000_000,
      formattedAddress: firstResult?.display_name || address,
      placeId: firstResult?.place_id ? String(firstResult.place_id) : '',
      provider: 'openstreetmap_nominatim',
    };
  }
}
