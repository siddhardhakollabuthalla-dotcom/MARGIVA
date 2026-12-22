import React, { useState } from 'react';
import { ArrowRight, Eye, EyeOff, Mail } from 'lucide-react';
import AnimatedFleetHero from '../components/AnimatedFleetHero';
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
          toast.success('Account created', 'Welcome to MARGVIA Customer Portal.');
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
    <div className="min-h-screen bg-[#F6F5F1] flex flex-col lg:flex-row">
      {/* Left: Cohesive warm-stone auth column */}
      <div className="lg:w-[460px] xl:w-[500px] bg-white border-r border-[#E2DFD7] flex flex-col justify-between p-7 sm:p-9 lg:p-10 overflow-y-auto auth-card-3d">
        <div className="space-y-5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="relative w-8 h-8 rounded-[4px] bg-[#141413] text-[#F6F5F1] flex items-center justify-center font-bold text-sm tracking-tighter">
                M
                <span className="absolute -top-[1px] -right-[1px] w-2 h-2 bg-[#C2410C] rounded-tr-[4px]" />
              </div>
              <div className="leading-none">
                <div className="text-[14px] font-extrabold tracking-[0.07em] text-[#141413]">MARGVIA</div>
                <div className="text-[10px] text-[#6E6B63] mt-0.5 font-medium">Fleet dispatch &amp; freight</div>
              </div>
            </div>
            <span className="text-[10px] font-mono uppercase tracking-[0.08em] px-2 py-0.5 rounded bg-[#EFECE5] text-[#141413] font-semibold">
              Customer
            </span>
          </div>

          {/* Unified Portal Switcher */}
          <div className="grid grid-cols-3 gap-1 p-1 rounded-md bg-[#EFECE5] border border-[#DFDBD2] text-[11px] font-semibold">
            <button
              type="button"
              className="py-1.5 rounded-[4px] bg-white text-[#141413] shadow-[0_1px_2px_rgba(20,20,19,0.08)]"
            >
              Customer
            </button>
            <button
              type="button"
              onClick={() => onSwitchPortal('manager')}
              className="py-1.5 rounded-[4px] text-[#5D5B55] hover:text-[#141413] transition-colors"
            >
              Manager
            </button>
            <button
              type="button"
              onClick={() => onSwitchPortal('staff')}
              className="py-1.5 rounded-[4px] text-[#5D5B55] hover:text-[#141413] transition-colors"
            >
              Driver / Admin
            </button>
          </div>
        </div>

        <div className="my-7 space-y-5">
          <div>
            <h1 className="text-[23px] font-bold text-[#141413] tracking-[-0.025em]">
              {mode === 'register' ? 'Create customer account' : mode === 'forgot' ? 'Reset password' : 'Customer sign in'}
            </h1>
            <p className="text-[12.5px] text-[#6E6B63] mt-1">
              {mode === 'register'
                ? 'Instant access — no admin approval required.'
                : 'Sign in with your email address or registered mobile number.'}
            </p>
          </div>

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

          <form onSubmit={handleSubmit} className="space-y-3.5 text-xs">
            {mode === 'register' ? (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[#4F4D47] font-medium mb-1">Full name *</label>
                    <input required value={fullName} onChange={(e) => setFullName(e.target.value)} className="input-dark" placeholder="Your name" />
                  </div>
                  <div>
                    <label className="block text-[#4F4D47] font-medium mb-1">Mobile number *</label>
                    <input required value={phone} onChange={(e) => setPhone(e.target.value)} className="input-dark" placeholder="+91 98480 00000" />
                  </div>
                </div>
                <div>
                  <label className="block text-[#4F4D47] font-medium mb-1">Email address *</label>
                  <input required type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="input-dark" placeholder="you@company.com" />
                </div>
                <div>
                  <label className="block text-[#4F4D47] font-medium mb-1">Address</label>
                  <input value={address} onChange={(e) => setAddress(e.target.value)} className="input-dark" placeholder="Street / industrial area" />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[#4F4D47] font-medium mb-1">City</label>
                    <input value={city} onChange={(e) => setCity(e.target.value)} className="input-dark" />
                  </div>
                  <div>
                    <label className="block text-[#4F4D47] font-medium mb-1">State</label>
                    <input value={state} onChange={(e) => setState(e.target.value)} className="input-dark" />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[#4F4D47] font-medium mb-1">Password *</label>
                    <input required minLength={6} type={showPwd ? 'text' : 'password'} value={password} onChange={(e) => setPassword(e.target.value)} className="input-dark" />
                  </div>
                  <div>
                    <label className="block text-[#4F4D47] font-medium mb-1">Confirm password *</label>
                    <input required minLength={6} type={showPwd ? 'text' : 'password'} value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} className="input-dark" />
                  </div>
                </div>
              </>
            ) : (
              <>
                <div>
                  <label className="block text-[#4F4D47] font-medium mb-1">
                    {mode === 'forgot' ? 'Email address' : 'Email or mobile number'}
                  </label>
                  <div className="relative">
                    <Mail className="w-3.5 h-3.5 text-[#8A877F] absolute left-2.5 top-1/2 -translate-y-1/2" />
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
                      <label className="text-[#4F4D47] font-medium">Password</label>
                      {supabaseEnabled && (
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
                {mode === 'login' && (
                  <label className="inline-flex items-center gap-2 text-[#5D5B55] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={rememberMe}
                      onChange={(e) => setRememberMe(e.target.checked)}
                      className="accent-[#141413]"
                    />
                    Remember me on this device
                  </label>
                )}
              </>
            )}

            <button
              type="submit"
              disabled={busy}
              className="w-full py-2.5 rounded-md bg-[#141413] hover:bg-[#2A2A27] text-[#FBFBF9] font-semibold inline-flex items-center justify-center gap-2 transition-all hover:shadow-md disabled:opacity-55"
            >
              {busy ? 'Please wait…' : mode === 'register' ? 'Create account' : mode === 'forgot' ? 'Send reset link' : 'Sign in'}
              {!busy && <ArrowRight className="w-3.5 h-3.5" />}
            </button>
          </form>

          <div className="flex items-center justify-between text-xs text-[#6E6B63] pt-3 border-t border-[#E2DFD7]">
            {mode === 'login' ? (
              <button onClick={() => { setMode('register'); setErrorMsg(''); }} className="text-[#C2410C] font-semibold hover:underline">
                Create customer account
              </button>
            ) : (
              <button onClick={() => { setMode('login'); setErrorMsg(''); }} className="text-[#C2410C] font-semibold hover:underline">
                Back to sign in
              </button>
            )}
            <span className="font-mono text-[10px] text-[#8A877F]">Instant onboarding</span>
          </div>
        </div>

        <div className="text-[11px] text-[#8A877F] font-mono">
          MARGVIA · Smart MD-CVRP Freight Network
        </div>
      </div>

      {/* Right: Animated 3D South India Fleet Corridor Map */}
      <AnimatedFleetHero variant="customer" />
    </div>
  );
}
