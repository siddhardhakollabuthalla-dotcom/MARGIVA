import React, { useEffect, useState } from 'react';
import { MapPin, Plus, Trash2 } from 'lucide-react';
import { api } from '../api/client';
import { LoadingState } from '../components/EmptyState';
import Modal from '../components/Modal';
import StatusBadge from '../components/StatusBadge';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';

export default function DepotsPage({ onRefreshAll }) {
  const { isAdmin, canManage } = useAuth();
  const toast = useToast();
  const [depots, setDepots] = useState([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState({
    code: '', name: '', address: '', latitude: 16.5, longitude: 80.65,
    loading_capacity_tons: 250, operating_status: 'Active', contact_phone: '',
  });

  const load = () => api.get('/api/depots').then(setDepots).finally(() => setLoading(false));
  useEffect(() => { load(); }, []);

  const handleCreate = async (e) => {
    e.preventDefault();
    try {
      await api.post('/api/depots', {
        ...form,
        latitude: Number(form.latitude),
        longitude: Number(form.longitude),
        loading_capacity_tons: Number(form.loading_capacity_tons),
      });
      toast.success('Depot added');
      setModalOpen(false);
      await load();
      onRefreshAll?.();
    } catch (err) {
      toast.error('Failed to add depot', err.message);
    }
  };

  const handleDelete = async (d) => {
    if (!window.confirm(`Delete depot ${d.name}?`)) return;
    try {
      await api.del(`/api/depots/${d.id}`);
      toast.success('Depot removed');
      await load();
    } catch (err) {
      toast.error('Cannot delete depot', err.message);
    }
  };

  if (loading) return <LoadingState text="Loading depots…" />;

  return (
    <div className="space-y-5">
      <div className="flex items-end justify-between">
        <div>
          <h1 className="text-[20px] font-bold text-[#141413] tracking-[-0.02em]">Depots</h1>
          <p className="text-xs text-[#6E6B63] mt-0.5">Distribution yards, loading capacities &amp; stock levels</p>
        </div>
        {isAdmin && (
          <button onClick={() => setModalOpen(true)} className="btn-primary">
            <Plus className="w-3.5 h-3.5" /> Add depot
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {depots.map((d) => (
          <div key={d.id} className="card p-4 space-y-3.5">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-[10.5px] font-mono font-semibold text-[#6E6B63]">{d.code}</div>
                <div className="text-[15px] font-bold text-[#141413] mt-0.5">{d.name}</div>
              </div>
              <StatusBadge status={d.operating_status} />
            </div>

            <div className="text-xs text-[#5D5B55] space-y-1">
              <div className="flex items-center gap-1.5"><MapPin className="w-3.5 h-3.5 text-[#8A877F] shrink-0" />{d.address}</div>
              <div className="font-mono text-[11px] text-[#8A877F] tabular-nums">{d.latitude.toFixed(4)}, {d.longitude.toFixed(4)}</div>
            </div>

            <div className="grid grid-cols-3 border border-[#E2DFD7] rounded divide-x divide-[#E2DFD7] text-center bg-[#FAF9F6]">
              <div className="py-2">
                <div className="text-[10px] text-[#6E6B63]">Trucks</div>
                <div className="font-semibold text-[#141413] text-sm tabular-nums">{d.assigned_trucks_count}</div>
              </div>
              <div className="py-2">
                <div className="text-[10px] text-[#6E6B63]">Available</div>
                <div className="font-semibold text-[#15803D] text-sm tabular-nums">{d.available_trucks_count}</div>
              </div>
              <div className="py-2">
                <div className="text-[10px] text-[#6E6B63]">Stock</div>
                <div className="font-semibold text-[#141413] text-sm tabular-nums">{d.total_inventory_tons} t</div>
              </div>
            </div>

            <div>
              <div className="text-[10.5px] uppercase tracking-[0.06em] text-[#8A877F] font-semibold mb-1.5">Inventory</div>
              <div className="divide-y divide-[#EEEDE8] border border-[#E2DFD7] rounded overflow-hidden max-h-40 overflow-y-auto">
                {d.inventory.map((inv) => (
                  <div key={inv.id} className="flex items-center justify-between text-xs px-2.5 py-1.5 bg-white">
                    <span className="text-[#4F4D47] truncate">{inv.goods_name}</span>
                    <span className="font-mono font-semibold text-[#141413] ml-2 tabular-nums">{inv.quantity_tons} t</span>
                  </div>
                ))}
              </div>
            </div>

            {isAdmin && d.assigned_trucks_count === 0 && (
              <button onClick={() => handleDelete(d)} className="text-xs text-[#B91C1C] hover:underline flex items-center gap-1">
                <Trash2 className="w-3.5 h-3.5" /> Delete depot
              </button>
            )}
          </div>
        ))}
      </div>

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title="Add distribution depot">
        <form onSubmit={handleCreate} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-[11px] font-medium text-[#5D5B55] block mb-1">Code</label>
              <input required className="input-dark" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} placeholder="DEP-VSP" />
            </div>
            <div>
              <label className="text-[11px] font-medium text-[#5D5B55] block mb-1">Loading capacity (t)</label>
              <input required type="number" className="input-dark" value={form.loading_capacity_tons} onChange={(e) => setForm({ ...form, loading_capacity_tons: e.target.value })} />
            </div>
          </div>
          <div>
            <label className="text-[11px] font-medium text-[#5D5B55] block mb-1">Name</label>
            <input required className="input-dark" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </div>
          <div>
            <label className="text-[11px] font-medium text-[#5D5B55] block mb-1">Address</label>
            <input required className="input-dark" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-[11px] font-medium text-[#5D5B55] block mb-1">Latitude</label>
              <input required type="number" step="0.0001" className="input-dark" value={form.latitude} onChange={(e) => setForm({ ...form, latitude: e.target.value })} />
            </div>
            <div>
              <label className="text-[11px] font-medium text-[#5D5B55] block mb-1">Longitude</label>
              <input required type="number" step="0.0001" className="input-dark" value={form.longitude} onChange={(e) => setForm({ ...form, longitude: e.target.value })} />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setModalOpen(false)} className="btn-secondary">Cancel</button>
            <button type="submit" disabled={!canManage} className="btn-primary">Save depot</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
