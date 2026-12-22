import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  CreditCard,
  FileText,
  HelpCircle,
  LayoutDashboard,
  MapPin,
  PackagePlus,
  RefreshCw,
  Truck,
} from 'lucide-react';
import { api } from '../api/client';
import { LoadingState } from '../components/EmptyState';
import FleetMap from '../components/FleetMap';
import StatusBadge from '../components/StatusBadge';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';

export default function CustomerPortalPage() {
  const { user } = useAuth();
  const toast = useToast();
  const [tab, setTab] = useState('dashboard');
  const [summary, setSummary] = useState(null);
  const [bookings, setBookings] = useState([]);
  const [invoices, setInvoices] = useState([]);
  const [tickets, setTickets] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  // Booking & recommendation state
  const [bookForm, setBookForm] = useState({
    pickup_address: '',
    pickup_lat: '',
    pickup_lng: '',
    delivery_address: '',
    delivery_lat: '',
    delivery_lng: '',
    cargo_description: '',
    cargo_weight_tons: 10,
    cargo_length_m: '',
    cargo_width_m: '',
    cargo_height_m: '',
    required_vehicle_type: '',
    preferred_pickup_date: '',
    additional_requirements: '',
  });
  const [recs, setRecs] = useState(null);
  const [bookFile, setBookFile] = useState(null);

  // Support ticket state
  const [tktForm, setTktForm] = useState({
    category: 'Shipment Issue',
    booking_id: '',
    subject: '',
    message: '',
  });

  const load = async () => {
    setError('');
    try {
      const [s, b, inv, tk] = await Promise.all([
        api.get('/api/portal/customer/summary'),
        api.get('/api/portal/bookings'),
        api.get('/api/portal/invoices'),
        api.get('/api/portal/support'),
      ]);
      setSummary(s);
      setBookings(b || []);
      setInvoices(inv || []);
      setTickets(tk || []);
    } catch (err) {
      setError(err.message || 'Could not load customer portal.');
      toast.error('Load failed', err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const handleGetRecommendations = async () => {
    if (!bookForm.cargo_weight_tons || Number(bookForm.cargo_weight_tons) <= 0) {
      toast.warning('Enter cargo weight first');
      return;
    }
    const qs = new URLSearchParams({ weight_tons: String(bookForm.cargo_weight_tons) });
    if (bookForm.cargo_length_m) qs.set('length_m', bookForm.cargo_length_m);
    if (bookForm.cargo_width_m) qs.set('width_m', bookForm.cargo_width_m);
    if (bookForm.cargo_height_m) qs.set('height_m', bookForm.cargo_height_m);
    if (bookForm.pickup_lat && bookForm.pickup_lng && bookForm.delivery_lat && bookForm.delivery_lng) {
      qs.set('pickup_lat', bookForm.pickup_lat);
      qs.set('pickup_lng', bookForm.pickup_lng);
      qs.set('delivery_lat', bookForm.delivery_lat);
      qs.set('delivery_lng', bookForm.delivery_lng);
    }
    try {
      const r = await api.get(`/api/portal/recommend-vehicles?${qs.toString()}`);
      setRecs(r);
      const firstSuitable = r.recommendations.find((x) => x.suitable);
      if (firstSuitable && !bookForm.required_vehicle_type) {
        setBookForm((f) => ({ ...f, required_vehicle_type: firstSuitable.vehicle_type }));
      }
    } catch (err) {
      toast.error('Recommendation error', err.message);
    }
  };

  const handleCreateBooking = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const payload = {
        pickup_address: bookForm.pickup_address.trim(),
        pickup_lat: bookForm.pickup_lat ? Number(bookForm.pickup_lat) : undefined,
        pickup_lng: bookForm.pickup_lng ? Number(bookForm.pickup_lng) : undefined,
        delivery_address: bookForm.delivery_address.trim(),
        delivery_lat: bookForm.delivery_lat ? Number(bookForm.delivery_lat) : undefined,
        delivery_lng: bookForm.delivery_lng ? Number(bookForm.delivery_lng) : undefined,
        cargo_description: bookForm.cargo_description.trim(),
        cargo_weight_tons: Number(bookForm.cargo_weight_tons),
        cargo_length_m: bookForm.cargo_length_m ? Number(bookForm.cargo_length_m) : undefined,
        cargo_width_m: bookForm.cargo_width_m ? Number(bookForm.cargo_width_m) : undefined,
        cargo_height_m: bookForm.cargo_height_m ? Number(bookForm.cargo_height_m) : undefined,
        required_vehicle_type: bookForm.required_vehicle_type || undefined,
        preferred_pickup_date: bookForm.preferred_pickup_date || undefined,
        additional_requirements: bookForm.additional_requirements.trim() || undefined,
      };
      const created = await api.post('/api/portal/bookings', payload);
      if (bookFile) {
        const fd = new FormData();
        fd.append('file', bookFile);
        await api.uploadForm(`/api/portal/bookings/${created.id}/attachment`, fd);
      }
      toast.success(`Booking submitted (${created.booking_code})`, 'Logistics team has been notified.');
      setBookFile(null);
      setRecs(null);
      setBookForm({
        pickup_address: '', pickup_lat: '', pickup_lng: '', delivery_address: '', delivery_lat: '', delivery_lng: '',
        cargo_description: '', cargo_weight_tons: 10, cargo_length_m: '', cargo_width_m: '', cargo_height_m: '',
        required_vehicle_type: '', preferred_pickup_date: '', additional_requirements: '',
      });
      await load();
      setTab('shipments');
    } catch (err) {
      toast.error('Booking failed', err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleSubmitTicket = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api.post('/api/portal/support', {
        category: tktForm.category,
        booking_id: tktForm.booking_id ? Number(tktForm.booking_id) : undefined,
        subject: tktForm.subject.trim(),
        message: tktForm.message.trim(),
      });
      toast.success('Ticket submitted', 'Our logistics team will respond shortly.');
      setTktForm({ category: 'Shipment Issue', booking_id: '', subject: '', message: '' });
      await load();
    } catch (err) {
      toast.error('Submit failed', err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadInvoice = (inv) => {
    const html = `<!doctype html><html><head><title>${inv.invoice_code}</title><style>body{font-family:sans-serif;padding:32px;color:#0f2744}</style></head><body><h1>MARGIVA Invoice</h1><p><b>Invoice:</b> ${inv.invoice_code}<br/><b>Booking:</b> ${inv.booking_code || '—'}<br/><b>Status:</b> ${inv.status}<br/><b>Subtotal:</b> ₹${inv.subtotal}<br/><b>GST (18%):</b> ₹${inv.tax_amount}<br/><b>Total:</b> ₹${inv.total_amount}</p></body></html>`;
    const blob = new Blob([html], { type: 'text/html' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${inv.invoice_code}.html`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (loading) return <LoadingState text="Loading customer portal…" />;
  if (error) {
    return (
      <div className="card p-8 text-center space-y-3 max-w-md mx-auto">
        <div className="text-sm font-semibold text-[#B91C1C]">Could not load customer portal</div>
        <div className="text-xs text-[#6E6B63]">{error}</div>
        <button onClick={load} className="btn-primary">Retry</button>
      </div>
    );
  }

  const trackedVehicles = bookings
    .filter((b) => b.vehicle_lat && b.vehicle_lng && b.status !== 'Delivered')
    .map((b) => ({
      id: b.assigned_vehicle_id || b.id,
      registration_number: b.vehicle_registration || b.booking_code,
      vehicle_type: b.vehicle_type || 'Assigned truck',
      status: b.status,
      latitude: b.vehicle_lat,
      longitude: b.vehicle_lng,
      current_cargo_tons: b.cargo_weight_tons,
      max_capacity_tons: b.cargo_weight_tons,
      speed_kmh: 0,
    }));

  return (
    <div className="space-y-5 max-w-6xl">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-2">
        <div>
          <div className="text-[10.5px] font-mono uppercase tracking-[0.09em] text-[#0D9488] font-semibold">
            MARGIVA Customer Portal
          </div>
          <h1 className="text-[20px] font-bold text-[#0F2744] tracking-[-0.02em]">
            Welcome, {user?.full_name}
          </h1>
          <p className="text-xs text-[#64748B] mt-0.5">{user?.email}</p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={() => setTab('book')} className="btn-primary bg-[#0F2744]">
            <PackagePlus className="w-3.5 h-3.5" /> Book a Truck
          </button>
          <button onClick={load} className="btn-secondary">
            <RefreshCw className="w-3.5 h-3.5" /> Refresh
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div className="inline-flex flex-wrap border border-[#DCE3EA] rounded-md bg-white p-0.5">
        {[
          { key: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
          { key: 'book', label: 'Book a Truck', icon: PackagePlus },
          { key: 'shipments', label: `My Shipments (${bookings.length})`, icon: Truck },
          { key: 'tracking', label: 'Live Tracking', icon: MapPin },
          { key: 'invoices', label: `Invoices (${invoices.length})`, icon: CreditCard },
          { key: 'support', label: `Support (${tickets.length})`, icon: HelpCircle },
        ].map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.key}
              onClick={() => setTab(t.key)}
              className={`px-3 py-1.5 rounded-[4px] text-xs font-medium inline-flex items-center gap-1.5 ${
                tab === t.key ? 'bg-[#0F2744] text-white' : 'text-[#475569] hover:text-[#0F2744]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" /> {t.label}
            </button>
          );
        })}
      </div>

      {/* 1. Dashboard */}
      {tab === 'dashboard' && (
        <div className="space-y-4">
          <div className="bg-white border border-[#DCE3EA] rounded-md grid grid-cols-2 md:grid-cols-4 divide-y md:divide-y-0 md:divide-x divide-[#DCE3EA]">
            {[
              { label: 'Total bookings', val: summary?.total_bookings || 0 },
              { label: 'Active shipments', val: summary?.active_shipments || 0, tone: 'text-[#0D9488]' },
              { label: 'Completed deliveries', val: summary?.completed_deliveries || 0, tone: 'text-[#15803D]' },
              { label: 'Pending payments', val: `₹${Math.round(summary?.pending_payments || 0).toLocaleString('en-IN')}` },
            ].map((item) => (
              <div key={item.label} className="px-4 py-3.5">
                <div className="text-[11px] text-[#64748B]">{item.label}</div>
                <div className={`text-[22px] font-semibold mt-0.5 tabular-nums ${item.tone || 'text-[#0F2744]'}`}>
                  {item.val}
                </div>
              </div>
            ))}
          </div>

          <div className="card overflow-hidden">
            <div className="px-4 py-3 border-b border-[#E2DFD7] bg-[#FAF9F6] text-[13px] font-semibold text-[#0F2744]">
              Recent activity
            </div>
            <div className="divide-y divide-[#EEEDE8]">
              {bookings.length === 0 ? (
                <div className="p-8 text-center text-xs text-[#64748B]">
                  No bookings yet. Click <b>Book a Truck</b> to request your first freight shipment.
                </div>
              ) : bookings.slice(0, 5).map((b) => (
                <div key={b.id} className="px-4 py-3 flex items-center justify-between gap-2 text-xs">
                  <div>
                    <div className="font-semibold text-[#0F2744]"><span className="font-mono">{b.booking_code}</span> · {b.cargo_description} ({b.cargo_weight_tons} MT)</div>
                    <div className="text-[#64748B]">{b.pickup_address} → {b.delivery_address}</div>
                  </div>
                  <StatusBadge status={b.status} />
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* 2. Book a Truck + Smart Vehicle Recommendations + Price Estimation */}
      {tab === 'book' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <form onSubmit={handleCreateBooking} className="lg:col-span-2 card p-5 space-y-3.5 text-xs">
            <div className="text-[14px] font-bold text-[#0F2744]">Book a Truck</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
                <label className="block mb-1 font-medium text-[#334155]">Pickup location *</label>
                <input required className="input-dark" value={bookForm.pickup_address} onChange={(e) => setBookForm({ ...bookForm, pickup_address: e.target.value })} placeholder="City, industrial estate, street" />
              </div>
              <div>
                <label className="block mb-1 text-[#64748B]">Pickup lat (opt. for distance)</label>
                <input type="number" step="0.0001" className="input-dark font-mono" value={bookForm.pickup_lat} onChange={(e) => setBookForm({ ...bookForm, pickup_lat: e.target.value })} />
              </div>
              <div>
                <label className="block mb-1 text-[#64748B]">Pickup lng (opt.)</label>
                <input type="number" step="0.0001" className="input-dark font-mono" value={bookForm.pickup_lng} onChange={(e) => setBookForm({ ...bookForm, pickup_lng: e.target.value })} />
              </div>
              <div className="sm:col-span-2">
                <label className="block mb-1 font-medium text-[#334155]">Delivery location *</label>
                <input required className="input-dark" value={bookForm.delivery_address} onChange={(e) => setBookForm({ ...bookForm, delivery_address: e.target.value })} placeholder="Destination address" />
              </div>
              <div>
                <label className="block mb-1 text-[#64748B]">Delivery lat (opt.)</label>
                <input type="number" step="0.0001" className="input-dark font-mono" value={bookForm.delivery_lat} onChange={(e) => setBookForm({ ...bookForm, delivery_lat: e.target.value })} />
              </div>
              <div>
                <label className="block mb-1 text-[#64748B]">Delivery lng (opt.)</label>
                <input type="number" step="0.0001" className="input-dark font-mono" value={bookForm.delivery_lng} onChange={(e) => setBookForm({ ...bookForm, delivery_lng: e.target.value })} />
              </div>
              <div className="sm:col-span-2">
                <label className="block mb-1 font-medium text-[#334155]">Cargo description *</label>
                <input required className="input-dark" value={bookForm.cargo_description} onChange={(e) => setBookForm({ ...bookForm, cargo_description: e.target.value })} placeholder="Steel rods, machinery, cement pallets…" />
              </div>
              <div>
                <label className="block mb-1 font-medium text-[#334155]">Cargo weight (MT) *</label>
                <input required type="number" min="0.5" step="0.5" className="input-dark" value={bookForm.cargo_weight_tons} onChange={(e) => setBookForm({ ...bookForm, cargo_weight_tons: e.target.value })} />
              </div>
              <div>
                <label className="block mb-1 font-medium text-[#334155]">Preferred pickup date</label>
                <input type="date" className="input-dark" value={bookForm.preferred_pickup_date} onChange={(e) => setBookForm({ ...bookForm, preferred_pickup_date: e.target.value })} />
              </div>
              <div className="grid grid-cols-3 gap-2 sm:col-span-2">
                <div>
                  <label className="block mb-1 text-[#64748B]">Length (m)</label>
                  <input type="number" step="0.1" className="input-dark" value={bookForm.cargo_length_m} onChange={(e) => setBookForm({ ...bookForm, cargo_length_m: e.target.value })} />
                </div>
                <div>
                  <label className="block mb-1 text-[#64748B]">Width (m)</label>
                  <input type="number" step="0.1" className="input-dark" value={bookForm.cargo_width_m} onChange={(e) => setBookForm({ ...bookForm, cargo_width_m: e.target.value })} />
                </div>
                <div>
                  <label className="block mb-1 text-[#64748B]">Height (m)</label>
                  <input type="number" step="0.1" className="input-dark" value={bookForm.cargo_height_m} onChange={(e) => setBookForm({ ...bookForm, cargo_height_m: e.target.value })} />
                </div>
              </div>
              <div className="sm:col-span-2">
                <label className="block mb-1 font-medium text-[#334155]">Required vehicle category</label>
                <div className="flex gap-2">
                  <select className="input-dark flex-1" value={bookForm.required_vehicle_type} onChange={(e) => setBookForm({ ...bookForm, required_vehicle_type: e.target.value })}>
                    <option value="">Auto-recommend based on cargo</option>
                    {(recs?.recommendations || []).map((r) => (
                      <option key={r.vehicle_type} value={r.vehicle_type} disabled={!r.suitable}>
                        {r.vehicle_type} ({r.max_capacity_tons} MT){r.suitable ? '' : ' — unsuitable'}
                      </option>
                    ))}
                  </select>
                  <button type="button" onClick={handleGetRecommendations} className="btn-secondary shrink-0">
                    Check trucks &amp; quote
                  </button>
                </div>
              </div>
              <div className="sm:col-span-2">
                <label className="block mb-1 text-[#64748B]">Additional requirements</label>
                <input className="input-dark" value={bookForm.additional_requirements} onChange={(e) => setBookForm({ ...bookForm, additional_requirements: e.target.value })} placeholder="Crane unloading, tarpaulin, night delivery…" />
              </div>
              <div className="sm:col-span-2">
                <label className="block mb-1 text-[#64748B]">Cargo image / document (optional, PDF/JPG/PNG ≤ 5 MB)</label>
                <input type="file" accept=".pdf,.jpg,.jpeg,.png,.webp" onChange={(e) => setBookFile(e.target.files?.[0] || null)} className="input-dark py-1.5" />
              </div>
            </div>
            <div className="flex justify-end pt-2">
              <button type="submit" disabled={busy} className="btn-primary bg-[#0F2744] py-2 px-5">
                {busy ? 'Submitting…' : 'Submit Booking'}
              </button>
            </div>
          </form>

          {/* Recommendations & Price Estimate panel */}
          <div className="card p-4 space-y-3 text-xs h-fit">
            <div className="font-bold text-[#0F2744]">Vehicle Recommendations &amp; Estimate</div>
            {!recs ? (
              <div className="text-[#64748B] leading-relaxed">
                Enter cargo weight (and optional dimensions &amp; coordinates), then click <b>Check trucks &amp; quote</b> to view suitable vehicles and real rate-based price estimates.
              </div>
            ) : (
              <div className="space-y-2.5">
                <div className="p-2.5 rounded bg-[#F0FDFA] border border-[#99F6E4] text-[11px] text-[#0F766E]">
                  {recs.distance_calculated
                    ? `Estimated road distance: ${recs.distance_km} km`
                    : 'Add pickup & delivery coordinates for distance and price estimation.'}
                </div>
                {recs.recommendations.map((r) => (
                  <button
                    type="button"
                    key={r.vehicle_type}
                    disabled={!r.suitable}
                    onClick={() => setBookForm((f) => ({ ...f, required_vehicle_type: r.vehicle_type }))}
                    className={`w-full text-left p-2.5 rounded border transition-colors ${
                      bookForm.required_vehicle_type === r.vehicle_type
                        ? 'border-[#0F2744] bg-[#F8FAFC]'
                        : r.suitable
                        ? 'border-[#DCE3EA] hover:border-[#0D9488]'
                        : 'border-[#E2E8F0] bg-[#F8FAFC] opacity-55 cursor-not-allowed'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[#0F2744]">{r.vehicle_type}</span>
                      <span className="font-mono text-[10.5px]">{r.max_capacity_tons} MT</span>
                    </div>
                    <div className={`text-[10.5px] mt-0.5 ${r.suitable ? 'text-[#15803D]' : 'text-[#B91C1C]'}`}>{r.reason}</div>
                    {r.total_estimate > 0 && (
                      <div className="text-[11px] font-mono text-[#0F2744] mt-1">
                        Est. ₹{Math.round(r.total_estimate).toLocaleString('en-IN')} · {r.estimated_hours} hrs
                      </div>
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* 3. My Shipments */}
      {tab === 'shipments' && (
        <div className="card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr>
                  <th className="table-head">Booking ID</th>
                  <th className="table-head">Route</th>
                  <th className="table-head">Cargo</th>
                  <th className="table-head">Vehicle</th>
                  <th className="table-head">Est. Cost</th>
                  <th className="table-head">Status</th>
                </tr>
              </thead>
              <tbody>
                {bookings.length === 0 ? (
                  <tr><td colSpan={6} className="table-cell text-center text-[#64748B] py-8">No shipments booked yet.</td></tr>
                ) : bookings.map((b) => (
                  <tr key={b.id} className="hover:bg-[#FAF9F6]">
                    <td className="table-cell font-mono text-xs font-semibold">{b.booking_code}</td>
                    <td className="table-cell text-xs">{b.pickup_address} → {b.delivery_address}</td>
                    <td className="table-cell text-xs">{b.cargo_description} ({b.cargo_weight_tons} MT)</td>
                    <td className="table-cell font-mono text-[11px]">{b.vehicle_registration || b.required_vehicle_type || 'Pending'}</td>
                    <td className="table-cell font-mono text-xs">
                      {b.estimated_cost + b.additional_charges > 0
                        ? `₹${Math.round(b.estimated_cost + b.additional_charges).toLocaleString('en-IN')}`
                        : 'Pending quote'}
                    </td>
                    <td className="table-cell"><StatusBadge status={b.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 4. Live Tracking */}
      {tab === 'tracking' && (
        <div className="card p-4 space-y-3">
          <div className="text-[13px] font-semibold text-[#0F2744]">Live Shipment Tracking</div>
          {trackedVehicles.length === 0 ? (
            <div className="p-8 text-center text-xs text-[#64748B] bg-[#F8FAFC] rounded border border-[#E2E8F0]">
              No active shipments with live GPS coordinates yet. Once a vehicle is assigned and reporting GPS, its location will appear on the map below.
            </div>
          ) : (
            <FleetMap vehicles={trackedVehicles} depots={[]} customers={[]} routes={[]} showCustomers={false} showRoutes={false} height="380px" />
          )}
        </div>
      )}

      {/* 5. Invoices & Payments */}
      {tab === 'invoices' && (
        <div className="card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr>
                  <th className="table-head">Invoice</th>
                  <th className="table-head">Booking</th>
                  <th className="table-head text-right">Subtotal</th>
                  <th className="table-head text-right">GST (18%)</th>
                  <th className="table-head text-right">Total</th>
                  <th className="table-head">Status</th>
                  <th className="table-head text-right">Download</th>
                </tr>
              </thead>
              <tbody>
                {invoices.length === 0 ? (
                  <tr><td colSpan={7} className="table-cell text-center text-[#64748B] py-8">No invoices issued yet.</td></tr>
                ) : invoices.map((inv) => (
                  <tr key={inv.id} className="hover:bg-[#FAF9F6]">
                    <td className="table-cell font-mono text-xs font-semibold">{inv.invoice_code}</td>
                    <td className="table-cell font-mono text-xs">{inv.booking_code || '—'}</td>
                    <td className="table-cell text-right font-mono text-xs">₹{inv.subtotal.toLocaleString('en-IN')}</td>
                    <td className="table-cell text-right font-mono text-xs">₹{inv.tax_amount.toLocaleString('en-IN')}</td>
                    <td className="table-cell text-right font-mono text-xs font-semibold">₹{inv.total_amount.toLocaleString('en-IN')}</td>
                    <td className="table-cell"><StatusBadge status={inv.status} /></td>
                    <td className="table-cell text-right">
                      <button onClick={() => handleDownloadInvoice(inv)} className="btn-secondary py-1 px-2 text-[11px]">
                        <FileText className="w-3 h-3" /> Download
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 6. Support */}
      {tab === 'support' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <form onSubmit={handleSubmitTicket} className="card p-5 space-y-3 text-xs h-fit">
            <div className="text-[14px] font-bold text-[#0F2744]">Contact Logistics Support</div>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block mb-1 text-[#334155]">Category</label>
                <select className="input-dark" value={tktForm.category} onChange={(e) => setTktForm({ ...tktForm, category: e.target.value })}>
                  {['Shipment Issue', 'Billing Query', 'Complaint', 'General Inquiry'].map((c) => <option key={c}>{c}</option>)}
                </select>
              </div>
              <div>
                <label className="block mb-1 text-[#334155]">Booking (opt.)</label>
                <select className="input-dark" value={tktForm.booking_id} onChange={(e) => setTktForm({ ...tktForm, booking_id: e.target.value })}>
                  <option value="">None</option>
                  {bookings.map((b) => <option key={b.id} value={b.id}>{b.booking_code}</option>)}
                </select>
              </div>
            </div>
            <div>
              <label className="block mb-1 text-[#334155]">Subject *</label>
              <input required className="input-dark" value={tktForm.subject} onChange={(e) => setTktForm({ ...tktForm, subject: e.target.value })} />
            </div>
            <div>
              <label className="block mb-1 text-[#334155]">Message *</label>
              <textarea required rows={3} className="input-dark" value={tktForm.message} onChange={(e) => setTktForm({ ...tktForm, message: e.target.value })} />
            </div>
            <button type="submit" disabled={busy} className="btn-primary bg-[#0F2744]">
              <CheckCircle2 className="w-3.5 h-3.5" /> Submit ticket
            </button>
          </form>

          <div className="card overflow-hidden">
            <div className="px-4 py-3 border-b border-[#E2DFD7] bg-[#FAF9F6] text-[13px] font-semibold">
              My tickets ({tickets.length})
            </div>
            <div className="divide-y divide-[#EEEDE8]">
              {tickets.length === 0 ? (
                <div className="p-6 text-center text-xs text-[#64748B]">No support requests submitted yet.</div>
              ) : tickets.map((t) => (
                <div key={t.id} className="p-3.5 text-xs space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-[#0F2744]">{t.subject}</span>
                    <StatusBadge status={t.status === 'Open' ? 'Pending' : t.status === 'Resolved' ? 'Completed' : 'In Transit'} />
                  </div>
                  <div className="text-[10.5px] font-mono text-[#64748B]">{t.ticket_code} · {t.category}</div>
                  <div className="text-[#475569]">{t.message}</div>
                  {t.response_notes && (
                    <div className="mt-1 p-2 rounded bg-[#F0FDFA] border border-[#99F6E4] text-[#0F766E]">
                      <b>Support reply:</b> {t.response_notes}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
