import React, { useEffect, useState } from 'react';
import { ArrowRightLeft, Boxes, Plus } from 'lucide-react';
import { api } from '../api/client';
import { LoadingState } from '../components/EmptyState';
import Modal from '../components/Modal';
import StatusBadge from '../components/StatusBadge';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';

export default function CargoPage() {
  const { canManage } = useAuth();
  const toast = useToast();
  const [cargo, setCargo] = useState([]);
  const [transfers, setTransfers] = useState([]);
  const [goods, setGoods] = useState([]);
  const [depots, setDepots] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [vehicles, setVehicles] = useState([]);
  const [tab, setTab] = useState('cargo');
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState({
    goods_id: '', quantity: 5, weight_tons: 5, loading_depot_id: '', destination_customer_id: '', assigned_vehicle_id: '',
  });

  const load = async () => {
    const [cr, xf, gd, dp, cs, vh] = await Promise.all([
      api.get('/api/cargo'),
      api.get('/api/cargo/transfers'),
      api.get('/api/cargo/goods'),
      api.get('/api/depots'),
      api.get('/api/customers'),
      api.get('/api/vehicles'),
    ]);
    setCargo(cr); setTransfers(xf); setGoods(gd); setDepots(dp); setCustomers(cs); setVehicles(vh);
    setForm((f) => ({
      ...f,
      goods_id: f.goods_id || String(gd[0]?.id || ''),
      loading_depot_id: f.loading_depot_id || String(dp[0]?.id || ''),
      destination_customer_id: f.destination_customer_id || String(cs[0]?.id || ''),
    }));
    setLoading(false);
  };
  useEffect(() => { load(); }, []);

  const handleLoadCargo = async (e) => {
    e.preventDefault();
    try {
      await api.post('/api/cargo', {
        goods_id: Number(form.goods_id),
        quantity: Number(form.quantity),
        weight_tons: Number(form.weight_tons),
        loading_depot_id: Number(form.loading_depot_id),
        destination_customer_id: Number(form.destination_customer_id),
        assigned_vehicle_id: form.assigned_vehicle_id ? Number(form.assigned_vehicle_id) : null,
      });
      toast.success('Cargo assigned');
      setModalOpen(false);
      await load();
    } catch (err) {
      toast.error('Assignment blocked', err.message);
    }
  };

  if (loading) return <LoadingState text="Loading cargo ledger…" />;

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3">
        <div>
          <h1 className="text-[20px] font-bold text-[#141413] tracking-[-0.02em]">Cargo ledger</h1>
          <p className="text-xs text-[#6E6B63] mt-0.5">Per-truck inventory with compatibility &amp; capacity enforcement</p>
        </div>
        {canManage && (
          <button onClick={() => setModalOpen(true)} className="btn-primary">
            <Plus className="w-3.5 h-3.5" /> Assign cargo
          </button>
        )}
      </div>

      <div className="inline-flex border border-[#D4D0C5] rounded-md bg-white p-0.5">
        <button onClick={() => setTab('cargo')} className={`px-3 py-1.5 rounded-[4px] text-xs font-medium inline-flex items-center gap-1.5 ${tab === 'cargo' ? 'bg-[#141413] text-white' : 'text-[#5D5B55]'}`}>
          <Boxes className="w-3.5 h-3.5" /> Items ({cargo.length})
        </button>
        <button onClick={() => setTab('transfers')} className={`px-3 py-1.5 rounded-[4px] text-xs font-medium inline-flex items-center gap-1.5 ${tab === 'transfers' ? 'bg-[#141413] text-white' : 'text-[#5D5B55]'}`}>
          <ArrowRightLeft className="w-3.5 h-3.5" /> Transfers ({transfers.length})
        </button>
      </div>

      {tab === 'cargo' ? (
        <div className="card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr>
                  <th className="table-head">Ref</th>
                  <th className="table-head">Goods</th>
                  <th className="table-head">Category</th>
                  <th className="table-head text-right">Weight</th>
                  <th className="table-head">Truck</th>
                  <th className="table-head">Destination</th>
                  <th className="table-head">Status</th>
                </tr>
              </thead>
              <tbody>
                {cargo.map((c) => (
                  <tr key={c.id} className="hover:bg-[#FAF9F6]">
                    <td className="table-cell font-mono text-[11.5px] text-[#6E6B63]">{c.cargo_code}</td>
                    <td className="table-cell font-medium">{c.goods_name}</td>
                    <td className="table-cell text-[#4F4D47]">{c.goods_category}</td>
                    <td className="table-cell text-right font-mono font-semibold tabular-nums">{c.weight_tons} t</td>
                    <td className="table-cell font-mono text-[11.5px]">{c.vehicle_registration || '—'}</td>
                    <td className="table-cell text-xs">{c.destination_customer_name}</td>
                    <td className="table-cell"><StatusBadge status={c.delivery_status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr>
                  <th className="table-head">Ref</th>
                  <th className="table-head">Goods</th>
                  <th className="table-head">From</th>
                  <th className="table-head">To</th>
                  <th className="table-head text-right">Weight</th>
                  <th className="table-head">Destination</th>
                  <th className="table-head">Status</th>
                </tr>
              </thead>
              <tbody>
                {transfers.length === 0 ? (
                  <tr><td colSpan={7} className="table-cell text-center text-[#8A877F] py-8">No transfers logged yet.</td></tr>
                ) : transfers.map((t) => (
                  <tr key={t.id} className="hover:bg-[#FAF9F6]">
                    <td className="table-cell font-mono text-[11.5px] text-[#6E6B63]">{t.transfer_code}</td>
                    <td className="table-cell font-medium">{t.goods_name}</td>
                    <td className="table-cell font-mono text-[11.5px] text-[#B91C1C]">{t.from_registration}</td>
                    <td className="table-cell font-mono text-[11.5px] text-[#15803D]">{t.to_registration}</td>
                    <td className="table-cell text-right font-mono font-semibold tabular-nums">{t.transferred_weight_tons} t</td>
                    <td className="table-cell text-xs">{t.destination_customer_name}</td>
                    <td className="table-cell"><StatusBadge status={t.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title="Assign cargo item">
        <form onSubmit={handleLoadCargo} className="space-y-3">
          <div><label className="text-[11px] font-medium text-[#5D5B55] block mb-1">Goods</label><select className="input-dark" value={form.goods_id} onChange={(e) => setForm({ ...form, goods_id: e.target.value })}>{goods.map((g) => <option key={g.id} value={g.id}>{g.name} ({g.category})</option>)}</select></div>
          <div className="grid grid-cols-2 gap-3">
            <div><label className="text-[11px] font-medium text-[#5D5B55] block mb-1">Weight (t)</label><input required type="number" step="0.5" min="0.1" className="input-dark" value={form.weight_tons} onChange={(e) => setForm({ ...form, weight_tons: e.target.value, quantity: e.target.value })} /></div>
            <div><label className="text-[11px] font-medium text-[#5D5B55] block mb-1">Loading depot</label><select className="input-dark" value={form.loading_depot_id} onChange={(e) => setForm({ ...form, loading_depot_id: e.target.value })}>{depots.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></div>
          </div>
          <div><label className="text-[11px] font-medium text-[#5D5B55] block mb-1">Customer</label><select className="input-dark" value={form.destination_customer_id} onChange={(e) => setForm({ ...form, destination_customer_id: e.target.value })}>{customers.map((c) => <option key={c.id} value={c.id}>{c.business_name}</option>)}</select></div>
          <div><label className="text-[11px] font-medium text-[#5D5B55] block mb-1">Truck (optional)</label><select className="input-dark" value={form.assigned_vehicle_id} onChange={(e) => setForm({ ...form, assigned_vehicle_id: e.target.value })}><option value="">Unassigned</option>{vehicles.map((v) => <option key={v.id} value={v.id}>{v.registration_number} — {v.vehicle_type} ({v.remaining_capacity_tons} t free · {v.status})</option>)}</select></div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setModalOpen(false)} className="btn-secondary">Cancel</button>
            <button type="submit" className="btn-primary">Assign</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
