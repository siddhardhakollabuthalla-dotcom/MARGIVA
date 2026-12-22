import React, { useState } from 'react';
import { ArrowRight, Eye, EyeOff, Lock, Mail, Package, ShieldCheck, Truck } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';

export default function CustomerLoginPage({ onSwitchPortal }) {
  const { login, register, resetPassword, supabaseEnabled } = useAuth();
  const toast = useToast();
  const [mode, setMode] = useState('login'); // 'login' | 'register' | 'forgot'
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPwd, setShowPwd] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [city, setCity] = useState('');
  const [state, setState] = useState('');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [noticeMsg, setNoticeMsg] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    setNoticeMsg('');
    setBusy(true);
    try {
      if (mode === 'login') {
        const profile = await login(identifier.trim(), password, { rememberMe });
        toast.success('Welcome back', `Signed in as ${profile?.full_name || 'Customer'}.`);
      } else if (mode === 'register') {
        if (password !== confirmPassword) {
          throw new Error('Passwords do not match.');
        }
        const res = await register({
          email: email.trim(),
          password,
          full_name: fullName.trim(),
          phone: phone.trim(),
          role: 'Customer',
          address: address.trim(),
          city: city.trim(),
          state: state.trim(),
        });
        if (res?.needsEmailConfirmation) {
          setNoticeMsg(`Verification link sent to ${res.email}. Confirm your email, then sign in here.`);
        } else {
          toast.success('Account created', 'Welcome to MARGIVA Customer Portal.');
        }
      } else {
        await resetPassword(identifier.trim());
        setNoticeMsg('Password reset email sent. Check your inbox.');
        setMode('login');
      }
    } catch (err) {
      setErrorMsg(err.message || 'Authentication failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F4F7F9] flex flex-col lg:flex-row">
      {/* Left welcome panel (Navy + Teal Indian logistics identity) */}
      <div className="hidden lg:flex lg:w-[46%] bg-[#0F2744] text-white p-12 flex-col justify-between relative overflow-hidden">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-md bg-[#0D9488] flex items-center justify-center font-bold text-sm">M</div>
          <div>
            <div className="text-[16px] font-extrabold tracking-[0.08em]">MARGIVA</div>
            <div className="text-[11px] text-[#94A3B8]">Customer Freight Portal</div>
          </div>
        </div>

        <div className="space-y-5 max-w-md z-10">
          <h1 className="text-[32px] font-bold leading-tight tracking-[-0.02em]">
            Book trucks, get smart recommendations &amp; track every shipment.
          </h1>
          <p className="text-[13.5px] text-[#CBD5E1] leading-relaxed">
            Instant self-registration for shippers and businesses. No waiting for admin approval—request quotes, monitor live deliveries, and manage invoices in one place.
          </p>
          <div className="grid grid-cols-2 gap-3 pt-2 text-xs">
            {[
              { icon: Truck, label: 'Capacity-matched trucks' },
              { icon: Package, label: 'End-to-end shipment history' },
              { icon: ShieldCheck, label: 'Verified fleet & drivers' },
              { icon: Lock, label: 'Private invoices & support' },
            ].map(({ icon: Icon, label }) => (
              <div key={label} className="flex items-center gap-2 bg-white/10 rounded-md px-3 py-2.5 border border-white/10">
                <Icon className="w-4 h-4 text-[#2DD4BF] shrink-0" />
                <span>{label}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="text-[11px] text-[#94A3B8] font-mono">
          MARGIVA Customer Access · Instant Onboarding
        </div>
      </div>

      {/* Right auth card */}
      <div className="flex-1 flex flex-col justify-center items-center p-6 sm:p-10">
        <div className="w-full max-w-md bg-white border border-[#DCE3EA] rounded-lg p-7 shadow-sm space-y-5">
          <div className="flex items-center justify-between">
            <div className="lg:hidden flex items-center gap-2">
              <div className="w-7 h-7 rounded bg-[#0F2744] text-white flex items-center justify-center font-bold text-xs">M</div>
              <span className="font-extrabold tracking-[0.06em] text-[#0F2744]">MARGIVA</span>
            </div>
            <span className="text-[10.5px] font-mono uppercase tracking-[0.08em] text-[#0D9488] font-semibold">
              Customer Portal
            </span>
          </div>

          <div>
            <h2 className="text-[22px] font-bold text-[#0F2744]">
              {mode === 'register' ? 'Create customer account' : mode === 'forgot' ? 'Reset password' : 'Customer Sign In'}
            </h2>
            <p className="text-xs text-[#64748B] mt-1">
              {mode === 'register'
                ? 'Instant access — no admin approval required.'
                : 'Sign in with your email address or registered mobile number.'}
            </p>
          </div>

          {errorMsg && (
            <div className="p-3 rounded-md bg-[#FEE2E2] border border-[#FECACA] text-xs text-[#991B1B]">
              {errorMsg}
            </div>
          )}
          {noticeMsg && (
            <div className="p-3 rounded-md bg-[#ECFDF5] border border-[#A7F3D0] text-xs text-[#065F46]">
              {noticeMsg}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-3.5 text-xs">
            {mode === 'register' ? (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[#334155] font-medium mb-1">Full name *</label>
                    <input required value={fullName} onChange={(e) => setFullName(e.target.value)} className="input-dark" placeholder="Your name" />
                  </div>
                  <div>
                    <label className="block text-[#334155] font-medium mb-1">Mobile number *</label>
                    <input required value={phone} onChange={(e) => setPhone(e.target.value)} className="input-dark" placeholder="+91 98480 00000" />
                  </div>
                </div>
                <div>
                  <label className="block text-[#334155] font-medium mb-1">Email address *</label>
                  <input required type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="input-dark" placeholder="you@company.com" />
                </div>
                <div>
                  <label className="block text-[#334155] font-medium mb-1">Address</label>
                  <input value={address} onChange={(e) => setAddress(e.target.value)} className="input-dark" placeholder="Street / industrial area" />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[#334155] font-medium mb-1">City</label>
                    <input value={city} onChange={(e) => setCity(e.target.value)} className="input-dark" />
                  </div>
                  <div>
                    <label className="block text-[#334155] font-medium mb-1">State</label>
                    <input value={state} onChange={(e) => setState(e.target.value)} className="input-dark" />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[#334155] font-medium mb-1">Password *</label>
                    <input required minLength={6} type={showPwd ? 'text' : 'password'} value={password} onChange={(e) => setPassword(e.target.value)} className="input-dark" />
                  </div>
                  <div>
                    <label className="block text-[#334155] font-medium mb-1">Confirm password *</label>
                    <input required minLength={6} type={showPwd ? 'text' : 'password'} value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} className="input-dark" />
                  </div>
                </div>
              </>
            ) : (
              <>
                <div>
                  <label className="block text-[#334155] font-medium mb-1">
                    {mode === 'forgot' ? 'Email address' : 'Email or mobile number'}
                  </label>
                  <div className="relative">
                    <Mail className="w-3.5 h-3.5 text-[#94A3B8] absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      required
                      type={mode === 'forgot' ? 'email' : 'text'}
                      value={identifier}
                      onChange={(e) => setIdentifier(e.target.value)}
                      className="input-dark pl-8"
                      placeholder="you@company.com or 9848000000"
                    />
                  </div>
                </div>
                {mode === 'login' && (
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-[#334155] font-medium">Password</label>
                      {supabaseEnabled && (
                        <button type="button" onClick={() => setMode('forgot')} className="text-[11px] text-[#0D9488] hover:underline">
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
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#64748B]"
                        aria-label="Toggle password visibility"
                      >
                        {showPwd ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  </div>
                )}
                {mode === 'login' && (
                  <label className="inline-flex items-center gap-2 text-[#475569] cursor-pointer">
                    <input type="checkbox" checked={rememberMe} onChange={(e) => setRememberMe(e.target.checked)} />
                    Remember me on this device
                  </label>
                )}
              </>
            )}

            <button
              type="submit"
              disabled={busy}
              className="w-full py-2.5 rounded-md bg-[#0F2744] hover:bg-[#16365E] text-white font-semibold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
            >
              {busy ? 'Please wait…' : mode === 'register' ? 'Create Account' : mode === 'forgot' ? 'Send Reset Link' : 'Sign In'}
              {!busy && <ArrowRight className="w-3.5 h-3.5" />}
            </button>
          </form>

          <div className="flex items-center justify-between text-xs text-[#64748B] pt-2 border-t border-[#E2E8F0]">
            {mode === 'login' ? (
              <button onClick={() => { setMode('register'); setErrorMsg(''); }} className="text-[#0D9488] font-semibold hover:underline">
                Create customer account
              </button>
            ) : (
              <button onClick={() => { setMode('login'); setErrorMsg(''); }} className="text-[#0D9488] font-semibold hover:underline">
                Back to sign in
              </button>
            )}
            <div className="flex items-center gap-3">
              <button onClick={() => onSwitchPortal('manager')} className="hover:text-[#0F2744] underline">
                Manager Portal
              </button>
              <button onClick={() => onSwitchPortal('staff')} className="hover:text-[#0F2744] underline">
                Driver / Admin
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
