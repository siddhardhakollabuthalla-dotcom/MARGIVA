import React, { useState } from 'react';
import { ArrowRight, Clock, Eye, EyeOff, Mail, ShieldAlert, Truck } from 'lucide-react';
import AnimatedFleetHero from '../components/AnimatedFleetHero';
import PortalSwitcher from '../components/PortalSwitcher';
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

export default function DriverLoginPage({ onSwitchPortal }) {
  const { login, register, resetPassword, supabaseEnabled } = useAuth();
  const toast = useToast();
  const [mode, setMode] = useState('login'); // 'login' | 'register' | 'forgot'
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPwd, setShowPwd] = useState(false);
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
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
  const [pendingInfo, setPendingInfo] = useState(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [noticeMsg, setNoticeMsg] = useState('');
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    setNoticeMsg('');
    setPendingInfo(null);
    setBusy(true);
    try {
      if (mode === 'forgot') {
        await resetPassword(email.trim());
        setNoticeMsg('Password reset link sent to your email.');
        setMode('login');
      } else if (mode === 'login') {
        const profile = await login(email.trim(), password);
        toast.success(`Welcome, ${profile?.full_name || 'Driver'}`, 'Opening your Driver Console.');
      } else {
        const posNum = (v) => (v !== '' && Number(v) > 0 ? Number(v) : undefined);
        const vehiclePayload =
          vehForm.registration_number.trim() && Number(vehForm.max_capacity_tons) > 0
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
          role: 'Driver',
          license_number: licenseNumber.trim() || undefined,
          license_expiry_date: licenseExpiry || undefined,
          experience_years: experienceYears !== '' ? Number(experienceYears) : undefined,
          emergency_contact: emergencyContact.trim() || undefined,
          vehicle: vehiclePayload,
        });
        if (res?.pendingApproval) {
          setPendingInfo(res);
          toast.info('Driver request submitted', 'Awaiting Administrator approval.');
        } else {
          toast.success('Signed in', 'Welcome to MARGVIA Driver Portal.');
        }
      }
    } catch (err) {
      setErrorMsg(err.message || 'Authentication failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F6F5F1] flex flex-col lg:flex-row">
      {/* Left: Dedicated Driver auth & vehicle registration column */}
      <div className="lg:w-[465px] xl:w-[510px] bg-white border-r border-[#E2DFD7] flex flex-col justify-between p-7 sm:p-9 overflow-y-auto auth-card-3d">
        <div className="space-y-5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="relative w-8 h-8 rounded-[4px] bg-[#141413] text-[#F6F5F1] flex items-center justify-center font-bold text-sm tracking-tighter">
                M
                <span className="absolute -top-[1px] -right-[1px] w-2 h-2 bg-[#C2410C] rounded-tr-[4px]" />
              </div>
              <div className="leading-none">
                <div className="text-[14px] font-extrabold tracking-[0.07em] text-[#141413]">MARGVIA</div>
                <div className="text-[10px] text-[#6E6B63] mt-0.5 font-medium">Driver highway console</div>
              </div>
            </div>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#EFECE5] text-[#141413] text-[10px] font-mono font-semibold uppercase tracking-[0.06em]">
              <Truck className="w-3 h-3 text-[#C2410C]" /> Driver
            </span>
          </div>

          <PortalSwitcher active="driver" onSwitchPortal={onSwitchPortal} />
        </div>

        <div className="my-6 space-y-4">
          <div>
            <h1 className="text-[23px] font-bold text-[#141413] tracking-[-0.025em]">
              {mode === 'register'
                ? 'Driver & vehicle registration'
                : mode === 'forgot'
                ? 'Reset driver password'
                : 'Driver portal sign in'}
            </h1>
            <p className="text-[12.5px] text-[#6E6B63] mt-1">
              {mode === 'register'
                ? 'Submit your licence & vehicle specs for Administrator approval.'
                : 'View your assigned route, cargo manifest, documents, and report delays or breakdowns.'}
            </p>
          </div>

          {pendingInfo ? (
            <div className="p-4 border border-[#FDE68A] bg-[#FFFBEB] rounded-md space-y-2.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#92400E]">
                <Clock className="w-4 h-4" /> Pending Administrator approval
              </div>
              <p className="text-xs text-[#78350F] leading-relaxed">
                Your <b>Driver</b> registration (<b>{pendingInfo.email}</b>) and vehicle details have been submitted.
                You will be able to sign in once approved by the Administrator.
              </p>
              <button
                onClick={() => {
                  setPendingInfo(null);
                  setMode('login');
                }}
                className="btn-primary mt-1"
              >
                Back to driver sign in
              </button>
            </div>
          ) : (
            <>
              {errorMsg && (
                <div className="p-3 rounded-md bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#991B1B]">
                  {errorMsg}
                </div>
              )}
              {noticeMsg && (
                <div className="p-3 rounded-md bg-[#F0FDF4] border border-[#BBF7D0] text-xs text-[#166534]">
                  {noticeMsg}
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-3 text-xs">
                {mode === 'register' && (
                  <>
                    <div className="p-2.5 rounded border border-[#FDE68A] bg-[#FFFBEB] text-[11px] text-[#78350F] flex items-start gap-2">
                      <ShieldAlert className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#B45309]" />
                      <span>New Driver accounts remain locked until approved by the Administrator.</span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-[#4F4D47] font-medium mb-1">Full name *</label>
                        <input required value={fullName} onChange={(e) => setFullName(e.target.value)} className="input-dark" placeholder="Ramesh Kumar" />
                      </div>
                      <div>
                        <label className="block text-[#4F4D47] font-medium mb-1">Mobile number *</label>
                        <input required value={phone} onChange={(e) => setPhone(e.target.value)} className="input-dark" placeholder="+91 98480 00000" />
                      </div>
                    </div>

                    <div className="p-3 rounded-md border border-[#DFDBD2] bg-[#FAF9F6] space-y-2.5">
                      <div className="text-[10.5px] font-semibold uppercase tracking-[0.06em] text-[#4F4D47]">
                        Licence details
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

                      <div className="text-[10.5px] font-semibold uppercase tracking-[0.06em] text-[#4F4D47] pt-1.5 border-t border-[#E2DFD7]">
                        Vehicle information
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
                        Upload RC, Insurance, FC, Permit, PUC &amp; Licence inside your Driver Dashboard after approval.
                      </p>
                    </div>
                  </>
                )}

                <div>
                  <label className="block text-[#4F4D47] font-medium mb-1">
                    {mode === 'forgot' ? 'Registered email' : 'Email or phone number'}
                  </label>
                  <div className="relative">
                    <Mail className="w-3.5 h-3.5 text-[#8A877F] absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      required
                      type={mode === 'register' || mode === 'forgot' ? 'email' : 'text'}
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="input-dark pl-8"
                      placeholder="driver@margiva.com"
                    />
                  </div>
                </div>

                {mode !== 'forgot' && (
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-[#4F4D47] font-medium">Password</label>
                      {mode === 'login' && supabaseEnabled && (
                        <button type="button" onClick={() => setMode('forgot')} className="text-[11px] text-[#C2410C] hover:underline font-medium">
                          Forgot password?
                        </button>
                      )}
                    </div>
                    <div className="relative">
                      <input
                        required
                        minLength={6}
                        type={showPwd ? 'text' : 'password'}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        className="input-dark pr-9"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPwd((s) => !s)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#6E6B63] hover:text-[#141413]"
                        aria-label="Toggle password visibility"
                      >
                        {showPwd ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={busy}
                  className="w-full py-2.5 rounded-md bg-[#141413] hover:bg-[#2A2A27] text-[#FBFBF9] font-semibold inline-flex items-center justify-center gap-2 transition-all hover:shadow-md disabled:opacity-55"
                >
                  {busy
                    ? 'Please wait…'
                    : mode === 'register'
                    ? 'Submit driver registration'
                    : mode === 'forgot'
                    ? 'Send reset link'
                    : 'Sign in to driver console'}
                  {!busy && <ArrowRight className="w-3.5 h-3.5" />}
                </button>
              </form>

              <div className="flex items-center justify-between text-xs text-[#6E6B63] pt-3 border-t border-[#E2DFD7]">
                {mode === 'login' ? (
                  <button
                    onClick={() => {
                      setMode('register');
                      setErrorMsg('');
                    }}
                    className="text-[#C2410C] font-semibold hover:underline"
                  >
                    New driver? Register vehicle
                  </button>
                ) : (
                  <button
                    onClick={() => {
                      setMode('login');
                      setErrorMsg('');
                    }}
                    className="text-[#C2410C] font-semibold hover:underline"
                  >
                    Back to driver sign in
                  </button>
                )}
                <span className="font-mono text-[10px] text-[#8A877F]">Admin approval gated</span>
              </div>
            </>
          )}
        </div>

        <div className="text-[11px] text-[#8A877F] font-mono">
          MARGVIA · Highway Fleet Operations
        </div>
      </div>

      {/* Right: Real-Life 3D Indian Expressway Cab Animation */}
      <AnimatedFleetHero variant="driver" />
    </div>
  );
}
