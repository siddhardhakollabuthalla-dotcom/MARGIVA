import React, { useEffect, useState } from 'react';
import { PackagePlus, Plus } from 'lucide-react';
import { api } from '../api/client';
import { LoadingState } from '../components/EmptyState';
import Modal from '../components/Modal';
import StatusBadge from '../components/StatusBadge';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';

export default function CustomersPage() {
  const { canManage } = useAuth();
  const toast = useToast();
  const [customers, setCustomers] = useState([]);
  const [goods, setGoods] = useState([]);
  const [loading, setLoading] = useState(true);
  const [custModal, setCustModal] = useState(false);
  const [orderModal, setOrderModal] = useState(null);
  const [cForm, setCForm] = useState({ code: '', name: '', business_name: '', address: '', latitude: 16.5, longitude: 80.7, priority: 'Medium' });
  const [oForm, setOForm] = useState({ goods_id: '', requested_qty_tons: 5, priority: 'High' });

  const load = async () => {
    const [cs, gd] = await Promise.all([api.get('/api/customers'), api.get('/api/cargo/goods')]);
    setCustomers(cs); setGoods(gd);
    if (gd[0] && !oForm.goods_id) setOForm((f) => ({ ...f, goods_id: String(gd[0].id) }));
    setLoading(false);
  };
  useEffect(() => { load(); }, []);

  const handleCreateCustomer = async (e) => {
    e.preventDefault();
    try {
      await api.post('/api/customers', { ...cForm, latitude: Number(cForm.latitude), longitude: Number(cForm.longitude) });
      toast.success('Customer added');
      setCustModal(false);
      await load();
    } catch (err) { toast.error('Failed to add customer', err.message); }
  };

  const handleCreateOrder = async (e) => {
    e.preventDefault();
    try {
      await api.post('/api/customers/orders', {
        customer_id: orderModal.id,
        goods_id: Number(oForm.goods_id),
        requested_qty_tons: Number(oForm.requested_qty_tons),
        priority: oForm.priority,
      });
      toast.success('Order queued for route planner');
      setOrderModal(null);
      await load();
    } catch (err) { toast.error('Order failed', err.message); }
  };

  if (loading) return <LoadingState text="Loading customers…" />;

  return (
    <div className="space-y-5">
      <div className="flex items-end justify-between">
        <div>
          <h1 className="text-[20px] font-bold text-[#141413] tracking-[-0.02em]">Customers</h1>
          <p className="text-xs text-[#6E6B63] mt-0.5">Accounts, delivery addresses &amp; pending freight demand</p>
        </div>
        {canManage && (
          <button onClick={() => setCustModal(true)} className="btn-primary">
            <Plus className="w-3.5 h-3.5" /> Add customer
          </button>
        )}
      </div>

      <div className="card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr>
                <th className="table-head">ID</th>
                <th className="table-head">Business</th>
                <th className="table-head">Contact</th>
                <th className="table-head">Address</th>
                <th className="table-head">Priority</th>
                <th className="table-head text-right">Demand</th>
                <th className="table-head text-right">Order</th>
              </tr>
            </thead>
            <tbody>
              {customers.map((c) => (
                <tr key={c.id} className="hover:bg-[#FAF9F6]">
                  <td className="table-cell font-mono text-[11.5px] text-[#6E6B63]">{c.code}</td>
                  <td className="table-cell font-medium text-[#141413]">{c.business_name}</td>
                  <td className="table-cell text-xs text-[#4F4D47]">{c.name}</td>
                  <td className="table-cell text-xs text-[#6E6B63]">{c.address}</td>
                  <td className="table-cell"><StatusBadge status={c.priority} /></td>
                  <td className="table-cell text-right font-mono font-semibold tabular-nums">{c.pending_demand_tons} t</td>
                  <td className="table-cell text-right">
                    {canManage && (
                      <button onClick={() => setOrderModal(c)} className="btn-secondary text-[11px] py-1 px-2">
                        <PackagePlus className="w-3 h-3" /> Queue
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <Modal open={custModal} onClose={() => setCustModal(false)} title="Add customer">
        <form onSubmit={handleCreateCustomer} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <input required className="input-dark" placeholder="Code (CUS-021)" value={cForm.code} onChange={(e) => setCForm({ ...cForm, code: e.target.value })} />
            <select className="input-dark" value={cForm.priority} onChange={(e) => setCForm({ ...cForm, priority: e.target.value })}>
              {['Critical', 'High', 'Medium', 'Low'].map((p) => <option key={p}>{p}</option>)}
            </select>
          </div>
          <input required className="input-dark" placeholder="Business name" value={cForm.business_name} onChange={(e) => setCForm({ ...cForm, business_name: e.target.value })} />
          <input required className="input-dark" placeholder="Contact person" value={cForm.name} onChange={(e) => setCForm({ ...cForm, name: e.target.value })} />
          <input required className="input-dark" placeholder="Address" value={cForm.address} onChange={(e) => setCForm({ ...cForm, address: e.target.value })} />
          <div className="grid grid-cols-2 gap-3">
            <input required type="number" step="0.0001" className="input-dark" placeholder="Latitude" value={cForm.latitude} onChange={(e) => setCForm({ ...cForm, latitude: e.target.value })} />
            <input required type="number" step="0.0001" className="input-dark" placeholder="Longitude" value={cForm.longitude} onChange={(e) => setCForm({ ...cForm, longitude: e.target.value })} />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setCustModal(false)} className="btn-secondary">Cancel</button>
            <button type="submit" className="btn-primary">Save</button>
          </div>
        </form>
      </Modal>

      <Modal open={!!orderModal} onClose={() => setOrderModal(null)} title={`Queue order — ${orderModal?.business_name}`}>
        <form onSubmit={handleCreateOrder} className="space-y-3">
          <select className="input-dark" value={oForm.goods_id} onChange={(e) => setOForm({ ...oForm, goods_id: e.target.value })}>
            {goods.map((g) => <option key={g.id} value={g.id}>{g.name} ({g.category})</option>)}
          </select>
          <div className="grid grid-cols-2 gap-3">
            <input required type="number" step="0.5" min="0.5" className="input-dark" placeholder="Quantity (t)" value={oForm.requested_qty_tons} onChange={(e) => setOForm({ ...oForm, requested_qty_tons: e.target.value })} />
            <select className="input-dark" value={oForm.priority} onChange={(e) => setOForm({ ...oForm, priority: e.target.value })}>
              {['Critical', 'High', 'Medium', 'Low'].map((p) => <option key={p}>{p}</option>)}
            </select>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setOrderModal(null)} className="btn-secondary">Cancel</button>
            <button type="submit" className="btn-primary">Queue order</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
