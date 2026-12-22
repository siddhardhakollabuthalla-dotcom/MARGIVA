import React, { useEffect, useState } from 'react';
import { AlertOctagon } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api } from '../api/client';
import { LoadingState } from '../components/EmptyState';
import FleetMap from '../components/FleetMap';
import StatusBadge from '../components/StatusBadge';

const PIE_COLORS = ['#1D4ED8', '#15803D', '#0F766E', '#B45309', '#B91C1C', '#6D28D9'];
const TOOLTIP_STYLE = {
  background: '#FFFFFF',
  border: '1px solid #D4D0C5',
  borderRadius: 4,
  fontSize: 11.5,
  color: '#141413',
  boxShadow: '0 4px 12px rgba(20,20,19,0.08)',
};

export default function DashboardPage({ onNavigate, refreshKey = 0, onEmergencyCount }) {
  const [summary, setSummary] = useState(null);
  const [tracking, setTracking] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    setError('');
    Promise.all([api.get('/api/dashboard/summary'), api.get('/api/tracking/vehicles')])
      .then(([s, t]) => {
        if (!active) return;
        setSummary(s);
        setTracking(t);
        if (onEmergencyCount) {
          onEmergencyCount(s?.kpis?.open_emergencies || 0);
        }
      })
      .catch((err) => {
        if (active) setError(err.message || 'Could not load dashboard summary.');
      })
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [refreshKey]);

  if (loading) return <LoadingState text="Loading dispatch overview…" />;

  if (error || !summary) {
    return (
      <div className="card p-8 text-center space-y-2 max-w-md mx-auto">
        <div className="text-sm font-semibold text-[#B91C1C]">Could not load dispatch overview</div>
        <div className="text-xs text-[#6E6B63]">{error || 'Unexpected empty response.'}</div>
      </div>
    );
  }

  const { kpis, charts, recent_deliveries, recent_notifications } = summary;

  return (
    <div className="space-y-5">
      {/* Page Title */}
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-2 pb-1">
        <div>
          <h1 className="text-[20px] font-bold text-[#141413] tracking-[-0.02em]">Dispatch overview</h1>
          <p className="text-xs text-[#6E6B63] mt-0.5">
            Live database snapshot · Simulated GPS · Costs estimated from per-km fuel rates
          </p>
        </div>
        {kpis.open_emergencies > 0 && (
          <button onClick={() => onNavigate('emergency')} className="btn-danger">
            <AlertOctagon className="w-3.5 h-3.5" />
            {kpis.open_emergencies} active breakdown{kpis.open_emergencies > 1 ? 's' : ''} — open recovery
          </button>
        )}
      </div>

      {/* Unified hairline KPI ledger strip */}
      <div className="bg-white border border-[#E2DFD7] rounded-md grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 divide-y md:divide-y-0 md:divide-x divide-[#E2DFD7]">
        {[
          { label: 'Fleet size', val: kpis.total_trucks, sub: `${kpis.active_trucks} active · ${kpis.available_trucks} free` },
          { label: 'Breakdowns', val: kpis.breakdown_trucks, sub: `${kpis.maintenance_trucks} in maintenance`, tone: kpis.breakdown_trucks > 0 ? 'text-[#B91C1C]' : 'text-[#141413]' },
          { label: 'Depots / stops', val: `${kpis.total_depots} / ${kpis.total_customers}`, sub: `${kpis.pending_deliveries} pending deliveries` },
          { label: 'Cargo loaded', val: `${kpis.total_cargo_tons} t`, sub: `of ${kpis.total_capacity_tons} t (${kpis.capacity_utilization_pct}%)` },
          { label: 'Completed', val: kpis.completed_deliveries, sub: `of ${kpis.total_deliveries} total`, tone: 'text-[#15803D]' },
          { label: 'Est. cost', val: `₹${Math.round(kpis.estimated_cost).toLocaleString('en-IN')}`, sub: `${kpis.total_distance_km} km logged` },
        ].map((item) => (
          <div key={item.label} className="px-4 py-3.5">
            <div className="text-[11px] font-medium text-[#6E6B63]">{item.label}</div>
            <div className={`text-[21px] font-semibold leading-tight mt-1 tabular-nums tracking-[-0.02em] ${item.tone || 'text-[#141413]'}`}>
              {item.val}
            </div>
            <div className="text-[11px] text-[#8A877F] mt-0.5 truncate">{item.sub}</div>
          </div>
        ))}
      </div>

      {/* Map + Activity Feed */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <div className="xl:col-span-2 card p-3.5">
          <div className="flex items-center justify-between mb-2.5 px-0.5">
            <div>
              <h2 className="text-[13px] font-semibold text-[#141413]">Corridor map</h2>
              <p className="text-[11px] text-[#6E6B63]">Depots, customer locations &amp; simulated truck positions</p>
            </div>
            <button onClick={() => onNavigate('tracking')} className="btn-secondary py-1 px-2.5 text-[11.5px]">
              Open live map
            </button>
          </div>
          <FleetMap
            depots={tracking?.depots || []}
            customers={tracking?.customers || []}
            vehicles={tracking?.vehicles || []}
            routes={tracking?.routes || []}
            height="380px"
            onSelectVehicle={() => onNavigate('tracking')}
          />
        </div>

        <div className="card flex flex-col overflow-hidden">
          <div className="px-4 py-3 border-b border-[#E2DFD7] flex items-center justify-between bg-[#FAF9F6]">
            <h2 className="text-[13px] font-semibold text-[#141413]">Recent events</h2>
            <span className="text-[11px] font-mono text-[#8A877F]">{recent_notifications.length}</span>
          </div>
          <div className="divide-y divide-[#EEEDE8] overflow-y-auto max-h-[410px]">
            {recent_notifications.map((n) => (
              <div
                key={n.id}
                className={`px-4 py-3 text-xs ${
                  n.notif_type === 'emergency' ? 'bg-[#FEF2F2] border-l-[3px] border-l-[#B91C1C]' : ''
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="font-semibold text-[#141413] leading-snug">{n.title}</span>
                  {n.notif_type === 'emergency' && <StatusBadge status="Critical" />}
                </div>
                <p className="text-[11.5px] text-[#5D5B55] mt-1 leading-relaxed">{n.message}</p>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="card p-4">
          <h3 className="text-[12.5px] font-semibold text-[#141413] mb-3">Truck capacity utilization (%)</h3>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={charts.vehicle_utilization} margin={{ top: 4, right: 8, left: -20, bottom: 26 }}>
                <CartesianGrid strokeDasharray="2 3" stroke="#ECEAE4" vertical={false} />
                <XAxis dataKey="registration_number" tick={{ fill: '#6E6B63', fontSize: 10 }} angle={-35} textAnchor="end" interval={0} axisLine={{ stroke: '#E2DFD7' }} tickLine={false} />
                <YAxis tick={{ fill: '#6E6B63', fontSize: 10 }} domain={[0, 100]} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={TOOLTIP_STYLE} />
                <Bar dataKey="utilization_pct" name="Utilization %" fill="#141413" radius={[2, 2, 0, 0]} maxBarSize={24} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="card p-4">
          <h3 className="text-[12.5px] font-semibold text-[#141413] mb-3">Cargo by category (tons)</h3>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={charts.cargo_distribution} layout="vertical" margin={{ top: 4, right: 12, left: 16, bottom: 4 }}>
                <CartesianGrid strokeDasharray="2 3" stroke="#ECEAE4" horizontal={false} />
                <XAxis type="number" tick={{ fill: '#6E6B63', fontSize: 10 }} axisLine={{ stroke: '#E2DFD7' }} tickLine={false} />
                <YAxis type="category" dataKey="name" width={112} tick={{ fill: '#4F4D47', fontSize: 10.5 }} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={TOOLTIP_STYLE} />
                <Bar dataKey="tons" name="Weight (t)" fill="#0F766E" radius={[0, 2, 2, 0]} maxBarSize={18} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="card p-4">
          <h3 className="text-[12.5px] font-semibold text-[#141413] mb-3">Fleet status mix</h3>
          <div className="h-44">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie data={charts.vehicle_status} dataKey="value" nameKey="name" cx="50%" cy="50%" innerRadius={44} outerRadius={70} paddingAngle={2} stroke="#FFFFFF" strokeWidth={2}>
                  {charts.vehicle_status.map((_, idx) => (
                    <Cell key={idx} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip contentStyle={TOOLTIP_STYLE} />
              </PieChart>
            </ResponsiveContainer>
          </div>
          <div className="flex flex-wrap gap-x-3 gap-y-1.5 justify-center pt-2 border-t border-[#EEEDE8]">
            {charts.vehicle_status.map((s, idx) => (
              <span key={s.name} className="text-[11px] text-[#4F4D47] flex items-center gap-1.5 tabular-nums">
                <span className="w-2 h-2 rounded-full" style={{ background: PIE_COLORS[idx % PIE_COLORS.length] }} />
                {s.name} ({s.value})
              </span>
            ))}
          </div>
        </div>
      </div>

      {/* Deliveries Table */}
      <div className="card overflow-hidden">
        <div className="px-4 py-3 border-b border-[#E2DFD7] flex items-center justify-between bg-[#FAF9F6]">
          <h2 className="text-[13px] font-semibold text-[#141413]">Recent deliveries</h2>
          <button onClick={() => onNavigate('deliveries')} className="text-xs font-medium text-[#1D4ED8] hover:underline">
            View ledger
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr>
                <th className="table-head">Ref</th>
                <th className="table-head">Customer</th>
                <th className="table-head">Goods</th>
                <th className="table-head">Truck</th>
                <th className="table-head text-right">Weight</th>
                <th className="table-head">Status</th>
              </tr>
            </thead>
            <tbody>
              {recent_deliveries.map((d) => (
                <tr key={d.id} className="hover:bg-[#FAF9F6]">
                  <td className="table-cell font-mono text-[11.5px] text-[#5D5B55]">{d.delivery_code}</td>
                  <td className="table-cell font-medium text-[#141413]">{d.customer_name}</td>
                  <td className="table-cell text-[#4F4D47]">{d.goods_name}</td>
                  <td className="table-cell font-mono text-[11.5px]">{d.vehicle_registration || '—'}</td>
                  <td className="table-cell text-right tabular-nums font-medium">{d.quantity_tons} t</td>
                  <td className="table-cell"><StatusBadge status={d.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
