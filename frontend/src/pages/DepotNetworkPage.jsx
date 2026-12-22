import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  Ban,
  CheckCircle2,
  Eye,
  MessageSquare,
  RefreshCw,
  Search,
  UserPlus,
  XCircle,
} from 'lucide-react';
import { api } from '../api/client';
import { LoadingState } from '../components/EmptyState';
import FleetMap from '../components/FleetMap';
import Modal from '../components/Modal';
import StatusBadge from '../components/StatusBadge';
import { useToast } from '../context/ToastContext';

export default function DepotNetworkPage({ onRefreshAll }) {
  const toast = useToast();
  const [data, setData] = useState(null);
  const [vehicles, setVehicles] = useState([]);
  const [tab, setTab] = useState('pending');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');

  // Filters
  const [search, setSearch] = useState('');
  const [stateFilter, setStateFilter] = useState('');
  const [districtFilter, setDistrictFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  // Modals
  const [detailDepot, setDetailDepot] = useState(null);
  const [actionModal, setActionModal] = useState(null); // { mode: 'reject' | 'info' | 'suspend', depot }
  const [actionText, setActionText] = useState('');
  const [assignModal, setAssignModal] = useState(null); // depot
  const [assignMgrId, setAssignMgrId] = useState('');
  const [transferModal, setTransferModal] = useState(null); // depot
  const [transferVehId, setTransferVehId] = useState('');
  const [transferReason, setTransferReason] = useState('');

  const load = async () => {
    setError('');
    try {
      const [summary, vehs] = await Promise.all([
        api.get('/api/depots/network/summary'),
        api.get('/api/vehicles'),
      ]);
      setData(summary);
      setVehicles(vehs || []);
      const pendingCount = (summary?.depots || []).filter((d) => d.approval_status === 'Pending').length;
      if (pendingCount === 0 && tab === 'pending') setTab('network');
    } catch (err) {
      setError(err.message || 'Could not load depot network summary.');
      toast.error('Load failed', err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const filteredDepots = useMemo(() => {
    const list = data?.depots || [];
    return list.filter((d) => {
      if (tab === 'pending' && d.approval_status !== 'Pending') return false;
      if (statusFilter && tab !== 'pending' && d.approval_status !== statusFilter) return false;
      if (stateFilter && (d.state || '') !== stateFilter) return false;
      if (districtFilter && (d.district || '') !== districtFilter) return false;
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        const hay = `${d.name} ${d.code} ${d.city || ''} ${d.manager_name || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [data, tab, search, stateFilter, districtFilter, statusFilter]);

  const approvedForMap = useMemo(
    () => (data?.depots || []).filter((d) => d.approval_status === 'Approved'),
    [data]
  );

  const handleApprove = async (depot) => {
    if (!window.confirm(`Approve depot ${depot.name} (${depot.code}) and activate it for optimization?`)) return;
    setBusy(`approve-${depot.id}`);
    try {
      await api.post(`/api/depots/${depot.id}/approve`, { reason: 'Verified & approved.' });
      toast.success('Depot approved', `${depot.name} is now active in the MARGIVA network.`);
      await load();
      onRefreshAll?.();
    } catch (err) {
      toast.error('Approval failed', err.message);
    } finally {
      setBusy('');
    }
  };

  const handleActionSubmit = async (e) => {
    e.preventDefault();
    if (!actionModal) return;
    const { mode, depot } = actionModal;
    setBusy(`act-${depot.id}`);
    try {
      if (mode === 'reject') {
        await api.post(`/api/depots/${depot.id}/reject`, { reason: actionText.trim() });
        toast.warning('Depot rejected', `${depot.name} was rejected.`);
      } else if (mode === 'info') {
        await api.post(`/api/depots/${depot.id}/request-info`, { message: actionText.trim() });
        toast.info('Info requested', `Message sent to ${depot.manager_name || 'manager'}.`);
      } else {
        await api.post(`/api/depots/${depot.id}/suspend`, { reason: actionText.trim() || 'Suspended by reviewer.' });
        toast.warning('Depot suspended', `${depot.name} removed from optimization.`);
      }
      setActionModal(null);
      setActionText('');
      await load();
      onRefreshAll?.();
    } catch (err) {
      toast.error('Action failed', err.message);
    } finally {
      setBusy('');
    }
  };

  const handleAssignManager = async (e) => {
    e.preventDefault();
    if (!assignModal || !assignMgrId) return;
    setBusy('assign');
    try {
      await api.post(`/api/depots/${assignModal.id}/assign-manager`, { manager_id: Number(assignMgrId) });
      toast.success('Manager assigned');
      setAssignModal(null);
      setAssignMgrId('');
      await load();
    } catch (err) {
      toast.error('Assignment failed', err.message);
    } finally {
      setBusy('');
    }
  };

  const handleTransferVehicle = async (e) => {
    e.preventDefault();
    if (!transferModal || !transferVehId) return;
    setBusy('transfer');
    try {
      await api.post(`/api/depots/${transferModal.id}/transfer-vehicle`, {
        vehicle_id: Number(transferVehId),
        reason: transferReason.trim() || undefined,
      });
      toast.success('Vehicle transferred', `Moved to ${transferModal.name}.`);
      setTransferModal(null);
      setTransferVehId('');
      setTransferReason('');
      await load();
      onRefreshAll?.();
    } catch (err) {
      toast.error('Transfer failed', err.message);
    } finally {
      setBusy('');
    }
  };

  const handleVerifyDoc = async (depotId, docId, verification_status) => {
    try {
      await api.post(`/api/depots/${depotId}/documents/${docId}/verify?verification_status=${verification_status}`, {});
      toast.success(`Document ${verification_status}`);
      const refreshed = await api.get(`/api/depots/${depotId}`);
      setDetailDepot(refreshed);
      await load();
    } catch (err) {
      toast.error('Failed', err.message);
    }
  };

  if (loading) return <LoadingState text="Loading depot network…" />;
  if (error || !data) {
    return (
      <div className="card p-8 text-center space-y-3 max-w-md mx-auto">
        <div className="text-sm font-semibold text-[#B91C1C]">Could not load depot network</div>
        <div className="text-xs text-[#6E6B63]">{error}</div>
        <button onClick={load} className="btn-primary">Retry</button>
      </div>
    );
  }

  const { kpis, states = [], districts = [], managers = [], recent_transfers = [] } = data;

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-2">
        <div>
          <div className="text-[10.5px] font-mono uppercase tracking-[0.09em] text-[#1D4ED8] font-semibold">
            Network control
          </div>
          <h1 className="text-[20px] font-bold text-[#141413] tracking-[-0.02em]">
            Depot approvals &amp; network
          </h1>
          <p className="text-xs text-[#6E6B63] mt-0.5">
            Review registrations, verify documents, assign managers, transfer vehicles &amp; monitor approved hubs.
          </p>
        </div>
        <button onClick={load} className="btn-secondary">
          <RefreshCw className="w-3.5 h-3.5" /> Refresh
        </button>
      </div>

      {/* KPI Strip */}
      <div className="bg-white border border-[#E2DFD7] rounded-md grid grid-cols-2 md:grid-cols-4 xl:grid-cols-8 divide-y md:divide-y-0 md:divide-x divide-[#E2DFD7]">
        {[
          { label: 'Total depots', val: kpis.total_depots },
          { label: 'Approved', val: kpis.approved_depots, tone: 'text-[#15803D]' },
          { label: 'Pending', val: kpis.pending_depots, tone: kpis.pending_depots > 0 ? 'text-[#B45309]' : '' },
          { label: 'Rejected', val: kpis.rejected_depots, tone: kpis.rejected_depots > 0 ? 'text-[#B91C1C]' : '' },
          { label: 'Suspended', val: kpis.suspended_depots },
          { label: 'Vehicles', val: kpis.total_vehicles },
          { label: 'Avail. cap', val: `${kpis.available_vehicle_capacity_tons} MT` },
          { label: 'Drivers', val: kpis.total_drivers },
        ].map((item) => (
          <div key={item.label} className="px-3 py-3">
            <div className="text-[10.5px] text-[#6E6B63]">{item.label}</div>
            <div className={`text-[18px] font-semibold mt-0.5 tabular-nums ${item.tone || 'text-[#141413]'}`}>
              {item.val}
            </div>
          </div>
        ))}
      </div>

      {/* Tabs */}
      <div className="inline-flex flex-wrap border border-[#D4D0C5] rounded-md bg-white p-0.5">
        <button onClick={() => setTab('pending')} className={`px-3 py-1.5 rounded-[4px] text-xs font-medium ${tab === 'pending' ? 'bg-[#141413] text-white' : 'text-[#5D5B55]'}`}>
          Pending approvals ({kpis.pending_depots})
        </button>
        <button onClick={() => setTab('network')} className={`px-3 py-1.5 rounded-[4px] text-xs font-medium ${tab === 'network' ? 'bg-[#141413] text-white' : 'text-[#5D5B55]'}`}>
          Network depots ({kpis.total_depots})
        </button>
        <button onClick={() => setTab('transfers')} className={`px-3 py-1.5 rounded-[4px] text-xs font-medium ${tab === 'transfers' ? 'bg-[#141413] text-white' : 'text-[#5D5B55]'}`}>
          Vehicle transfers ({recent_transfers.length})
        </button>
      </div>

      {/* Approved network map */}
      {tab === 'network' && (
        <div className="card p-3.5 space-y-2">
          <div className="text-[12.5px] font-semibold text-[#141413]">
            Approved network map ({approvedForMap.length} active depot{approvedForMap.length === 1 ? '' : 's'})
          </div>
          <FleetMap depots={approvedForMap} vehicles={[]} customers={[]} routes={[]} showCustomers={false} showRoutes={false} height="300px" />
        </div>
      )}

      {/* Search & filters */}
      {tab !== 'transfers' && (
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[200px] max-w-xs">
            <Search className="w-3.5 h-3.5 text-[#8A877F] absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search depot name, code, city…" className="input-dark pl-8 py-1.5 text-xs" />
          </div>
          <select className="input-dark py-1.5 text-xs w-40" value={stateFilter} onChange={(e) => setStateFilter(e.target.value)}>
            <option value="">All states</option>
            {states.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
          <select className="input-dark py-1.5 text-xs w-40" value={districtFilter} onChange={(e) => setDistrictFilter(e.target.value)}>
            <option value="">All districts</option>
            {districts.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
          {tab === 'network' && (
            <select className="input-dark py-1.5 text-xs w-36" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="">All statuses</option>
              {['Pending', 'Approved', 'Rejected', 'Suspended'].map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          )}
        </div>
      )}

      {/* Depot list / table */}
      {tab !== 'transfers' ? (
        <div className="card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr>
                  <th className="table-head">Depot</th>
                  <th className="table-head">Manager</th>
                  <th className="table-head">Location</th>
                  <th className="table-head">Fleet / Shipments</th>
                  <th className="table-head">Status</th>
                  <th className="table-head text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredDepots.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="table-cell text-center text-[#8A877F] py-8">
                      {tab === 'pending' ? 'No pending depot approvals right now.' : 'No depots match your filters.'}
                    </td>
                  </tr>
                ) : filteredDepots.map((d) => (
                  <tr key={d.id} className="hover:bg-[#FAF9F6]">
                    <td className="table-cell">
                      <div className="font-semibold text-xs">{d.name}</div>
                      <div className="font-mono text-[10.5px] text-[#6E6B63]">{d.code} · {d.depot_type}</div>
                      <div className="text-[10.5px] text-[#8A877F]">{d.document_count || 0} doc(s)</div>
                    </td>
                    <td className="table-cell text-xs">
                      <div className="font-medium">{d.manager_name || 'Unassigned'}</div>
                      <div className="text-[10.5px] text-[#6E6B63] font-mono">{d.contact_email || d.contact_phone || '—'}</div>
                    </td>
                    <td className="table-cell text-xs">
                      <div>{[d.city, d.district, d.state].filter(Boolean).join(', ') || d.address}</div>
                      <div className="font-mono text-[10px] text-[#8A877F]">{d.latitude.toFixed(4)}, {d.longitude.toFixed(4)}</div>
                    </td>
                    <td className="table-cell text-[11px]">
                      <div><b>{d.assigned_trucks_count}</b> trucks ({d.available_trucks_count} free) · <b>{d.assigned_drivers_count}</b> drivers</div>
                      <div className="text-[#6E6B63]">{d.loading_capacity_tons} MT/day · {d.shipments_count || 0} shipment(s)</div>
                    </td>
                    <td className="table-cell">
                      <StatusBadge status={d.approval_status} />
                      {d.rejection_reason && <div className="text-[10px] text-[#B91C1C] mt-0.5 max-w-[160px] truncate">{d.rejection_reason}</div>}
                      {d.info_request_message && <div className="text-[10px] text-[#92400E] mt-0.5 max-w-[160px] truncate">Info: {d.info_request_message}</div>}
                    </td>
                    <td className="table-cell text-right">
                      <div className="inline-flex flex-wrap justify-end gap-1">
                        <button onClick={() => setDetailDepot(d)} className="btn-secondary py-1 px-2 text-[11px]">
                          <Eye className="w-3 h-3" /> Details
                        </button>
                        {d.approval_status === 'Pending' && (
                          <>
                            <button disabled={busy === `approve-${d.id}`} onClick={() => handleApprove(d)} className="btn-success py-1 px-2 text-[11px]">
                              <CheckCircle2 className="w-3 h-3" /> Approve
                            </button>
                            <button onClick={() => { setActionText(''); setActionModal({ mode: 'info', depot: d }); }} className="btn-secondary py-1 px-2 text-[11px]">
                              <MessageSquare className="w-3 h-3" /> Ask info
                            </button>
                            <button onClick={() => { setActionText(''); setActionModal({ mode: 'reject', depot: d }); }} className="btn-danger py-1 px-2 text-[11px]">
                              <XCircle className="w-3 h-3" /> Reject
                            </button>
                          </>
                        )}
                        {d.approval_status === 'Approved' && (
                          <>
                            <button onClick={() => { setAssignModal(d); setAssignMgrId(String(d.manager_id || '')); }} className="btn-secondary py-1 px-2 text-[11px]">
                              <UserPlus className="w-3 h-3" /> Manager
                            </button>
                            <button onClick={() => { setTransferModal(d); setTransferVehId(''); }} className="btn-secondary py-1 px-2 text-[11px]">
                              <ArrowLeftRight className="w-3 h-3" /> Vehicle
                            </button>
                            <button onClick={() => { setActionText(''); setActionModal({ mode: 'suspend', depot: d }); }} className="btn-danger py-1 px-2 text-[11px]">
                              <Ban className="w-3 h-3" /> Suspend
                            </button>
                          </>
                        )}
                      </div>
                    </td>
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
                  <th className="table-head">When</th>
                  <th className="table-head">Vehicle</th>
                  <th className="table-head">From</th>
                  <th className="table-head">To</th>
                  <th className="table-head">By</th>
                  <th className="table-head">Reason</th>
                </tr>
              </thead>
              <tbody>
                {recent_transfers.length === 0 ? (
                  <tr><td colSpan={6} className="table-cell text-center text-[#8A877F] py-8">No vehicle transfers recorded yet.</td></tr>
                ) : recent_transfers.map((t) => (
                  <tr key={t.id}>
                    <td className="table-cell font-mono text-[11px]">{t.transferred_at ? new Date(t.transferred_at).toLocaleString() : '—'}</td>
                    <td className="table-cell font-mono font-semibold text-xs">{t.vehicle_registration}</td>
                    <td className="table-cell text-xs">{t.from_depot_name}</td>
                    <td className="table-cell text-xs font-medium">{t.to_depot_name}</td>
                    <td className="table-cell font-mono text-[11px]">{t.actor_email}</td>
                    <td className="table-cell text-xs text-[#5D5B55]">{t.reason || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Full Depot Details Modal */}
      <Modal open={!!detailDepot} onClose={() => setDetailDepot(null)} title={detailDepot ? `${detailDepot.name} (${detailDepot.code})` : ''}>
        {detailDepot && (
          <div className="space-y-4 text-xs">
            <div className="flex items-center gap-2 flex-wrap">
              <StatusBadge status={detailDepot.approval_status} />
              <StatusBadge status={detailDepot.operating_status} />
              <span className="text-[#6E6B63]">{detailDepot.depot_type}</span>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div className="p-2.5 rounded bg-[#FAF9F6] border border-[#E2DFD7]">
                <div className="text-[10px] uppercase text-[#8A877F] font-semibold">Location</div>
                <div className="mt-0.5">{detailDepot.address}</div>
                <div className="text-[#6E6B63]">{[detailDepot.city, detailDepot.district, detailDepot.state, detailDepot.pincode].filter(Boolean).join(', ')}</div>
              </div>
              <div className="p-2.5 rounded bg-[#FAF9F6] border border-[#E2DFD7]">
                <div className="text-[10px] uppercase text-[#8A877F] font-semibold">Contacts</div>
                <div className="mt-0.5">{detailDepot.manager_name || '—'}</div>
                <div className="font-mono text-[11px] text-[#5D5B55]">{detailDepot.contact_phone} · {detailDepot.contact_email}</div>
                {detailDepot.emergency_contact && <div className="text-[11px] text-[#6E6B63]">Emerg: {detailDepot.emergency_contact}</div>}
              </div>
            </div>
            <div className="p-2.5 rounded bg-[#FAF9F6] border border-[#E2DFD7]">
              <div className="text-[10px] uppercase text-[#8A877F] font-semibold mb-1">Infrastructure &amp; capacity</div>
              <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-[11px]">
                <div>Area: <b>{detailDepot.infrastructure_details?.total_area || '—'} {detailDepot.infrastructure_details?.area_unit || ''}</b></div>
                <div>Loading bays: <b>{detailDepot.infrastructure_details?.loading_bays ?? '—'}</b></div>
                <div>Parking cap: <b>{detailDepot.infrastructure_details?.parking_capacity ?? '—'}</b></div>
                <div>Storage: <b>{detailDepot.infrastructure_details?.storage_capacity_mt ?? '—'} MT</b></div>
                <div>Daily loading: <b>{detailDepot.loading_capacity_tons} MT</b></div>
                <div>Daily unloading: <b>{detailDepot.operational_capacity?.daily_unloading_mt ?? '—'} MT</b></div>
                <div>Weighbridge: <b>{detailDepot.infrastructure_details?.weighbridge ? 'Yes' : 'No'}</b></div>
                <div>Fuel / Maint: <b>{detailDepot.infrastructure_details?.fuel_station ? 'Fuel' : 'No fuel'} · {detailDepot.infrastructure_details?.maintenance_facility ? 'Maint' : 'No maint'}</b></div>
              </div>
            </div>
            <div>
              <div className="font-semibold mb-1.5">Documents &amp; photos ({detailDepot.documents?.length || 0})</div>
              {(!detailDepot.documents || detailDepot.documents.length === 0) ? (
                <div className="text-[#8A877F]">No documents uploaded yet.</div>
              ) : (
                <div className="divide-y divide-[#E2DFD7] border border-[#E2DFD7] rounded">
                  {detailDepot.documents.map((doc) => (
                    <div key={doc.id} className="p-2 flex items-center justify-between gap-2">
                      <div>
                        <div className="font-medium">{doc.document_type}</div>
                        <div className="text-[10.5px] text-[#6E6B63]">{doc.file_name}</div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <StatusBadge status={doc.verification_status} />
                        <button onClick={() => api.openPrivateFile(`/api/depots/${detailDepot.id}/documents/${doc.id}/file`, doc.file_name).catch((e) => toast.error('Open failed', e.message))} className="btn-secondary py-1 px-2 text-[10.5px]">View</button>
                        <button onClick={() => handleVerifyDoc(detailDepot.id, doc.id, 'Verified')} className="btn-success py-1 px-2 text-[10.5px]">Verify</button>
                        <button onClick={() => handleVerifyDoc(detailDepot.id, doc.id, 'Rejected')} className="btn-danger py-1 px-2 text-[10.5px]">Reject</button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
            {detailDepot.approval_history?.length > 0 && (
              <div>
                <div className="font-semibold mb-1">Approval history</div>
                <div className="space-y-1 max-h-36 overflow-y-auto">
                  {detailDepot.approval_history.map((h) => (
                    <div key={h.id} className="text-[11px] bg-[#FAF9F6] border border-[#E2DFD7] rounded px-2.5 py-1.5">
                      <b>{h.action}</b> ({h.previous_status || 'New'} → {h.new_status}) by <span className="font-mono">{h.actor_email}</span> — {h.reason || '—'}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* Reject / Request Info / Suspend Modal */}
      <Modal
        open={!!actionModal}
        onClose={() => setActionModal(null)}
        title={
          actionModal?.mode === 'reject'
            ? `Reject depot — ${actionModal?.depot?.name}`
            : actionModal?.mode === 'info'
            ? `Request more information — ${actionModal?.depot?.name}`
            : `Suspend depot — ${actionModal?.depot?.name}`
        }
      >
        <form onSubmit={handleActionSubmit} className="space-y-3">
          <textarea
            required={actionModal?.mode === 'reject' || actionModal?.mode === 'info'}
            rows={3}
            className="input-dark"
            value={actionText}
            onChange={(e) => setActionText(e.target.value)}
            placeholder={
              actionModal?.mode === 'reject'
                ? 'Required: explain why this depot registration is rejected…'
                : actionModal?.mode === 'info'
                ? 'Specify what documents or corrections are needed…'
                : 'Optional suspension reason…'
            }
          />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setActionModal(null)} className="btn-secondary">Cancel</button>
            <button type="submit" disabled={busy.startsWith('act-')} className={actionModal?.mode === 'info' ? 'btn-primary' : 'btn-danger'}>
              Confirm
            </button>
          </div>
        </form>
      </Modal>

      {/* Assign Manager Modal */}
      <Modal open={!!assignModal} onClose={() => setAssignModal(null)} title={`Assign manager — ${assignModal?.name}`}>
        <form onSubmit={handleAssignManager} className="space-y-3">
          <select required className="input-dark" value={assignMgrId} onChange={(e) => setAssignMgrId(e.target.value)}>
            <option value="">Select manager…</option>
            {managers.map((m) => <option key={m.id} value={m.id}>{m.full_name} ({m.role}) — {m.email}</option>)}
          </select>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setAssignModal(null)} className="btn-secondary">Cancel</button>
            <button type="submit" disabled={busy === 'assign'} className="btn-primary">Assign</button>
          </div>
        </form>
      </Modal>

      {/* Transfer Vehicle Modal */}
      <Modal open={!!transferModal} onClose={() => setTransferModal(null)} title={`Transfer vehicle to ${transferModal?.name}`}>
        <form onSubmit={handleTransferVehicle} className="space-y-3">
          <select required className="input-dark" value={transferVehId} onChange={(e) => setTransferVehId(e.target.value)}>
            <option value="">Select registered vehicle…</option>
            {vehicles.filter((v) => v.assigned_depot_id !== transferModal?.id).map((v) => (
              <option key={v.id} value={v.id}>
                {v.registration_number} — {v.vehicle_type} ({v.max_capacity_tons} MT, currently {v.depot_name || 'Unassigned'})
              </option>
            ))}
          </select>
          <input className="input-dark" value={transferReason} onChange={(e) => setTransferReason(e.target.value)} placeholder="Transfer reason (optional)" />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setTransferModal(null)} className="btn-secondary">Cancel</button>
            <button type="submit" disabled={busy === 'transfer'} className="btn-primary">Transfer vehicle</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
