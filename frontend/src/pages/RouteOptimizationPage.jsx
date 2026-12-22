import React, { useEffect, useState } from 'react';
import { AlertTriangle, Play } from 'lucide-react';
import { api } from '../api/client';
import { LoadingState } from '../components/EmptyState';
import FleetMap from '../components/FleetMap';
import StatusBadge from '../components/StatusBadge';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';

export default function RouteOptimizationPage({ onRefreshAll }) {
  const { canManage } = useAuth();
  const toast = useToast();

  const [info, setInfo] = useState(null);
  const [runs, setRuns] = useState([]);
  const [orders, setOrders] = useState([]);
  const [tracking, setTracking] = useState(null);
  const [latestResult, setLatestResult] = useState(null);

  const [objective, setObjective] = useState('min_distance');
  const [returnToDepot, setReturnToDepot] = useState(true);
  const [useOsrm, setUseOsrm] = useState(false);
  const [running, setRunning] = useState(false);
  const [loading, setLoading] = useState(true);

  const loadAll = async () => {
    try {
      const [inf, rn, ord, trk] = await Promise.all([
        api.get('/api/optimization/info'),
        api.get('/api/optimization/runs'),
        api.get('/api/customers/orders/list'),
        api.get('/api/tracking/vehicles'),
      ]);
      setInfo(inf);
      setRuns(rn);
      setOrders(ord);
      setTracking(trk);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const handleRun = async () => {
    setRunning(true);
    try {
      const res = await api.post('/api/optimization/run', {
        objective,
        return_to_depot: returnToDepot,
        use_osrm: useOsrm,
        apply_routes: true,
      });
      setLatestResult(res);
      if (res.status === 'infeasible') {
        toast.warning('Optimization infeasible', res.infeasibility_reasons?.[0] || 'Check constraints.');
      } else {
        toast.success(`Routes generated (${res.run_code})`, `${res.vehicles_used} route(s) · ${res.total_distance_km} km.`);
      }
      await loadAll();
      onRefreshAll?.();
    } catch (err) {
      toast.error('Optimization failed', err.message);
    } finally {
      setRunning(false);
    }
  };

  if (loading) return <LoadingState text="Loading route planner…" />;

  const pendingOrders = orders.filter((o) => o.status === 'Pending');

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-[20px] font-bold text-[#141413] tracking-[-0.02em]">Route planner</h1>
        <p className="text-xs text-[#6E6B63] mt-0.5">
          Solver: <span className="font-mono text-[#141413]">{info?.solver}</span>
        </p>
      </div>

      <div className="card p-4">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4 items-end">
          <div>
            <label className="text-[11px] font-medium text-[#5D5B55] block mb-1">Objective</label>
            <select value={objective} onChange={(e) => setObjective(e.target.value)} className="input-dark py-1.5 text-xs">
              {(info?.objectives || []).map((o) => (
                <option key={o.key} value={o.key}>{o.label}</option>
              ))}
            </select>
          </div>
          <label className="flex items-center gap-2 text-xs text-[#3F3E3A] pb-2 cursor-pointer">
            <input type="checkbox" checked={returnToDepot} onChange={(e) => setReturnToDepot(e.target.checked)} className="accent-[#141413]" />
            Return trucks to depot
          </label>
          <label className="flex items-center gap-2 text-xs text-[#3F3E3A] pb-2 cursor-pointer">
            <input type="checkbox" checked={useOsrm} onChange={(e) => setUseOsrm(e.target.checked)} className="accent-[#141413]" />
            Prefer live OSRM API
          </label>
          <button onClick={handleRun} disabled={running || !canManage} className="btn-primary justify-center py-2">
            <Play className="w-3.5 h-3.5" />
            {running ? 'Solving…' : `Optimize ${pendingOrders.length} pending order${pendingOrders.length === 1 ? '' : 's'}`}
          </button>
        </div>
      </div>

      {latestResult && (
        <div className="space-y-3">
          <div className="bg-white border border-[#E2DFD7] rounded-md grid grid-cols-2 md:grid-cols-5 divide-y md:divide-y-0 md:divide-x divide-[#E2DFD7]">
            {[
              { label: 'Status', val: latestResult.status.toUpperCase(), tone: latestResult.status === 'optimal' ? 'text-[#15803D]' : 'text-[#B45309]' },
              { label: 'Total distance', val: `${latestResult.total_distance_km} km` },
              { label: 'Saved vs baseline', val: `${latestResult.distance_saved_km} km`, tone: 'text-[#15803D]' },
              { label: 'Trucks used', val: latestResult.vehicles_used, sub: `${latestResult.avg_utilization_pct}% avg load` },
              { label: 'Est. cost', val: `₹${Math.round(latestResult.estimated_cost).toLocaleString('en-IN')}`, sub: latestResult.distance_source },
            ].map((s) => (
              <div key={s.label} className="px-4 py-3">
                <div className="text-[11px] text-[#6E6B63]">{s.label}</div>
                <div className={`text-[18px] font-semibold tabular-nums mt-0.5 ${s.tone || 'text-[#141413]'}`}>{s.val}</div>
                {s.sub && <div className="text-[10.5px] text-[#8A877F] truncate">{s.sub}</div>}
              </div>
            ))}
          </div>

          {latestResult.infeasibility_reasons?.length > 0 && (
            <div className="card p-3.5 border-[#FDE68A] bg-[#FFFBEB]">
              <div className="text-xs font-semibold text-[#92400E] flex items-center gap-1.5 mb-1">
                <AlertTriangle className="w-3.5 h-3.5" /> Constraint warnings
              </div>
              <ul className="text-xs text-[#78350F] list-disc pl-5 space-y-0.5">
                {latestResult.infeasibility_reasons.map((msg, i) => <li key={i}>{msg}</li>)}
              </ul>
            </div>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <div className="xl:col-span-2 card p-3.5">
          <h2 className="text-[13px] font-semibold text-[#141413] mb-2.5">Active routes</h2>
          <FleetMap
            depots={tracking?.depots || []}
            customers={tracking?.customers || []}
            vehicles={tracking?.vehicles || []}
            routes={tracking?.routes || []}
            height="400px"
          />
        </div>
        <div className="card overflow-hidden flex flex-col">
          <div className="px-4 py-3 border-b border-[#E2DFD7] bg-[#FAF9F6] flex justify-between items-center">
            <h2 className="text-[13px] font-semibold text-[#141413]">Pending queue</h2>
            <span className="font-mono text-xs text-[#6E6B63]">{pendingOrders.length}</span>
          </div>
          <div className="divide-y divide-[#EEEDE8] overflow-y-auto max-h-[400px]">
            {pendingOrders.length === 0 ? (
              <div className="text-xs text-[#6E6B63] py-10 text-center px-4">Queue is empty. Add new delivery requests under Customers.</div>
            ) : (
              pendingOrders.map((o) => (
                <div key={o.id} className="px-4 py-2.5 text-xs hover:bg-[#FAF9F6]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-[#141413] truncate">{o.customer_name}</span>
                    <StatusBadge status={o.priority} />
                  </div>
                  <div className="text-[#6E6B63] mt-0.5 font-mono text-[11px]">{o.goods_name} · {o.requested_qty_tons} t</div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      <div className="card overflow-hidden">
        <div className="px-4 py-3 border-b border-[#E2DFD7] bg-[#FAF9F6]">
          <h2 className="text-[13px] font-semibold text-[#141413]">Run history</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr>
                <th className="table-head">Run</th>
                <th className="table-head">Type</th>
                <th className="table-head">Objective</th>
                <th className="table-head text-right">Distance</th>
                <th className="table-head text-right">Saved</th>
                <th className="table-head text-right">Trucks</th>
                <th className="table-head">Status</th>
                <th className="table-head">Source</th>
              </tr>
            </thead>
            <tbody>
              {runs.length === 0 ? (
                <tr><td colSpan={8} className="table-cell text-center text-[#8A877F] py-6">No optimization runs recorded yet.</td></tr>
              ) : runs.map((r) => (
                <tr key={r.id} className="hover:bg-[#FAF9F6]">
                  <td className="table-cell font-mono text-[11.5px] font-medium">{r.run_code}</td>
                  <td className="table-cell text-xs">{r.run_type}</td>
                  <td className="table-cell text-xs text-[#5D5B55]">{r.objective}</td>
                  <td className="table-cell text-right tabular-nums">{r.total_distance_km} km</td>
                  <td className="table-cell text-right tabular-nums text-[#15803D] font-medium">{r.distance_saved_km} km</td>
                  <td className="table-cell text-right tabular-nums">{r.vehicles_used}</td>
                  <td className="table-cell"><StatusBadge status={r.status} /></td>
                  <td className="table-cell text-xs text-[#6E6B63]">{r.distance_source}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
