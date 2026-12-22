import React, { useEffect, useState } from 'react';
import { AlertOctagon, CheckCircle2, MapPin, Navigation } from 'lucide-react';
import { api } from '../api/client';
import { LoadingState } from '../components/EmptyState';
import StatusBadge from '../components/StatusBadge';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';

export default function DriverPortalPage({ onRefreshAll }) {
  const { user } = useAuth();
  const toast = useToast();
  const [vehicles, setVehicles] = useState([]);
  const [deliveries, setDeliveries] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    const [vs, ds] = await Promise.all([api.get('/api/vehicles?include_cargo=true'), api.get('/api/deliveries')]);
    setVehicles(vs);
    setDeliveries(ds);
    setLoading(false);
  };
  useEffect(() => { load(); }, []);

  if (loading) return <LoadingState text="Loading driver view…" />;

  const myTruck =
    vehicles.find((v) => user?.driver_id && v.assigned_driver_id === user.driver_id) ||
    vehicles.find((v) => v.registration_number === 'AP39TA5699') ||
    vehicles[0];

  const myDeliveries = deliveries.filter((d) => myTruck && d.vehicle_id === myTruck.id);

  const handleReportBreakdown = async () => {
    if (!myTruck || !window.confirm(`Report breakdown for ${myTruck.registration_number}?`)) return;
    setBusy(true);
    try {
      await api.post('/api/emergency/breakdown', {
        vehicle_id: myTruck.id,
        severity: 'Critical',
        reason: 'Driver reported mechanical fault',
        reported_by_source: 'driver',
      });
      toast.emergency('Breakdown reported', 'Dispatch notified.');
      await load();
      onRefreshAll?.();
    } catch (err) {
      toast.error('Failed to report', err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateDelivery = async (d, status) => {
    try {
      await api.put(`/api/deliveries/${d.id}/status`, { status, delivered_tons: status === 'Delivered' ? d.quantity_tons : undefined, customer_confirmed: status === 'Delivered' });
      toast.success(`Marked ${status}`);
      await load();
    } catch (err) {
      toast.error('Update failed', err.message);
    }
  };

  const handleShareLocation = async () => {
    if (!myTruck) return;
    try {
      await api.post('/api/tracking/location', {
        vehicle_id: myTruck.id,
        latitude: myTruck.latitude + 0.002,
        longitude: myTruck.longitude + 0.002,
        speed_kmh: myTruck.status === 'Breakdown' ? 0 : 40,
        source: 'driver_app',
      });
      toast.success('Location updated');
      await load();
    } catch (err) {
      toast.error('Share failed', err.message);
    }
  };

  return (
    <div className="max-w-md mx-auto space-y-4">
      <div className="card p-5 space-y-4 border-t-[3px] border-t-[#141413]">
        <div className="flex items-start justify-between">
          <div>
            <div className="text-[10.5px] uppercase tracking-[0.07em] font-semibold text-[#6E6B63]">Assigned vehicle</div>
            <div className="text-xl font-bold font-mono text-[#141413] mt-0.5">{myTruck?.registration_number}</div>
            <div className="text-xs text-[#5D5B55]">{myTruck?.vehicle_type} · {myTruck?.depot_name}</div>
          </div>
          {myTruck && <StatusBadge status={myTruck.status} />}
        </div>

        <div className="grid grid-cols-2 border border-[#E2DFD7] rounded divide-x divide-[#E2DFD7] bg-[#FAF9F6] text-xs">
          <div className="p-3">
            <div className="text-[#6E6B63]">Cargo load</div>
            <div className="font-mono font-semibold text-[#141413] text-sm mt-0.5 tabular-nums">{myTruck?.current_cargo_tons} / {myTruck?.max_capacity_tons} t</div>
          </div>
          <div className="p-3">
            <div className="text-[#6E6B63]">Coordinates</div>
            <div className="font-mono text-[11px] text-[#141413] mt-1 tabular-nums">{myTruck?.latitude.toFixed(4)}, {myTruck?.longitude.toFixed(4)}</div>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button onClick={handleShareLocation} className="btn-primary justify-center py-2.5">
            <MapPin className="w-3.5 h-3.5" /> Share GPS
          </button>
          <button onClick={handleReportBreakdown} disabled={busy || myTruck?.status === 'Breakdown'} className="btn-danger justify-center py-2.5">
            <AlertOctagon className="w-3.5 h-3.5" /> Breakdown
          </button>
        </div>
      </div>

      <div className="card overflow-hidden">
        <div className="px-4 py-3 border-b border-[#E2DFD7] bg-[#FAF9F6] text-[13px] font-semibold text-[#141413]">
          Assigned deliveries ({myDeliveries.length})
        </div>
        <div className="divide-y divide-[#EEEDE8]">
          {myDeliveries.length === 0 ? (
            <div className="text-xs text-[#8A877F] py-6 text-center">No active deliveries.</div>
          ) : (
            myDeliveries.map((d) => (
              <div key={d.id} className="p-4 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-sm font-semibold text-[#141413]">{d.customer_name}</div>
                    <div className="text-xs text-[#5D5B55]">{d.goods_name} · <span className="font-mono font-semibold text-[#141413]">{d.quantity_tons} t</span></div>
                  </div>
                  <StatusBadge status={d.status} />
                </div>
                {d.status !== 'Delivered' && (
                  <div className="flex flex-wrap gap-1.5">
                    <button onClick={() => handleUpdateDelivery(d, 'In Transit')} className="btn-secondary py-1 px-2.5 text-[11px]">
                      <Navigation className="w-3 h-3" /> In transit
                    </button>
                    <button onClick={() => handleUpdateDelivery(d, 'Arrived')} className="btn-secondary py-1 px-2.5 text-[11px]">
                      Arrived
                    </button>
                    <button onClick={() => handleUpdateDelivery(d, 'Delivered')} className="btn-success py-1 px-2.5 text-[11px]">
                      <CheckCircle2 className="w-3 h-3" /> Delivered
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
