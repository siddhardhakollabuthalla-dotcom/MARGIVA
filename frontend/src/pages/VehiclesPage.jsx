import React, { useEffect, useState } from 'react';
import { Boxes, Plus } from 'lucide-react';
import { api } from '../api/client';
import { LoadingState } from '../components/EmptyState';
import Modal from '../components/Modal';
import StatusBadge from '../components/StatusBadge';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';

const VEHICLE_TYPES = ['Low-bed trailer', 'High-bed trailer', 'Flatbed truck', 'Container truck', 'General freight truck'];

export default function VehiclesPage({ onRefreshAll }) {
  const { canManage } = useAuth();
  const toast = useToast();
  const [vehicles, setVehicles] = useState([]);
  const [depots, setDepots] = useState([]);
  const [filterStatus, setFilterStatus] = useState('');
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [cargoVeh, setCargoVeh] = useState(null);
  const [form, setForm] = useState({
    code: '', registration_number: '', vehicle_type: 'Flatbed truck',
    max_capacity_tons: 25, assigned_depot_id: '', latitude: 16.5, longitude: 80.65,
  });

  const load = async () => {
    const [vs, ds] = await Promise.all([api.get('/api/vehicles?include_cargo=true'), api.get('/api/depots')]);
    setVehicles(vs);
    setDepots(ds);
    if (ds.length > 0 && !form.assigned_depot_id) {
      setForm((f) => ({ ...f, assigned_depot_id: String(ds[0].id) }));
    }
    setLoading(false);
  };
  useEffect(() => { load(); }, []);

  const handleCreate = async (e) => {
    e.preventDefault();
    try {
      await api.post('/api/vehicles', {
        ...form,
        max_capacity_tons: Number(form.max_capacity_tons),
        assigned_depot_id: Number(form.assigned_depot_id),
        latitude: Number(form.latitude),
        longitude: Number(form.longitude),
      });
      toast.success('Vehicle registered');
      setModalOpen(false);
      await load();
      onRefreshAll?.();
    } catch (err) {
      toast.error('Failed to add vehicle', err.message);
    }
  };

  if (loading) return <LoadingState text="Loading fleet…" />;
  const shown = filterStatus ? vehicles.filter((v) => v.status === filterStatus) : vehicles;

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3">
        <div>
          <h1 className="text-[20px] font-bold text-[#141413] tracking-[-0.02em]">Vehicles</h1>
          <p className="text-xs text-[#6E6B63] mt-0.5">Remaining capacity = max payload − loaded cargo</p>
        </div>
        <div className="flex items-center gap-2">
          <select value={filterStatus} onChange={(e) => setFilterStatus(e.target.value)} className="input-dark py-1.5 text-xs w-44">
            <option value="">All statuses</option>
            {['Available', 'Assigned', 'In Transit', 'Idle', 'Breakdown', 'Under Maintenance'].map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
          {canManage && (
            <button onClick={() => setModalOpen(true)} className="btn-primary">
              <Plus className="w-3.5 h-3.5" /> Add truck
            </button>
          )}
        </div>
      </div>

      <div className="card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr>
                <th className="table-head">Plate</th>
                <th className="table-head">Type</th>
                <th className="table-head">Depot</th>
                <th className="table-head">Driver</th>
                <th className="table-head">Load / max</th>
                <th className="table-head text-right">Free</th>
                <th className="table-head">Status</th>
                <th className="table-head text-right">Items</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((v) => (
                <tr key={v.id} className="hover:bg-[#FAF9F6]">
                  <td className="table-cell font-mono font-semibold text-[#141413]">{v.registration_number}</td>
                  <td className="table-cell text-[#4F4D47]">{v.vehicle_type}</td>
                  <td className="table-cell text-xs">{v.depot_name}</td>
                  <td className="table-cell text-xs">{v.driver_name || <span className="text-[#8A877F]">Unassigned</span>}</td>
                  <td className="table-cell">
                    <div className="font-mono text-[11.5px] tabular-nums">{v.current_cargo_tons} / {v.max_capacity_tons} t</div>
                    <div className="w-24 h-1 bg-[#EAE7DF] rounded-[2px] overflow-hidden mt-1">
                      <div className="h-full bg-[#141413]" style={{ width: `${Math.min(100, v.utilization_pct)}%` }} />
                    </div>
                  </td>
                  <td className="table-cell text-right font-mono font-semibold text-[#15803D] tabular-nums">{v.remaining_capacity_tons} t</td>
                  <td className="table-cell"><StatusBadge status={v.status} /></td>
                  <td className="table-cell text-right">
                    <button onClick={() => setCargoVeh(v)} className="btn-secondary text-[11px] py-1 px-2">
                      <Boxes className="w-3 h-3" /> {(v.cargo || []).length}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <Modal open={!!cargoVeh} onClose={() => setCargoVeh(null)} title={`Onboard cargo — ${cargoVeh?.registration_number}`}>
        {cargoVeh && (
          <div className="space-y-4">
            <div className="grid grid-cols-3 border border-[#E2DFD7] rounded divide-x divide-[#E2DFD7] text-center bg-[#FAF9F6]">
              <div className="py-2.5"><div className="text-[11px] text-[#6E6B63]">Loaded</div><div className="font-mono font-semibold text-[#141413] text-sm">{cargoVeh.current_cargo_tons} t</div></div>
              <div className="py-2.5"><div className="text-[11px] text-[#6E6B63]">Max</div><div className="font-mono font-semibold text-[#141413] text-sm">{cargoVeh.max_capacity_tons} t</div></div>
              <div className="py-2.5"><div className="text-[11px] text-[#6E6B63]">Free</div><div className="font-mono font-semibold text-[#15803D] text-sm">{cargoVeh.remaining_capacity_tons} t</div></div>
            </div>
            {(cargoVeh.cargo || []).length === 0 ? (
              <div className="text-xs text-[#6E6B63] text-center py-6">No cargo loaded.</div>
            ) : (
              <div className="divide-y divide-[#EEEDE8] border border-[#E2DFD7] rounded overflow-hidden">
                {cargoVeh.cargo.map((c) => (
                  <div key={c.id} className="bg-white p-3 flex items-center justify-between text-xs">
                    <div>
                      <div className="font-semibold text-[#141413]">{c.goods_name} <span className="text-[#8A877F] font-normal">({c.goods_category})</span></div>
                      <div className="text-[#6E6B63] mt-0.5">→ {c.destination_customer_name}</div>
                    </div>
                    <div className="text-right">
                      <div className="font-mono font-semibold text-[#141413]">{c.weight_tons} t</div>
                      <StatusBadge status={c.delivery_status} className="mt-1" />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </Modal>

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title="Register vehicle">
        <form onSubmit={handleCreate} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div><label className="text-[11px] font-medium text-[#5D5B55] block mb-1">Code</label><input required className="input-dark" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} placeholder="VEH-011" /></div>
            <div><label className="text-[11px] font-medium text-[#5D5B55] block mb-1">Registration</label><input required className="input-dark" value={form.registration_number} onChange={(e) => setForm({ ...form, registration_number: e.target.value })} placeholder="AP39ZZ9999" /></div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div><label className="text-[11px] font-medium text-[#5D5B55] block mb-1">Type</label><select className="input-dark" value={form.vehicle_type} onChange={(e) => setForm({ ...form, vehicle_type: e.target.value })}>{VEHICLE_TYPES.map((t) => <option key={t}>{t}</option>)}</select></div>
            <div><label className="text-[11px] font-medium text-[#5D5B55] block mb-1">Max capacity (t)</label><input required type="number" step="0.5" className="input-dark" value={form.max_capacity_tons} onChange={(e) => setForm({ ...form, max_capacity_tons: e.target.value })} /></div>
          </div>
          <div><label className="text-[11px] font-medium text-[#5D5B55] block mb-1">Depot</label><select className="input-dark" value={form.assigned_depot_id} onChange={(e) => setForm({ ...form, assigned_depot_id: e.target.value })}>{depots.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setModalOpen(false)} className="btn-secondary">Cancel</button>
            <button type="submit" className="btn-primary">Register</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
