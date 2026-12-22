import React, { useEffect, useState } from 'react';
import { Phone, Plus } from 'lucide-react';
import { api } from '../api/client';
import { LoadingState } from '../components/EmptyState';
import Modal from '../components/Modal';
import StatusBadge from '../components/StatusBadge';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';

export default function DriversPage() {
  const { canManage } = useAuth();
  const toast = useToast();
  const [drivers, setDrivers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState({ code: '', full_name: '', phone: '', license_number: '', experience_years: 3 });

  const load = () => api.get('/api/drivers').then(setDrivers).finally(() => setLoading(false));
  useEffect(() => { load(); }, []);

  const handleCreate = async (e) => {
    e.preventDefault();
    try {
      await api.post('/api/drivers', { ...form, experience_years: Number(form.experience_years) });
      toast.success('Driver added');
      setModalOpen(false);
      await load();
    } catch (err) {
      toast.error('Failed to add driver', err.message);
    }
  };

  if (loading) return <LoadingState text="Loading drivers…" />;

  return (
    <div className="space-y-5">
      <div className="flex items-end justify-between">
        <div>
          <h1 className="text-[20px] font-bold text-[#141413] tracking-[-0.02em]">Drivers</h1>
          <p className="text-xs text-[#6E6B63] mt-0.5">Roster, license records &amp; vehicle assignments</p>
        </div>
        {canManage && (
          <button onClick={() => setModalOpen(true)} className="btn-primary">
            <Plus className="w-3.5 h-3.5" /> Add driver
          </button>
        )}
      </div>

      <div className="card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr>
                <th className="table-head">ID</th>
                <th className="table-head">Name</th>
                <th className="table-head">Phone</th>
                <th className="table-head">License</th>
                <th className="table-head text-right">Exp.</th>
                <th className="table-head">Truck</th>
                <th className="table-head">Status</th>
              </tr>
            </thead>
            <tbody>
              {drivers.map((d) => (
                <tr key={d.id} className="hover:bg-[#FAF9F6]">
                  <td className="table-cell font-mono text-[11.5px] text-[#6E6B63]">{d.code}</td>
                  <td className="table-cell font-semibold text-[#141413]">{d.full_name}</td>
                  <td className="table-cell text-xs text-[#4F4D47] font-mono">
                    <span className="inline-flex items-center gap-1"><Phone className="w-3 h-3 text-[#8A877F]" />{d.phone}</span>
                  </td>
                  <td className="table-cell font-mono text-[11.5px] text-[#5D5B55]">{d.license_number}</td>
                  <td className="table-cell text-right tabular-nums">{d.experience_years} yr</td>
                  <td className="table-cell font-mono text-[11.5px]">{d.assigned_vehicle_reg || '—'}</td>
                  <td className="table-cell"><StatusBadge status={d.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title="Register driver">
        <form onSubmit={handleCreate} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <input required className="input-dark" placeholder="Code (DRV-006)" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} />
            <input required type="number" className="input-dark" placeholder="Experience (yrs)" value={form.experience_years} onChange={(e) => setForm({ ...form, experience_years: e.target.value })} />
          </div>
          <input required className="input-dark" placeholder="Full name" value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} />
          <input required className="input-dark" placeholder="Phone number" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
          <input required className="input-dark" placeholder="License number" value={form.license_number} onChange={(e) => setForm({ ...form, license_number: e.target.value })} />
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setModalOpen(false)} className="btn-secondary">Cancel</button>
            <button type="submit" className="btn-primary">Save driver</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
