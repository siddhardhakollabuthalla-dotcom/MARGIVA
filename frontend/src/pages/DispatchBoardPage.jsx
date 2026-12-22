import React, { useEffect, useState } from 'react';
import { ClipboardList, History, RefreshCw, Wrench } from 'lucide-react';
import { api } from '../api/client';
import { LoadingState } from '../components/EmptyState';
import Modal from '../components/Modal';
import StatusBadge from '../components/StatusBadge';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';

const DISPATCH_STATUSES = [
  'Pending',
  'Awaiting Vehicle',
  'Vehicle Assigned',
  'Loading',
  'Ready for Dispatch',
  'Dispatched',
  'In Transit',
  'Delivered',
  'Delayed',
  'Cancelled',
];

export default function DispatchBoardPage() {
  const { user, isAdmin } = useAuth();
  const toast = useToast();
  const [tab, setTab] = useState('board');
  const [bookings, setBookings] = useState([]);
  const [depots, setDepots] = useState([]);
  const [vehicles, setVehicles] = useState([]);
  const [maintenance, setMaintenance] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);
  const [loading, setLoading] = useState(true);

  const [assignModal, setAssignModal] = useState(null);
  const [assignForm, setAssignForm] = useState({ depot_id: '', vehicle_id: '', notes: '' });
  const [maintForm, setMaintForm] = useState({
    vehicle_id: '',
    service_type: 'Preventive Service',
    service_date: new Date().toISOString().slice(0, 10),
    next_service_date: '',
    expense: 0,
    downtime_hours: 0,
    notes: '',
    mark_under_maintenance: true,
  });

  const canViewAudit = isAdmin || user?.role === 'Logistics Manager';

  const load = async () => {
    try {
      const reqs = [
        api.get('/api/portal/bookings'),
        api.get('/api/depots'),
        api.get('/api/vehicles'),
        api.get('/api/portal/maintenance'),
      ];
      if (canViewAudit) reqs.push(api.get('/api/portal/audit-logs?limit=80'));
      const [b, d, v, m, a] = await Promise.all(reqs);
      setBookings(b || []);
      setDepots((d || []).filter((x) => (x.approval_status || 'Approved') === 'Approved'));
      setVehicles(v || []);
      setMaintenance(m || []);
      if (a) setAuditLogs(a);
    } catch (err) {
      toast.error('Load failed', err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const handleAssign = async (e) => {
    e.preventDefault();
    if (!assignModal) return;
    try {
      await api.put(`/api/portal/bookings/${assignModal.id}/assign`, {
        depot_id: Number(assignForm.depot_id),
        vehicle_id: Number(assignForm.vehicle_id),
        notes: assignForm.notes || undefined,
      });
      toast.success('Vehicle assigned', assignModal.booking_code);
      setAssignModal(null);
      await load();
    } catch (err) {
      toast.error('Assignment blocked', err.message);
    }
  };

  const handleStatusChange = async (bookingId, status) => {
    try {
      await api.put(`/api/portal/bookings/${bookingId}/status`, { status });
      toast.success(`Updated to ${status}`);
      await load();
    } catch (err) {
      toast.error('Update failed', err.message);
    }
  };

  const handleLogMaintenance = async (e) => {
    e.preventDefault();
    try {
      await api.post('/api/portal/maintenance', {
        ...maintForm,
        vehicle_id: Number(maintForm.vehicle_id),
        expense: Number(maintForm.expense),
        downtime_hours: Number(maintForm.downtime_hours),
        next_service_date: maintForm.next_service_date || undefined,
      });
      toast.success('Maintenance recorded');
      setMaintForm({
        ...maintForm, expense: 0, downtime_hours: 0, notes: '',
      });
      await load();
    } catch (err) {
      toast.error('Save failed', err.message);
    }
  };

  if (loading) return <LoadingState text="Loading dispatch board…" />;

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-2">
        <div>
          <h1 className="text-[20px] font-bold text-[#0F2744] tracking-[-0.02em]">
            Dispatch board, maintenance &amp; audit
          </h1>
          <p className="text-xs text-[#64748B] mt-0.5">
            Allocate verified vehicles (expired mandatory docs &amp; maintenance trucks are blocked), log service &amp; inspect audit trail.
          </p>
        </div>
        <button onClick={load} className="btn-secondary">
          <RefreshCw className="w-3.5 h-3.5" /> Refresh
        </button>
      </div>

      <div className="inline-flex flex-wrap border border-[#DCE3EA] rounded-md bg-white p-0.5">
        <button onClick={() => setTab('board')} className={`px-3 py-1.5 rounded-[4px] text-xs font-medium inline-flex items-center gap-1.5 ${tab === 'board' ? 'bg-[#0F2744] text-white' : 'text-[#475569]'}`}>
          <ClipboardList className="w-3.5 h-3.5" /> Dispatch Board ({bookings.length})
        </button>
        <button onClick={() => setTab('maintenance')} className={`px-3 py-1.5 rounded-[4px] text-xs font-medium inline-flex items-center gap-1.5 ${tab === 'maintenance' ? 'bg-[#0F2744] text-white' : 'text-[#475569]'}`}>
          <Wrench className="w-3.5 h-3.5" /> Maintenance ({maintenance.length})
        </button>
        {canViewAudit && (
          <button onClick={() => setTab('audit')} className={`px-3 py-1.5 rounded-[4px] text-xs font-medium inline-flex items-center gap-1.5 ${tab === 'audit' ? 'bg-[#0F2744] text-white' : 'text-[#475569]'}`}>
            <History className="w-3.5 h-3.5" /> Audit Logs ({auditLogs.length})
          </button>
        )}
      </div>

      {tab === 'board' && (
        <div className="card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr>
                  <th className="table-head">Booking</th>
                  <th className="table-head">Route</th>
                  <th className="table-head">Cargo</th>
                  <th className="table-head">Assigned</th>
                  <th className="table-head">Status</th>
                  <th className="table-head text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {bookings.length === 0 ? (
                  <tr><td colSpan={6} className="table-cell text-center text-[#64748B] py-8">No bookings queued yet.</td></tr>
                ) : bookings.map((b) => (
                  <tr key={b.id} className="hover:bg-[#FAF9F6]">
                    <td className="table-cell font-mono text-xs font-semibold">{b.booking_code}</td>
                    <td className="table-cell text-xs">{b.pickup_address} → {b.delivery_address}</td>
                    <td className="table-cell text-xs">{b.cargo_description} ({b.cargo_weight_tons} MT)</td>
                    <td className="table-cell text-xs">
                      {b.vehicle_registration ? <span className="font-mono font-semibold">{b.vehicle_registration}</span> : '—'}
                      {b.depot_name && <div className="text-[10.5px] text-[#64748B]">{b.depot_name}</div>}
                    </td>
                    <td className="table-cell">
                      <select
                        value={b.status}
                        onChange={(e) => handleStatusChange(b.id, e.target.value)}
                        className="input-dark py-1 text-[11px] w-40"
                      >
                        {DISPATCH_STATUSES.map((st) => <option key={st} value={st}>{st}</option>)}
                      </select>
                    </td>
                    <td className="table-cell text-right">
                      <button
                        onClick={() => {
                          setAssignModal(b);
                          setAssignForm({
                            depot_id: String(b.assigned_depot_id || depots[0]?.id || ''),
                            vehicle_id: String(b.assigned_vehicle_id || ''),
                            notes: '',
                          });
                        }}
                        className="btn-secondary py-1 px-2.5 text-[11px]"
                      >
                        Assign vehicle
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'maintenance' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <form onSubmit={handleLogMaintenance} className="card p-4 space-y-3 text-xs h-fit">
            <div className="font-bold text-[#0F2744]">Record Maintenance</div>
            <select required className="input-dark" value={maintForm.vehicle_id} onChange={(e) => setMaintForm({ ...maintForm, vehicle_id: e.target.value })}>
              <option value="">Select vehicle…</option>
              {vehicles.map((v) => <option key={v.id} value={v.id}>{v.registration_number} ({v.vehicle_type})</option>)}
            </select>
            <input required className="input-dark" value={maintForm.service_type} onChange={(e) => setMaintForm({ ...maintForm, service_type: e.target.value })} placeholder="Service type" />
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block mb-0.5 text-[#64748B]">Service date</label>
                <input required type="date" className="input-dark" value={maintForm.service_date} onChange={(e) => setMaintForm({ ...maintForm, service_date: e.target.value })} />
              </div>
              <div>
                <label className="block mb-0.5 text-[#64748B]">Next service</label>
                <input type="date" className="input-dark" value={maintForm.next_service_date} onChange={(e) => setMaintForm({ ...maintForm, next_service_date: e.target.value })} />
              </div>
              <div>
                <label className="block mb-0.5 text-[#64748B]">Expense (₹)</label>
                <input type="number" min="0" className="input-dark" value={maintForm.expense} onChange={(e) => setMaintForm({ ...maintForm, expense: e.target.value })} />
              </div>
              <div>
                <label className="block mb-0.5 text-[#64748B]">Downtime (hrs)</label>
                <input type="number" min="0" className="input-dark" value={maintForm.downtime_hours} onChange={(e) => setMaintForm({ ...maintForm, downtime_hours: e.target.value })} />
              </div>
            </div>
            <label className="inline-flex items-center gap-2">
              <input type="checkbox" checked={maintForm.mark_under_maintenance} onChange={(e) => setMaintForm({ ...maintForm, mark_under_maintenance: e.target.checked })} />
              Mark vehicle Under Maintenance (blocks allocation)
            </label>
            <button type="submit" className="btn-primary bg-[#0F2744] w-full justify-center">Save record</button>
          </form>

          <div className="lg:col-span-2 card overflow-hidden">
            <table className="w-full">
              <thead>
                <tr>
                  <th className="table-head">Vehicle</th>
                  <th className="table-head">Service</th>
                  <th className="table-head">Date</th>
                  <th className="table-head text-right">Expense</th>
                  <th className="table-head text-right">Downtime</th>
                </tr>
              </thead>
              <tbody>
                {maintenance.length === 0 ? (
                  <tr><td colSpan={5} className="table-cell text-center text-[#64748B] py-8">No maintenance records logged yet.</td></tr>
                ) : maintenance.map((m) => (
                  <tr key={m.id}>
                    <td className="table-cell font-mono text-xs font-semibold">{m.vehicle_registration}</td>
                    <td className="table-cell text-xs">{m.service_type}</td>
                    <td className="table-cell font-mono text-xs">{m.service_date}</td>
                    <td className="table-cell text-right font-mono text-xs">₹{m.expense.toLocaleString('en-IN')}</td>
                    <td className="table-cell text-right font-mono text-xs">{m.downtime_hours} h</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'audit' && canViewAudit && (
        <div className="card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr>
                  <th className="table-head">Time</th>
                  <th className="table-head">User</th>
                  <th className="table-head">Action</th>
                  <th className="table-head">Details</th>
                </tr>
              </thead>
              <tbody>
                {auditLogs.length === 0 ? (
                  <tr><td colSpan={4} className="table-cell text-center text-[#64748B] py-8">No audit logs recorded yet.</td></tr>
                ) : auditLogs.map((a) => (
                  <tr key={a.id}>
                    <td className="table-cell font-mono text-[11px] whitespace-nowrap">{a.created_at ? new Date(a.created_at).toLocaleString() : '—'}</td>
                    <td className="table-cell text-xs">
                      <div className="font-mono">{a.user_email}</div>
                      <div className="text-[10.5px] text-[#64748B]">{a.user_role}</div>
                    </td>
                    <td className="table-cell"><StatusBadge status={a.action === 'LOGIN' ? 'Approved' : 'Active'} className="!hidden" /><span className="font-mono text-[11px] font-semibold">{a.action}</span></td>
                    <td className="table-cell text-xs text-[#475569]">{a.details}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <Modal open={!!assignModal} onClose={() => setAssignModal(null)} title={`Assign vehicle — ${assignModal?.booking_code}`}>
        <form onSubmit={handleAssign} className="space-y-3 text-xs">
          <div>
            <label className="block mb-1 text-[#334155]">Approved depot</label>
            <select required className="input-dark" value={assignForm.depot_id} onChange={(e) => setAssignForm({ ...assignForm, depot_id: e.target.value })}>
              <option value="">Select depot…</option>
              {depots.map((d) => <option key={d.id} value={d.id}>{d.code} — {d.name}</option>)}
            </select>
          </div>
          <div>
            <label className="block mb-1 text-[#334155]">Vehicle (must be Verified, valid docs, enough capacity)</label>
            <select required className="input-dark" value={assignForm.vehicle_id} onChange={(e) => setAssignForm({ ...assignForm, vehicle_id: e.target.value })}>
              <option value="">Select vehicle…</option>
              {vehicles.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.registration_number} — {v.vehicle_type} ({v.remaining_capacity_tons} MT free · {v.status} · {v.verification_status})
                </option>
              ))}
            </select>
          </div>
          <input className="input-dark" value={assignForm.notes} onChange={(e) => setAssignForm({ ...assignForm, notes: e.target.value })} placeholder="Dispatch notes (optional)" />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setAssignModal(null)} className="btn-secondary">Cancel</button>
            <button type="submit" className="btn-primary bg-[#0F2744]">Assign</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
