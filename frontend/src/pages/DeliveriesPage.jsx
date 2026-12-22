import React, { useEffect, useState } from 'react';
import { api } from '../api/client';
import { LoadingState } from '../components/EmptyState';
import StatusBadge from '../components/StatusBadge';
import { useToast } from '../context/ToastContext';

const STATUS_OPTIONS = ['Pending', 'Assigned', 'Loading', 'In Transit', 'Arrived', 'Delivered', 'Delayed', 'Reassigned', 'Cancelled'];

export default function DeliveriesPage({ refreshKey = 0 }) {
  const toast = useToast();
  const [deliveries, setDeliveries] = useState([]);
  const [filter, setFilter] = useState('');
  const [loading, setLoading] = useState(true);

  const load = () => api.get('/api/deliveries').then(setDeliveries).finally(() => setLoading(false));
  useEffect(() => { load(); }, [refreshKey]);

  const updateStatus = async (d, nextStatus) => {
    try {
      await api.put(`/api/deliveries/${d.id}/status`, {
        status: nextStatus,
        delivered_tons: nextStatus === 'Delivered' ? d.quantity_tons : undefined,
        customer_confirmed: nextStatus === 'Delivered',
      });
      toast.success(`${d.delivery_code} → ${nextStatus}`);
      await load();
    } catch (err) {
      toast.error('Update blocked', err.message);
    }
  };

  if (loading) return <LoadingState text="Loading deliveries…" />;
  const shown = filter ? deliveries.filter((d) => d.status === filter) : deliveries;

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3">
        <div>
          <h1 className="text-[20px] font-bold text-[#141413] tracking-[-0.02em]">Deliveries</h1>
          <p className="text-xs text-[#6E6B63] mt-0.5">Lifecycle tracking — prevents double delivery &amp; syncs truck load</p>
        </div>
        <select value={filter} onChange={(e) => setFilter(e.target.value)} className="input-dark py-1.5 text-xs w-44">
          <option value="">All statuses</option>
          {STATUS_OPTIONS.map((s) => <option key={s}>{s}</option>)}
        </select>
      </div>

      <div className="card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr>
                <th className="table-head">Ref</th>
                <th className="table-head">Customer</th>
                <th className="table-head">Goods</th>
                <th className="table-head">Truck</th>
                <th className="table-head text-right">Delivered</th>
                <th className="table-head">Status</th>
                <th className="table-head">Update</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((d) => (
                <tr key={d.id} className="hover:bg-[#FAF9F6]">
                  <td className="table-cell font-mono text-[11.5px] text-[#6E6B63]">{d.delivery_code}</td>
                  <td className="table-cell font-medium">{d.customer_name}</td>
                  <td className="table-cell text-[#4F4D47]">{d.goods_name}</td>
                  <td className="table-cell font-mono text-[11.5px]">{d.vehicle_registration || '—'}</td>
                  <td className="table-cell text-right font-mono text-xs tabular-nums">{d.delivered_tons} / {d.quantity_tons} t</td>
                  <td className="table-cell"><StatusBadge status={d.status} /></td>
                  <td className="table-cell">
                    {d.status === 'Delivered' ? (
                      <span className="text-xs text-[#15803D] font-medium">Confirmed</span>
                    ) : (
                      <select
                        value={d.status}
                        onChange={(e) => updateStatus(d, e.target.value)}
                        className="input-dark py-1 text-xs w-36"
                      >
                        {STATUS_OPTIONS.map((s) => <option key={s} value={s}>{s}</option>)}
                      </select>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
