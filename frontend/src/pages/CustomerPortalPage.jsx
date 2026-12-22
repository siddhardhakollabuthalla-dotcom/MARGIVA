import React, { useEffect, useState } from 'react';
import { PackagePlus, Truck } from 'lucide-react';
import { api } from '../api/client';
import { LoadingState } from '../components/EmptyState';
import StatusBadge from '../components/StatusBadge';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';

export default function CustomerPortalPage() {
  const { user } = useAuth();
  const toast = useToast();
  const [goods, setGoods] = useState([]);
  const [orders, setOrders] = useState([]);
  const [deliveries, setDeliveries] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({
    goods_id: '',
    requested_qty_tons: 5,
    priority: 'Medium',
    notes: '',
  });

  const load = async () => {
    setError('');
    try {
      const [g, o, d] = await Promise.all([
        api.get('/api/cargo/goods'),
        api.get('/api/customers/orders/list'),
        api.get('/api/deliveries'),
      ]);
      setGoods(g || []);
      setOrders(o || []);
      setDeliveries(d || []);
      if (g?.[0] && !form.goods_id) {
        setForm((f) => ({ ...f, goods_id: String(g[0].id) }));
      }
    } catch (err) {
      setError(err.message || 'Failed to load customer portal.');
      toast.error('Failed to load customer portal', err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const handlePlaceOrder = async (e) => {
    e.preventDefault();
    if (!form.goods_id) return;
    setBusy(true);
    try {
      await api.post('/api/customers/orders', {
        customer_id: user.customer_id || 0,
        goods_id: Number(form.goods_id),
        requested_qty_tons: Number(form.requested_qty_tons),
        priority: form.priority,
        notes: form.notes || undefined,
      });
      toast.success('Order placed', 'Your delivery request is queued for dispatch.');
      setForm((f) => ({ ...f, requested_qty_tons: 5, notes: '' }));
      await load();
    } catch (err) {
      toast.error('Order failed', err.message);
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <LoadingState text="Loading your portal…" />;

  if (error) {
    return (
      <div className="card p-8 text-center space-y-3 max-w-md mx-auto">
        <div className="text-sm font-semibold text-[#B91C1C]">Could not load customer dashboard</div>
        <div className="text-xs text-[#6E6B63]">{error}</div>
        <button onClick={load} className="btn-primary">Retry</button>
      </div>
    );
  }

  return (
    <div className="space-y-5 max-w-5xl">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-2">
        <div>
          <div className="text-[10.5px] font-mono uppercase tracking-[0.09em] text-[#0F766E] font-semibold">
            Customer dashboard
          </div>
          <h1 className="text-[20px] font-bold text-[#141413] tracking-[-0.02em]">
            Welcome, {user?.full_name}
          </h1>
          <p className="text-xs text-[#6E6B63] mt-0.5">
            {user?.email} · Place freight requests and track only your own orders and deliveries.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <StatusBadge status="Approved" />
          <button onClick={load} className="btn-secondary py-1.5 px-3 text-xs">Refresh</button>
        </div>
      </div>

      {/* Summary strip */}
      <div className="bg-white border border-[#E2DFD7] rounded-md grid grid-cols-3 divide-x divide-[#E2DFD7]">
        <div className="px-4 py-3.5">
          <div className="text-[11px] text-[#6E6B63]">My orders</div>
          <div className="text-[21px] font-semibold tabular-nums mt-0.5">{orders.length}</div>
        </div>
        <div className="px-4 py-3.5">
          <div className="text-[11px] text-[#6E6B63]">Active deliveries</div>
          <div className="text-[21px] font-semibold tabular-nums mt-0.5 text-[#1D4ED8]">
            {deliveries.filter((d) => d.status !== 'Delivered' && d.status !== 'Cancelled').length}
          </div>
        </div>
        <div className="px-4 py-3.5">
          <div className="text-[11px] text-[#6E6B63]">Delivered</div>
          <div className="text-[21px] font-semibold tabular-nums mt-0.5 text-[#15803D]">
            {deliveries.filter((d) => d.status === 'Delivered').length}
          </div>
        </div>
      </div>

      {/* Place New Order */}
      <form onSubmit={handlePlaceOrder} className="card p-4 space-y-3">
        <div className="text-[13px] font-semibold text-[#141413] flex items-center gap-1.5">
          <PackagePlus className="w-4 h-4 text-[#0F766E]" /> Request freight delivery
        </div>
        {goods.length === 0 ? (
          <div className="p-4 rounded border border-[#E2DFD7] bg-[#FAF9F6] text-xs text-[#6E6B63]">
            No goods catalog items are available yet. Once your Administrator adds goods in <b>Cargo ledger</b>, you can submit delivery requests here.
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
              <div className="md:col-span-2">
                <label className="text-[11px] font-medium text-[#5D5B55] block mb-1">Goods</label>
                <select
                  className="input-dark py-1.5 text-xs"
                  value={form.goods_id}
                  onChange={(e) => setForm({ ...form, goods_id: e.target.value })}
                >
                  {goods.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name} ({g.category})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-[11px] font-medium text-[#5D5B55] block mb-1">Quantity (t)</label>
                <input
                  required
                  type="number"
                  min="0.5"
                  step="0.5"
                  className="input-dark py-1.5 text-xs"
                  value={form.requested_qty_tons}
                  onChange={(e) => setForm({ ...form, requested_qty_tons: e.target.value })}
                />
              </div>
              <div>
                <label className="text-[11px] font-medium text-[#5D5B55] block mb-1">Priority</label>
                <select
                  className="input-dark py-1.5 text-xs"
                  value={form.priority}
                  onChange={(e) => setForm({ ...form, priority: e.target.value })}
                >
                  {['Low', 'Medium', 'High', 'Critical'].map((p) => (
                    <option key={p} value={p}>{p}</option>
                  ))}
                </select>
              </div>
            </div>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                className="input-dark py-1.5 text-xs flex-1"
                placeholder="Delivery notes / unloading instructions (optional)"
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
              />
              <button type="submit" disabled={busy || !form.goods_id} className="btn-primary py-2 px-4 shrink-0">
                {busy ? 'Submitting…' : 'Place order'}
              </button>
            </div>
          </>
        )}
      </form>

      {/* My Orders */}
      <div className="card overflow-hidden">
        <div className="px-4 py-3 border-b border-[#E2DFD7] bg-[#FAF9F6] text-[13px] font-semibold text-[#141413]">
          My orders ({orders.length})
        </div>
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr>
                <th className="table-head">Ref</th>
                <th className="table-head">Goods</th>
                <th className="table-head text-right">Qty</th>
                <th className="table-head">Priority</th>
                <th className="table-head">Status</th>
              </tr>
            </thead>
            <tbody>
              {orders.length === 0 ? (
                <tr><td colSpan={5} className="table-cell text-center text-[#8A877F] py-6">No orders placed yet.</td></tr>
              ) : orders.map((o) => (
                <tr key={o.id} className="hover:bg-[#FAF9F6]">
                  <td className="table-cell font-mono text-[11.5px]">{o.order_code}</td>
                  <td className="table-cell font-medium">{o.goods_name}</td>
                  <td className="table-cell text-right font-mono tabular-nums">{o.requested_qty_tons} t</td>
                  <td className="table-cell"><StatusBadge status={o.priority} /></td>
                  <td className="table-cell"><StatusBadge status={o.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* My Deliveries */}
      <div className="card overflow-hidden">
        <div className="px-4 py-3 border-b border-[#E2DFD7] bg-[#FAF9F6] text-[13px] font-semibold text-[#141413] flex items-center gap-1.5">
          <Truck className="w-4 h-4 text-[#1D4ED8]" /> My deliveries ({deliveries.length})
        </div>
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr>
                <th className="table-head">Ref</th>
                <th className="table-head">Goods</th>
                <th className="table-head">Assigned truck</th>
                <th className="table-head text-right">Delivered</th>
                <th className="table-head">Status</th>
              </tr>
            </thead>
            <tbody>
              {deliveries.length === 0 ? (
                <tr><td colSpan={5} className="table-cell text-center text-[#8A877F] py-6">No deliveries dispatched yet.</td></tr>
              ) : deliveries.map((d) => (
                <tr key={d.id} className="hover:bg-[#FAF9F6]">
                  <td className="table-cell font-mono text-[11.5px]">{d.delivery_code}</td>
                  <td className="table-cell font-medium">{d.goods_name}</td>
                  <td className="table-cell font-mono text-[11.5px]">{d.vehicle_registration || 'Pending dispatch'}</td>
                  <td className="table-cell text-right font-mono tabular-nums">{d.delivered_tons} / {d.quantity_tons} t</td>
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
