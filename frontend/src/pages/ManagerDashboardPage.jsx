import React, { useEffect, useState } from 'react';
import {
  AlertOctagon,
  BarChart3,
  Boxes,
  Building2,
  ClipboardCheck,
  MapPin,
  RefreshCw,
  Route,
  ShieldCheck,
  Truck,
  UserCheck,
  Users,
} from 'lucide-react';
import { api } from '../api/client';
import { LoadingState } from '../components/EmptyState';
import StatusBadge from '../components/StatusBadge';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';

const PERM_LABELS = {
  manage_inventory: 'Manage inventory',
  assign_vehicles: 'Assign vehicles',
  run_optimization: 'Run optimization',
  approve_transfers: 'Approve transfers',
  manage_orders: 'Manage orders',
  view_analytics: 'View reports',
  view_routes: 'View routes',
  update_delivery_status: 'Update deliveries',
  view_cargo: 'View cargo',
  report_breakdown: 'Report breakdown',
};

export default function ManagerDashboardPage({ onNavigate, refreshKey = 0 }) {
  const { user } = useAuth();
  const toast = useToast();
  const [summary, setSummary] = useState(null);
  const [depots, setDepots] = useState([]);
  const [vehicles, setVehicles] = useState([]);
  const [deliveries, setDeliveries] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = async () => {
    setError('');
    try {
      const [s, dep, veh, del] = await Promise.all([
        api.get('/api/dashboard/summary'),
        api.get('/api/depots'),
        api.get('/api/vehicles'),
        api.get('/api/deliveries'),
      ]);
      setSummary(s);
      setDepots(dep);
      setVehicles(veh);
      setDeliveries(del);
    } catch (err) {
      setError(err.message || 'Failed to load manager dashboard.');
      toast.error('Dashboard error', err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [refreshKey]);

  if (loading) return <LoadingState text="Loading manager dashboard…" />;

  if (error && !summary) {
    return (
      <div className="card p-8 text-center space-y-3 max-w-lg mx-auto">
        <div className="text-sm font-semibold text-[#B91C1C]">Could not load manager dashboard</div>
        <div className="text-xs text-[#6E6B63]">{error}</div>
        <button onClick={load} className="btn-primary">
          <RefreshCw className="w-3.5 h-3.5" /> Retry
        </button>
      </div>
    );
  }

  const kpis = summary?.kpis || {
    total_depots: 0,
    total_trucks: 0,
    active_trucks: 0,
    available_trucks: 0,
    breakdown_trucks: 0,
    pending_deliveries: 0,
    total_cargo_tons: 0,
    total_capacity_tons: 0,
    capacity_utilization_pct: 0,
    total_customers: 0,
  };

  const myDepot = user?.managed_depot_id
    ? depots.find((d) => d.id === user.managed_depot_id)
    : null;
  const scopedVehicles = myDepot
    ? vehicles.filter((v) => v.assigned_depot_id === myDepot.id)
    : vehicles;
  const activeDeliveries = deliveries.filter(
    (d) => d.status !== 'Delivered' && d.status !== 'Cancelled'
  );
  const grantedPerms = Object.entries(user?.permissions || {})
    .filter(([k, v]) => v && PERM_LABELS[k])
    .map(([k]) => PERM_LABELS[k]);

  const actions = [
    { key: 'depots', label: 'Depots', desc: `${kpis.total_depots} registered`, icon: Building2 },
    { key: 'vehicles', label: 'Vehicles', desc: `${kpis.total_trucks} trucks`, icon: Truck },
    { key: 'drivers', label: 'Drivers', desc: 'Manage assignments', icon: UserCheck },
    { key: 'cargo', label: 'Cargo ledger', desc: `${kpis.total_cargo_tons} t loaded`, icon: Boxes },
    { key: 'customers', label: 'Customers', desc: `${kpis.total_customers} accounts`, icon: Users },
    { key: 'optimization', label: 'Route planner', desc: 'MD-CVRP solver', icon: Route },
    { key: 'tracking', label: 'Live map', desc: 'Fleet positions', icon: MapPin },
    { key: 'emergency', label: 'Breakdowns', desc: `${kpis.breakdown_trucks} active`, icon: AlertOctagon },
    { key: 'deliveries', label: 'Deliveries', desc: `${kpis.pending_deliveries} pending`, icon: ClipboardCheck },
    { key: 'analytics', label: 'Reports', desc: 'Cost & distance', icon: BarChart3 },
  ];

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-2">
        <div>
          <div className="text-[10.5px] font-mono uppercase tracking-[0.09em] text-[#1D4ED8] font-semibold">
            {user?.role} workspace
          </div>
          <h1 className="text-[20px] font-bold text-[#141413] tracking-[-0.02em]">
            Welcome, {user?.full_name}
          </h1>
          <p className="text-xs text-[#6E6B63] mt-0.5">
            {myDepot
              ? `Assigned depot: ${myDepot.name} (${myDepot.code})`
              : 'Monitor depots, vehicles, cargo allocations, deliveries, and recovery actions.'}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={() => onNavigate('depots')} className="btn-primary">
            <Building2 className="w-3.5 h-3.5" /> Register New Depot
          </button>
          <button onClick={load} className="btn-secondary">
            <RefreshCw className="w-3.5 h-3.5" /> Refresh
          </button>
          <button onClick={() => onNavigate('dashboard')} className="btn-secondary">
            Operations overview
          </button>
        </div>
      </div>

      {/* Permissions bar */}
      <div className="card px-4 py-3 flex flex-wrap items-center gap-2">
        <span className="text-[11px] font-semibold text-[#5D5B55] inline-flex items-center gap-1.5 mr-1">
          <ShieldCheck className="w-3.5 h-3.5 text-[#15803D]" /> Active permissions:
        </span>
        {grantedPerms.length === 0 ? (
          <span className="text-[11px] text-[#8A877F]">Read-only access (managed by Administrator).</span>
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

      {/* KPI ledger strip */}
      <div className="bg-white border border-[#E2DFD7] rounded-md grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 divide-y md:divide-y-0 md:divide-x divide-[#E2DFD7]">
        {[
          { label: myDepot ? 'Depot trucks' : 'Total trucks', val: scopedVehicles.length, sub: `${kpis.available_trucks} available` },
          { label: 'Active trucks', val: kpis.active_trucks, tone: 'text-[#1D4ED8]' },
          { label: 'Breakdowns', val: kpis.breakdown_trucks, tone: kpis.breakdown_trucks > 0 ? 'text-[#B91C1C]' : '' },
          { label: 'Depots', val: kpis.total_depots },
          { label: 'Active deliveries', val: activeDeliveries.length, sub: `${kpis.pending_deliveries} pending` },
          { label: 'Utilization', val: `${kpis.capacity_utilization_pct}%`, sub: `${kpis.total_cargo_tons} / ${kpis.total_capacity_tons} t` },
        ].map((item) => (
          <div key={item.label} className="px-4 py-3.5">
            <div className="text-[11px] font-medium text-[#6E6B63]">{item.label}</div>
            <div className={`text-[21px] font-semibold leading-tight mt-1 tabular-nums ${item.tone || 'text-[#141413]'}`}>
              {item.val}
            </div>
            {item.sub && <div className="text-[11px] text-[#8A877F] mt-0.5">{item.sub}</div>}
          </div>
        ))}
      </div>

      {/* Quick actions grid */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
        {actions.map((a) => {
          const Icon = a.icon;
          return (
            <button
              key={a.key}
              onClick={() => onNavigate(a.key)}
              className="card p-3.5 text-left hover:border-[#141413] transition-colors space-y-1.5"
            >
              <Icon className="w-4 h-4 text-[#141413]" />
              <div className="text-[12.5px] font-semibold text-[#141413]">{a.label}</div>
              <div className="text-[11px] text-[#6E6B63]">{a.desc}</div>
            </button>
          );
        })}
      </div>

      {/* Fleet snapshot */}
      <div className="card overflow-hidden">
        <div className="px-4 py-3 border-b border-[#E2DFD7] bg-[#FAF9F6] flex items-center justify-between">
          <span className="text-[13px] font-semibold text-[#141413]">
            {myDepot ? `${myDepot.name} fleet (${scopedVehicles.length})` : `Fleet snapshot (${scopedVehicles.length})`}
          </span>
          <button onClick={() => onNavigate('vehicles')} className="text-[11.5px] font-medium text-[#1D4ED8] hover:underline">
            Manage vehicles
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr>
                <th className="table-head">Truck</th>
                <th className="table-head">Type</th>
                <th className="table-head">Depot</th>
                <th className="table-head text-right">Load</th>
                <th className="table-head">Status</th>
              </tr>
            </thead>
            <tbody>
              {scopedVehicles.length === 0 ? (
                <tr>
                  <td colSpan={5} className="table-cell text-center text-[#8A877F] py-8">
                    No vehicles added yet. Open <b>Depots</b> and <b>Vehicles</b> to set up your fleet.
                  </td>
                </tr>
              ) : (
                scopedVehicles.slice(0, 8).map((v) => (
                  <tr key={v.id} className="hover:bg-[#FAF9F6]">
                    <td className="table-cell font-mono text-[11.5px] font-semibold">{v.registration_number}</td>
                    <td className="table-cell">{v.vehicle_type}</td>
                    <td className="table-cell text-[#5D5B55]">{v.depot_name || '—'}</td>
                    <td className="table-cell text-right font-mono tabular-nums">
                      {v.current_cargo_tons} / {v.max_capacity_tons} t
                    </td>
                    <td className="table-cell"><StatusBadge status={v.status} /></td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
