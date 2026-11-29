import { useEffect, useState } from 'react';
import { apiFetch } from '../lib/api';

const VEHICLE_CATEGORIES = [
  'Sedan',
  'Hatchback',
  'Crossover',
  'SUV',
  'Miniven',
  'Universal',
  'Pickup',
  'Yuk avtomobili',
  'Mikroavtobus',
];

export function AdminVehicleCatalogPanel() {
  const [brands, setBrands] = useState<any[]>([]);
  const [selectedBrandId, setSelectedBrandId] = useState('brand_chevrolet');
  const [models, setModels] = useState<any[]>([]);
  const [colors, setColors] = useState<any[]>([]);
  const [apks, setApks] = useState<any[]>([]);

  const [newBrand, setNewBrand] = useState({ name: '', country: '' });
  const [newModel, setNewModel] = useState({
    name: '',
    vehicleCategory: 'Sedan',
    marketStatus: 'official' as 'official' | 'used_market',
    productionStartYear: 2024,
    trimsText: '',
  });
  const [newColor, setNewColor] = useState({ name_uz: '', color_hex: '#2563eb' });
  const [msg, setMsg] = useState<string | null>(null);

  async function loadCatalog() {
    const [b, c, a] = await Promise.all([
      apiFetch('/api/catalog/brands?includeArchived=1'),
      apiFetch('/api/catalog/colors?includeInactive=1'),
      apiFetch('/api/catalog/apk-releases'),
    ]);
    setBrands(b);
    setColors(c);
    setApks(a);
    const targetBrand = selectedBrandId || b[0]?.id;
    if (targetBrand) {
      const m = await apiFetch(`/api/catalog/brands/${targetBrand}/models?includeArchived=1`);
      setModels(m);
    }
  }

  useEffect(() => {
    loadCatalog().catch(() => {});
  }, [selectedBrandId]);

  return (
    <div className="space-y-6 text-xs">
      {msg && (
        <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 font-medium">
          {msg}
        </div>
      )}

      <div className="grid lg:grid-cols-2 gap-6">
        {/* Brands */}
        <div className="bg-white border border-slate-200/70 rounded-lg p-4 space-y-3 shadow-xs">
          <div className="font-medium text-sm text-slate-900">
            Avtomobil brendlari ({brands.length})
          </div>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await apiFetch('/api/catalog/admin/brands', {
                method: 'POST',
                body: JSON.stringify(newBrand),
              });
              setNewBrand({ name: '', country: '' });
              setMsg('Yangi brend qo‘shildi.');
              loadCatalog();
            }}
            className="flex gap-2"
          >
            <input
              placeholder="Brend nomi (masalan: Zeekr)"
              value={newBrand.name}
              onChange={(e) => setNewBrand({ ...newBrand, name: e.target.value })}
              className="flex-1 px-3 py-2 rounded-lg bg-slate-50 border border-slate-200"
              required
            />
            <input
              placeholder="Davlat"
              value={newBrand.country}
              onChange={(e) => setNewBrand({ ...newBrand, country: e.target.value })}
              className="w-28 px-3 py-2 rounded-lg bg-slate-50 border border-slate-200"
            />
            <button className="px-4 py-2 rounded-lg bg-amber-400 text-slate-900 font-medium cursor-pointer">
              Qo‘shish
            </button>
          </form>

          <div className="flex flex-wrap gap-1.5 max-h-48 overflow-y-auto pt-1">
            {brands.map((b) => (
              <button
                key={b.id}
                type="button"
                onClick={() => setSelectedBrandId(b.id)}
                className={`px-3 py-1.5 rounded-lg border cursor-pointer transition ${
                  selectedBrandId === b.id
                    ? 'bg-blue-50 border-blue-300 text-blue-700 font-medium'
                    : 'bg-slate-50 border-slate-200 text-slate-700'
                }`}
              >
                {b.name} {b.is_archived ? '(Arxiv)' : ''}
              </button>
            ))}
          </div>
        </div>

        {/* Colors */}
        <div className="bg-white border border-slate-200/70 rounded-lg p-4 space-y-3 shadow-xs">
          <div className="font-medium text-sm text-slate-900">
            Avtomobil ranglari katalogi ({colors.length})
          </div>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await apiFetch('/api/catalog/admin/colors', {
                method: 'POST',
                body: JSON.stringify(newColor),
              });
              setNewColor({ name_uz: '', color_hex: '#2563eb' });
              setMsg('Yangi rang qo‘shildi.');
              loadCatalog();
            }}
            className="flex gap-2 items-center"
          >
            <input
              placeholder="Rang nomi (o‘zbekcha)"
              value={newColor.name_uz}
              onChange={(e) => setNewColor({ ...newColor, name_uz: e.target.value })}
              className="flex-1 px-3 py-2 rounded-lg bg-slate-50 border border-slate-200"
              required
            />
            <input
              type="color"
              value={newColor.color_hex}
              onChange={(e) => setNewColor({ ...newColor, color_hex: e.target.value })}
              className="h-9 w-12 rounded border border-slate-200 cursor-pointer"
            />
            <button className="px-4 py-2 rounded-lg bg-amber-400 text-slate-900 font-medium cursor-pointer">
              Qo‘shish
            </button>
          </form>

          <div className="flex flex-wrap gap-2 max-h-48 overflow-y-auto pt-1">
            {colors.map((c) => (
              <div
                key={c.id}
                className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-50 border border-slate-200"
              >
                <span
                  className="h-3.5 w-3.5 rounded border border-slate-300 shrink-0"
                  style={{ backgroundColor: c.color_hex }}
                />
                <span>{c.name_uz}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Models for selected brand */}
      <div className="bg-white border border-slate-200/70 rounded-lg p-4 space-y-3 shadow-xs">
        <div className="font-medium text-sm text-slate-900">
          Tanlangan brend modellari ({models.length})
        </div>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            await apiFetch('/api/catalog/admin/models', {
              method: 'POST',
              body: JSON.stringify({
                brandId: selectedBrandId,
                name: newModel.name,
                vehicleCategory: newModel.vehicleCategory,
                marketStatus: newModel.marketStatus,
                productionStartYear: newModel.productionStartYear,
                trims: newModel.trimsText
                  .split(',')
                  .map((s) => s.trim())
                  .filter(Boolean),
              }),
            });
            setNewModel({ ...newModel, name: '', trimsText: '' });
            setMsg('Yangi model katalogga qo‘shildi.');
            loadCatalog();
          }}
          className="grid sm:grid-cols-6 gap-2"
        >
          <input
            placeholder="Model nomi"
            value={newModel.name}
            onChange={(e) => setNewModel({ ...newModel, name: e.target.value })}
            className="px-3 py-2 rounded-lg bg-slate-50 border border-slate-200"
            required
          />
          <select
            value={newModel.vehicleCategory}
            onChange={(e) => setNewModel({ ...newModel, vehicleCategory: e.target.value })}
            className="px-2.5 py-2 rounded-lg bg-slate-50 border border-slate-200"
          >
            {VEHICLE_CATEGORIES.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>
          <select
            value={newModel.marketStatus}
            onChange={(e) => setNewModel({ ...newModel, marketStatus: e.target.value as any })}
            className="px-2.5 py-2 rounded-lg bg-slate-50 border border-slate-200"
          >
            <option value="official">Rasmiy yangi qator</option>
            <option value="used_market">Avvalgi / used_market</option>
          </select>
          <input
            type="number"
            value={newModel.productionStartYear}
            onChange={(e) =>
              setNewModel({ ...newModel, productionStartYear: Number(e.target.value) })
            }
            className="px-3 py-2 rounded-lg bg-slate-50 border border-slate-200"
          />
          <input
            placeholder="Komplektatsiya (vergul bilan)"
            value={newModel.trimsText}
            onChange={(e) => setNewModel({ ...newModel, trimsText: e.target.value })}
            className="px-3 py-2 rounded-lg bg-slate-50 border border-slate-200"
          />
          <button className="px-4 py-2 rounded-lg bg-blue-600 text-white font-medium cursor-pointer">
            Model qo‘shish
          </button>
        </form>

        <div className="grid md:grid-cols-2 gap-3">
          {['official', 'used_market'].map((grp) => {
            const list = models.filter((m) =>
              grp === 'official' ? m.market_status === 'official' : m.market_status !== 'official',
            );
            return (
              <div key={grp} className="space-y-1.5">
                <div className="text-[11px] font-medium uppercase text-slate-500">
                  {grp === 'official'
                    ? `Rasmiy model qatori (${list.length})`
                    : `Avvalgi / Bozor modellari (${list.length})`}
                </div>
                <div className="space-y-1.5 max-h-60 overflow-y-auto">
                  {list.map((m) => (
                    <div
                      key={m.id}
                      className="p-2.5 rounded-lg bg-slate-50 border border-slate-200/70 flex items-center justify-between"
                    >
                      <div>
                        <span className="font-medium text-slate-900">{m.name}</span>{' '}
                        <span className="text-slate-500">
                          • {m.vehicle_category} ({m.production_start_year}–
                          {m.production_end_year || 'hozir'})
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          await apiFetch(`/api/catalog/admin/models/${m.id}`, {
                            method: 'PUT',
                            body: JSON.stringify({ is_archived: !m.is_archived }),
                          });
                          loadCatalog();
                        }}
                        className="px-2 py-1 rounded bg-white border border-slate-200 text-[11px] cursor-pointer"
                      >
                        {m.is_archived ? 'Tiklash' : 'Arxivlash'}
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* APK Releases */}
      <div className="bg-white border border-slate-200/70 rounded-lg p-4 space-y-2 shadow-xs">
        <div className="font-medium text-sm text-slate-900">
          Android APK versiyalari ({apks.length})
        </div>
        <div className="grid sm:grid-cols-2 gap-2.5">
          {apks.map((a) => (
            <div
              key={a.id}
              className="p-3 rounded-lg bg-slate-50 border border-slate-200/70 flex items-center justify-between"
            >
              <div>
                <div className="font-medium text-slate-900">
                  {a.app_type === 'customer' ? 'Yagona Taxi.apk (Mijoz)' : 'Taxi Haydovchi.apk'} • v
                  {a.version_name}
                </div>
                <div className="text-[11px] text-slate-500 font-mono">{a.package_name}</div>
              </div>
              <a
                href={a.download_url}
                target="_blank"
                rel="noreferrer"
                className="px-3 py-1.5 rounded-lg bg-blue-600 text-white font-medium"
              >
                Yuklab olish
              </a>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
