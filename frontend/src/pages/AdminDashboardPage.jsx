import React, { useEffect, useState } from 'react';
import { Ban, Building2, Check, CheckCircle2, Clock, Eye, FileText, History, KeyRound, Mail, RefreshCw, ShieldCheck, Truck, Users, XCircle } from 'lucide-react';
import { api } from '../api/client';
import { LoadingState } from '../components/EmptyState';
import Modal from '../components/Modal';
import StatusBadge from '../components/StatusBadge';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';

export default function AdminDashboardPage({ onNavigate }) {
  const { user: currentUser, changePassword } = useAuth();
  const toast = useToast();
  const [data, setData] = useState(null);
  const [tab, setTab] = useState('approvals');
  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState('');
  const [approvalDepot, setApprovalDepot] = useState({});

  // Account edit modal (driver or depot)
  const [editTarget, setEditTarget] = useState(null); // { kind: 'driver' | 'depot' | 'user', row }
  const [editForm, setEditForm] = useState({ email: '', full_name: '', new_password: '', role: 'Driver' });

  // Admin self password change modal
  const [pwdOpen, setPwdOpen] = useState(false);
  const [pwdForm, setPwdForm] = useState({ current_password: '', new_password: '', confirm_password: '' });

  // Reject / Suspend reason modal
  const [reasonModal, setReasonModal] = useState(null); // { mode: 'reject' | 'suspend', user }
  const [reasonText, setReasonText] = useState('');
  const [vehDepotChoice, setVehDepotChoice] = useState({});

  const handleChangeOwnPassword = async (e) => {
    e.preventDefault();
    if (pwdForm.new_password.length < 6) {
      toast.error('Password too short', 'Use at least 6 characters.');
      return;
    }
    if (pwdForm.new_password !== pwdForm.confirm_password) {
      toast.error('Passwords do not match', 'Re-enter the same new password in both fields.');
      return;
    }
    setBusyKey('self-pwd');
    try {
      await changePassword(pwdForm.current_password.trim(), pwdForm.new_password);
      toast.success('Password updated', 'Your Administrator password has been changed.');
      setPwdOpen(false);
      setPwdForm({ current_password: '', new_password: '', confirm_password: '' });
    } catch (err) {
      toast.error('Password update failed', err.message);
    } finally {
      setBusyKey('');
    }
  };

  const load = async () => {
    try {
      const res = await api.get('/api/admin/overview');
      setData(res);
      if ((res.pending_requests || []).length === 0 && tab === 'approvals') {
        setTab('drivers');
      }
    } catch (err) {
      toast.error('Failed to load admin console', err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const openEdit = (kind, row) => {
    setEditTarget({ kind, row });
    setEditForm({
      email: row.email || row.contact_email || '',
      full_name: row.full_name || (kind === 'depot' ? `${row.name} Manager` : ''),
      new_password: '',
      role: row.role || (kind === 'depot' ? 'Depot Manager' : 'Driver'),
    });
  };

  const handleSaveAccount = async (e) => {
    e.preventDefault();
    if (!editTarget) return;
    setBusyKey('modal');
    try {
      const payload = {
        email: editForm.email.trim(),
        full_name: editForm.full_name.trim() || undefined,
        new_password: editForm.new_password.trim() || undefined,
      };
      if (editTarget.kind === 'driver') {
        await api.put(`/api/admin/drivers/${editTarget.row.driver_id}/account`, payload);
        toast.success('Driver account saved', `Email set to ${payload.email}.`);
      } else if (editTarget.kind === 'depot') {
        await api.put(`/api/admin/depots/${editTarget.row.depot_id}/account`, payload);
        toast.success('Depot account saved', `Email set to ${payload.email}.`);
      } else {
        await api.put(`/api/admin/users/${editTarget.row.id}/permissions`, {
          email: payload.email,
          role: editForm.role,
          new_password: payload.new_password,
        });
        toast.success('User updated', `Account ${payload.email} saved.`);
      }
      setEditTarget(null);
      await load();
    } catch (err) {
      toast.error('Save failed', err.message);
    } finally {
      setBusyKey('');
    }
  };

  const togglePermission = async (userId, permKey, currentVal) => {
    if (!userId) {
      toast.warning('Create account email first', 'Click "Set email" to link a login before granting permissions.');
      return;
    }
    const key = `perm-${userId}-${permKey}`;
    setBusyKey(key);
    try {
      await api.put(`/api/admin/users/${userId}/permissions`, {
        permissions: { [permKey]: !currentVal },
      });
      toast.success(!currentVal ? 'Permission granted' : 'Permission revoked', permKey.replaceAll('_', ' '));
      await load();
    } catch (err) {
      toast.error('Permission update failed', err.message);
    } finally {
      setBusyKey('');
    }
  };

  const toggleAccess = async (userId, isActive) => {
    if (!userId) {
      toast.warning('No linked login yet', 'Set an email address first to enable or revoke access.');
      return;
    }
    setBusyKey(`access-${userId}`);
    try {
      if (isActive) {
        await api.post(`/api/admin/users/${userId}/revoke`);
        toast.warning('Access revoked', 'User can no longer sign in or call protected APIs.');
      } else {
        await api.post(`/api/admin/users/${userId}/grant`);
        toast.success('Access granted', 'Account re-enabled.');
      }
      await load();
    } catch (err) {
      toast.error('Action blocked', err.message);
    } finally {
      setBusyKey('');
    }
  };

  const handleApproveRequest = async (req) => {
    setBusyKey(`approve-${req.id}`);
    try {
      const chosenDepot = approvalDepot[req.id] || req.requested_depot_id || undefined;
      await api.post(`/api/admin/requests/${req.id}/approve`, {
        role: req.requested_role,
        managed_depot_id: req.requested_role === 'Depot Manager' && chosenDepot ? Number(chosenDepot) : undefined,
      });
      toast.success('Access approved', `${req.email} granted ${req.requested_role} role.`);
      await load();
    } catch (err) {
      toast.error('Approval failed', err.message);
    } finally {
      setBusyKey('');
    }
  };

  const handleRejectRequest = (req) => {
    setReasonText('');
    setReasonModal({ mode: 'reject', user: req });
  };

  const handleSuspendUser = (u) => {
    setReasonText('');
    setReasonModal({ mode: 'suspend', user: u });
  };

  const handleSubmitReason = async (e) => {
    e.preventDefault();
    if (!reasonModal) return;
    const { mode, user } = reasonModal;
    setBusyKey(`reason-${user.id}`);
    try {
      const endpoint =
        mode === 'reject'
          ? `/api/admin/requests/${user.id}/reject`
          : `/api/admin/users/${user.id}/suspend`;
      await api.post(endpoint, {
        rejection_reason: reasonText.trim() || undefined,
        notes: reasonText.trim() || undefined,
      });
      toast.warning(
        mode === 'reject' ? 'Request rejected' : 'Account suspended',
        `${user.email} is now blocked from signing in.`
      );
      setReasonModal(null);
      await load();
    } catch (err) {
      toast.error('Action failed', err.message);
    } finally {
      setBusyKey('');
    }
  };

  const handleVerifyVehicle = async (veh, verification_status) => {
    const notes = window.prompt(
      `${verification_status} note for ${veh.registration_number} (optional):`,
      veh.verification_notes || ''
    );
    if (notes === null) return;
    setBusyKey(`veh-${veh.id}`);
    try {
      const chosenDepot = vehDepotChoice[veh.id];
      await api.put(`/api/admin/vehicles/${veh.id}/verify`, {
        verification_status,
        verification_notes: notes.trim() || undefined,
        assigned_depot_id: chosenDepot ? Number(chosenDepot) : undefined,
      });
      toast.success(`Vehicle ${verification_status}`, veh.registration_number);
      await load();
    } catch (err) {
      toast.error('Verification failed', err.message);
    } finally {
      setBusyKey('');
    }
  };

  const handleVerifyDocument = async (doc, verification_status) => {
    const notes = window.prompt(
      `${verification_status} note for ${doc.document_type} (${doc.vehicle_registration || ''}):`,
      doc.verification_notes || ''
    );
    if (notes === null) return;
    setBusyKey(`doc-${doc.id}`);
    try {
      await api.put(`/api/admin/documents/${doc.id}/verify`, {
        verification_status,
        verification_notes: notes.trim() || undefined,
      });
      toast.success(`Document ${verification_status}`, doc.document_type);
      await load();
    } catch (err) {
      toast.error('Verification failed', err.message);
    } finally {
      setBusyKey('');
    }
  };

  const handleScanExpiry = async () => {
    setBusyKey('scan-expiry');
    try {
      const res = await api.post('/api/documents/check-expiry');
      toast.success('Expiry scan complete', `${res.notifications_created} new alert(s) generated across ${res.checked} document(s).`);
      await load();
    } catch (err) {
      toast.error('Scan failed', err.message);
    } finally {
      setBusyKey('');
    }
  };

  if (loading || !data) return <LoadingState text="Loading admin console…" />;

  const { kpis, permission_catalog, pending_requests = [], drivers, depots, vehicles = [], documents = [], approval_history = [], users, roles } = data;
  const driverPerms = permission_catalog.filter((p) => p.scope === 'driver' || p.scope === 'both');
  const depotPerms = permission_catalog.filter((p) => p.scope === 'depot' || p.scope === 'both');

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-2">
        <div>
          <div className="text-[10.5px] font-mono uppercase tracking-[0.09em] text-[#C2410C] font-semibold">
            Administrator only
          </div>
          <h1 className="text-[20px] font-bold text-[#141413] tracking-[-0.02em]">Admin console</h1>
          <p className="text-xs text-[#6E6B63] mt-0.5">
            Change driver &amp; depot emails, reset passwords, and grant or revoke access and permissions.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button onClick={() => setPwdOpen(true)} className="btn-primary inline-flex items-center gap-1.5">
            <KeyRound className="w-3.5 h-3.5" /> Change my password
          </button>
          <button onClick={() => onNavigate('dashboard')} className="btn-secondary">
            Open operations overview
          </button>
        </div>
      </div>

      {/* KPI ledger strip */}
      <div className="bg-white border border-[#E2DFD7] rounded-md grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 divide-y md:divide-y-0 md:divide-x divide-[#E2DFD7]">
        {[
          { label: 'Pending requests', val: kpis.pending_approvals || 0, tone: (kpis.pending_approvals || 0) > 0 ? 'text-[#B45309]' : '' },
          { label: 'Total users', val: kpis.total_users },
          { label: 'Active logins', val: kpis.active_users, tone: 'text-[#15803D]' },
          { label: 'Revoked', val: kpis.revoked_users, tone: kpis.revoked_users > 0 ? 'text-[#B91C1C]' : '' },
          { label: 'Driver logins', val: `${kpis.driver_accounts} / ${kpis.total_drivers}` },
          { label: 'Depot logins', val: `${kpis.depot_accounts} / ${kpis.total_depots}` },
        ].map((item) => (
          <div key={item.label} className="px-4 py-3.5">
            <div className="text-[11px] font-medium text-[#6E6B63]">{item.label}</div>
            <div className={`text-[21px] font-semibold mt-1 tabular-nums ${item.tone || 'text-[#141413]'}`}>
              {item.val}
            </div>
          </div>
        ))}
      </div>

      {/* Tabs */}
      <div className="inline-flex flex-wrap border border-[#D4D0C5] rounded-md bg-white p-0.5">
        <button
          onClick={() => setTab('approvals')}
          className={`px-3 py-1.5 rounded-[4px] text-xs font-medium inline-flex items-center gap-1.5 ${
            tab === 'approvals' ? 'bg-[#141413] text-white' : 'text-[#5D5B55] hover:text-[#141413]'
          }`}
        >
          <Clock className="w-3.5 h-3.5" /> Approvals
          {pending_requests.length > 0 && (
            <span className="px-1.5 py-[1px] rounded-[3px] text-[10px] font-bold bg-[#B45309] text-white tabular-nums">
              {pending_requests.length}
            </span>
          )}
        </button>
        <button
          onClick={() => setTab('drivers')}
          className={`px-3 py-1.5 rounded-[4px] text-xs font-medium inline-flex items-center gap-1.5 ${
            tab === 'drivers' ? 'bg-[#141413] text-white' : 'text-[#5D5B55] hover:text-[#141413]'
          }`}
        >
          <Truck className="w-3.5 h-3.5" /> Driver accounts ({drivers.length})
        </button>
        <button
          onClick={() => setTab('depots')}
          className={`px-3 py-1.5 rounded-[4px] text-xs font-medium inline-flex items-center gap-1.5 ${
            tab === 'depots' ? 'bg-[#141413] text-white' : 'text-[#5D5B55] hover:text-[#141413]'
          }`}
        >
          <Building2 className="w-3.5 h-3.5" /> Depot accounts ({depots.length})
        </button>
        <button
          onClick={() => setTab('vehicles')}
          className={`px-3 py-1.5 rounded-[4px] text-xs font-medium inline-flex items-center gap-1.5 ${
            tab === 'vehicles' ? 'bg-[#141413] text-white' : 'text-[#5D5B55] hover:text-[#141413]'
          }`}
        >
          <Truck className="w-3.5 h-3.5" /> Vehicles ({vehicles.length})
          {(kpis.pending_vehicles || 0) > 0 && (
            <span className="px-1.5 py-[1px] rounded-[3px] text-[10px] font-bold bg-[#B45309] text-white tabular-nums">
              {kpis.pending_vehicles}
            </span>
          )}
        </button>
        <button
          onClick={() => setTab('documents')}
          className={`px-3 py-1.5 rounded-[4px] text-xs font-medium inline-flex items-center gap-1.5 ${
            tab === 'documents' ? 'bg-[#141413] text-white' : 'text-[#5D5B55] hover:text-[#141413]'
          }`}
        >
          <FileText className="w-3.5 h-3.5" /> Documents ({documents.length})
          {((kpis.pending_documents || 0) + (kpis.expired_documents || 0)) > 0 && (
            <span className="px-1.5 py-[1px] rounded-[3px] text-[10px] font-bold bg-[#B91C1C] text-white tabular-nums">
              {(kpis.pending_documents || 0) + (kpis.expired_documents || 0)}
            </span>
          )}
        </button>
        <button
          onClick={() => setTab('history')}
          className={`px-3 py-1.5 rounded-[4px] text-xs font-medium inline-flex items-center gap-1.5 ${
            tab === 'history' ? 'bg-[#141413] text-white' : 'text-[#5D5B55] hover:text-[#141413]'
          }`}
        >
          <History className="w-3.5 h-3.5" /> History ({approval_history.length})
        </button>
        <button
          onClick={() => setTab('users')}
          className={`px-3 py-1.5 rounded-[4px] text-xs font-medium inline-flex items-center gap-1.5 ${
            tab === 'users' ? 'bg-[#141413] text-white' : 'text-[#5D5B55] hover:text-[#141413]'
          }`}
        >
          <Users className="w-3.5 h-3.5" /> All users ({users.length})
        </button>
      </div>

      {/* Pending Approvals Tab */}
      {tab === 'approvals' && (
        <div className="card divide-y divide-[#E2DFD7] overflow-hidden">
          {pending_requests.length === 0 ? (
            <div className="p-10 text-center text-xs text-[#6E6B63]">
              No pending role approval requests right now. New <b>Driver</b>, <b>Manager (Depot)</b>, or <b>Logistics Manager</b> signups will appear here.
            </div>
          ) : (
            pending_requests.map((req) => (
              <div key={req.id} className="p-4 flex flex-col md:flex-row md:items-center md:justify-between gap-3 bg-[#FFFBEB]/50">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-semibold text-[13.5px] text-[#141413]">{req.full_name}</span>
                    <StatusBadge status="Pending" />
                    <span className="text-[11px] font-mono bg-[#FEF3C7] text-[#92400E] px-2 py-0.5 rounded-[3px] font-semibold">
                      Requested: {req.requested_role}
                    </span>
                  </div>
                  <div className="text-xs text-[#5D5B55] mt-1 font-mono">{req.email}{req.phone ? ` · ${req.phone}` : ''}</div>
                  <div className="text-[11px] text-[#8A877F] mt-0.5">
                    Registered: {req.created_at ? new Date(req.created_at).toLocaleString() : '—'}
                  </div>
                  {req.requested_role === 'Driver' && (req.driver_license_number || req.driver_vehicle) && (
                    <div className="mt-2 p-2.5 rounded border border-[#E2DFD7] bg-white text-[11px] space-y-1">
                      {req.driver_license_number && (
                        <div>
                          <b>Licence:</b> <span className="font-mono">{req.driver_license_number}</span>
                          {req.driver_license_expiry ? ` (exp. ${req.driver_license_expiry})` : ''}
                          {req.driver_experience_years != null ? ` · ${req.driver_experience_years} yrs exp.` : ''}
                          {req.driver_emergency_contact ? ` · Emergency: ${req.driver_emergency_contact}` : ''}
                        </div>
                      )}
                      {req.driver_vehicle && (
                        <div>
                          <b>Vehicle:</b> <span className="font-mono">{req.driver_vehicle.registration_number}</span> — {req.driver_vehicle.vehicle_type}, <b>{req.driver_vehicle.max_capacity_tons} MT</b>
                          {req.driver_vehicle.manufacturer ? ` (${req.driver_vehicle.manufacturer} ${req.driver_vehicle.model || ''})` : ''}
                          {' · '}<StatusBadge status={req.driver_vehicle.verification_status || 'Pending'} />
                        </div>
                      )}
                    </div>
                  )}
                  {req.requested_role === 'Depot Manager' && (
                    <div className="mt-2 flex items-center gap-2">
                      <span className="text-[11px] text-[#6E6B63]">Assign depot:</span>
                      <select
                        className="input-dark py-1 text-xs w-56"
                        value={approvalDepot[req.id] ?? req.requested_depot_id ?? ''}
                        onChange={(e) => setApprovalDepot((prev) => ({ ...prev, [req.id]: e.target.value }))}
                      >
                        <option value="">Select depot…</option>
                        {depots.map((dep) => (
                          <option key={dep.depot_id} value={dep.depot_id}>
                            {dep.code} — {dep.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    disabled={busyKey === `reject-${req.id}`}
                    onClick={() => handleRejectRequest(req)}
                    className="btn-danger py-1.5 px-3 text-[11.5px]"
                  >
                    <XCircle className="w-3.5 h-3.5" /> Reject
                  </button>
                  <button
                    disabled={busyKey === `approve-${req.id}`}
                    onClick={() => handleApproveRequest(req)}
                    className="btn-success py-1.5 px-3 text-[11.5px]"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" /> Approve {req.requested_role}
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* Driver Accounts Tab */}
      {tab === 'drivers' && (
        <div className="card divide-y divide-[#E2DFD7] overflow-hidden">
          {drivers.map((d) => (
            <div key={d.driver_id} className="p-4 space-y-3 hover:bg-[#FAF9F6]/70">
              <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-semibold text-[13.5px] text-[#141413]">{d.full_name}</span>
                    <span className="font-mono text-[11px] text-[#6E6B63]">{d.code}</span>
                    {d.assigned_vehicle_reg && (
                      <span className="font-mono text-[11px] bg-[#EFECE5] px-1.5 py-0.5 rounded-[3px] text-[#141413]">
                        {d.assigned_vehicle_reg}
                      </span>
                    )}
                    <StatusBadge status={d.has_login ? (d.is_active ? 'Active' : 'Cancelled') : 'Pending'} />
                  </div>
                  <div className="text-xs text-[#5D5B55] mt-1 font-mono flex items-center gap-1.5">
                    <Mail className="w-3.5 h-3.5 text-[#8A877F]" />
                    {d.email || <span className="text-[#B45309] font-sans">No login email assigned yet</span>}
                    {d.has_login && !d.is_active && (
                      <span className="ml-2 text-[#B91C1C] font-sans font-semibold">Access revoked</span>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button onClick={() => openEdit('driver', d)} className="btn-secondary py-1.5 px-2.5 text-[11.5px]">
                    <KeyRound className="w-3.5 h-3.5" />
                    {d.has_login ? 'Edit email / pwd' : 'Set login email'}
                  </button>
                  {d.has_login && (
                    <button
                      disabled={busyKey === `access-${d.user_id}`}
                      onClick={() => toggleAccess(d.user_id, d.is_active)}
                      className={d.is_active ? 'btn-danger py-1.5 px-2.5 text-[11.5px]' : 'btn-success py-1.5 px-2.5 text-[11.5px]'}
                    >
                      {d.is_active ? <Ban className="w-3.5 h-3.5" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                      {d.is_active ? 'Revoke' : 'Grant access'}
                    </button>
                  )}
                </div>
              </div>

              {/* Granular Driver Permissions */}
              <div className="flex flex-wrap gap-1.5 pt-1">
                {driverPerms.map((p) => {
                  const granted = !!d.permissions?.[p.key];
                  return (
                    <button
                      key={p.key}
                      type="button"
                      disabled={busyKey === `perm-${d.user_id}-${p.key}`}
                      onClick={() => togglePermission(d.user_id, p.key, granted)}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[4px] text-[11px] font-medium border transition-colors ${
                        granted
                          ? 'bg-[#F0FDF4] border-[#BBF7D0] text-[#166534] hover:bg-[#DCFCE7]'
                          : 'bg-[#FAF9F6] border-[#E2DFD7] text-[#6E6B63] hover:border-[#CBC6BA]'
                      }`}
                      title={d.has_login ? 'Click to grant/revoke permission' : 'Set login email first'}
                    >
                      <span className={`w-1.5 h-1.5 rounded-full ${granted ? 'bg-[#15803D]' : 'bg-[#B8B2A6]'}`} />
                      {p.label}
                      {granted && <Check className="w-3 h-3" />}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Depot Accounts Tab */}
      {tab === 'depots' && (
        <div className="card divide-y divide-[#E2DFD7] overflow-hidden">
          {depots.map((dep) => (
            <div key={dep.depot_id} className="p-4 space-y-3 hover:bg-[#FAF9F6]/70">
              <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-semibold text-[13.5px] text-[#141413]">{dep.name}</span>
                    <span className="font-mono text-[11px] text-[#6E6B63]">{dep.code}</span>
                    <span className="text-[11px] text-[#6E6B63]">{dep.assigned_trucks_count} trucks</span>
                    <StatusBadge status={dep.has_login ? (dep.is_active ? 'Active' : 'Cancelled') : 'Pending'} />
                  </div>
                  <div className="text-xs text-[#5D5B55] mt-1 font-mono flex items-center gap-1.5">
                    <Mail className="w-3.5 h-3.5 text-[#8A877F]" />
                    {dep.email || dep.contact_email || <span className="text-[#B45309] font-sans">No depot email set</span>}
                    {dep.has_login && !dep.is_active && (
                      <span className="ml-2 text-[#B91C1C] font-sans font-semibold">Access revoked</span>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button onClick={() => openEdit('depot', dep)} className="btn-secondary py-1.5 px-2.5 text-[11.5px]">
                    <KeyRound className="w-3.5 h-3.5" />
                    {dep.has_login ? 'Edit email / pwd' : 'Create depot login'}
                  </button>
                  {dep.has_login && (
                    <button
                      disabled={busyKey === `access-${dep.user_id}`}
                      onClick={() => toggleAccess(dep.user_id, dep.is_active)}
                      className={dep.is_active ? 'btn-danger py-1.5 px-2.5 text-[11.5px]' : 'btn-success py-1.5 px-2.5 text-[11.5px]'}
                    >
                      {dep.is_active ? <Ban className="w-3.5 h-3.5" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                      {dep.is_active ? 'Revoke' : 'Grant access'}
                    </button>
                  )}
                </div>
              </div>

              {/* Granular Depot Permissions */}
              <div className="flex flex-wrap gap-1.5 pt-1">
                {depotPerms.map((p) => {
                  const granted = !!dep.permissions?.[p.key];
                  return (
                    <button
                      key={p.key}
                      type="button"
                      disabled={busyKey === `perm-${dep.user_id}-${p.key}`}
                      onClick={() => togglePermission(dep.user_id, p.key, granted)}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[4px] text-[11px] font-medium border transition-colors ${
                        granted
                          ? 'bg-[#F0FDF4] border-[#BBF7D0] text-[#166534] hover:bg-[#DCFCE7]'
                          : 'bg-[#FAF9F6] border-[#E2DFD7] text-[#6E6B63] hover:border-[#CBC6BA]'
                      }`}
                    >
                      <span className={`w-1.5 h-1.5 rounded-full ${granted ? 'bg-[#15803D]' : 'bg-[#B8B2A6]'}`} />
                      {p.label}
                      {granted && <Check className="w-3 h-3" />}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Vehicle Verification Tab */}
      {tab === 'vehicles' && (
        <div className="card overflow-hidden">
          <div className="px-4 py-3 border-b border-[#E2DFD7] bg-[#FAF9F6] text-[12px] text-[#5D5B55]">
            Vehicle verification is tracked separately from account approval. Only <b>Verified</b> vehicles assigned to a depot participate in route optimization.
          </div>
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr>
                  <th className="table-head">Vehicle</th>
                  <th className="table-head">Specs</th>
                  <th className="table-head">Driver</th>
                  <th className="table-head">Depot</th>
                  <th className="table-head">Docs</th>
                  <th className="table-head">Verification</th>
                  <th className="table-head text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {vehicles.length === 0 ? (
                  <tr><td colSpan={7} className="table-cell text-center text-[#8A877F] py-8">No vehicles registered yet.</td></tr>
                ) : vehicles.map((v) => (
                  <tr key={v.id} className="hover:bg-[#FAF9F6]">
                    <td className="table-cell">
                      <div className="font-mono font-semibold text-xs">{v.registration_number}</div>
                      <div className="text-[11px] text-[#6E6B63]">{v.vehicle_type} · {v.ownership_type}</div>
                    </td>
                    <td className="table-cell text-[11px]">
                      <div className="font-mono font-semibold">{v.max_capacity_tons} MT{v.num_axles ? ` · ${v.num_axles} axles` : ''}</div>
                      <div className="text-[#6E6B63]">
                        {v.manufacturer || '—'} {v.model || ''}{v.manufacturing_year ? ` (${v.manufacturing_year})` : ''}
                      </div>
                      {(v.length_m || v.width_m || v.height_m) && (
                        <div className="text-[#8A877F] font-mono">
                          {v.length_m || '–'}×{v.width_m || '–'}×{v.height_m || '–'} m
                        </div>
                      )}
                    </td>
                    <td className="table-cell text-xs">{v.driver_name || '—'}</td>
                    <td className="table-cell">
                      <select
                        className="input-dark py-1 text-[11px] w-40"
                        value={vehDepotChoice[v.id] ?? v.assigned_depot_id ?? ''}
                        onChange={(e) => setVehDepotChoice((prev) => ({ ...prev, [v.id]: e.target.value }))}
                      >
                        <option value="">Unassigned</option>
                        {depots.map((d) => <option key={d.depot_id} value={d.depot_id}>{d.code} — {d.name}</option>)}
                      </select>
                    </td>
                    <td className="table-cell text-[11px]">
                      <div>{v.document_count || 0} file(s)</div>
                      {v.expired_doc_count > 0 && <span className="text-[#B91C1C] font-semibold">{v.expired_doc_count} expired</span>}
                      {v.expiring_doc_count > 0 && <span className="text-[#B45309] ml-1">{v.expiring_doc_count} expiring</span>}
                    </td>
                    <td className="table-cell">
                      <StatusBadge status={v.verification_status || 'Pending'} />
                      {v.verification_notes && <div className="text-[10px] text-[#6E6B63] mt-0.5 max-w-[140px] truncate">{v.verification_notes}</div>}
                    </td>
                    <td className="table-cell text-right">
                      <div className="inline-flex gap-1.5">
                        <button
                          disabled={busyKey === `veh-${v.id}`}
                          onClick={() => handleVerifyVehicle(v, 'Verified')}
                          className="btn-success py-1 px-2 text-[11px]"
                        >
                          Verify
                        </button>
                        <button
                          disabled={busyKey === `veh-${v.id}`}
                          onClick={() => handleVerifyVehicle(v, 'Rejected')}
                          className="btn-danger py-1 px-2 text-[11px]"
                        >
                          Reject
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Document Verification Tab */}
      {tab === 'documents' && (
        <div className="card overflow-hidden">
          <div className="px-4 py-3 border-b border-[#E2DFD7] bg-[#FAF9F6] flex items-center justify-between gap-2">
            <span className="text-[12px] text-[#5D5B55]">
              Private vehicle documents served strictly through authenticated RBAC endpoints.
            </span>
            <button onClick={handleScanExpiry} disabled={busyKey === 'scan-expiry'} className="btn-secondary py-1 px-2.5 text-[11px]">
              <RefreshCw className="w-3 h-3" /> Check expiry alerts
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr>
                  <th className="table-head">Vehicle / Driver</th>
                  <th className="table-head">Document</th>
                  <th className="table-head">Expiry</th>
                  <th className="table-head">Status</th>
                  <th className="table-head text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {documents.length === 0 ? (
                  <tr><td colSpan={5} className="table-cell text-center text-[#8A877F] py-8">No documents uploaded yet.</td></tr>
                ) : documents.map((doc) => (
                  <tr key={doc.id} className="hover:bg-[#FAF9F6]">
                    <td className="table-cell text-xs">
                      <div className="font-mono font-semibold">{doc.vehicle_registration}</div>
                      <div className="text-[#6E6B63]">{doc.driver_name || '—'}</div>
                    </td>
                    <td className="table-cell text-xs">
                      <div className="font-medium">{doc.document_type}</div>
                      <div className="text-[10.5px] text-[#8A877F]">{doc.file_name} ({(doc.file_size_bytes / 1024).toFixed(1)} KB)</div>
                    </td>
                    <td className="table-cell text-xs">
                      <div>{doc.expiry_date || '—'}</div>
                      {doc.expiry_status === 'expired' && <StatusBadge status="expired" className="mt-0.5" />}
                      {doc.expiry_status === 'expiring_soon' && <StatusBadge status="expiring_soon" className="mt-0.5" />}
                    </td>
                    <td className="table-cell"><StatusBadge status={doc.verification_status} /></td>
                    <td className="table-cell text-right">
                      <div className="inline-flex gap-1.5">
                        <button
                          onClick={() => api.openPrivateFile(`/api/documents/${doc.id}/file`, doc.file_name).catch((e) => toast.error('Preview failed', e.message))}
                          className="btn-secondary py-1 px-2 text-[11px]"
                        >
                          <Eye className="w-3 h-3" /> View
                        </button>
                        <button disabled={busyKey === `doc-${doc.id}`} onClick={() => handleVerifyDocument(doc, 'Verified')} className="btn-success py-1 px-2 text-[11px]">
                          Verify
                        </button>
                        <button disabled={busyKey === `doc-${doc.id}`} onClick={() => handleVerifyDocument(doc, 'Rejected')} className="btn-danger py-1 px-2 text-[11px]">
                          Reject
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Approval History Audit Tab */}
      {tab === 'history' && (
        <div className="card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr>
                  <th className="table-head">When</th>
                  <th className="table-head">Applicant</th>
                  <th className="table-head">Action</th>
                  <th className="table-head">Transition</th>
                  <th className="table-head">Role</th>
                  <th className="table-head">Actor</th>
                  <th className="table-head">Reason / Notes</th>
                </tr>
              </thead>
              <tbody>
                {approval_history.length === 0 ? (
                  <tr><td colSpan={7} className="table-cell text-center text-[#8A877F] py-8">No approval history recorded yet.</td></tr>
                ) : approval_history.map((h) => (
                  <tr key={h.id} className="hover:bg-[#FAF9F6]">
                    <td className="table-cell text-[11px] font-mono whitespace-nowrap">
                      {h.created_at ? new Date(h.created_at).toLocaleString() : '—'}
                    </td>
                    <td className="table-cell text-xs">
                      <div className="font-medium">{h.user_name || '—'}</div>
                      <div className="font-mono text-[10.5px] text-[#6E6B63]">{h.user_email}</div>
                    </td>
                    <td className="table-cell"><StatusBadge status={h.new_status} /></td>
                    <td className="table-cell text-[11px] font-mono">{h.previous_status || 'New'} → {h.new_status}</td>
                    <td className="table-cell text-xs">{h.assigned_role || h.requested_role || '—'}</td>
                    <td className="table-cell text-[11px] font-mono">{h.actor_email}</td>
                    <td className="table-cell text-xs text-[#5D5B55] max-w-xs">{h.reason || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* All Users Tab */}
      {tab === 'users' && (
        <div className="card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr>
                  <th className="table-head">Name</th>
                  <th className="table-head">Email</th>
                  <th className="table-head">Role</th>
                  <th className="table-head">Scope</th>
                  <th className="table-head">Access</th>
                  <th className="table-head text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {users.map((u) => {
                  const isSelf = u.id === currentUser?.id;
                  return (
                    <tr key={u.id} className="hover:bg-[#FAF9F6]">
                      <td className="table-cell font-medium text-[#141413]">
                        {u.full_name} {isSelf && <span className="text-[10px] font-mono text-[#8A877F]">(you)</span>}
                      </td>
                      <td className="table-cell font-mono text-[11.5px]">{u.email}</td>
                      <td className="table-cell"><StatusBadge status={u.role === 'Administrator' ? 'Critical' : 'Medium'} className="!hidden" /><span className="text-xs font-medium text-[#4F4D47]">{u.role}</span></td>
                      <td className="table-cell text-xs text-[#6E6B63]">
                        {u.managed_depot_name ? `Depot: ${u.managed_depot_name}` : u.driver_id ? 'Driver profile' : 'System'}
                      </td>
                      <td className="table-cell">
                        <StatusBadge status={u.approval_status || (u.is_active ? 'Approved' : 'Suspended')} />
                      </td>
                      <td className="table-cell text-right">
                        <div className="inline-flex gap-1.5">
                          <button onClick={() => openEdit('user', u)} className="btn-secondary py-1 px-2 text-[11px]">
                            Edit
                          </button>
                          {!isSelf && u.is_active && (
                            <button
                              onClick={() => handleSuspendUser(u)}
                              className="btn-danger py-1 px-2 text-[11px]"
                            >
                              Suspend
                            </button>
                          )}
                          {!isSelf && !u.is_active && (
                            <button
                              onClick={() => toggleAccess(u.id, u.is_active)}
                              className="btn-success py-1 px-2 text-[11px]"
                            >
                              Activate
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Edit Account / Email Modal */}
      <Modal
        open={!!editTarget}
        onClose={() => setEditTarget(null)}
        title={
          editTarget?.kind === 'driver'
            ? `Driver login — ${editTarget.row.full_name} (${editTarget.row.code})`
            : editTarget?.kind === 'depot'
            ? `Depot login — ${editTarget.row.name} (${editTarget.row.code})`
            : `Edit user — ${editTarget?.row?.email}`
        }
      >
        <form onSubmit={handleSaveAccount} className="space-y-3.5">
          <div>
            <label className="text-[11px] font-medium text-[#5D5B55] block mb-1">Email address</label>
            <input
              required
              type="email"
              className="input-dark font-mono"
              value={editForm.email}
              onChange={(e) => setEditForm({ ...editForm, email: e.target.value })}
              placeholder="name@margvia.local"
            />
          </div>
          {editTarget?.kind !== 'user' && (
            <div>
              <label className="text-[11px] font-medium text-[#5D5B55] block mb-1">Display name</label>
              <input
                className="input-dark"
                value={editForm.full_name}
                onChange={(e) => setEditForm({ ...editForm, full_name: e.target.value })}
              />
            </div>
          )}
          {editTarget?.kind === 'user' && (
            <div>
              <label className="text-[11px] font-medium text-[#5D5B55] block mb-1">Role</label>
              <select
                className="input-dark"
                value={editForm.role}
                onChange={(e) => setEditForm({ ...editForm, role: e.target.value })}
              >
                {roles.map((r) => (
                  <option key={r} value={r}>{r}</option>
                ))}
              </select>
            </div>
          )}
          <div>
            <label className="text-[11px] font-medium text-[#5D5B55] block mb-1">
              {editTarget?.row?.has_login || editTarget?.kind === 'user' ? 'New password (optional)' : 'Initial password (optional)'}
            </label>
            <input
              type="password"
              minLength={6}
              className="input-dark"
              value={editForm.new_password}
              onChange={(e) => setEditForm({ ...editForm, new_password: e.target.value })}
              placeholder="Leave blank to keep existing"
            />
          </div>
          <div className="bg-[#FAF9F6] border border-[#E2DFD7] rounded px-3 py-2 text-[11px] text-[#5D5B55] flex items-start gap-2">
            <ShieldCheck className="w-4 h-4 text-[#15803D] shrink-0 mt-0.5" />
            <span>
              Changes are enforced immediately by the API on the next request. Revoked accounts cannot sign in or use existing tokens.
            </span>
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <button type="button" onClick={() => setEditTarget(null)} className="btn-secondary">Cancel</button>
            <button type="submit" disabled={busyKey === 'modal'} className="btn-primary">
              {busyKey === 'modal' ? 'Saving…' : 'Save account'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Admin Change Own Password Modal */}
      <Modal
        open={pwdOpen}
        onClose={() => setPwdOpen(false)}
        title="Change Administrator Password"
      >
        <form onSubmit={handleChangeOwnPassword} className="space-y-3.5">
          <div>
            <label className="text-[11px] font-medium text-[#5D5B55] block mb-1">
              Current password (optional for Administrator)
            </label>
            <input
              type="password"
              className="input-dark"
              value={pwdForm.current_password}
              onChange={(e) => setPwdForm({ ...pwdForm, current_password: e.target.value })}
              placeholder="Leave blank if you don't want to re-enter"
            />
          </div>
          <div>
            <label className="text-[11px] font-medium text-[#5D5B55] block mb-1">New password</label>
            <input
              required
              minLength={6}
              type="password"
              className="input-dark"
              value={pwdForm.new_password}
              onChange={(e) => setPwdForm({ ...pwdForm, new_password: e.target.value })}
              placeholder="At least 6 characters"
            />
          </div>
          <div>
            <label className="text-[11px] font-medium text-[#5D5B55] block mb-1">Confirm new password</label>
            <input
              required
              minLength={6}
              type="password"
              className="input-dark"
              value={pwdForm.confirm_password}
              onChange={(e) => setPwdForm({ ...pwdForm, confirm_password: e.target.value })}
              placeholder="Re-enter new password"
            />
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <button type="button" onClick={() => setPwdOpen(false)} className="btn-secondary">Cancel</button>
            <button type="submit" disabled={busyKey === 'self-pwd'} className="btn-primary">
              {busyKey === 'self-pwd' ? 'Updating…' : 'Update password'}
            </button>
          </div>
        </form>
      </Modal>
      {/* Reject / Suspend Reason Modal */}
      <Modal
        open={!!reasonModal}
        onClose={() => setReasonModal(null)}
        title={
          reasonModal?.mode === 'reject'
            ? `Reject registration — ${reasonModal?.user?.full_name}`
            : `Suspend account — ${reasonModal?.user?.full_name}`
        }
      >
        <form onSubmit={handleSubmitReason} className="space-y-3.5">
          <div className="text-xs text-[#5D5B55]">
            <b>{reasonModal?.user?.email}</b> will be immediately blocked from logging in or calling protected APIs.
          </div>
          <div>
            <label className="text-[11px] font-medium text-[#5D5B55] block mb-1">
              {reasonModal?.mode === 'reject' ? 'Rejection reason (optional)' : 'Suspension reason (optional)'}
            </label>
            <textarea
              rows={3}
              className="input-dark"
              value={reasonText}
              onChange={(e) => setReasonText(e.target.value)}
              placeholder="Explain clearly so the applicant knows why…"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setReasonModal(null)} className="btn-secondary">Cancel</button>
            <button type="submit" disabled={busyKey.startsWith('reason-')} className="btn-danger">
              {reasonModal?.mode === 'reject' ? 'Confirm reject' : 'Confirm suspend'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
