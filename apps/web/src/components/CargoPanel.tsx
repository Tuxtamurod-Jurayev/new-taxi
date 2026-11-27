import { useEffect, useState } from 'react';
import { Socket } from 'socket.io-client';
import { apiFetch, formatSum, TASHKENT_PLACES } from '../lib/api';
import { AddressSearchInput } from './AddressSearchInput';
import { MIcon } from './MIcon';

interface CargoPanelProps {
  lang: 'uz' | 'ru';
  socket: Socket | null;
}

export function CargoPanel({ lang, socket }: CargoPanelProps) {
  const [vehicles, setVehicles] = useState<any[]>([]);
  const [myCargo, setMyCargo] = useState<any[]>([]);
  const [pickup, setPickup] = useState({
    address: TASHKENT_PLACES[0].name,
    lat: TASHKENT_PLACES[0].lat,
    lng: TASHKENT_PLACES[0].lng,
  });
  const [dropoff, setDropoff] = useState({
    address: TASHKENT_PLACES[1].name,
    lat: TASHKENT_PLACES[1].lat,
    lng: TASHKENT_PLACES[1].lng,
  });
  const [vehicleTypeId, setVehicleTypeId] = useState('cveh_damas');
  const [cargoType, setCargoType] = useState('Mebel va texnika');
  const [weightKg, setWeightKg] = useState(120);
  const [dimensions, setDimensions] = useState('120x80x60 sm');
  const [receiverName, setReceiverName] = useState('');
  const [receiverPhone, setReceiverPhone] = useState('');
  const [notes, setNotes] = useState('');
  const [loaderNeeded, setLoaderNeeded] = useState(false);
  const [floorCarry, setFloorCarry] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function loadCargo() {
    const [vehs, mine] = await Promise.all([
      apiFetch('/api/cargo/vehicles'),
      apiFetch('/api/cargo/my'),
    ]);
    setVehicles(vehs);
    setMyCargo(mine);
  }

  useEffect(() => {
    loadCargo().catch(() => {});
  }, []);

  useEffect(() => {
    if (!socket) return;
    const onUpdated = (crg: any) => {
      setMyCargo((prev) =>
        prev.some((c) => c.id === crg.id)
          ? prev.map((c) => (c.id === crg.id ? crg : c))
          : [crg, ...prev],
      );
    };
    socket.on('cargo:updated', onUpdated);
    return () => {
      socket.off('cargo:updated', onUpdated);
    };
  }, [socket]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const created = await apiFetch('/api/cargo', {
        method: 'POST',
        body: JSON.stringify({
          vehicleTypeId,
          cargoType,
          weightKg: Number(weightKg),
          dimensions,
          notes,
          receiverName,
          receiverPhone,
          pickupAddress: pickup.address,
          dropoffAddress: dropoff.address,
          pickupLat: pickup.lat,
          pickupLng: pickup.lng,
          dropoffLat: dropoff.lat,
          dropoffLng: dropoff.lng,
          loaderNeeded,
          floorCarry: Number(floorCarry),
        }),
      });
      setMyCargo((prev) => [created, ...prev]);
      setReceiverName('');
      setReceiverPhone('');
      setNotes('');
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex-1 overflow-y-auto p-4 max-w-4xl w-full mx-auto grid md:grid-cols-2 gap-4">
      <form
        onSubmit={handleSubmit}
        className="bg-white rounded-lg border border-slate-200/70 p-4 space-y-3 shadow-xs h-fit"
      >
        <div className="flex items-center gap-2 font-semibold text-sm text-slate-900">
          <MIcon name="local_shipping" className="text-amber-500 text-[20px]" />
          Yuk tashish buyurtmasi
        </div>
        {error && (
          <div className="p-2.5 rounded bg-rose-50 border border-rose-200 text-rose-700 text-xs">
            {error}
          </div>
        )}

        <AddressSearchInput
          value={pickup.address}
          placeholder="Yukni olish manzili"
          lang={lang}
          dotColor="bg-emerald-500"
          onSelect={setPickup}
        />
        <AddressSearchInput
          value={dropoff.address}
          placeholder="Yukni yetkazish manzili"
          lang={lang}
          dotColor="bg-amber-400"
          onSelect={setDropoff}
        />

        <div className="grid grid-cols-2 gap-2 text-xs">
          <div>
            <label className="block text-slate-500 mb-1">Transport turi</label>
            <select
              value={vehicleTypeId}
              onChange={(e) => setVehicleTypeId(e.target.value)}
              className="w-full px-2.5 py-2 rounded-lg bg-slate-50 border border-slate-200"
            >
              {vehicles.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name} ({v.capacity_kg} kg)
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-slate-500 mb-1">Yuk turi</label>
            <input
              value={cargoType}
              onChange={(e) => setCargoType(e.target.value)}
              className="w-full px-2.5 py-2 rounded-lg bg-slate-50 border border-slate-200"
              required
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2 text-xs">
          <div>
            <label className="block text-slate-500 mb-1">Og‘irligi (kg)</label>
            <input
              type="number"
              value={weightKg}
              onChange={(e) => setWeightKg(Number(e.target.value))}
              className="w-full px-2.5 py-2 rounded-lg bg-slate-50 border border-slate-200"
              required
            />
          </div>
          <div>
            <label className="block text-slate-500 mb-1">O‘lchamlari</label>
            <input
              value={dimensions}
              onChange={(e) => setDimensions(e.target.value)}
              className="w-full px-2.5 py-2 rounded-lg bg-slate-50 border border-slate-200"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2 text-xs">
          <input
            value={receiverName}
            onChange={(e) => setReceiverName(e.target.value)}
            placeholder="Qabul qiluvchi ismi"
            className="px-2.5 py-2 rounded-lg bg-slate-50 border border-slate-200"
            required
          />
          <input
            value={receiverPhone}
            onChange={(e) => setReceiverPhone(e.target.value)}
            placeholder="Qabul qiluvchi tel"
            className="px-2.5 py-2 rounded-lg bg-slate-50 border border-slate-200"
            required
          />
        </div>

        <div className="flex items-center justify-between text-xs bg-slate-50 p-2.5 rounded-lg border border-slate-200/70">
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={loaderNeeded}
              onChange={(e) => setLoaderNeeded(e.target.checked)}
            />
            Yuklash/tushirish (+30 000 so‘m)
          </label>
          <div className="flex items-center gap-1.5">
            <span>Qavat:</span>
            <input
              type="number"
              min={0}
              max={20}
              value={floorCarry}
              onChange={(e) => setFloorCarry(Number(e.target.value))}
              className="w-12 px-1.5 py-1 rounded bg-white border border-slate-200"
            />
          </div>
        </div>

        <input
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Yuk haqida izoh..."
          className="w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-xs"
        />

        <button
          disabled={busy}
          className="w-full py-2.5 rounded-lg bg-amber-400 hover:bg-amber-500 text-slate-900 font-semibold text-sm cursor-pointer"
        >
          Yuk mashinasini chaqirish
        </button>
      </form>

      <div className="space-y-3">
        <div className="text-xs font-medium text-slate-500 uppercase">
          Yuk buyurtmalarim ({myCargo.length})
        </div>
        {myCargo.map((c) => (
          <div
            key={c.id}
            className="bg-white rounded-lg border border-slate-200/70 p-3.5 space-y-2 text-xs shadow-xs"
          >
            <div className="flex justify-between items-center">
              <span className="font-semibold text-slate-900">
                {c.vehicle_name} • {c.cargo_type} ({c.weight_kg} kg)
              </span>
              <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200 uppercase font-medium">
                {c.status}
              </span>
            </div>
            <div className="text-slate-600">
              {c.pickup_address} → {c.dropoff_address}
            </div>
            <div className="flex justify-between items-center pt-1 border-t border-slate-100">
              <span className="text-slate-500">
                Topshirish OTP: <b className="font-mono text-slate-900">{c.delivery_otp}</b>
              </span>
              <span className="font-semibold text-blue-600">
                {formatSum(c.estimated_price)}
              </span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
