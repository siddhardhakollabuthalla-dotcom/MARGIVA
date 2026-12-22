import React, { useEffect, useState } from 'react';
import { Download, Printer } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { api } from '../api/client';
import { LoadingState } from '../components/EmptyState';
import { useToast } from '../context/ToastContext';

const TOOLTIP_STYLE = {
  background: '#FFFFFF',
  border: '1px solid #D4D0C5',
  borderRadius: 4,
  fontSize: 11.5,
  color: '#141413',
  boxShadow: '0 4px 12px rgba(20,20,19,0.08)',
};

export default function AnalyticsPage() {
  const toast = useToast();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.get('/api/analytics').then(setData).finally(() => setLoading(false));
  }, []);

  const handleExportCsv = async () => {
    try {
      await api.downloadCsv();
      toast.success('CSV exported');
    } catch (err) {
      toast.error('Export failed', err.message);
    }
  };

  if (loading || !data) return <LoadingState text="Generating reports…" />;

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3">
        <div>
          <h1 className="text-[20px] font-bold text-[#141413] tracking-[-0.02em]">Reports</h1>
          <p className="text-xs text-[#6E6B63] mt-0.5">Actual database counts vs estimated route costs</p>
        </div>
        <div className="flex gap-2">
          <button onClick={() => window.print()} className="btn-secondary">
            <Printer className="w-3.5 h-3.5" /> Print / PDF
          </button>
          <button onClick={handleExportCsv} className="btn-primary">
            <Download className="w-3.5 h-3.5" /> Export CSV
          </button>
        </div>
      </div>

      <div className="bg-white border border-[#E2DFD7] rounded-md grid grid-cols-2 md:grid-cols-4 divide-y md:divide-y-0 md:divide-x divide-[#E2DFD7]">
        {[
          { label: 'Active fleet', val: `${data.fleet.active_percentage}%`, sub: `${data.fleet.total_fleet_size} trucks` },
          { label: 'Avg utilization', val: `${data.fleet.average_utilization_pct}%`, sub: 'Cargo / max payload' },
          { label: 'Distance saved', val: `${data.routes.distance_saved_km} km`, sub: `${data.routes.optimized_routes_count} active routes` },
          { label: 'Est. cost / km', val: `₹${data.costs.cost_per_km}`, sub: 'Configured fuel rates' },
        ].map((k) => (
          <div key={k.label} className="px-4 py-3.5">
            <div className="text-[11px] text-[#6E6B63]">{k.label}</div>
            <div className="text-[21px] font-semibold text-[#141413] mt-1 tabular-nums">{k.val}</div>
            <div className="text-[11px] text-[#8A877F]">{k.sub}</div>
          </div>
        ))}
      </div>

      <div className="bg-white border border-[#E2DFD7] rounded-md grid grid-cols-2 md:grid-cols-4 divide-y md:divide-y-0 md:divide-x divide-[#E2DFD7]">
        {[
          { label: 'Breakdowns', val: data.emergency.total_breakdowns, sub: `${data.emergency.active_breakdowns} open`, tone: data.emergency.active_breakdowns > 0 ? 'text-[#B91C1C]' : '' },
          { label: 'Transfers', val: data.emergency.successful_cargo_transfers, sub: 'Confirmed moves' },
          { label: 'Extra recovery km', val: `${data.emergency.additional_distance_km} km`, sub: 'Breakdown detour' },
          { label: 'Est. total cost', val: `₹${Math.round(data.costs.estimated_total_transport_cost).toLocaleString('en-IN')}`, sub: `Savings: ₹${Math.round(data.costs.estimated_cost_savings).toLocaleString('en-IN')}` },
        ].map((k) => (
          <div key={k.label} className="px-4 py-3.5">
            <div className="text-[11px] text-[#6E6B63]">{k.label}</div>
            <div className={`text-[21px] font-semibold mt-1 tabular-nums ${k.tone || 'text-[#141413]'}`}>{k.val}</div>
            <div className="text-[11px] text-[#8A877F]">{k.sub}</div>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="card p-4">
          <h2 className="text-[12.5px] font-semibold text-[#141413] mb-3">Load vs remaining capacity (t)</h2>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.cargo.by_vehicle} margin={{ top: 5, right: 8, left: -12, bottom: 26 }}>
                <CartesianGrid strokeDasharray="2 3" stroke="#ECEAE4" vertical={false} />
                <XAxis dataKey="name" tick={{ fill: '#6E6B63', fontSize: 10 }} angle={-35} textAnchor="end" interval={0} axisLine={{ stroke: '#E2DFD7' }} tickLine={false} />
                <YAxis tick={{ fill: '#6E6B63', fontSize: 10 }} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={TOOLTIP_STYLE} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Bar dataKey="load" name="Loaded (t)" stackId="a" fill="#141413" />
                <Bar dataKey="free" name="Free (t)" stackId="a" fill="#DFDBD2" radius={[2, 2, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="card p-4">
          <h2 className="text-[12.5px] font-semibold text-[#141413] mb-3">Distance by truck (km)</h2>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.routes.vehicle_wise_distance} margin={{ top: 5, right: 8, left: -12, bottom: 26 }}>
                <CartesianGrid strokeDasharray="2 3" stroke="#ECEAE4" vertical={false} />
                <XAxis dataKey="registration_number" tick={{ fill: '#6E6B63', fontSize: 10 }} angle={-35} textAnchor="end" interval={0} axisLine={{ stroke: '#E2DFD7' }} tickLine={false} />
                <YAxis tick={{ fill: '#6E6B63', fontSize: 10 }} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={TOOLTIP_STYLE} />
                <Bar dataKey="distance_km" name="Distance (km)" fill="#0F766E" radius={[2, 2, 0, 0]} maxBarSize={24} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      <div className="text-[11.5px] text-[#6E6B63] border-t border-[#E2DFD7] pt-3">
        <b className="text-[#141413]">Data basis:</b> DB counts ({data.measurement_notice.actual_db_metrics.join(', ')}) ·
        Estimates ({data.measurement_notice.simulated_or_estimated_metrics.join(', ')}).
      </div>
    </div>
  );
}
