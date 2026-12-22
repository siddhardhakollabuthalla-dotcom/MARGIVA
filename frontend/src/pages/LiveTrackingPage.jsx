import React, { useEffect, useState } from 'react';
import { Pause, Play, StepForward } from 'lucide-react';
import { api } from '../api/client';
import { LoadingState } from '../components/EmptyState';
import FleetMap from '../components/FleetMap';
import StatusBadge from '../components/StatusBadge';
import { useToast } from '../context/ToastContext';

export default function LiveTrackingPage({ refreshKey = 0, liveUpdates = null }) {
  const toast = useToast();
  const [data, setData] = useState(null);
  const [selected, setSelected] = useState(null);
  const [simStatus, setSimStatus] = useState({ enabled: true });
  const [loading, setLoading] = useState(true);

  const loadFleet = async () => {
    try {
      const [trk, sim] = await Promise.all([
        api.get('/api/tracking/vehicles'),
        api.get('/api/simulation/status'),
      ]);
      setData(trk);
      setSimStatus(sim);
      setSelected((prev) => (prev ? trk.vehicles.find((v) => v.id === prev.id) || trk.vehicles[0] : trk.vehicles[0]));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadFleet();
  }, [refreshKey]);

  useEffect(() => {
    if (!liveUpdates?.vehicles || !data) return;
    const map = new Map(liveUpdates.vehicles.map((u) => [u.vehicle_id, u]));
    setData((prev) =>
      prev
        ? {
            ...prev,
            vehicles: prev.vehicles.map((v) => {
              const u = map.get(v.id);
              return u ? { ...v, latitude: u.latitude, longitude: u.longitude, speed_kmh: u.speed_kmh } : v;
            }),
          }
        : prev
    );
    setSelected((prev) => {
      if (!prev) return prev;
      const u = map.get(prev.id);
      return u ? { ...prev, latitude: u.latitude, longitude: u.longitude, speed_kmh: u.speed_kmh } : prev;
    });
  }, [liveUpdates]);

  const toggleSim = async () => {
    try {
      const res = await api.put('/api/simulation/config', { enabled: !simStatus.enabled });
      setSimStatus((s) => ({ ...s, ...res }));
      toast.info(res.enabled ? 'Simulation resumed' : 'Simulation paused');
    } catch (err) {
      toast.error('Failed to update', err.message);
    }
  };

  const stepSim = async () => {
    try {
      const res = await api.post('/api/simulation/step');
      toast.success(`Moved ${res.updated_count} active truck(s)`);
      await loadFleet();
    } catch (err) {
      toast.error('Step failed', err.message);
    }
  };

  if (loading || !data) return <LoadingState text="Loading live map…" />;

  const selectedRoute = data.routes.find((r) => r.vehicle_id === selected?.id);

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3">
        <div>
          <h1 className="text-[20px] font-bold text-[#141413] tracking-[-0.02em]">Live map</h1>
          <p className="text-xs text-[#6E6B63] mt-0.5">
            Simulated GPS stream · Real feeds accepted at <code className="font-mono text-[#141413] bg-[#EAE7DF] px-1 rounded">POST /api/tracking/location</code>
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={stepSim} className="btn-secondary">
            <StepForward className="w-3.5 h-3.5" /> Step tick
          </button>
          <button onClick={toggleSim} className="btn-primary">
            {simStatus.enabled ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            {simStatus.enabled ? 'Pause sim' : 'Resume sim'}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <div className="xl:col-span-8 card p-2.5">
          <FleetMap
            depots={data.depots}
            customers={data.customers}
            vehicles={data.vehicles}
            routes={data.routes}
            highlightVehicleId={selected?.id}
            height="580px"
            onSelectVehicle={(v) => setSelected(v)}
          />
        </div>

        <div className="xl:col-span-4 space-y-3">
          {selected && (
            <div className="card p-4 space-y-3.5">
              <div className="flex items-start justify-between">
                <div>
                  <div className="text-[10.5px] uppercase tracking-[0.06em] font-semibold text-[#8A877F]">Selected unit</div>
                  <div className="text-[18px] font-bold font-mono text-[#141413] mt-0.5">{selected.registration_number}</div>
                  <div className="text-xs text-[#5D5B55]">{selected.vehicle_type}</div>
                </div>
                <StatusBadge status={selected.status} />
              </div>

              <div className="grid grid-cols-2 gap-3 py-3 border-t border-b border-[#EEEDE8] text-xs">
                <div>
                  <div className="text-[11px] text-[#6E6B63]">Driver</div>
                  <div className="font-semibold text-[#141413] mt-0.5">{selected.driver_name || 'Unassigned'}</div>
                </div>
                <div>
                  <div className="text-[11px] text-[#6E6B63]">Speed (sim)</div>
                  <div className="font-mono font-semibold text-[#141413] mt-0.5 tabular-nums">{selected.speed_kmh} km/h</div>
                </div>
                <div className="col-span-2">
                  <div className="text-[11px] text-[#6E6B63]">Coordinates</div>
                  <div className="font-mono text-[#141413] mt-0.5 tabular-nums">{selected.latitude.toFixed(5)}, {selected.longitude.toFixed(5)}</div>
                </div>
              </div>

              <div>
                <div className="flex justify-between text-xs mb-1.5 tabular-nums">
                  <span className="text-[#6E6B63]">Cargo load</span>
                  <span className="font-mono font-semibold text-[#141413]">
                    {selected.current_cargo_tons} / {selected.max_capacity_tons} t ({selected.remaining_capacity_tons} t free)
                  </span>
                </div>
                <div className="h-1.5 bg-[#EAE7DF] rounded-[2px] overflow-hidden">
                  <div
                    className="h-full bg-[#141413]"
                    style={{ width: `${Math.min(100, selected.utilization_pct)}%` }}
                  />
                </div>
              </div>

              {selectedRoute && (
                <div className="bg-[#FAF9F6] p-2.5 rounded border border-[#E2DFD7] text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-semibold text-[#1D4ED8]">{selectedRoute.route_code}</span>
                    <span className="font-mono text-[#6E6B63] tabular-nums">{selectedRoute.progress_pct}%</span>
                  </div>
                  <div className="text-[#4F4D47] mt-0.5 tabular-nums">
                    {selectedRoute.total_distance_km} km · ETA {selectedRoute.estimated_duration_min} min
                  </div>
                </div>
              )}

              <div>
                <div className="text-[10.5px] font-semibold uppercase tracking-[0.06em] text-[#8A877F] mb-1.5">
                  Onboard cargo ({(selected.cargo || []).length})
                </div>
                {(selected.cargo || []).length === 0 ? (
                  <div className="text-xs text-[#8A877F] py-1">Empty.</div>
                ) : (
                  <div className="divide-y divide-[#EEEDE8] border border-[#E2DFD7] rounded overflow-hidden max-h-40 overflow-y-auto">
                    {selected.cargo.map((c) => (
                      <div key={c.id} className="bg-[#FAF9F6] px-2.5 py-2 text-xs flex justify-between items-center">
                        <div className="min-w-0">
                          <div className="font-medium text-[#141413] truncate">{c.goods_name}</div>
                          <div className="text-[11px] text-[#6E6B63] truncate">→ {c.destination_customer_name}</div>
                        </div>
                        <span className="font-mono font-semibold text-[#141413] ml-2 tabular-nums">{c.weight_tons} t</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          <div className="card divide-y divide-[#EEEDE8] max-h-60 overflow-y-auto">
            {data.vehicles.map((v) => (
              <button
                key={v.id}
                onClick={() => setSelected(v)}
                className={`w-full flex items-center justify-between px-3 py-2 text-xs transition-colors ${
                  selected?.id === v.id ? 'bg-[#EFECE5]' : 'hover:bg-[#FAF9F6]'
                }`}
              >
                <span className="font-mono font-semibold text-[#141413]">{v.registration_number}</span>
                <StatusBadge status={v.status} />
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
