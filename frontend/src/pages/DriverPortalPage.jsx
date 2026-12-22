import React, { useEffect, useState } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  CheckCircle2,
  Eye,
  FileText,
  MapPin,
  Navigation,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Truck,
  Upload,
  User,
} from 'lucide-react';
import { api } from '../api/client';
import { LoadingState } from '../components/EmptyState';
import StatusBadge from '../components/StatusBadge';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';

const VEHICLE_TYPES = [
  'Standard truck',
  'Heavy-duty truck',
  'Low-bed trailer',
  'High-bed trailer',
  'Flatbed trailer',
  'Container truck',
  'Multi-axle trailer',
  'Other',
];

const DOC_TYPES = ['RC', 'Insurance', 'FC', 'Permit', 'PUC', 'Driving Licence', 'Other'];

const DRIVER_PERM_LABELS = {
  view_routes: 'View routes',
  update_delivery_status: 'Update deliveries',
  share_gps: 'Share GPS',
  report_breakdown: 'Report breakdown',
  view_cargo: 'View cargo',
};

export default function DriverPortalPage({ onRefreshAll }) {
  const { user } = useAuth();
  const toast = useToast();
  const [tab, setTab] = useState('overview');
  const [info, setInfo] = useState(null);
  const [deliveries, setDeliveries] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  // Vehicle form state
  const [vehForm, setVehForm] = useState({
    registration_number: '',
    vehicle_type: 'High-bed trailer',
    manufacturer: '',
    model: '',
    manufacturing_year: '',
    max_capacity_tons: '',
    num_axles: '',
    length_m: '',
    width_m: '',
    height_m: '',
    ownership_type: 'Owned',
  });

  // Document upload state
  const [docType, setDocType] = useState('RC');
  const [docExpiry, setDocExpiry] = useState('');
  const [docFile, setDocFile] = useState(null);
  const [replaceId, setReplaceId] = useState(null);

  const load = async () => {
    setError('');
    try {
      const [myData, ds] = await Promise.all([
        api.get('/api/documents/my'),
        api.get('/api/deliveries'),
      ]);
      setInfo(myData);
      setDeliveries(ds || []);
      if (myData?.vehicle) {
        const v = myData.vehicle;
        setVehForm({
          registration_number: v.registration_number || '',
          vehicle_type: v.vehicle_type || 'High-bed trailer',
          manufacturer: v.manufacturer || '',
          model: v.model || '',
          manufacturing_year: v.manufacturing_year || '',
          max_capacity_tons: v.max_capacity_tons || '',
          num_axles: v.num_axles || '',
          length_m: v.length_m || '',
          width_m: v.width_m || '',
          height_m: v.height_m || '',
          ownership_type: v.ownership_type || 'Owned',
        });
      }
    } catch (err) {
      setError(err.message || 'Could not load driver dashboard.');
      toast.error('Driver dashboard error', err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  if (loading) return <LoadingState text="Loading driver dashboard…" />;

  if (error) {
    return (
      <div className="card p-8 text-center space-y-3 max-w-md mx-auto">
        <div className="text-sm font-semibold text-[#B91C1C]">Could not load driver dashboard</div>
        <div className="text-xs text-[#6E6B63]">{error}</div>
        <button onClick={load} className="btn-primary">
          <RefreshCw className="w-3.5 h-3.5" /> Retry
        </button>
      </div>
    );
  }

  const profile = info?.profile;
  const myTruck = info?.vehicle || null;
  const docs = info?.documents || [];
  const alerts = info?.alerts || [];
  const myDeliveries = myTruck
    ? deliveries.filter((d) => d.vehicle_id === myTruck.id)
    : [];
  const activeCount = myDeliveries.filter((d) => d.status !== 'Delivered' && d.status !== 'Cancelled').length;
  const completedCount = myDeliveries.filter((d) => d.status === 'Delivered').length;
  const grantedPerms = Object.entries(DRIVER_PERM_LABELS)
    .filter(([k]) => user?.permissions?.[k])
    .map(([, label]) => label);

  const handleSaveVehicle = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api.post('/api/documents/my/vehicle', {
        registration_number: vehForm.registration_number.trim().toUpperCase(),
        vehicle_type: vehForm.vehicle_type,
        manufacturer: vehForm.manufacturer.trim() || undefined,
        model: vehForm.model.trim() || undefined,
        manufacturing_year: vehForm.manufacturing_year ? Number(vehForm.manufacturing_year) : undefined,
        max_capacity_tons: Number(vehForm.max_capacity_tons),
        num_axles: vehForm.num_axles ? Number(vehForm.num_axles) : undefined,
        length_m: vehForm.length_m ? Number(vehForm.length_m) : undefined,
        width_m: vehForm.width_m ? Number(vehForm.width_m) : undefined,
        height_m: vehForm.height_m ? Number(vehForm.height_m) : undefined,
        ownership_type: vehForm.ownership_type,
      });
      toast.success('Vehicle saved', 'Submitted for Administrator verification.');
      await load();
      onRefreshAll?.();
    } catch (err) {
      toast.error('Save failed', err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleUploadDoc = async (e) => {
    e.preventDefault();
    if (!myTruck) {
      toast.warning('Add vehicle first', 'Save your vehicle details before uploading documents.');
      return;
    }
    if (!docFile) {
      toast.error('Select a file', 'Choose a PDF, JPG, PNG, or WEBP file (max 5 MB).');
      return;
    }
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append('vehicle_id', String(myTruck.id));
      fd.append('document_type', docType);
      if (docExpiry) fd.append('expiry_date', docExpiry);
      if (replaceId) fd.append('replace_id', String(replaceId));
      fd.append('file', docFile);
      await api.uploadForm('/api/documents/upload', fd);
      toast.success(replaceId ? 'Document replaced' : 'Document uploaded', `${docType} sent for Admin verification.`);
      setDocFile(null);
      setDocExpiry('');
      setReplaceId(null);
      await load();
    } catch (err) {
      toast.error('Upload failed', err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteDoc = async (docId) => {
    if (!window.confirm('Delete this document?')) return;
    try {
      await api.del(`/api/documents/${docId}`);
      toast.success('Document removed');
      await load();
    } catch (err) {
      toast.error('Delete failed', err.message);
    }
  };

  const handleReportBreakdown = async () => {
    if (!myTruck || !window.confirm(`Report breakdown for ${myTruck.registration_number}?`)) return;
    setBusy(true);
    try {
      await api.post('/api/emergency/breakdown', {
        vehicle_id: myTruck.id,
        severity: 'Critical',
        reason: 'Driver reported mechanical fault',
        reported_by_source: 'driver',
      });
      toast.emergency('Breakdown reported', 'Dispatch notified.');
      await load();
      onRefreshAll?.();
    } catch (err) {
      toast.error('Failed to report', err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateDelivery = async (d, status) => {
    try {
      await api.put(`/api/deliveries/${d.id}/status`, {
        status,
        delivered_tons: status === 'Delivered' ? d.quantity_tons : undefined,
        customer_confirmed: status === 'Delivered',
      });
      toast.success(`Marked ${status}`);
      await load();
      onRefreshAll?.();
    } catch (err) {
      toast.error('Update failed', err.message);
    }
  };

  const handleShareLocation = async () => {
    if (!myTruck) return;
    try {
      await api.post('/api/tracking/location', {
        vehicle_id: myTruck.id,
        latitude: Number(myTruck.latitude) + 0.002,
        longitude: Number(myTruck.longitude) + 0.002,
        speed_kmh: myTruck.status === 'Breakdown' ? 0 : 40,
        source: 'driver_app',
      });
      toast.success('Location updated');
      await load();
    } catch (err) {
      toast.error('Share failed', err.message);
    }
  };

  return (
    <div className="max-w-4xl mx-auto space-y-4">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-2">
        <div>
          <div className="text-[10.5px] font-mono uppercase tracking-[0.09em] text-[#B45309] font-semibold">
            Driver dashboard
          </div>
          <h1 className="text-[20px] font-bold text-[#141413] tracking-[-0.02em]">
            Welcome, {user?.full_name}
          </h1>
          <p className="text-xs text-[#6E6B63] mt-0.5">{user?.email}</p>
        </div>
        <div className="flex items-center gap-2">
          <StatusBadge status={user?.approval_status || 'Approved'} />
          <button onClick={load} className="btn-secondary">
            <RefreshCw className="w-3.5 h-3.5" /> Refresh
          </button>
        </div>
      </div>

      {/* Document expiry alerts */}
      {alerts.length > 0 && (
        <div className="space-y-2">
          {alerts.map((a, i) => (
            <div
              key={i}
              className={`p-3 rounded-md border text-xs flex items-center justify-between gap-2 ${
                a.level === 'critical'
                  ? 'bg-[#FEE2E2]/80 border-[#FECACA] text-[#991B1B]'
                  : 'bg-[#FFFBEB] border-[#FDE68A] text-[#92400E]'
              }`}
            >
              <span className="flex items-center gap-2 font-medium">
                <AlertTriangle className="w-4 h-4 shrink-0" /> {a.label} ({a.date})
              </span>
              <button onClick={() => setTab('documents')} className="underline text-[11px] font-semibold">
                Update document
              </button>
            </div>
          ))}
        </div>
      )}

      {/* KPI strip */}
      <div className="bg-white border border-[#E2DFD7] rounded-md grid grid-cols-2 md:grid-cols-4 divide-y md:divide-y-0 md:divide-x divide-[#E2DFD7]">
        <div className="px-4 py-3">
          <div className="text-[11px] text-[#6E6B63]">My vehicle</div>
          <div className="text-[14px] font-bold font-mono mt-1 truncate">
            {myTruck ? myTruck.registration_number : 'Not submitted'}
          </div>
        </div>
        <div className="px-4 py-3">
          <div className="text-[11px] text-[#6E6B63]">Vehicle verification</div>
          <div className="mt-1">
            <StatusBadge status={myTruck?.verification_status || 'Pending'} />
          </div>
        </div>
        <div className="px-4 py-3">
          <div className="text-[11px] text-[#6E6B63]">Documents uploaded</div>
          <div className="text-[20px] font-semibold tabular-nums mt-0.5">{docs.length}</div>
        </div>
        <div className="px-4 py-3">
          <div className="text-[11px] text-[#6E6B63]">Deliveries (active / done)</div>
          <div className="text-[20px] font-semibold tabular-nums mt-0.5">
            <span className="text-[#1D4ED8]">{activeCount}</span>
            <span className="text-[#8A877F] text-sm"> / </span>
            <span className="text-[#15803D]">{completedCount}</span>
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div className="inline-flex flex-wrap border border-[#D4D0C5] rounded-md bg-white p-0.5">
        {[
          { key: 'overview', label: 'Deliveries & GPS', icon: Navigation },
          { key: 'vehicle', label: 'My Vehicle', icon: Truck },
          { key: 'documents', label: `Documents (${docs.length})`, icon: FileText },
          { key: 'profile', label: 'My Profile', icon: User },
        ].map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.key}
              onClick={() => setTab(t.key)}
              className={`px-3 py-1.5 rounded-[4px] text-xs font-medium inline-flex items-center gap-1.5 ${
                tab === t.key ? 'bg-[#141413] text-white' : 'text-[#5D5B55] hover:text-[#141413]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" /> {t.label}
            </button>
          );
        })}
      </div>

      {/* Overview / Deliveries Tab */}
      {tab === 'overview' && (
        <div className="space-y-4">
          {!myTruck ? (
            <div className="card p-8 text-center space-y-3 border-t-[3px] border-t-[#D4D0C5]">
              <Truck className="w-7 h-7 text-[#8A877F] mx-auto" />
              <div className="text-sm font-semibold text-[#141413]">No vehicle profile submitted yet</div>
              <p className="text-xs text-[#6E6B63] max-w-sm mx-auto">
                Add your vehicle specifications and documents so the Administrator can verify your truck for route assignments.
              </p>
              <button onClick={() => setTab('vehicle')} className="btn-primary">
                Add my vehicle
              </button>
            </div>
          ) : (
            <div className="card p-5 space-y-4 border-t-[3px] border-t-[#141413]">
              <div className="flex items-start justify-between flex-wrap gap-2">
                <div>
                  <div className="text-[10.5px] uppercase tracking-[0.07em] font-semibold text-[#6E6B63]">Assigned vehicle</div>
                  <div className="text-xl font-bold font-mono text-[#141413] mt-0.5">{myTruck.registration_number}</div>
                  <div className="text-xs text-[#5D5B55]">
                    {myTruck.vehicle_type}
                    {myTruck.manufacturer ? ` · ${myTruck.manufacturer} ${myTruck.model || ''}` : ''}
                    {myTruck.depot_name ? ` · ${myTruck.depot_name}` : ' · Depot pending assignment'}
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <StatusBadge status={myTruck.verification_status || 'Pending'} />
                  <StatusBadge status={myTruck.status} />
                </div>
              </div>

              {myTruck.verification_notes && (
                <div className="text-xs bg-[#FAF9F6] border border-[#E2DFD7] rounded px-3 py-2 text-[#5D5B55]">
                  <b>Admin note:</b> {myTruck.verification_notes}
                </div>
              )}

              <div className="grid grid-cols-2 sm:grid-cols-4 border border-[#E2DFD7] rounded divide-x divide-[#E2DFD7] bg-[#FAF9F6] text-xs">
                <div className="p-3">
                  <div className="text-[#6E6B63]">Cargo load</div>
                  <div className="font-mono font-semibold text-sm mt-0.5 tabular-nums">
                    {myTruck.current_cargo_tons} / {myTruck.max_capacity_tons} MT
                  </div>
                </div>
                <div className="p-3">
                  <div className="text-[#6E6B63]">Ownership</div>
                  <div className="font-semibold text-sm mt-0.5">{myTruck.ownership_type}</div>
                </div>
                <div className="p-3">
                  <div className="text-[#6E6B63]">Axles</div>
                  <div className="font-mono font-semibold text-sm mt-0.5">{myTruck.num_axles || '—'}</div>
                </div>
                <div className="p-3">
                  <div className="text-[#6E6B63]">Coordinates</div>
                  <div className="font-mono text-[11px] mt-1 tabular-nums">
                    {Number(myTruck.latitude).toFixed(4)}, {Number(myTruck.longitude).toFixed(4)}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button onClick={handleShareLocation} className="btn-primary justify-center py-2.5">
                  <MapPin className="w-3.5 h-3.5" /> Share GPS
                </button>
                <button
                  onClick={handleReportBreakdown}
                  disabled={busy || myTruck.status === 'Breakdown'}
                  className="btn-danger justify-center py-2.5"
                >
                  <AlertOctagon className="w-3.5 h-3.5" /> Breakdown
                </button>
              </div>
            </div>
          )}

          <div className="card overflow-hidden">
            <div className="px-4 py-3 border-b border-[#E2DFD7] bg-[#FAF9F6] text-[13px] font-semibold text-[#141413]">
              Assigned deliveries ({myDeliveries.length})
            </div>
            <div className="divide-y divide-[#EEEDE8]">
              {myDeliveries.length === 0 ? (
                <div className="text-xs text-[#8A877F] py-6 text-center">No active deliveries assigned yet.</div>
              ) : (
                myDeliveries.map((d) => (
                  <div key={d.id} className="p-4 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-sm font-semibold text-[#141413]">{d.customer_name}</div>
                        <div className="text-xs text-[#5D5B55]">
                          {d.goods_name} · <span className="font-mono font-semibold text-[#141413]">{d.quantity_tons} MT</span>
                        </div>
                      </div>
                      <StatusBadge status={d.status} />
                    </div>
                    {d.status !== 'Delivered' && (
                      <div className="flex flex-wrap gap-1.5">
                        <button onClick={() => handleUpdateDelivery(d, 'In Transit')} className="btn-secondary py-1 px-2.5 text-[11px]">
                          <Navigation className="w-3 h-3" /> In transit
                        </button>
                        <button onClick={() => handleUpdateDelivery(d, 'Arrived')} className="btn-secondary py-1 px-2.5 text-[11px]">
                          Arrived
                        </button>
                        <button onClick={() => handleUpdateDelivery(d, 'Delivered')} className="btn-success py-1 px-2.5 text-[11px]">
                          <CheckCircle2 className="w-3 h-3" /> Delivered
                        </button>
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* My Vehicle Form Tab */}
      {tab === 'vehicle' && (
        <form onSubmit={handleSaveVehicle} className="card p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-[14px] font-semibold text-[#141413]">Vehicle specifications</h2>
              <p className="text-[11.5px] text-[#6E6B63]">
                Saving changes submits your vehicle for Administrator verification before route assignment.
              </p>
            </div>
            {myTruck && <StatusBadge status={myTruck.verification_status || 'Pending'} />}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
            <div>
              <label className="text-[11px] font-medium text-[#5D5B55] block mb-1">Registration number *</label>
              <input required className="input-dark font-mono uppercase" value={vehForm.registration_number} onChange={(e) => setVehForm({ ...vehForm, registration_number: e.target.value })} placeholder="AP39TA1234" />
            </div>
            <div>
              <label className="text-[11px] font-medium text-[#5D5B55] block mb-1">Vehicle category *</label>
              <select className="input-dark" value={vehForm.vehicle_type} onChange={(e) => setVehForm({ ...vehForm, vehicle_type: e.target.value })}>
                {VEHICLE_TYPES.map((vt) => <option key={vt} value={vt}>{vt}</option>)}
              </select>
            </div>
            <div>
              <label className="text-[11px] font-medium text-[#5D5B55] block mb-1">Capacity (MT) *</label>
              <input required type="number" min="0.5" step="0.5" className="input-dark" value={vehForm.max_capacity_tons} onChange={(e) => setVehForm({ ...vehForm, max_capacity_tons: e.target.value })} />
            </div>
            <div>
              <label className="text-[11px] font-medium text-[#5D5B55] block mb-1">Manufacturer</label>
              <input className="input-dark" value={vehForm.manufacturer} onChange={(e) => setVehForm({ ...vehForm, manufacturer: e.target.value })} placeholder="Tata / Ashok Leyland" />
            </div>
            <div>
              <label className="text-[11px] font-medium text-[#5D5B55] block mb-1">Model</label>
              <input className="input-dark" value={vehForm.model} onChange={(e) => setVehForm({ ...vehForm, model: e.target.value })} />
            </div>
            <div>
              <label className="text-[11px] font-medium text-[#5D5B55] block mb-1">Manufacturing year</label>
              <input type="number" min="1985" max="2035" className="input-dark" value={vehForm.manufacturing_year} onChange={(e) => setVehForm({ ...vehForm, manufacturing_year: e.target.value })} />
            </div>
            <div>
              <label className="text-[11px] font-medium text-[#5D5B55] block mb-1">Number of axles</label>
              <input type="number" min="1" max="24" className="input-dark" value={vehForm.num_axles} onChange={(e) => setVehForm({ ...vehForm, num_axles: e.target.value })} />
            </div>
            <div>
              <label className="text-[11px] font-medium text-[#5D5B55] block mb-1">Ownership type</label>
              <select className="input-dark" value={vehForm.ownership_type} onChange={(e) => setVehForm({ ...vehForm, ownership_type: e.target.value })}>
                <option value="Owned">Owned</option>
                <option value="Leased">Leased</option>
                <option value="Attached">Attached</option>
              </select>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="text-[11px] font-medium text-[#5D5B55] block mb-1">L (m)</label>
                <input type="number" step="0.1" min="0.5" className="input-dark" value={vehForm.length_m} onChange={(e) => setVehForm({ ...vehForm, length_m: e.target.value })} />
              </div>
              <div>
                <label className="text-[11px] font-medium text-[#5D5B55] block mb-1">W (m)</label>
                <input type="number" step="0.1" min="0.5" className="input-dark" value={vehForm.width_m} onChange={(e) => setVehForm({ ...vehForm, width_m: e.target.value })} />
              </div>
              <div>
                <label className="text-[11px] font-medium text-[#5D5B55] block mb-1">H (m)</label>
                <input type="number" step="0.1" min="0.5" className="input-dark" value={vehForm.height_m} onChange={(e) => setVehForm({ ...vehForm, height_m: e.target.value })} />
              </div>
            </div>
          </div>
          <div className="flex justify-end">
            <button type="submit" disabled={busy} className="btn-primary">
              {busy ? 'Saving…' : myTruck ? 'Update vehicle & request review' : 'Save vehicle details'}
            </button>
          </div>
        </form>
      )}

      {/* Vehicle Documents Tab */}
      {tab === 'documents' && (
        <div className="space-y-4">
          <form onSubmit={handleUploadDoc} className="card p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-[14px] font-semibold text-[#141413] flex items-center gap-1.5">
                <Upload className="w-4 h-4" /> {replaceId ? 'Replace document' : 'Upload vehicle document'}
              </h2>
              {replaceId && (
                <button type="button" onClick={() => setReplaceId(null)} className="text-xs text-[#6E6B63] underline">
                  Cancel replace
                </button>
              )}
            </div>
            <p className="text-[11.5px] text-[#6E6B63]">
              Accepted formats: PDF, JPG, PNG, WEBP (max 5 MB). Stored privately and visible only to you and Administrators.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="text-[11px] font-medium text-[#5D5B55] block mb-1">Document type</label>
                <select className="input-dark" value={docType} onChange={(e) => setDocType(e.target.value)}>
                  {DOC_TYPES.map((dt) => <option key={dt} value={dt}>{dt}</option>)}
                </select>
              </div>
              <div>
                <label className="text-[11px] font-medium text-[#5D5B55] block mb-1">Expiry date</label>
                <input type="date" className="input-dark" value={docExpiry} onChange={(e) => setDocExpiry(e.target.value)} />
              </div>
              <div>
                <label className="text-[11px] font-medium text-[#5D5B55] block mb-1">File *</label>
                <input
                  type="file"
                  accept=".pdf,.jpg,.jpeg,.png,.webp"
                  onChange={(e) => setDocFile(e.target.files?.[0] || null)}
                  className="input-dark py-1.5 text-xs"
                />
              </div>
            </div>
            <div className="flex justify-end">
              <button type="submit" disabled={busy || !myTruck} className="btn-primary">
                {busy ? 'Uploading…' : replaceId ? 'Replace file' : 'Upload document'}
              </button>
            </div>
          </form>

          <div className="card overflow-hidden">
            <div className="px-4 py-3 border-b border-[#E2DFD7] bg-[#FAF9F6] text-[13px] font-semibold">
              Uploaded documents ({docs.length})
            </div>
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr>
                    <th className="table-head">Type</th>
                    <th className="table-head">File</th>
                    <th className="table-head">Expiry</th>
                    <th className="table-head">Verification</th>
                    <th className="table-head text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {docs.length === 0 ? (
                    <tr><td colSpan={5} className="table-cell text-center text-[#8A877F] py-6">No documents uploaded yet.</td></tr>
                  ) : docs.map((doc) => (
                    <tr key={doc.id} className="hover:bg-[#FAF9F6]">
                      <td className="table-cell font-medium">{doc.document_type}</td>
                      <td className="table-cell text-xs">
                        <div>{doc.file_name}</div>
                        <div className="text-[10.5px] text-[#8A877F] font-mono">{(doc.file_size_bytes / 1024).toFixed(1)} KB</div>
                        {doc.verification_notes && (
                          <div className="text-[10.5px] text-[#92400E] mt-0.5">{doc.verification_notes}</div>
                        )}
                      </td>
                      <td className="table-cell text-xs">
                        <div>{doc.expiry_date || '—'}</div>
                        {doc.expiry_status === 'expired' && <StatusBadge status="expired" className="mt-1" />}
                        {doc.expiry_status === 'expiring_soon' && <StatusBadge status="expiring_soon" className="mt-1" />}
                      </td>
                      <td className="table-cell"><StatusBadge status={doc.verification_status} /></td>
                      <td className="table-cell text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => api.openPrivateFile(`/api/documents/${doc.id}/file`, doc.file_name).catch((e) => toast.error('Preview failed', e.message))}
                            className="btn-secondary py-1 px-2 text-[11px]"
                          >
                            <Eye className="w-3 h-3" /> Preview
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setReplaceId(doc.id);
                              setDocType(doc.document_type);
                              setDocExpiry(doc.expiry_date || '');
                            }}
                            className="btn-secondary py-1 px-2 text-[11px]"
                          >
                            Replace
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteDoc(doc.id)}
                            className="p-1.5 rounded border border-[#FECACA] text-[#B91C1C] hover:bg-[#FEE2E2]"
                            title="Delete"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* My Profile Tab */}
      {tab === 'profile' && (
        <div className="card p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-[14px] font-semibold text-[#141413]">Driver profile</h2>
            <StatusBadge status={profile?.approval_status || user?.approval_status || 'Approved'} />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            {[
              ['Full name', profile?.full_name || user?.full_name],
              ['Email', profile?.email || user?.email],
              ['Phone', profile?.phone || user?.phone || '—'],
              ['Driver code', profile?.code || '—'],
              ['Driving licence', profile?.license_number || '—'],
              ['Licence expiry', profile?.license_expiry_date || '—'],
              ['Experience', profile?.experience_years != null ? `${profile.experience_years} year(s)` : '—'],
              ['Emergency contact', profile?.emergency_contact || '—'],
            ].map(([lbl, val]) => (
              <div key={lbl} className="p-3 rounded border border-[#E2DFD7] bg-[#FAF9F6]">
                <div className="text-[10.5px] uppercase tracking-[0.05em] text-[#8A877F] font-semibold">{lbl}</div>
                <div className="font-medium text-[#141413] mt-0.5">{val}</div>
              </div>
            ))}
          </div>
          <div className="pt-2 border-t border-[#E2DFD7] flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-semibold text-[#5D5B55] inline-flex items-center gap-1 mr-1">
              <ShieldCheck className="w-3.5 h-3.5 text-[#15803D]" /> Active permissions:
            </span>
            {grantedPerms.length === 0 ? (
              <span className="text-[11px] text-[#8A877F]">No permissions granted yet.</span>
            ) : grantedPerms.map((label) => (
              <span key={label} className="px-2 py-0.5 rounded-[3px] text-[10.5px] font-medium bg-[#ECFDF5] text-[#065F46] border border-[#A7F3D0]">
                {label}
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
