import React, { useEffect, useState } from 'react';
import { Clock, MailCheck, ShieldAlert } from 'lucide-react';
import { api } from '../api/client';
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

const SIGNUP_ROLES = [
  { value: 'Customer', label: 'User (Customer)', requiresApproval: false, hint: 'Instant access to place orders & track deliveries.' },
  { value: 'Driver', label: 'Driver', requiresApproval: true, hint: 'Requires Administrator approval before sign-in.' },
  { value: 'Depot Manager', label: 'Manager (Depot)', requiresApproval: true, hint: 'Requires Administrator approval for depot access.' },
  { value: 'Logistics Manager', label: 'Logistics Manager', requiresApproval: true, hint: 'Requires Administrator approval for fleet access.' },
];

export default function LoginPage({ onSwitchPortal }) {
  const { login, register, resetPassword, updatePassword, passwordRecovery, supabaseEnabled } = useAuth();
  const toast = useToast();
  const [mode, setMode] = useState('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [selectedRole, setSelectedRole] = useState('Customer');
  const [businessName, setBusinessName] = useState('');
  const [address, setAddress] = useState('');
  const [depotId, setDepotId] = useState('');
  const [depots, setDepots] = useState([]);
  // Driver + Vehicle registration fields
  const [licenseNumber, setLicenseNumber] = useState('');
  const [licenseExpiry, setLicenseExpiry] = useState('');
  const [experienceYears, setExperienceYears] = useState('2');
  const [emergencyContact, setEmergencyContact] = useState('');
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
  const [confirmationEmail, setConfirmationEmail] = useState(null);
  const [pendingInfo, setPendingInfo] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (mode === 'register' && depots.length === 0) {
      api.get('/api/auth/depots').then(setDepots).catch(() => {});
    }
  }, [mode, depots.length]);

  const roleMeta = SIGNUP_ROLES.find((r) => r.value === selectedRole) || SIGNUP_ROLES[0];

  const handleSubmit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setConfirmationEmail(null);
    setPendingInfo(null);
    try {
      if (passwordRecovery) {
        await updatePassword(newPassword);
        toast.success('Password updated', 'Signed in with your new password.');
      } else if (mode === 'login') {
        await login(email, password);
        toast.success('Signed in', 'Welcome to MARGVIA.');
      } else if (mode === 'register') {
        const posNum = (v) => (v !== '' && Number(v) > 0 ? Number(v) : undefined);
        const vehiclePayload =
          selectedRole === 'Driver' && vehForm.registration_number.trim() && Number(vehForm.max_capacity_tons) > 0
            ? {
                registration_number: vehForm.registration_number.trim().toUpperCase(),
                vehicle_type: vehForm.vehicle_type,
                manufacturer: vehForm.manufacturer.trim() || undefined,
                model: vehForm.model.trim() || undefined,
                manufacturing_year: posNum(vehForm.manufacturing_year),
                max_capacity_tons: Number(vehForm.max_capacity_tons),
                num_axles: posNum(vehForm.num_axles),
                length_m: posNum(vehForm.length_m),
                width_m: posNum(vehForm.width_m),
                height_m: posNum(vehForm.height_m),
                ownership_type: vehForm.ownership_type,
              }
            : undefined;
        const res = await register({
          email: email.trim(),
          password,
          full_name: fullName.trim(),
          phone: phone.trim() || undefined,
          role: selectedRole,
          business_name: selectedRole === 'Customer' ? businessName.trim() || undefined : undefined,
          address: selectedRole === 'Customer' ? address.trim() || undefined : undefined,
          requested_depot_id: selectedRole === 'Depot Manager' && depotId ? depotId : undefined,
          license_number: selectedRole === 'Driver' ? licenseNumber.trim() || undefined : undefined,
          license_expiry_date: selectedRole === 'Driver' ? licenseExpiry || undefined : undefined,
          experience_years: selectedRole === 'Driver' && experienceYears !== '' ? Number(experienceYears) : undefined,
          emergency_contact: selectedRole === 'Driver' ? emergencyContact.trim() || undefined : undefined,
          vehicle: vehiclePayload,
        });
        if (res?.pendingApproval) {
          setPendingInfo(res);
          toast.info('Approval requested', 'Waiting for Administrator approval.');
        } else if (res?.needsEmailConfirmation) {
          setConfirmationEmail({
            email: res.email,
            needsApproval: res.needsApproval,
            requestedRole: res.requestedRole,
          });
          toast.info('Verify email', 'Check your inbox to activate your account.');
        } else {
          toast.success('Account created', 'Customer access granted.');
        }
      } else if (mode === 'forgot') {
        await resetPassword(email);
        toast.success('Reset sent', 'Check your inbox for a reset link.');
        setMode('login');
      }
    } catch (err) {
      toast.error('Access notice', err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F6F5F1] flex flex-col lg:flex-row">
      {/* Left: Pure white auth form */}
      <div className="lg:w-[460px] xl:w-[500px] bg-white border-r border-[#E2DFD7] flex flex-col justify-between p-8 lg:p-10 overflow-y-auto">
        <div className="flex items-center gap-2.5">
          <div className="relative w-8 h-8 rounded-[4px] bg-[#141413] text-[#F6F5F1] flex items-center justify-center font-bold text-sm tracking-tighter">
            M
            <span className="absolute -top-[1px] -right-[1px] w-2 h-2 bg-[#C2410C] rounded-tr-[4px]" />
          </div>
          <span className="text-[14px] font-extrabold tracking-[0.07em] text-[#141413]">MARGVIA</span>
        </div>

        <div className="my-8 lg:my-6">
          <h1 className="text-[22px] font-bold text-[#141413] tracking-[-0.025em]">
            {passwordRecovery
              ? 'Set a new password'
              : mode === 'register'
              ? 'Create account'
              : mode === 'forgot'
              ? 'Reset password'
              : 'Sign in to dispatch'}
          </h1>
          <p className="text-[12.5px] text-[#6E6B63] mt-1">
            {mode === 'register'
              ? 'Users (Customers) get instant access. All other roles need Admin approval.'
              : supabaseEnabled
              ? 'Supabase Auth protected workspace.'
              : 'Local workspace access.'}
          </p>

          {pendingInfo ? (
            <div className="mt-6 p-4 border border-[#FDE68A] bg-[#FFFBEB] rounded-md space-y-2.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#92400E]">
                <Clock className="w-4 h-4" /> Pending Administrator approval
              </div>
              <p className="text-xs text-[#78350F] leading-relaxed">
                Your request for <b>{pendingInfo.requestedRole}</b> access (<b>{pendingInfo.email}</b>) has been
                submitted. You will be able to sign in once the Administrator approves it.
              </p>
              <button
                onClick={() => {
                  setPendingInfo(null);
                  setMode('login');
                }}
                className="btn-primary mt-1"
              >
                Back to sign in
              </button>
            </div>
          ) : confirmationEmail ? (
            <div className="mt-6 p-4 border border-[#BBF7D0] bg-[#F0FDF4] rounded-md space-y-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#166534]">
                <MailCheck className="w-4 h-4" /> Confirmation email sent
              </div>
              <p className="text-xs text-[#15803D] leading-relaxed">
                Open the link sent to <b>{confirmationEmail.email || confirmationEmail}</b>, then return here to sign in.
                {confirmationEmail.needsApproval && (
                  <>
                    {' '}Your <b>{confirmationEmail.requestedRole}</b> request will also require Administrator approval before access is granted.
                  </>
                )}
              </p>
              <button
                onClick={() => {
                  setConfirmationEmail(null);
                  setMode('login');
                }}
                className="btn-primary mt-1"
              >
                Back to sign in
              </button>
            </div>
          ) : (
            <>
              <form onSubmit={handleSubmit} className="space-y-3 mt-5">
                {passwordRecovery ? (
                  <div>
                    <label className="text-[11.5px] font-medium text-[#4F4D47] block mb-1">New password</label>
                    <input
                      required
                      minLength={6}
                      type="password"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      className="input-dark"
                    />
                  </div>
                ) : (
                  <>
                    {mode === 'register' && (
                      <>
                        <div>
                          <label className="text-[11.5px] font-medium text-[#4F4D47] block mb-1">Account type</label>
                          <div className="grid grid-cols-2 gap-1.5">
                            {SIGNUP_ROLES.map((r) => (
                              <button
                                key={r.value}
                                type="button"
                                onClick={() => setSelectedRole(r.value)}
                                className={`px-2.5 py-2 rounded-[4px] border text-left transition-colors ${
                                  selectedRole === r.value
                                    ? 'border-[#141413] bg-[#FAF9F6] text-[#141413]'
                                    : 'border-[#E2DFD7] bg-white text-[#5D5B55] hover:border-[#CBC6BA]'
                                }`}
                              >
                                <div className="text-[11.5px] font-semibold leading-tight">{r.label}</div>
                                <div className={`text-[9.5px] mt-0.5 font-mono ${r.requiresApproval ? 'text-[#B45309]' : 'text-[#15803D]'}`}>
                                  {r.requiresApproval ? 'Needs approval' : 'Instant access'}
                                </div>
                              </button>
                            ))}
                          </div>
                          {roleMeta.requiresApproval && (
                            <div className="mt-2 p-2.5 rounded border border-[#FDE68A] bg-[#FFFBEB] text-[11px] text-[#78350F] flex items-start gap-2">
                              <ShieldAlert className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#B45309]" />
                              <span>
                                <b>{roleMeta.label}</b> accounts are locked until approved by the Administrator.
                              </span>
                            </div>
                          )}
                        </div>

                        <div>
                          <label className="text-[11.5px] font-medium text-[#4F4D47] block mb-1">Full name</label>
                          <input required value={fullName} onChange={(e) => setFullName(e.target.value)} className="input-dark" />
                        </div>

                        <div className="grid grid-cols-2 gap-2.5">
                          <div>
                            <label className="text-[11.5px] font-medium text-[#4F4D47] block mb-1">Phone</label>
                            <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+91-98480-00000" className="input-dark" />
                          </div>
                          {selectedRole === 'Customer' && (
                            <div>
                              <label className="text-[11.5px] font-medium text-[#4F4D47] block mb-1">Business (opt.)</label>
                              <input value={businessName} onChange={(e) => setBusinessName(e.target.value)} placeholder="Company name" className="input-dark" />
                            </div>
                          )}
                          {selectedRole === 'Depot Manager' && (
                            <div>
                              <label className="text-[11.5px] font-medium text-[#4F4D47] block mb-1">Requested depot</label>
                              <select
                                value={depotId}
                                onChange={(e) => setDepotId(e.target.value)}
                                className="input-dark text-xs py-2"
                              >
                                <option value="">Select depot…</option>
                                {depots.map((d) => (
                                  <option key={d.id} value={d.id}>{d.code} — {d.name}</option>
                                ))}
                              </select>
                            </div>
                          )}
                        </div>

                        {selectedRole === 'Customer' && (
                          <div>
                            <label className="text-[11.5px] font-medium text-[#4F4D47] block mb-1">Delivery address (opt.)</label>
                            <input value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Street, city" className="input-dark" />
                          </div>
                        )}

                        {selectedRole === 'Driver' && (
                          <div className="p-3 rounded-md border border-[#DFDBD2] bg-[#FAF9F6] space-y-2.5">
                            <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#4F4D47]">
                              Driver licence details
                            </div>
                            <div className="grid grid-cols-2 gap-2">
                              <div>
                                <label className="text-[10.5px] text-[#5D5B55] block mb-0.5">Licence number *</label>
                                <input required value={licenseNumber} onChange={(e) => setLicenseNumber(e.target.value)} placeholder="AP16-2020-..." className="input-dark py-1.5 text-xs font-mono" />
                              </div>
                              <div>
                                <label className="text-[10.5px] text-[#5D5B55] block mb-0.5">Licence expiry</label>
                                <input type="date" value={licenseExpiry} onChange={(e) => setLicenseExpiry(e.target.value)} className="input-dark py-1.5 text-xs" />
                              </div>
                              <div>
                                <label className="text-[10.5px] text-[#5D5B55] block mb-0.5">Experience (yrs)</label>
                                <input type="number" min="0" max="60" value={experienceYears} onChange={(e) => setExperienceYears(e.target.value)} className="input-dark py-1.5 text-xs" />
                              </div>
                              <div>
                                <label className="text-[10.5px] text-[#5D5B55] block mb-0.5">Emergency contact</label>
                                <input value={emergencyContact} onChange={(e) => setEmergencyContact(e.target.value)} placeholder="+91-..." className="input-dark py-1.5 text-xs" />
                              </div>
                            </div>

                            <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#4F4D47] pt-1 border-t border-[#E2DFD7]">
                              Vehicle information (required for review)
                            </div>
                            <div className="grid grid-cols-2 gap-2">
                              <div>
                                <label className="text-[10.5px] text-[#5D5B55] block mb-0.5">Reg. number *</label>
                                <input required value={vehForm.registration_number} onChange={(e) => setVehForm({ ...vehForm, registration_number: e.target.value })} placeholder="AP39TA1234" className="input-dark py-1.5 text-xs font-mono uppercase" />
                              </div>
                              <div>
                                <label className="text-[10.5px] text-[#5D5B55] block mb-0.5">Category *</label>
                                <select value={vehForm.vehicle_type} onChange={(e) => setVehForm({ ...vehForm, vehicle_type: e.target.value })} className="input-dark py-1.5 text-xs">
                                  {VEHICLE_TYPES.map((vt) => <option key={vt} value={vt}>{vt}</option>)}
                                </select>
                              </div>
                              <div>
                                <label className="text-[10.5px] text-[#5D5B55] block mb-0.5">Manufacturer</label>
                                <input value={vehForm.manufacturer} onChange={(e) => setVehForm({ ...vehForm, manufacturer: e.target.value })} placeholder="Tata / Ashok Leyland" className="input-dark py-1.5 text-xs" />
                              </div>
                              <div>
                                <label className="text-[10.5px] text-[#5D5B55] block mb-0.5">Model</label>
                                <input value={vehForm.model} onChange={(e) => setVehForm({ ...vehForm, model: e.target.value })} placeholder="Prima 5530.S" className="input-dark py-1.5 text-xs" />
                              </div>
                              <div>
                                <label className="text-[10.5px] text-[#5D5B55] block mb-0.5">Capacity (MT) *</label>
                                <input required type="number" min="0.5" step="0.5" value={vehForm.max_capacity_tons} onChange={(e) => setVehForm({ ...vehForm, max_capacity_tons: e.target.value })} placeholder="35" className="input-dark py-1.5 text-xs" />
                              </div>
                              <div>
                                <label className="text-[10.5px] text-[#5D5B55] block mb-0.5">Ownership</label>
                                <select value={vehForm.ownership_type} onChange={(e) => setVehForm({ ...vehForm, ownership_type: e.target.value })} className="input-dark py-1.5 text-xs">
                                  <option value="Owned">Owned</option>
                                  <option value="Leased">Leased</option>
                                  <option value="Attached">Attached</option>
                                </select>
                              </div>
                              <div>
                                <label className="text-[10.5px] text-[#5D5B55] block mb-0.5">Year</label>
                                <input type="number" min="1985" max="2030" value={vehForm.manufacturing_year} onChange={(e) => setVehForm({ ...vehForm, manufacturing_year: e.target.value })} placeholder="2023" className="input-dark py-1.5 text-xs" />
                              </div>
                              <div>
                                <label className="text-[10.5px] text-[#5D5B55] block mb-0.5">Axles</label>
                                <input type="number" min="2" max="20" value={vehForm.num_axles} onChange={(e) => setVehForm({ ...vehForm, num_axles: e.target.value })} placeholder="6" className="input-dark py-1.5 text-xs" />
                              </div>
                            </div>
                            <div className="grid grid-cols-3 gap-2">
                              <div>
                                <label className="text-[10.5px] text-[#5D5B55] block mb-0.5">Length (m)</label>
                                <input type="number" step="0.1" min="0.5" max="100" placeholder="12.2" value={vehForm.length_m} onChange={(e) => setVehForm({ ...vehForm, length_m: e.target.value })} className="input-dark py-1.5 text-xs" />
                              </div>
                              <div>
                                <label className="text-[10.5px] text-[#5D5B55] block mb-0.5">Width (m)</label>
                                <input type="number" step="0.1" min="0.5" max="20" placeholder="2.5" value={vehForm.width_m} onChange={(e) => setVehForm({ ...vehForm, width_m: e.target.value })} className="input-dark py-1.5 text-xs" />
                              </div>
                              <div>
                                <label className="text-[10.5px] text-[#5D5B55] block mb-0.5">Height (m)</label>
                                <input type="number" step="0.1" min="0.5" max="20" placeholder="3.2" value={vehForm.height_m} onChange={(e) => setVehForm({ ...vehForm, height_m: e.target.value })} className="input-dark py-1.5 text-xs" />
                              </div>
                            </div>
                            <p className="text-[10px] text-[#6E6B63]">
                              After approval, upload RC, Insurance, FC, Permit, PUC &amp; Licence inside your Driver Dashboard.
                            </p>
                          </div>
                        )}
                      </>
                    )}

                    <div>
                      <label className="text-[11.5px] font-medium text-[#4F4D47] block mb-1">Email address</label>
                      <input required type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="input-dark" />
                    </div>

                    {mode !== 'forgot' && (
                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <label className="text-[11.5px] font-medium text-[#4F4D47]">Password</label>
                          {mode === 'login' && supabaseEnabled && (
                            <button type="button" onClick={() => setMode('forgot')} className="text-[11px] text-[#5D5B55] hover:text-[#141413] underline">
                              Forgot?
                            </button>
                          )}
                        </div>
                        <input required minLength={6} type="password" value={password} onChange={(e) => setPassword(e.target.value)} className="input-dark" />
                      </div>
                    )}
                  </>
                )}

                <button type="submit" disabled={busy} className="btn-primary w-full justify-center py-2.5 text-[12.5px]">
                  {busy
                    ? 'Working…'
                    : passwordRecovery
                    ? 'Save new password'
                    : mode === 'register'
                    ? roleMeta.requiresApproval
                      ? `Request ${roleMeta.label} access`
                      : 'Create Customer account'
                    : mode === 'forgot'
                    ? 'Send reset link'
                    : 'Continue'}
                </button>
              </form>

              {!passwordRecovery && (
                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-[12px] text-[#6E6B63]">
                  <div>
                    {mode === 'login' ? (
                      <>Need an account? <button type="button" onClick={() => setMode('register')} className="text-[#141413] font-semibold hover:underline">Register</button></>
                    ) : (
                      <>Already registered? <button type="button" onClick={() => setMode('login')} className="text-[#141413] font-semibold hover:underline">Sign in</button></>
                    )}
                  </div>
                  {onSwitchPortal && (
                    <div className="flex items-center gap-3 text-[11.5px]">
                      <button type="button" onClick={() => onSwitchPortal('customer')} className="hover:text-[#141413] underline">Customer Portal</button>
                      <button type="button" onClick={() => onSwitchPortal('manager')} className="hover:text-[#141413] underline">Manager Portal</button>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        <div className="text-[11px] text-[#8A877F] font-mono">
          VJA · GNT · ELR &nbsp;|&nbsp; MD-CVRP
        </div>
      </div>

      {/* Right: Quiet architectural corridor schematic */}
      <div className="hidden lg:flex flex-1 flex-col justify-between p-12 bg-[#EFECE5] relative overflow-hidden">
        <div className="text-[11px] font-mono uppercase tracking-[0.12em] text-[#6E6B63]">
          Andhra Pradesh Freight Corridor — NH-16
        </div>

        <svg viewBox="0 0 640 360" className="w-full max-w-2xl mx-auto opacity-95" xmlns="http://www.w3.org/2000/svg">
          {[60, 120, 180, 240, 300].map((y) => (
            <line key={`h-${y}`} x1="0" y1={y} x2="640" y2={y} stroke="#DCD7CC" strokeWidth="1" />
          ))}
          {[80, 160, 240, 320, 400, 480, 560].map((x) => (
            <line key={`v-${x}`} x1={x} y1="0" x2={x} y2="360" stroke="#DCD7CC" strokeWidth="1" />
          ))}
          <polyline points="110,275 295,180 520,92" fill="none" stroke="#141413" strokeWidth="2.5" />
          <polyline points="295,180 215,96" fill="none" stroke="#8A877F" strokeWidth="1.5" strokeDasharray="5,5" />
          <polyline points="295,180 410,255" fill="none" stroke="#8A877F" strokeWidth="1.5" strokeDasharray="5,5" />
          <polyline points="110,275 225,292" fill="none" stroke="#8A877F" strokeWidth="1.5" strokeDasharray="4,4" />
          <polyline points="520,92 565,165" fill="none" stroke="#8A877F" strokeWidth="1.5" strokeDasharray="4,4" />
          {[[215,96],[410,255],[225,292],[565,165],[175,235],[360,150],[460,130],[250,210]].map(([cx, cy], i) => (
            <circle key={i} cx={cx} cy={cy} r="4.5" fill="#EFECE5" stroke="#5D5B55" strokeWidth="1.8" />
          ))}
          <circle cx="242" cy="208" r="14" fill="none" stroke="#C2410C" strokeWidth="1.5" strokeDasharray="3,3" />
          <rect x="236" y="202" width="12" height="12" rx="2" fill="#C2410C" />
          <text x="256" y="230" fontSize="10" fontFamily="IBM Plex Mono, monospace" fill="#9A3412" fontWeight="600">
            AP39TA5699 · RECOVERY
          </text>
          {[
            { x: 110, y: 275, label: 'DEP-GNT', sub: '16.3067°N 80.4365°E' },
            { x: 295, y: 180, label: 'DEP-VJA', sub: '16.5062°N 80.6480°E' },
            { x: 520, y: 92, label: 'DEP-ELR', sub: '16.7107°N 81.0952°E' },
          ].map((d) => (
            <g key={d.label}>
              <rect x={d.x - 8} y={d.y - 8} width="16" height="16" rx="2" fill="#141413" stroke="#FFFFFF" strokeWidth="2" />
              <text x={d.x} y={d.y - 16} fontSize="11" fontFamily="IBM Plex Mono, monospace" fontWeight="600" fill="#141413" textAnchor="middle">
                {d.label}
              </text>
              <text x={d.x} y={d.y + 24} fontSize="9.5" fontFamily="IBM Plex Mono, monospace" fill="#6E6B63" textAnchor="middle">
                {d.sub}
              </text>
            </g>
          ))}
        </svg>

        <div className="flex items-end justify-between border-t border-[#D4D0C5] pt-4 text-[11.5px] text-[#5D5B55]">
          <div>
            <div className="font-semibold text-[#141413]">Role-Approved Multi-Depot Dispatch</div>
            <div className="text-[#6E6B63] mt-0.5">Customers get instant access; Driver &amp; Depot roles require Admin approval.</div>
          </div>
          <div className="font-mono text-[10.5px] text-[#6E6B63] whitespace-nowrap">
            3 DEPOTS · 10 TRUCKS · 20 STOPS
          </div>
        </div>
      </div>
    </div>
  );
}
