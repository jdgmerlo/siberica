import {
  Building2,
  Compass,
  Copy,
  ExternalLink,
  LocateFixed,
  Lock,
  MapPin,
  Pencil,
  Printer,
  Trash2,
  Zap,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import type { Dispatch, FormEvent, SetStateAction } from 'react';
import {
  DISH_IMAGE_GALLERY,
  type Branch,
  type DiningRoom,
  type PlanFeatures,
  type PrinterConfig,
  type PrinterConnectionMode,
  type RestaurantTable,
  type TenantEntitlements,
} from '../../types.ts';
import { isWebSerialSupported } from '../../utils/escpos.ts';
import { OsmBranchPickerMap } from '../OsmDiscoveryMap.tsx';

export interface AdminTablesTabProps {
  branches: Branch[];
  activeBranch: Branch | null;
  selectedBranchId: number;
  diningRooms: DiningRoom[];
  tables: RestaurantTable[];
  features: PlanFeatures | null;
  limits: TenantEntitlements['plan']['limitsJson'] | null;
  usage: TenantEntitlements['usage'] | null;
  planName: string;
  isBlocked: boolean;
  isTablesAtLimit: boolean;
  newBranchName: string;
  newBranchAddress: string;
  branchAddressInput: string;
  branchLatInput: string;
  branchLngInput: string;
  branchCuisineTag: string;
  branchDiscoveryBio: string;
  branchCoverImageUrl: string;
  branchFlashEnabled: boolean;
  branchFlashOfferLabel: string;
  branchFlashThreshold: number;
  branchFlashDurationHours: number;
  savingDiscoveryBranch: boolean;
  geocodingBranch: boolean;
  roomName: string;
  editingRoomId: number | null;
  editingRoomName: string;
  confirmDeleteRoomId: number | null;
  tableRoomId: number;
  tableCode: string;
  tableSeats: string;
  editingTableId: number | null;
  editTableCode: string;
  editTableSeats: string;
  editTableRoomId: number;
  confirmDeleteTableId: number | null;
  printerCfg: PrinterConfig;
  savingPrinters: boolean;
  onSelectBranchId: (id: number) => void;
  onSetNewBranchName: (val: string) => void;
  onSetNewBranchAddress: (val: string) => void;
  onCreateBranch: (e: FormEvent) => void;
  onToggleBranchOpenNow: (branchId: number, nextOpen: boolean) => void;
  onSetBranchAddressInput: (val: string) => void;
  onGeocodeBranchAddress: () => void;
  onSetBranchLatInput: (val: string) => void;
  onSetBranchLngInput: (val: string) => void;
  onUseCurrentGpsForBranch: () => void;
  onSetBranchCuisineTag: (val: string) => void;
  onSetBranchDiscoveryBio: (val: string) => void;
  onSetBranchCoverImageUrl: (val: string) => void;
  onSetBranchFlashEnabled: (val: boolean) => void;
  onSetBranchFlashOfferLabel: (val: string) => void;
  onSetBranchFlashThreshold: (val: number) => void;
  onSetBranchFlashDurationHours: (val: number) => void;
  onSaveBranchDiscovery: (e: FormEvent) => void;
  onSetRoomName: (val: string) => void;
  onCreateRoom: (e: FormEvent) => void;
  onSetEditingRoomId: (id: number | null) => void;
  onSetEditingRoomName: (val: string) => void;
  onUpdateRoom: (id: number) => void;
  onSetConfirmDeleteRoomId: (id: number | null) => void;
  onDeleteRoom: (id: number) => void;
  onSetTableRoomId: (id: number) => void;
  onSetTableCode: (val: string) => void;
  onSetTableSeats: (val: string) => void;
  onCreateTable: (e: FormEvent) => void;
  onSetPrinterCfg: Dispatch<SetStateAction<PrinterConfig>>;
  onSavePrinters: (e: FormEvent) => void;
  onTestPrinter: (station: 'kitchen' | 'bar') => void;
  onSetEditingTableId: (id: number | null) => void;
  onSetEditTableCode: (val: string) => void;
  onSetEditTableSeats: (val: string) => void;
  onSetEditTableRoomId: (id: number) => void;
  onUpdateTable: (id: number) => void;
  onSetConfirmDeleteTableId: (id: number | null) => void;
  onDeleteTable: (id: number) => void;
  onFeedback: (msg: string) => void;
  onUpgradePlan: (planCode: 'Pro' | 'Enterprise') => void;
  onGoToSubscription: () => void;
}

export function AdminTablesTab({
  branches,
  activeBranch,
  selectedBranchId,
  diningRooms,
  tables,
  features,
  limits,
  usage,
  planName,
  isBlocked,
  isTablesAtLimit,
  newBranchName,
  newBranchAddress,
  branchAddressInput,
  branchLatInput,
  branchLngInput,
  branchCuisineTag,
  branchDiscoveryBio,
  branchCoverImageUrl,
  branchFlashEnabled,
  branchFlashOfferLabel,
  branchFlashThreshold,
  branchFlashDurationHours,
  savingDiscoveryBranch,
  geocodingBranch,
  roomName,
  editingRoomId,
  editingRoomName,
  confirmDeleteRoomId,
  tableRoomId,
  tableCode,
  tableSeats,
  editingTableId,
  editTableCode,
  editTableSeats,
  editTableRoomId,
  confirmDeleteTableId,
  printerCfg,
  savingPrinters,
  onSelectBranchId,
  onSetNewBranchName,
  onSetNewBranchAddress,
  onCreateBranch,
  onToggleBranchOpenNow,
  onSetBranchAddressInput,
  onGeocodeBranchAddress,
  onSetBranchLatInput,
  onSetBranchLngInput,
  onUseCurrentGpsForBranch,
  onSetBranchCuisineTag,
  onSetBranchDiscoveryBio,
  onSetBranchCoverImageUrl,
  onSetBranchFlashEnabled,
  onSetBranchFlashOfferLabel,
  onSetBranchFlashThreshold,
  onSetBranchFlashDurationHours,
  onSaveBranchDiscovery,
  onSetRoomName,
  onCreateRoom,
  onSetEditingRoomId,
  onSetEditingRoomName,
  onUpdateRoom,
  onSetConfirmDeleteRoomId,
  onDeleteRoom,
  onSetTableRoomId,
  onSetTableCode,
  onSetTableSeats,
  onCreateTable,
  onSetPrinterCfg,
  onSavePrinters,
  onTestPrinter,
  onSetEditingTableId,
  onSetEditTableCode,
  onSetEditTableSeats,
  onSetEditTableRoomId,
  onUpdateTable,
  onSetConfirmDeleteTableId,
  onDeleteTable,
  onFeedback,
  onUpgradePlan,
  onGoToSubscription,
}: AdminTablesTabProps) {
  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      <div className="lg:col-span-4 space-y-5">
        {/* BRANCHES CARD */}
        <form
          onSubmit={onCreateBranch}
          className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-3"
        >
          <div className="flex items-center gap-2">
            <Building2 className="h-4 w-4 text-blue-700" />
            <h2 className="font-display text-sm font-bold tracking-tight text-slate-900">
              Sucursal Activa ({branches.length})
            </h2>
          </div>
          <select
            value={selectedBranchId || branches[0]?.id || ''}
            onChange={(e) => onSelectBranchId(Number(e.target.value))}
            className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-900"
          >
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name} {b.address ? `· ${b.address}` : ''}
              </option>
            ))}
          </select>
          {features && !features.multiBranch ? (
            <div className="border-t border-slate-100 pt-2.5 flex items-center justify-between gap-2 text-xs text-slate-600">
              <span className="inline-flex items-center gap-1.5">
                <Lock className="h-3.5 w-3.5 text-amber-600" />
                Multi-sucursal incluido en <strong>Enterprise</strong>.
              </span>
              <button
                type="button"
                onClick={() => onUpgradePlan('Enterprise')}
                className="font-bold text-blue-700 hover:underline"
              >
                Ver plan
              </button>
            </div>
          ) : (
            <div className="border-t border-slate-100 pt-2.5 space-y-2">
              <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                Agregar nueva sucursal
              </p>
              <input
                type="text"
                required
                value={newBranchName}
                onChange={(e) => onSetNewBranchName(e.target.value)}
                placeholder="Ej: Sucursal Palermo"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
              />
              <div className="flex gap-2">
                <input
                  type="text"
                  value={newBranchAddress}
                  onChange={(e) => onSetNewBranchAddress(e.target.value)}
                  placeholder="Dirección (opcional)"
                  className="min-w-0 flex-1 rounded-xl border border-slate-300 px-3 py-2 text-xs"
                />
                <button
                  type="submit"
                  disabled={Boolean(
                    limits && (usage?.branchesCount ?? branches.length) >= limits.maxBranches,
                  )}
                  className="rounded-xl bg-slate-900 px-3 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                >
                  Crear
                </button>
              </div>
            </div>
          )}
        </form>

        {/* SIBERICA GO DISCOVERY & GEOLOCATION CARD */}
        <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Compass className="h-4 w-4 text-blue-700" />
              <h2 className="font-display text-sm font-bold tracking-tight text-slate-900">
                App &quot;SIBERICA Go&quot; · Radar GPS
              </h2>
            </div>
            <a
              href="/go"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-[11px] font-bold text-blue-700 hover:underline"
            >
              Ver Feed
              <ExternalLink className="h-3 w-3" />
            </a>
          </div>

          {features && !features.discoveryFeed ? (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 space-y-2.5 text-xs text-amber-950">
              <p className="font-bold inline-flex items-center gap-1.5">
                <Lock className="h-3.5 w-3.5 text-amber-700" />
                No habilitado en tu plan actual
              </p>
              <p className="leading-relaxed text-amber-900">
                Activá tu local como <strong>Abierto / Cerrado</strong> en vivo para que clientes
                caminando cerca te encuentren por geolocalización con tus ofertas y ruta en Google
                Maps.
              </p>
              <button
                type="button"
                onClick={() => onUpgradePlan('Pro')}
                className="w-full min-h-[38px] rounded-xl bg-slate-900 px-3 text-xs font-bold text-white hover:bg-slate-800"
              >
                Ver Planes Disponibles
              </button>
            </div>
          ) : activeBranch ? (
            <form onSubmit={onSaveBranchDiscovery} className="space-y-3">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={savingDiscoveryBranch}
                  onClick={() => onToggleBranchOpenNow(activeBranch.id, true)}
                  className={`min-h-[42px] rounded-xl border text-xs font-extrabold transition-colors ${
                    activeBranch.isOpenNow
                      ? 'border-emerald-600 bg-emerald-600 text-white'
                      : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  Abierto Ahora
                </button>
                <button
                  type="button"
                  disabled={savingDiscoveryBranch}
                  onClick={() => onToggleBranchOpenNow(activeBranch.id, false)}
                  className={`min-h-[42px] rounded-xl border text-xs font-extrabold transition-colors ${
                    !activeBranch.isOpenNow
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  Cerrado
                </button>
              </div>

              <div className="space-y-1.5">
                <label className="block text-[11px] font-bold uppercase tracking-wide text-slate-500">
                  Dirección exacta (OpenStreetMap gratuito)
                </label>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={branchAddressInput}
                    onChange={(e) => onSetBranchAddressInput(e.target.value)}
                    placeholder="Ej: Av. Corrientes 1450, Buenos Aires"
                    className="min-w-0 flex-1 rounded-xl border border-slate-300 px-3 py-2 text-xs"
                  />
                  <button
                    type="button"
                    disabled={geocodingBranch}
                    onClick={onGeocodeBranchAddress}
                    className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-blue-700 px-3 text-[11px] font-bold text-white hover:bg-blue-800 disabled:opacity-60"
                    title="Buscar coordenadas gratis con OpenStreetMap Nominatim"
                  >
                    <MapPin className="h-3.5 w-3.5" />
                    {geocodingBranch ? 'Buscando...' : 'Ubicar'}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500">Latitud</label>
                  <input
                    type="text"
                    value={branchLatInput}
                    onChange={(e) => onSetBranchLatInput(e.target.value)}
                    placeholder="-34.603722"
                    className="mt-0.5 w-full rounded-xl border border-slate-300 px-2.5 py-1.5 font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500">Longitud</label>
                  <input
                    type="text"
                    value={branchLngInput}
                    onChange={(e) => onSetBranchLngInput(e.target.value)}
                    placeholder="-58.381592"
                    className="mt-0.5 w-full rounded-xl border border-slate-300 px-2.5 py-1.5 font-mono text-xs"
                  />
                </div>
              </div>

              <button
                type="button"
                onClick={onUseCurrentGpsForBranch}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                <LocateFixed className="h-3.5 w-3.5 text-blue-700" />
                Usar mi GPS actual para esta sucursal
              </button>

              <OsmBranchPickerMap
                lat={branchLatInput.trim() === '' ? null : Number(branchLatInput)}
                lng={branchLngInput.trim() === '' ? null : Number(branchLngInput)}
                onChangeCoords={(nextLat, nextLng) => {
                  onSetBranchLatInput(String(nextLat));
                  onSetBranchLngInput(String(nextLng));
                  onFeedback(
                    `Pin ajustado en el mapa (${nextLat}, ${nextLng}). Tocá Guardar Ubicación y Perfil.`,
                  );
                }}
              />

              <div className="space-y-1">
                <label className="block text-[11px] font-bold uppercase tracking-wide text-slate-500">
                  Rubro Gastronómico
                </label>
                <select
                  value={branchCuisineTag}
                  onChange={(e) => onSetBranchCuisineTag(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold"
                >
                  {[
                    'Parrilla',
                    'Café & Pastelería',
                    'Hamburguesería',
                    'Pizzería',
                    'Bar & Cervecería',
                    'Pastas & Bistró',
                    'Sushi & Asiática',
                    'Empanadas & Rotisería',
                    'Heladería',
                    'Restaurante',
                  ].map((tag) => (
                    <option key={tag} value={tag}>
                      {tag}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label className="block text-[11px] font-bold uppercase tracking-wide text-slate-500">
                  Publicación / Promo en el Feed Social
                </label>
                <textarea
                  rows={2}
                  maxLength={240}
                  value={branchDiscoveryBio}
                  onChange={(e) => onSetBranchDiscoveryBio(e.target.value)}
                  placeholder="Ej: ¡Mesas libres en terraza y 2x1 en pintas hasta las 21h!"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                />
              </div>

              <div className="space-y-1">
                <label className="block text-[11px] font-bold uppercase tracking-wide text-slate-500">
                  Foto de Portada (opcional)
                </label>
                <select
                  value={branchCoverImageUrl}
                  onChange={(e) => onSetBranchCoverImageUrl(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
                >
                  <option value="">Automática según rubro o menú</option>
                  <option value="/src/assets/images/comer_card_parrilla_1795890274706.jpg">
                    Parrilla & Bife de Chorizo
                  </option>
                  <option value="/src/assets/images/comer_card_cafe_1795890274718.jpg">
                    Café de Especialidad & Pastelería
                  </option>
                  <option value="/src/assets/images/comer_card_burger_1795890275330.jpg">
                    Smash Burger & Cerveza Artesanal
                  </option>
                  <option value="/src/assets/images/comer_hero_dining_1795890274753.jpg">
                    Terraza & Salón Nocturno
                  </option>
                  {DISH_IMAGE_GALLERY.map((g) => (
                    <option key={g.url} value={g.url}>
                      {g.label}
                    </option>
                  ))}
                </select>
              </div>

              {features && !features.flashOffers && !features.promotionsAndCoupons ? (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 space-y-2 text-xs text-amber-950">
                  <p className="font-bold inline-flex items-center gap-1.5">
                    <Zap className="h-3.5 w-3.5 text-amber-700" />
                    Flash Happy Hour Automático (Pro / Enterprise)
                  </p>
                  <p className="text-[11px] leading-relaxed text-amber-900">
                    Publicá ofertas relámpago automáticas en SIBERICA Go cuando tu salón baje del
                    % de ocupación y recibí reservas en 1 clic.
                  </p>
                  <button
                    type="button"
                    onClick={() => onUpgradePlan('Pro')}
                    className="w-full min-h-[34px] rounded-lg bg-slate-900 px-3 text-[11px] font-bold text-white hover:bg-slate-800"
                  >
                    Actualizar a Plan Pro
                  </button>
                </div>
              ) : (
                <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3.5 space-y-2.5">
                  <label className="flex items-center justify-between gap-2 cursor-pointer">
                    <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-amber-950">
                      <Zap className="h-3.5 w-3.5 text-amber-600" />
                      Flash Happy Hour Automático
                    </span>
                    <input
                      type="checkbox"
                      checked={branchFlashEnabled}
                      onChange={(e) => onSetBranchFlashEnabled(e.target.checked)}
                      className="h-4 w-4 rounded border-amber-400 text-amber-600"
                    />
                  </label>

                  <p className="text-[11px] leading-relaxed text-amber-900/90">
                    Cuando el salón esté <strong>Abierto Ahora</strong> y su ocupación sea menor o
                    igual al umbral, <strong>SIBERICA Go</strong> publica una promo con reserva en
                    1 clic.
                  </p>

                  {branchFlashEnabled && (
                    <div className="space-y-2.5 border-t border-amber-200/80 pt-2.5">
                      <div>
                        <label className="block text-[11px] font-bold text-amber-950">
                          Promo relámpago visible
                        </label>
                        <input
                          type="text"
                          maxLength={120}
                          value={branchFlashOfferLabel}
                          onChange={(e) => onSetBranchFlashOfferLabel(e.target.value)}
                          placeholder="Ej: 2x1 en pintas o 20% OFF mesa"
                          className="mt-1 w-full rounded-lg border border-amber-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                        />
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="block text-[11px] font-bold text-amber-950">
                            Disparar si ocupación ≤ (%)
                          </label>
                          <input
                            type="number"
                            min={10}
                            max={90}
                            value={branchFlashThreshold}
                            onChange={(e) =>
                              onSetBranchFlashThreshold(
                                Math.max(10, Math.min(90, Number(e.target.value) || 40)),
                              )
                            }
                            className="mt-1 w-full rounded-lg border border-amber-300 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-bold text-amber-950">
                            Ventana anunciada (hs)
                          </label>
                          <select
                            value={branchFlashDurationHours}
                            onChange={(e) =>
                              onSetBranchFlashDurationHours(Number(e.target.value))
                            }
                            className="mt-1 w-full rounded-lg border border-amber-300 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900"
                          >
                            {[1, 2, 3, 4, 6, 8].map((h) => (
                              <option key={h} value={h}>
                                Próximas {h} {h === 1 ? 'hora' : 'horas'}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}

              <button
                type="submit"
                disabled={savingDiscoveryBranch}
                className="w-full min-h-[40px] rounded-xl bg-slate-900 px-3 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-60"
              >
                {savingDiscoveryBranch ? 'Guardando...' : 'Guardar Ubicación y Perfil'}
              </button>
            </form>
          ) : null}
        </div>

        {/* ROOMS CARD */}
        <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-3">
          <form onSubmit={onCreateRoom} className="space-y-2.5">
            <h2 className="font-display text-sm font-bold tracking-tight text-slate-900">
              Salas / Sectores
            </h2>
            <div className="flex gap-2">
              <input
                type="text"
                required
                value={roomName}
                onChange={(e) => onSetRoomName(e.target.value)}
                placeholder="Ej: Terraza, Patio, Vereda"
                className="min-w-0 flex-1 rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
              <button
                type="submit"
                className="rounded-xl bg-slate-900 px-3.5 text-xs font-semibold text-white hover:bg-slate-800"
              >
                Agregar
              </button>
            </div>
          </form>

          {diningRooms.length > 0 && (
            <div className="divide-y divide-slate-100 border-t border-slate-100 pt-2">
              {diningRooms.map((rm) => {
                const br = branches.find((b) => b.id === rm.branchId);
                return (
                  <div
                    key={rm.id}
                    className="flex items-center justify-between gap-2 py-2 text-xs"
                  >
                    {editingRoomId === rm.id ? (
                      <div className="flex flex-1 items-center gap-1.5">
                        <input
                          type="text"
                          value={editingRoomName}
                          onChange={(e) => onSetEditingRoomName(e.target.value)}
                          className="min-w-0 flex-1 rounded-lg border border-slate-300 px-2 py-1 text-xs"
                        />
                        <button
                          type="button"
                          onClick={() => onUpdateRoom(rm.id)}
                          className="rounded-lg bg-blue-700 px-2 py-1 text-[11px] font-semibold text-white"
                        >
                          OK
                        </button>
                        <button
                          type="button"
                          onClick={() => onSetEditingRoomId(null)}
                          className="rounded-lg border border-slate-200 px-2 py-1 text-[11px]"
                        >
                          X
                        </button>
                      </div>
                    ) : (
                      <>
                        <span className="truncate font-medium text-slate-800">
                          {rm.name}{' '}
                          <span className="text-[11px] text-slate-400">
                            ({br?.name || `Suc. ${rm.branchId}`})
                          </span>
                        </span>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              onSetEditingRoomId(rm.id);
                              onSetEditingRoomName(rm.name);
                            }}
                            className="rounded border border-slate-200 px-2 py-0.5 text-[11px] text-slate-600 hover:bg-slate-50"
                          >
                            Editar
                          </button>
                          {confirmDeleteRoomId === rm.id ? (
                            <button
                              type="button"
                              onClick={() => onDeleteRoom(rm.id)}
                              className="rounded bg-red-700 px-2 py-0.5 text-[11px] font-bold text-white"
                            >
                              Confirmar
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => onSetConfirmDeleteRoomId(rm.id)}
                              className="rounded border border-red-200 bg-red-50 px-2 py-0.5 text-[11px] text-red-700"
                            >
                              Eliminar
                            </button>
                          )}
                        </div>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* CREATE TABLE FORM */}
        <form
          onSubmit={onCreateTable}
          className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-3"
        >
          <h2 className="font-display text-sm font-bold tracking-tight text-slate-900">
            Nueva Mesa con QR
          </h2>
          <label className="block text-xs font-semibold text-slate-700">
            Sala
            <select
              value={tableRoomId || diningRooms[0]?.id || ''}
              onChange={(e) => onSetTableRoomId(Number(e.target.value))}
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              {diningRooms.map((r) => {
                const br = branches.find((b) => b.id === r.branchId);
                return (
                  <option key={r.id} value={r.id}>
                    {r.name} ({br?.name || 'Central'})
                  </option>
                );
              })}
            </select>
          </label>

          <div className="grid grid-cols-2 gap-3">
            <label className="block text-xs font-semibold text-slate-700">
              Código Mesa
              <input
                type="text"
                required
                value={tableCode}
                onChange={(e) => onSetTableCode(e.target.value)}
                placeholder="M-01"
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-sm uppercase"
              />
            </label>
            <label className="block text-xs font-semibold text-slate-700">
              Sillas
              <input
                type="number"
                min="1"
                max="24"
                value={tableSeats}
                onChange={(e) => onSetTableSeats(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-sm"
              />
            </label>
          </div>

          {isTablesAtLimit && (
            <p className="rounded-xl border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-900">
              Alcanzaste el máximo de {limits?.maxTables} mesas de tu plan{' '}
              <strong>{planName}</strong>.{' '}
              <button type="button" onClick={onGoToSubscription} className="font-bold underline">
                Actualizar plan
              </button>
            </p>
          )}

          <button
            type="submit"
            disabled={isTablesAtLimit || isBlocked}
            className="min-h-[42px] w-full rounded-xl bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
          >
            Generar Mesa &amp; Código QR
          </button>
        </form>

        {/* ESC/POS THERMAL PRINTERS CONFIGURATION */}
        {features && !features.thermalPrinting ? (
          <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-5 space-y-2">
            <div className="flex items-center gap-2 text-amber-900">
              <Lock className="h-4 w-4" />
              <h2 className="text-sm font-extrabold">Impresoras Térmicas de Comandas</h2>
            </div>
            <p className="text-xs text-amber-900/90">
              Impresión automática de comandas 58/80mm por USB o red del local disponible desde Plan
              Pro.
            </p>
            <button
              type="button"
              onClick={() => onUpgradePlan('Pro')}
              className="rounded-lg bg-amber-700 px-3 py-1.5 text-xs font-bold text-white"
            >
              Ver Plan Pro
            </button>
          </div>
        ) : (
          <form
            onSubmit={onSavePrinters}
            className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Printer className="h-4 w-4 text-blue-700" />
                <h2 className="text-sm font-extrabold text-slate-900">
                  Impresoras Térmicas de Comandas
                </h2>
              </div>
              <select
                value={printerCfg.paperWidthMm}
                onChange={(e) =>
                  onSetPrinterCfg((p) => ({
                    ...p,
                    paperWidthMm: Number(e.target.value) === 58 ? 58 : 80,
                  }))
                }
                className="rounded-lg border border-slate-300 bg-white px-2 py-1 font-mono text-xs"
              >
                <option value={80}>80mm</option>
                <option value={58}>58mm</option>
              </select>
            </div>

            <label className="flex items-center gap-2 text-xs font-semibold text-slate-700">
              <input
                type="checkbox"
                checked={printerCfg.autoPrintOnAccept}
                onChange={(e) =>
                  onSetPrinterCfg((p) => ({ ...p, autoPrintOnAccept: e.target.checked }))
                }
              />
              Auto-imprimir comandas al aceptar pedido
            </label>

            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-2">
              <div className="flex items-center justify-between">
                <label className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-900">
                  <input
                    type="checkbox"
                    checked={printerCfg.kitchenEnabled}
                    onChange={(e) =>
                      onSetPrinterCfg((p) => ({ ...p, kitchenEnabled: e.target.checked }))
                    }
                  />
                  Sector Cocina
                </label>
                <button
                  type="button"
                  onClick={() => onTestPrinter('kitchen')}
                  className="text-[11px] font-semibold text-blue-700 hover:underline"
                >
                  Probar Cocina
                </button>
              </div>
              <select
                value={printerCfg.kitchenMode}
                onChange={(e) =>
                  onSetPrinterCfg((p) => ({
                    ...p,
                    kitchenMode: e.target.value as PrinterConnectionMode,
                  }))
                }
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              >
                <option value="browser">Impresión Navegador (PDF / Sistema)</option>
                <option value="serial">
                  USB Directo ({isWebSerialSupported() ? 'Disponible' : 'Chrome Desktop'})
                </option>
                <option value="tcp">Red Local del Restaurante (IP)</option>
              </select>
              {printerCfg.kitchenMode === 'tcp' && (
                <div className="grid grid-cols-3 gap-2">
                  <input
                    type="text"
                    value={printerCfg.kitchenTcpHost}
                    onChange={(e) =>
                      onSetPrinterCfg((p) => ({ ...p, kitchenTcpHost: e.target.value }))
                    }
                    placeholder="192.168.1.50"
                    className="col-span-2 rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-mono text-xs"
                  />
                  <input
                    type="number"
                    value={printerCfg.kitchenTcpPort}
                    onChange={(e) =>
                      onSetPrinterCfg((p) => ({
                        ...p,
                        kitchenTcpPort: Number(e.target.value) || 9100,
                      }))
                    }
                    className="col-span-1 rounded-lg border border-slate-300 bg-white px-2 py-1 font-mono text-xs"
                  />
                </div>
              )}
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-2">
              <div className="flex items-center justify-between">
                <label className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-900">
                  <input
                    type="checkbox"
                    checked={printerCfg.barEnabled}
                    onChange={(e) =>
                      onSetPrinterCfg((p) => ({ ...p, barEnabled: e.target.checked }))
                    }
                  />
                  Sector Barra / Cafetería
                </label>
                <button
                  type="button"
                  onClick={() => onTestPrinter('bar')}
                  className="text-[11px] font-semibold text-blue-700 hover:underline"
                >
                  Probar Barra
                </button>
              </div>
              <select
                value={printerCfg.barMode}
                onChange={(e) =>
                  onSetPrinterCfg((p) => ({
                    ...p,
                    barMode: e.target.value as PrinterConnectionMode,
                  }))
                }
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              >
                <option value="browser">Impresión Navegador (PDF / Sistema)</option>
                <option value="serial">USB Directo</option>
                <option value="tcp">Red Local del Restaurante (IP)</option>
              </select>
              {printerCfg.barMode === 'tcp' && (
                <div className="grid grid-cols-3 gap-2">
                  <input
                    type="text"
                    value={printerCfg.barTcpHost}
                    onChange={(e) => onSetPrinterCfg((p) => ({ ...p, barTcpHost: e.target.value }))}
                    placeholder="192.168.1.51"
                    className="col-span-2 rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-mono text-xs"
                  />
                  <input
                    type="number"
                    value={printerCfg.barTcpPort}
                    onChange={(e) =>
                      onSetPrinterCfg((p) => ({
                        ...p,
                        barTcpPort: Number(e.target.value) || 9100,
                      }))
                    }
                    className="col-span-1 rounded-lg border border-slate-300 bg-white px-2 py-1 font-mono text-xs"
                  />
                </div>
              )}
            </div>

            <button
              type="submit"
              disabled={savingPrinters}
              className="min-h-[38px] w-full rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              {savingPrinters ? 'Guardando...' : 'Guardar Configuración de Impresoras'}
            </button>
          </form>
        )}
      </div>

      <div className="lg:col-span-8">
        <h2 className="mb-3 text-sm font-extrabold text-slate-900">
          Códigos QR Imprimibles ({tables.filter((t) => t.code !== 'MOSTRADOR').length})
        </h2>
        {tables.filter((t) => t.code !== 'MOSTRADOR').length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
            Todavía no hay mesas creadas. Generá la primera mesa para obtener su URL QR
            independiente.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {tables
              .filter((t) => t.code !== 'MOSTRADOR')
              .map((tbl) => {
                const qrUrl = `${window.location.origin}/qr/${encodeURIComponent(tbl.qrToken)}`;
                const rm = diningRooms.find((r) => r.id === tbl.diningRoomId);
                const isEditing = editingTableId === tbl.id;
                return (
                  <div
                    key={tbl.id}
                    className="flex flex-col items-center rounded-2xl border border-slate-200/90 bg-white p-4 text-center shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
                  >
                    <div className="flex w-full items-center justify-between gap-2">
                      <span className="font-mono text-base font-extrabold text-slate-900">
                        {tbl.code}
                      </span>
                      <div className="flex items-center gap-1.5">
                        {tbl.status === 'browsing' && (
                          <span className="rounded-md border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
                            Mirando carta
                          </span>
                        )}
                        {tbl.status === 'reserved' && (
                          <span className="rounded-md border border-violet-300 bg-violet-50 px-1.5 py-0.5 text-[10px] font-bold text-violet-800">
                            Reservada
                          </span>
                        )}
                        <span className="text-xs text-slate-500">
                          {rm?.name || 'Salón'} · {tbl.seats}p
                        </span>
                      </div>
                    </div>

                    {isEditing ? (
                      <div className="my-3 w-full space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-left">
                        <input
                          type="text"
                          value={editTableCode}
                          onChange={(e) => onSetEditTableCode(e.target.value)}
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-mono text-xs uppercase"
                        />
                        <div className="grid grid-cols-2 gap-1.5">
                          <input
                            type="number"
                            min={1}
                            max={24}
                            value={editTableSeats}
                            onChange={(e) => onSetEditTableSeats(e.target.value)}
                            className="rounded-lg border border-slate-300 bg-white px-2 py-1 font-mono text-xs"
                          />
                          <select
                            value={editTableRoomId}
                            onChange={(e) => onSetEditTableRoomId(Number(e.target.value))}
                            className="rounded-lg border border-slate-300 bg-white px-1.5 py-1 text-xs"
                          >
                            {diningRooms.map((r) => (
                              <option key={r.id} value={r.id}>
                                {r.name}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="flex gap-1.5">
                          <button
                            type="button"
                            onClick={() => onUpdateTable(tbl.id)}
                            className="flex-1 rounded-lg bg-blue-700 py-1 text-xs font-semibold text-white"
                          >
                            Guardar
                          </button>
                          <button
                            type="button"
                            onClick={() => onSetEditingTableId(null)}
                            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs"
                          >
                            Cancelar
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="my-4 rounded-xl border border-slate-100 bg-white p-2">
                        <QRCodeSVG value={qrUrl} size={132} />
                      </div>
                    )}

                    <div className="flex w-full gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          void navigator.clipboard?.writeText(qrUrl);
                          onFeedback(`URL QR de mesa ${tbl.code} copiada.`);
                        }}
                        className="inline-flex flex-1 min-h-[34px] items-center justify-center gap-1 rounded-lg border border-slate-300 px-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        <Copy className="h-3.5 w-3.5" />
                        URL
                      </button>
                      <a
                        href={`/qr/${encodeURIComponent(tbl.qrToken)}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex flex-1 min-h-[34px] items-center justify-center gap-1 rounded-lg bg-blue-700 px-2 text-xs font-semibold text-white hover:bg-blue-800"
                      >
                        QR
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                      <button
                        type="button"
                        onClick={() => {
                          onSetEditingTableId(tbl.id);
                          onSetEditTableCode(tbl.code);
                          onSetEditTableSeats(String(tbl.seats));
                          onSetEditTableRoomId(tbl.diningRoomId);
                        }}
                        className="inline-flex min-h-[34px] items-center justify-center rounded-lg border border-slate-300 px-2 text-slate-600 hover:bg-slate-50"
                        title="Editar mesa"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      {confirmDeleteTableId === tbl.id ? (
                        <button
                          type="button"
                          onClick={() => onDeleteTable(tbl.id)}
                          className="min-h-[34px] rounded-lg bg-red-700 px-2 text-[11px] font-bold text-white"
                        >
                          Borrar
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onSetConfirmDeleteTableId(tbl.id)}
                          className="inline-flex min-h-[34px] items-center justify-center rounded-lg border border-red-200 bg-red-50 px-2 text-red-700 hover:bg-red-100"
                          title="Eliminar mesa"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
          </div>
        )}
      </div>
    </div>
  );
}
