import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Eye,
  FileText,
  MapPin,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
  Upload,
} from 'lucide-react';
import { api } from '../api/client';
import { LoadingState } from '../components/EmptyState';
import LocationPickerMap from '../components/LocationPickerMap';
import Modal from '../components/Modal';
import StatusBadge from '../components/StatusBadge';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';

const DEPOT_TYPES = [
  'Main Distribution Depot',
  'Regional Depot',
  'Branch Depot',
  'Warehouse',
  'Temporary Operating Depot',
  'Other',
];

const SUPPORTED_VEH_CATEGORIES = [
  'Standard truck',
  'Heavy-duty truck',
  'Low-bed trailer',
  'High-bed trailer',
  'Flatbed truck',
  'Container truck',
  'Multi-axle trailer',
  'Other',
];

const DEPOT_DOC_TYPES = [
  'Registration Certificate',
  'Ownership / Lease Document',
  'Address Proof',
  'Depot Photograph',
  'Infrastructure Photograph',
  'Other',
];

const EMPTY_FORM = {
  name: '',
  depot_type: 'Regional Depot',
  description: '',
  year_established: '',
  operating_status: 'Active',
  country: 'India',
  state: '',
  district: '',
  city: '',
  address: '',
  pincode: '',
  latitude: 16.5062,
  longitude: 80.648,
  contact_phone: '',
  contact_email: '',
  manager_name: '',
  alt_contact_person: '',
  emergency_contact: '',
  loading_capacity_tons: 150,
  total_area: '',
  area_unit: 'sq. ft.',
  loading_bays: '',
  parking_capacity: '',
  storage_capacity_mt: '',
  max_vehicle_size: '',
  weighbridge: false,
  fuel_station: false,
  maintenance_facility: false,
  office_facilities: '',
  operating_hours: '06:00 - 22:00',
  daily_unloading_mt: '',
  supported_vehicle_categories: ['Standard truck', 'Flatbed truck'],
};

export default function DepotsPage({ onRefreshAll }) {
  const { user, isAdmin, canManage } = useAuth();
  const toast = useToast();
  const [depots, setDepots] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  // Register / Edit modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editingDepot, setEditingDepot] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);

  // Details & Document upload modal
  const [docDepot, setDocDepot] = useState(null);
  const [docType, setDocType] = useState('Registration Certificate');
  const [docFile, setDocFile] = useState(null);

  const load = async () => {
    setError('');
    try {
      const endpoint = user?.role === 'Depot Manager' ? '/api/depots/my' : '/api/depots?include_details=true';
      const rows = await api.get(endpoint);
      setDepots(rows || []);
    } catch (err) {
      setError(err.message || 'Could not load depots.');
      toast.error('Failed to load depots', err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const openRegister = () => {
    setEditingDepot(null);
    setForm({
      ...EMPTY_FORM,
      manager_name: user?.full_name || '',
      contact_email: user?.email || '',
      contact_phone: user?.phone || '',
    });
    setModalOpen(true);
  };

  const openEdit = (d) => {
    const inf = d.infrastructure_details || {};
    const op = d.operational_capacity || {};
    setEditingDepot(d);
    setForm({
      name: d.name || '',
      depot_type: d.depot_type || 'Regional Depot',
      description: d.description || '',
      year_established: d.year_established || '',
      operating_status: d.operating_status || 'Active',
      country: d.country || 'India',
      state: d.state || '',
      district: d.district || '',
      city: d.city || '',
      address: d.address || '',
      pincode: d.pincode || '',
      latitude: d.latitude,
      longitude: d.longitude,
      contact_phone: d.contact_phone || '',
      contact_email: d.contact_email || '',
      manager_name: d.manager_name || '',
      alt_contact_person: d.alt_contact_person || '',
      emergency_contact: d.emergency_contact || '',
      loading_capacity_tons: d.loading_capacity_tons || 100,
      total_area: inf.total_area || '',
      area_unit: inf.area_unit || 'sq. ft.',
      loading_bays: inf.loading_bays ?? '',
      parking_capacity: inf.parking_capacity ?? '',
      storage_capacity_mt: inf.storage_capacity_mt ?? '',
      max_vehicle_size: inf.max_vehicle_size || '',
      weighbridge: !!inf.weighbridge,
      fuel_station: !!inf.fuel_station,
      maintenance_facility: !!inf.maintenance_facility,
      office_facilities: inf.office_facilities || '',
      operating_hours: inf.operating_hours || '06:00 - 22:00',
      daily_unloading_mt: op.daily_unloading_mt ?? '',
      supported_vehicle_categories: op.supported_vehicle_categories || [],
    });
    setModalOpen(true);
  };

  const toggleCategory = (cat) => {
    setForm((prev) => {
      const has = prev.supported_vehicle_categories.includes(cat);
      return {
        ...prev,
        supported_vehicle_categories: has
          ? prev.supported_vehicle_categories.filter((c) => c !== cat)
          : [...prev.supported_vehicle_categories, cat],
      };
    });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const payload = {
        name: form.name.trim(),
        depot_type: form.depot_type,
        description: form.description.trim() || undefined,
        year_established: form.year_established ? Number(form.year_established) : undefined,
        operating_status: form.operating_status,
        country: form.country.trim() || 'India',
        state: form.state.trim(),
        district: form.district.trim(),
        city: form.city.trim(),
        address: form.address.trim(),
        pincode: form.pincode.trim(),
        latitude: Number(form.latitude),
        longitude: Number(form.longitude),
        contact_phone: form.contact_phone.trim(),
        contact_email: form.contact_email.trim(),
        manager_name: form.manager_name.trim() || undefined,
        alt_contact_person: form.alt_contact_person.trim() || undefined,
        emergency_contact: form.emergency_contact.trim() || undefined,
        loading_capacity_tons: Number(form.loading_capacity_tons),
        infrastructure_details: {
          total_area: form.total_area ? Number(form.total_area) : null,
          area_unit: form.area_unit,
          loading_bays: form.loading_bays !== '' ? Number(form.loading_bays) : null,
          parking_capacity: form.parking_capacity !== '' ? Number(form.parking_capacity) : null,
          storage_capacity_mt: form.storage_capacity_mt !== '' ? Number(form.storage_capacity_mt) : null,
          max_vehicle_size: form.max_vehicle_size.trim() || null,
          weighbridge: !!form.weighbridge,
          fuel_station: !!form.fuel_station,
          maintenance_facility: !!form.maintenance_facility,
          office_facilities: form.office_facilities.trim() || null,
          operating_hours: form.operating_hours.trim() || null,
        },
        operational_capacity: {
          daily_loading_mt: Number(form.loading_capacity_tons),
          daily_unloading_mt: form.daily_unloading_mt !== '' ? Number(form.daily_unloading_mt) : null,
          supported_vehicle_categories: form.supported_vehicle_categories,
        },
      };

      if (editingDepot) {
        const res = await api.put(`/api/depots/${editingDepot.id}`, payload);
        if (res.reverification_triggered) {
          toast.warning('Saved — reverification required', 'Critical details changed, so depot is now Pending review.');
        } else {
          toast.success('Depot updated');
        }
      } else {
        const res = await api.post('/api/depots/register', payload);
        if (res.possible_duplicates?.length) {
          toast.warning(
            `Depot submitted (${res.code})`,
            `Pending approval. Note: possible duplicate flagged (${res.possible_duplicates[0]}).`
          );
        } else {
          toast.success(`Depot submitted (${res.code})`, 'Status is PENDING until approved by Logistics Manager / Admin.');
        }
      }
      setModalOpen(false);
      await load();
      onRefreshAll?.();
    } catch (err) {
      toast.error('Failed to save depot', err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleUploadDoc = async (e) => {
    e.preventDefault();
    if (!docDepot || !docFile) return;
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append('document_type', docType);
      fd.append('file', docFile);
      await api.uploadForm(`/api/depots/${docDepot.id}/documents`, fd);
      toast.success('Document uploaded', `${docType} added to ${docDepot.name}.`);
      setDocFile(null);
      const refreshed = await api.get(`/api/depots/${docDepot.id}`);
      setDocDepot(refreshed);
      await load();
    } catch (err) {
      toast.error('Upload failed', err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleReverify = async (d) => {
    const note = window.prompt(`Request reverification for ${d.name} (optional message):`, '');
    if (note === null) return;
    try {
      await api.post(`/api/depots/${d.id}/request-reverification`, { reason: note.trim() || undefined });
      toast.success('Reverification requested', 'Sent to Logistics Manager / Admin.');
      await load();
    } catch (err) {
      toast.error('Request failed', err.message);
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
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-2">
        <div>
          <h1 className="text-[20px] font-bold text-[#141413] tracking-[-0.02em]">
            {user?.role === 'Depot Manager' ? 'My Depots' : 'Depots'}
          </h1>
          <p className="text-xs text-[#6E6B63] mt-0.5">
            Register distribution yards, upload verification documents &amp; track approval status.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={load} className="btn-secondary">
            <RefreshCw className="w-3.5 h-3.5" /> Refresh
          </button>
          {canManage && (
            <button onClick={openRegister} className="btn-primary">
              <Plus className="w-3.5 h-3.5" /> Register New Depot
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-md border border-[#FECACA] bg-[#FEE2E2]/80 text-xs text-[#991B1B]">
          {error}
        </div>
      )}

      {depots.length === 0 ? (
        <div className="card p-10 text-center space-y-3">
          <Building2 className="w-8 h-8 text-[#8A877F] mx-auto" />
          <div className="text-sm font-semibold text-[#141413]">No depots registered yet</div>
          <p className="text-xs text-[#6E6B63] max-w-sm mx-auto">
            Click <b>Register New Depot</b> to submit your depot location, infrastructure, and documents for approval.
          </p>
          {canManage && (
            <button onClick={openRegister} className="btn-primary">
              <Plus className="w-3.5 h-3.5" /> Register New Depot
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {depots.map((d) => (
            <div key={d.id} className="card p-4 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[10.5px] font-mono font-semibold text-[#6E6B63]">{d.code} · {d.depot_type}</div>
                  <div className="text-[15px] font-bold text-[#141413] mt-0.5 truncate">{d.name}</div>
                </div>
                <div className="flex flex-col items-end gap-1 shrink-0">
                  <StatusBadge status={d.approval_status || 'Approved'} />
                  <StatusBadge status={d.operating_status} />
                </div>
              </div>

              {d.approval_status === 'Rejected' && d.rejection_reason && (
                <div className="p-2 rounded bg-[#FEE2E2]/80 border border-[#FECACA] text-[11px] text-[#991B1B] flex items-start gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span><b>Rejected:</b> {d.rejection_reason}</span>
                </div>
              )}

              {d.info_request_message && (
                <div className="p-2 rounded bg-[#FFFBEB] border border-[#FDE68A] text-[11px] text-[#92400E]">
                  <b>Info requested:</b> {d.info_request_message}
                </div>
              )}

              <div className="text-xs text-[#5D5B55] space-y-1">
                <div className="flex items-start gap-1.5">
                  <MapPin className="w-3.5 h-3.5 text-[#8A877F] shrink-0 mt-0.5" />
                  <span>{[d.city, d.district, d.state].filter(Boolean).join(', ') || d.address}</span>
                </div>
                <div className="font-mono text-[10.5px] text-[#8A877F] tabular-nums">
                  {Number(d.latitude).toFixed(4)}, {Number(d.longitude).toFixed(4)} · {d.loading_capacity_tons} MT/day
                </div>
              </div>

              <div className="grid grid-cols-3 border border-[#E2DFD7] rounded divide-x divide-[#E2DFD7] text-center bg-[#FAF9F6]">
                <div className="py-2">
                  <div className="text-[10px] text-[#6E6B63]">Vehicles</div>
                  <div className="font-semibold text-sm tabular-nums">{d.assigned_trucks_count}</div>
                </div>
                <div className="py-2">
                  <div className="text-[10px] text-[#6E6B63]">Drivers</div>
                  <div className="font-semibold text-sm tabular-nums">{d.assigned_drivers_count || 0}</div>
                </div>
                <div className="py-2">
                  <div className="text-[10px] text-[#6E6B63]">Docs</div>
                  <div className="font-semibold text-sm tabular-nums">{d.document_count || 0}</div>
                </div>
              </div>

              <div className="flex flex-wrap gap-1.5 pt-1 border-t border-[#EEEDE8]">
                {canManage && (
                  <>
                    <button onClick={() => openEdit(d)} className="btn-secondary py-1 px-2 text-[11px]">
                      <Pencil className="w-3 h-3" /> Edit
                    </button>
                    <button onClick={async () => { const r = await api.get(`/api/depots/${d.id}`); setDocDepot(r); }} className="btn-secondary py-1 px-2 text-[11px]">
                      <FileText className="w-3 h-3" /> Docs ({d.document_count || 0})
                    </button>
                  </>
                )}
                {(d.approval_status === 'Rejected' || d.info_request_message) && canManage && (
                  <button onClick={() => handleReverify(d)} className="btn-primary py-1 px-2 text-[11px]">
                    Request reverification
                  </button>
                )}
                {isAdmin && d.assigned_trucks_count === 0 && (
                  <button onClick={() => handleDelete(d)} className="text-[11px] text-[#B91C1C] hover:underline flex items-center gap-1 ml-auto">
                    <Trash2 className="w-3 h-3" /> Delete
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Register / Edit Depot Multi-Section Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingDepot ? `Edit depot — ${editingDepot.name} (${editingDepot.code})` : 'Register New Depot'}
      >
        <form onSubmit={handleSubmit} className="space-y-4 max-h-[75vh] overflow-y-auto pr-1 text-xs">
          {editingDepot?.approval_status === 'Approved' && user?.role === 'Depot Manager' && (
            <div className="p-2.5 rounded bg-[#FFFBEB] border border-[#FDE68A] text-[11px] text-[#92400E]">
              Note: Changing location, capacity, or infrastructure on an approved depot will set it back to <b>Pending</b> for reverification.
            </div>
          )}

          {/* A. Basic info */}
          <div className="space-y-2.5">
            <div className="text-[11px] font-bold uppercase tracking-[0.06em] text-[#4F4D47] border-b border-[#E2DFD7] pb-1">
              A. Basic Depot Information
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block mb-0.5 text-[#5D5B55]">Depot name *</label>
                <input required className="input-dark py-1.5 text-xs" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
              </div>
              <div>
                <label className="block mb-0.5 text-[#5D5B55]">Depot type *</label>
                <select className="input-dark py-1.5 text-xs" value={form.depot_type} onChange={(e) => setForm({ ...form, depot_type: e.target.value })}>
                  {DEPOT_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
                </select>
              </div>
              <div>
                <label className="block mb-0.5 text-[#5D5B55]">Year established</label>
                <input type="number" min="1900" max="2035" className="input-dark py-1.5 text-xs" value={form.year_established} onChange={(e) => setForm({ ...form, year_established: e.target.value })} />
              </div>
              <div>
                <label className="block mb-0.5 text-[#5D5B55]">Operating status</label>
                <select className="input-dark py-1.5 text-xs" value={form.operating_status} onChange={(e) => setForm({ ...form, operating_status: e.target.value })}>
                  <option value="Active">Active</option>
                  <option value="Inactive">Inactive</option>
                  <option value="Under Setup">Under Setup</option>
                </select>
              </div>
            </div>
            <div>
              <label className="block mb-0.5 text-[#5D5B55]">Description</label>
              <textarea rows={2} className="input-dark py-1.5 text-xs" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
            </div>
          </div>

          {/* B. Location */}
          <div className="space-y-2.5">
            <div className="text-[11px] font-bold uppercase tracking-[0.06em] text-[#4F4D47] border-b border-[#E2DFD7] pb-1">
              B. Location &amp; Map Pin
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              <div>
                <label className="block mb-0.5 text-[#5D5B55]">Country</label>
                <input className="input-dark py-1.5 text-xs" value={form.country} onChange={(e) => setForm({ ...form, country: e.target.value })} />
              </div>
              <div>
                <label className="block mb-0.5 text-[#5D5B55]">State *</label>
                <input required className="input-dark py-1.5 text-xs" value={form.state} onChange={(e) => setForm({ ...form, state: e.target.value })} />
              </div>
              <div>
                <label className="block mb-0.5 text-[#5D5B55]">District *</label>
                <input required className="input-dark py-1.5 text-xs" value={form.district} onChange={(e) => setForm({ ...form, district: e.target.value })} />
              </div>
              <div>
                <label className="block mb-0.5 text-[#5D5B55]">City / Town *</label>
                <input required className="input-dark py-1.5 text-xs" value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} />
              </div>
              <div>
                <label className="block mb-0.5 text-[#5D5B55]">PIN code *</label>
                <input required className="input-dark py-1.5 text-xs font-mono" value={form.pincode} onChange={(e) => setForm({ ...form, pincode: e.target.value })} />
              </div>
            </div>
            <div>
              <label className="block mb-0.5 text-[#5D5B55]">Complete address *</label>
              <input required className="input-dark py-1.5 text-xs" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
            </div>
            <LocationPickerMap
              latitude={form.latitude}
              longitude={form.longitude}
              onChange={(lat, lng) => setForm((f) => ({ ...f, latitude: lat, longitude: lng }))}
            />
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block mb-0.5 text-[#5D5B55]">Latitude *</label>
                <input required type="number" step="0.000001" className="input-dark py-1.5 text-xs font-mono" value={form.latitude} onChange={(e) => setForm({ ...form, latitude: e.target.value })} />
              </div>
              <div>
                <label className="block mb-0.5 text-[#5D5B55]">Longitude *</label>
                <input required type="number" step="0.000001" className="input-dark py-1.5 text-xs font-mono" value={form.longitude} onChange={(e) => setForm({ ...form, longitude: e.target.value })} />
              </div>
            </div>
          </div>

          {/* C. Contacts */}
          <div className="space-y-2.5">
            <div className="text-[11px] font-bold uppercase tracking-[0.06em] text-[#4F4D47] border-b border-[#E2DFD7] pb-1">
              C. Contact Information
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block mb-0.5 text-[#5D5B55]">Depot phone *</label>
                <input required className="input-dark py-1.5 text-xs" value={form.contact_phone} onChange={(e) => setForm({ ...form, contact_phone: e.target.value })} />
              </div>
              <div>
                <label className="block mb-0.5 text-[#5D5B55]">Official email *</label>
                <input required type="email" className="input-dark py-1.5 text-xs" value={form.contact_email} onChange={(e) => setForm({ ...form, contact_email: e.target.value })} />
              </div>
              <div>
                <label className="block mb-0.5 text-[#5D5B55]">Manager name</label>
                <input className="input-dark py-1.5 text-xs" value={form.manager_name} onChange={(e) => setForm({ ...form, manager_name: e.target.value })} />
              </div>
              <div>
                <label className="block mb-0.5 text-[#5D5B55]">Alternative contact</label>
                <input className="input-dark py-1.5 text-xs" value={form.alt_contact_person} onChange={(e) => setForm({ ...form, alt_contact_person: e.target.value })} />
              </div>
              <div>
                <label className="block mb-0.5 text-[#5D5B55]">Emergency contact</label>
                <input className="input-dark py-1.5 text-xs" value={form.emergency_contact} onChange={(e) => setForm({ ...form, emergency_contact: e.target.value })} />
              </div>
            </div>
          </div>

          {/* D. Infrastructure */}
          <div className="space-y-2.5">
            <div className="text-[11px] font-bold uppercase tracking-[0.06em] text-[#4F4D47] border-b border-[#E2DFD7] pb-1">
              D. Infrastructure Details
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              <div>
                <label className="block mb-0.5 text-[#5D5B55]">Area</label>
                <input type="number" step="0.1" className="input-dark py-1.5 text-xs" value={form.total_area} onChange={(e) => setForm({ ...form, total_area: e.target.value })} />
              </div>
              <div>
                <label className="block mb-0.5 text-[#5D5B55]">Unit</label>
                <select className="input-dark py-1.5 text-xs" value={form.area_unit} onChange={(e) => setForm({ ...form, area_unit: e.target.value })}>
                  <option value="sq. ft.">sq. ft.</option>
                  <option value="acres">acres</option>
                </select>
              </div>
              <div>
                <label className="block mb-0.5 text-[#5D5B55]">Loading bays</label>
                <input type="number" min="0" className="input-dark py-1.5 text-xs" value={form.loading_bays} onChange={(e) => setForm({ ...form, loading_bays: e.target.value })} />
              </div>
              <div>
                <label className="block mb-0.5 text-[#5D5B55]">Truck parking cap.</label>
                <input type="number" min="0" className="input-dark py-1.5 text-xs" value={form.parking_capacity} onChange={(e) => setForm({ ...form, parking_capacity: e.target.value })} />
              </div>
              <div>
                <label className="block mb-0.5 text-[#5D5B55]">Storage cap. (MT)</label>
                <input type="number" min="0" className="input-dark py-1.5 text-xs" value={form.storage_capacity_mt} onChange={(e) => setForm({ ...form, storage_capacity_mt: e.target.value })} />
              </div>
              <div>
                <label className="block mb-0.5 text-[#5D5B55]">Max vehicle size</label>
                <input className="input-dark py-1.5 text-xs" value={form.max_vehicle_size} onChange={(e) => setForm({ ...form, max_vehicle_size: e.target.value })} placeholder="e.g. 40ft multi-axle" />
              </div>
            </div>
            <div className="flex flex-wrap gap-4 pt-1">
              {[
                ['weighbridge', 'Weighbridge'],
                ['fuel_station', 'Fuel station'],
                ['maintenance_facility', 'Maintenance facility'],
              ].map(([k, lbl]) => (
                <label key={k} className="inline-flex items-center gap-1.5 text-xs">
                  <input type="checkbox" checked={!!form[k]} onChange={(e) => setForm({ ...form, [k]: e.target.checked })} />
                  {lbl}
                </label>
              ))}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block mb-0.5 text-[#5D5B55]">Office facilities</label>
                <input className="input-dark py-1.5 text-xs" value={form.office_facilities} onChange={(e) => setForm({ ...form, office_facilities: e.target.value })} />
              </div>
              <div>
                <label className="block mb-0.5 text-[#5D5B55]">Operating hours</label>
                <input className="input-dark py-1.5 text-xs" value={form.operating_hours} onChange={(e) => setForm({ ...form, operating_hours: e.target.value })} />
              </div>
            </div>
          </div>

          {/* E. Operational capacity */}
          <div className="space-y-2.5">
            <div className="text-[11px] font-bold uppercase tracking-[0.06em] text-[#4F4D47] border-b border-[#E2DFD7] pb-1">
              E. Operational Capacity
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block mb-0.5 text-[#5D5B55]">Daily loading capacity (MT) *</label>
                <input required type="number" min="1" className="input-dark py-1.5 text-xs" value={form.loading_capacity_tons} onChange={(e) => setForm({ ...form, loading_capacity_tons: e.target.value })} />
              </div>
              <div>
                <label className="block mb-0.5 text-[#5D5B55]">Daily unloading capacity (MT)</label>
                <input type="number" min="0" className="input-dark py-1.5 text-xs" value={form.daily_unloading_mt} onChange={(e) => setForm({ ...form, daily_unloading_mt: e.target.value })} />
              </div>
            </div>
            <div>
              <div className="text-[#5D5B55] mb-1">Supported vehicle categories</div>
              <div className="flex flex-wrap gap-1.5">
                {SUPPORTED_VEH_CATEGORIES.map((cat) => {
                  const active = form.supported_vehicle_categories.includes(cat);
                  return (
                    <button
                      type="button"
                      key={cat}
                      onClick={() => toggleCategory(cat)}
                      className={`px-2 py-1 rounded text-[10.5px] border ${
                        active ? 'bg-[#141413] text-white border-[#141413]' : 'bg-white text-[#5D5B55] border-[#D4D0C5]'
                      }`}
                    >
                      {cat}
                    </button>
                  );
                })}
              </div>
            </div>
            <p className="text-[10.5px] text-[#6E6B63]">
              Vehicle &amp; driver counts are computed automatically from verified fleet records—not self-declared.
            </p>
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-[#E2DFD7]">
            <button type="button" onClick={() => setModalOpen(false)} className="btn-secondary">Cancel</button>
            <button type="submit" disabled={busy} className="btn-primary">
              {busy ? 'Submitting…' : editingDepot ? 'Save depot changes' : 'Submit for approval'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Depot Documents Modal */}
      <Modal open={!!docDepot} onClose={() => setDocDepot(null)} title={docDepot ? `Documents & photos — ${docDepot.name}` : ''}>
        {docDepot && (
          <div className="space-y-4 text-xs">
            <form onSubmit={handleUploadDoc} className="p-3 rounded border border-[#E2DFD7] bg-[#FAF9F6] space-y-2.5">
              <div className="font-semibold flex items-center gap-1.5"><Upload className="w-3.5 h-3.5" /> Upload supporting file</div>
              <select className="input-dark py-1.5 text-xs" value={docType} onChange={(e) => setDocType(e.target.value)}>
                {DEPOT_DOC_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
              <input type="file" accept=".pdf,.jpg,.jpeg,.png,.webp" onChange={(e) => setDocFile(e.target.files?.[0] || null)} className="input-dark py-1 text-xs" />
              <div className="flex justify-end">
                <button type="submit" disabled={busy || !docFile} className="btn-primary py-1.5 px-3 text-xs">
                  {busy ? 'Uploading…' : 'Upload'}
                </button>
              </div>
            </form>
            <div className="divide-y divide-[#E2DFD7] border border-[#E2DFD7] rounded">
              {(!docDepot.documents || docDepot.documents.length === 0) ? (
                <div className="p-4 text-center text-[#8A877F]">No files uploaded yet.</div>
              ) : docDepot.documents.map((doc) => (
                <div key={doc.id} className="p-2.5 flex items-center justify-between gap-2">
                  <div>
                    <div className="font-medium">{doc.document_type}</div>
                    <div className="text-[10.5px] text-[#6E6B63]">{doc.file_name} ({(doc.file_size_bytes / 1024).toFixed(1)} KB)</div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <StatusBadge status={doc.verification_status} />
                    <button onClick={() => api.openPrivateFile(`/api/depots/${docDepot.id}/documents/${doc.id}/file`, doc.file_name).catch((e) => toast.error('Open failed', e.message))} className="btn-secondary py-1 px-2 text-[10.5px]">
                      <Eye className="w-3 h-3" /> Preview
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
