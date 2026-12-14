import { Check, Sparkles, Upload, X } from 'lucide-react';
import type { FormEvent } from 'react';
import type { ImportedMenuDraft } from '../../types.ts';

interface AdminAiMenuImporterModalProps {
  open: boolean;
  importKind: 'image' | 'pdf' | 'csv_text';
  importFileName: string;
  importBase64: string;
  importText: string;
  importingAi: boolean;
  committingImport: boolean;
  importDraft: ImportedMenuDraft | null;
  onClose: () => void;
  onSetImportKind: (kind: 'image' | 'pdf' | 'csv_text') => void;
  onSetImportText: (text: string) => void;
  onSetImportDraft: (
    updater:
      | ImportedMenuDraft
      | null
      | ((prev: ImportedMenuDraft | null) => ImportedMenuDraft | null),
  ) => void;
  onSelectFile: (file: File | null) => void;
  onRunAiImport: (e: FormEvent) => void;
  onCommitImport: () => void;
}

export function AdminAiMenuImporterModal({
  open,
  importKind,
  importFileName,
  importBase64,
  importText,
  importingAi,
  committingImport,
  importDraft,
  onClose,
  onSetImportKind,
  onSetImportText,
  onSetImportDraft,
  onSelectFile,
  onRunAiImport,
  onCommitImport,
}: AdminAiMenuImporterModalProps) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
      <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl border border-slate-200/90 bg-white p-6 shadow-2xl space-y-4">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div>
            <h3 className="flex items-center gap-2 font-display text-base font-bold tracking-tight text-slate-900">
              <Sparkles className="h-4 w-4 text-blue-700" />
              Importador de Carta por Foto, PDF o Planilla con IA
            </h3>
            <p className="text-xs text-slate-500">
              Digitalizá tu menú en 30 segundos y revisá los precios antes de publicar.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-500 hover:bg-slate-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {!importDraft ? (
          <form onSubmit={onRunAiImport} className="space-y-4">
            <div className="flex flex-wrap gap-2 text-xs">
              {(
                [
                  { id: 'image', label: 'Foto de Carta (JPG/PNG)' },
                  { id: 'pdf', label: 'Archivo PDF' },
                  { id: 'csv_text', label: 'Texto / Planilla' },
                ] as const
              ).map((k) => (
                <button
                  key={k.id}
                  type="button"
                  onClick={() => onSetImportKind(k.id)}
                  className={`min-h-[36px] rounded-xl px-3.5 font-bold ${
                    importKind === k.id
                      ? 'bg-slate-900 text-white'
                      : 'border border-slate-200 bg-slate-50 text-slate-700'
                  }`}
                >
                  {k.label}
                </button>
              ))}
            </div>

            {importKind !== 'csv_text' ? (
              <label className="block rounded-xl border border-dashed border-slate-300 bg-slate-50 p-5 text-center text-xs cursor-pointer hover:border-blue-700">
                <Upload className="mx-auto h-6 w-6 text-blue-700" />
                <span className="mt-2 block font-bold text-slate-800">
                  {importFileName
                    ? `Archivo listo: ${importFileName}`
                    : importKind === 'pdf'
                      ? 'Seleccionar PDF de tu carta'
                      : 'Subir foto de tu carta impresa'}
                </span>
                <span className="mt-1 block text-[11px] text-slate-500">
                  También acepta planillas y archivos de texto automáticamente.
                </span>
                <input
                  type="file"
                  accept={importKind === 'pdf' ? '.pdf,application/pdf' : 'image/*,.pdf,.csv,.txt'}
                  onChange={(e) => onSelectFile(e.target.files?.[0] || null)}
                  className="sr-only"
                />
              </label>
            ) : (
              <label className="block text-xs font-semibold text-slate-700">
                Pegá el texto de tu carta o filas de planilla (Categoría, Plato, Precio, Descripción)
                <textarea
                  rows={6}
                  required
                  value={importText}
                  onChange={(e) => onSetImportText(e.target.value)}
                  placeholder={
                    'Entradas, Empanadas Salteñas x2, 4800, Carne cortada a cuchillo\nParrilla, Bife de Chorizo 400g, 21500, Con papas rotas'
                  }
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-xs"
                />
              </label>
            )}

            <div className="flex gap-2">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[42px] rounded-xl border border-slate-300 px-4 text-xs font-semibold text-slate-700"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={
                  importingAi || (importKind === 'csv_text' ? !importText.trim() : !importBase64)
                }
                className="flex-1 inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl bg-blue-700 px-4 text-xs font-bold text-white hover:bg-blue-800 disabled:opacity-50"
              >
                <Sparkles className="h-4 w-4" />
                {importingAi ? 'Analizando carta con IA...' : 'Extraer Categorías y Platos'}
              </button>
            </div>
          </form>
        ) : (
          <div className="space-y-4">
            {importDraft.warnings.length > 0 && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                {importDraft.warnings.join(' · ')}
              </div>
            )}

            <div className="space-y-3 max-h-[50vh] overflow-y-auto pr-1">
              {importDraft.categories.map((cat, ci) => (
                <div key={`${cat.name}-${ci}`} className="rounded-xl border border-slate-200 p-3 space-y-2">
                  <input
                    type="text"
                    value={cat.name}
                    onChange={(e) =>
                      onSetImportDraft((prev) =>
                        prev
                          ? {
                              ...prev,
                              categories: prev.categories.map((c, idx) =>
                                idx === ci ? { ...c, name: e.target.value } : c,
                              ),
                            }
                          : prev,
                      )
                    }
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-extrabold text-slate-900"
                  />

                  <div className="space-y-1.5">
                    {cat.items.map((it, ii) => (
                      <div
                        key={`${it.name}-${ii}`}
                        className="grid grid-cols-12 items-center gap-2 rounded-lg bg-slate-50 p-2 text-xs"
                      >
                        <input
                          type="text"
                          value={it.name}
                          onChange={(e) =>
                            onSetImportDraft((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    categories: prev.categories.map((c, cIdx) =>
                                      cIdx === ci
                                        ? {
                                            ...c,
                                            items: c.items.map((x, iIdx) =>
                                              iIdx === ii ? { ...x, name: e.target.value } : x,
                                            ),
                                          }
                                        : c,
                                    ),
                                  }
                                : prev,
                            )
                          }
                          className="col-span-6 rounded border border-slate-300 bg-white px-2 py-1 font-semibold"
                        />
                        <input
                          type="number"
                          min={0}
                          value={it.pricePesos}
                          onChange={(e) =>
                            onSetImportDraft((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    categories: prev.categories.map((c, cIdx) =>
                                      cIdx === ci
                                        ? {
                                            ...c,
                                            items: c.items.map((x, iIdx) =>
                                              iIdx === ii
                                                ? { ...x, pricePesos: Number(e.target.value) || 0 }
                                                : x,
                                            ),
                                          }
                                        : c,
                                    ),
                                  }
                                : prev,
                            )
                          }
                          className="col-span-3 rounded border border-slate-300 bg-white px-2 py-1 font-mono"
                        />
                        <select
                          value={it.station}
                          onChange={(e) =>
                            onSetImportDraft((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    categories: prev.categories.map((c, cIdx) =>
                                      cIdx === ci
                                        ? {
                                            ...c,
                                            items: c.items.map((x, iIdx) =>
                                              iIdx === ii
                                                ? {
                                                    ...x,
                                                    station:
                                                      e.target.value === 'bar' ? 'bar' : 'kitchen',
                                                  }
                                                : x,
                                            ),
                                          }
                                        : c,
                                    ),
                                  }
                                : prev,
                            )
                          }
                          className="col-span-2 rounded border border-slate-300 bg-white px-1.5 py-1 text-[11px]"
                        >
                          <option value="kitchen">Cocina</option>
                          <option value="bar">Barra</option>
                        </select>
                        <button
                          type="button"
                          onClick={() =>
                            onSetImportDraft((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    categories: prev.categories.map((c, cIdx) =>
                                      cIdx === ci
                                        ? {
                                            ...c,
                                            items: c.items.filter((_, iIdx) => iIdx !== ii),
                                          }
                                        : c,
                                    ),
                                  }
                                : prev,
                            )
                          }
                          className="col-span-1 text-center font-bold text-red-600"
                          title="Quitar plato"
                        >
                          ×
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>

            <div className="flex gap-2 border-t border-slate-100 pt-3">
              <button
                type="button"
                onClick={() => onSetImportDraft(null)}
                className="min-h-[42px] rounded-xl border border-slate-300 px-4 text-xs font-semibold text-slate-700"
              >
                Subir otro archivo
              </button>
              <button
                type="button"
                disabled={committingImport}
                onClick={onCommitImport}
                className="flex-1 inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl bg-blue-700 px-4 text-xs font-bold text-white hover:bg-blue-800 disabled:opacity-50"
              >
                <Check className="h-4 w-4" />
                {committingImport
                  ? 'Creando platos en la carta...'
                  : `Confirmar y Publicar (${importDraft.categories.reduce((a, c) => a + c.items.length, 0)} platos)`}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
