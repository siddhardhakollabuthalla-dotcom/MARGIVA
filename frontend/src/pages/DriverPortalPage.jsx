import React, { useEffect, useState } from 'react';
import { AlertOctagon, CheckCircle2, MapPin, Navigation, RefreshCw, ShieldCheck, Truck } from 'lucide-react';
import { api } from '../api/client';
import { LoadingState } from '../components/EmptyState';
import StatusBadge from '../components/StatusBadge';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';

const DRIVER_PERM_LABELS = {
  view_routes: 'View routes',
  update_delivery_status: 'Update deliveries',
  share_gps: 'Share GPS',
  report_breakdown: 'Report breakdown',
  view_cargo: 'View cargo',
};

export default function DriverPortalPage({ onRefreshAll }) {
  const { user } = useAuth();
  const toast = useToast();
  const [vehicles, setVehicles] = useState([]);
  const [deliveries, setDeliveries] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = async () => {
    setError('');
    try {
      const [vs, ds] = await Promise.all([
        api.get('/api/vehicles?include_cargo=true'),
        api.get('/api/deliveries'),
      ]);
      setVehicles(vs || []);
      setDeliveries(ds || []);
    } catch (err) {
      setError(err.message || 'Could not load driver dashboard.');
      toast.error('Driver view error', err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  if (loading) return <LoadingState text="Loading driver dashboard…" />;

  if (error) {
    return (
      <div className="card p-8 text-center space-y-3 max-w-md mx-auto">
        <div className="text-sm font-semibold text-[#B91C1C]">Could not load driver dashboard</div>
        <div className="text-xs text-[#6E6B63]">{error}</div>
        <button onClick={load} className="btn-primary">
          <RefreshCw className="w-3.5 h-3.5" /> Retry
        </button>
      </div>
    );
  }

  const myTruck = user?.driver_id
    ? vehicles.find((v) => v.assigned_driver_id === user.driver_id) || null
    : null;
  const myDeliveries = myTruck
    ? deliveries.filter((d) => d.vehicle_id === myTruck.id)
    : [];
  const activeCount = myDeliveries.filter(
    (d) => d.status !== 'Delivered' && d.status !== 'Cancelled'
  ).length;
  const completedCount = myDeliveries.filter((d) => d.status === 'Delivered').length;
  const perms = user?.permissions || {};
  const grantedPerms = Object.entries(DRIVER_PERM_LABELS)
    .filter(([k]) => perms[k])
    .map(([, label]) => label);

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
      await api.put(`/api/deliveries/${d.id}/status`, {
        status,
        delivered_tons: status === 'Delivered' ? d.quantity_tons : undefined,
        customer_confirmed: status === 'Delivered',
      });
      toast.success(`Marked ${status}`);
      await load();
      onRefreshAll?.();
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
    <div className="max-w-2xl mx-auto space-y-4">
      <div className="flex items-end justify-between gap-2">
        <div>
          <div className="text-[10.5px] font-mono uppercase tracking-[0.09em] text-[#B45309] font-semibold">
            Driver dashboard
          </div>
          <h1 className="text-[20px] font-bold text-[#141413] tracking-[-0.02em]">
            Welcome, {user?.full_name}
          </h1>
          <p className="text-xs text-[#6E6B63] mt-0.5">{user?.email}</p>
        </div>
        <button onClick={load} className="btn-secondary">
          <RefreshCw className="w-3.5 h-3.5" /> Refresh
        </button>
      </div>

      {/* KPI strip */}
      <div className="bg-white border border-[#E2DFD7] rounded-md grid grid-cols-3 divide-x divide-[#E2DFD7]">
        <div className="px-4 py-3">
          <div className="text-[11px] text-[#6E6B63]">Assigned truck</div>
          <div className="text-[15px] font-bold font-mono mt-1 truncate">
            {myTruck ? myTruck.registration_number : 'Unassigned'}
          </div>
        </div>
        <div className="px-4 py-3">
          <div className="text-[11px] text-[#6E6B63]">Active stops</div>
          <div className="text-[20px] font-semibold tabular-nums mt-0.5 text-[#1D4ED8]">{activeCount}</div>
        </div>
        <div className="px-4 py-3">
          <div className="text-[11px] text-[#6E6B63]">Completed</div>
          <div className="text-[20px] font-semibold tabular-nums mt-0.5 text-[#15803D]">{completedCount}</div>
        </div>
      </div>

      {/* Permissions chip row */}
      <div className="card px-4 py-2.5 flex flex-wrap items-center gap-1.5">
        <span className="text-[11px] font-semibold text-[#5D5B55] inline-flex items-center gap-1 mr-1">
          <ShieldCheck className="w-3.5 h-3.5 text-[#15803D]" /> Permissions:
        </span>
        {grantedPerms.length === 0 ? (
          <span className="text-[11px] text-[#8A877F]">No permissions granted yet.</span>
        ) : (
          grantedPerms.map((label) => (
            <span
              key={label}
              className="px-2 py-0.5 rounded-[3px] text-[10.5px] font-medium bg-[#ECFDF5] text-[#065F46] border border-[#A7F3D0]"
            >
              {label}
            </span>
          ))
        )}
      </div>

      {/* Truck card or Unassigned empty state */}
      {!myTruck ? (
        <div className="card p-8 text-center space-y-2 border-t-[3px] border-t-[#D4D0C5]">
          <Truck className="w-7 h-7 text-[#8A877F] mx-auto" />
          <div className="text-sm font-semibold text-[#141413]">No vehicle assigned yet</div>
          <p className="text-xs text-[#6E6B63] max-w-sm mx-auto leading-relaxed">
            Your driver account is approved. Ask your Administrator or Depot Manager to assign a truck to your profile to view routes, share GPS, and update deliveries.
          </p>
        </div>
      ) : (
        <div className="card p-5 space-y-4 border-t-[3px] border-t-[#141413]">
          <div className="flex items-start justify-between">
            <div>
              <div className="text-[10.5px] uppercase tracking-[0.07em] font-semibold text-[#6E6B63]">Assigned vehicle</div>
              <div className="text-xl font-bold font-mono text-[#141413] mt-0.5">{myTruck.registration_number}</div>
              <div className="text-xs text-[#5D5B55]">{myTruck.vehicle_type} · {myTruck.depot_name || 'No depot'}</div>
            </div>
            <StatusBadge status={myTruck.status} />
          </div>

          <div className="grid grid-cols-2 border border-[#E2DFD7] rounded divide-x divide-[#E2DFD7] bg-[#FAF9F6] text-xs">
            <div className="p-3">
              <div className="text-[#6E6B63]">Cargo load</div>
              <div className="font-mono font-semibold text-[#141413] text-sm mt-0.5 tabular-nums">
                {myTruck.current_cargo_tons} / {myTruck.max_capacity_tons} t
              </div>
            </div>
            <div className="p-3">
              <div className="text-[#6E6B63]">Coordinates</div>
              <div className="font-mono text-[11px] text-[#141413] mt-1 tabular-nums">
                {Number(myTruck.latitude).toFixed(4)}, {Number(myTruck.longitude).toFixed(4)}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button onClick={handleShareLocation} className="btn-primary justify-center py-2.5">
              <MapPin className="w-3.5 h-3.5" /> Share GPS
            </button>
            <button
              onClick={handleReportBreakdown}
              disabled={busy || myTruck.status === 'Breakdown'}
              className="btn-danger justify-center py-2.5"
            >
              <AlertOctagon className="w-3.5 h-3.5" /> Breakdown
            </button>
          </div>
        </div>
      )}

      {/* Assigned deliveries */}
      <div className="card overflow-hidden">
        <div className="px-4 py-3 border-b border-[#E2DFD7] bg-[#FAF9F6] text-[13px] font-semibold text-[#141413]">
          Assigned deliveries ({myDeliveries.length})
        </div>
        <div className="divide-y divide-[#EEEDE8]">
          {myDeliveries.length === 0 ? (
            <div className="text-xs text-[#8A877F] py-6 text-center">No active deliveries assigned yet.</div>
          ) : (
            myDeliveries.map((d) => (
              <div key={d.id} className="p-4 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-sm font-semibold text-[#141413]">{d.customer_name}</div>
                    <div className="text-xs text-[#5D5B55]">
                      {d.goods_name} · <span className="font-mono font-semibold text-[#141413]">{d.quantity_tons} t</span>
                    </div>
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
