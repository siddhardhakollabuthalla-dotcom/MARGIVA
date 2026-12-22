import React, { useState } from 'react';
import { ArrowRight, Building2, Eye, EyeOff, Mail, ShieldCheck } from 'lucide-react';
import AnimatedFleetHero from '../components/AnimatedFleetHero';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';

export default function ManagerLoginPage({ onSwitchPortal }) {
  const { login, resetPassword, supabaseEnabled } = useAuth();
  const toast = useToast();
  const [mode, setMode] = useState('login'); // 'login' | 'forgot'
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPwd, setShowPwd] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [noticeMsg, setNoticeMsg] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    setNoticeMsg('');
    setBusy(true);
    try {
      if (mode === 'forgot') {
        await resetPassword(identifier.trim());
        setNoticeMsg('Password reset link sent to your email.');
        setMode('login');
      } else {
        const profile = await login(identifier.trim(), password);
        toast.success(`Signed in as ${profile?.role}`, 'Welcome to MARGVIA Manager Control Tower.');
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
                <div className="text-[10px] text-[#6E6B63] mt-0.5 font-medium">Manager control tower</div>
              </div>
            </div>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#EFECE5] text-[#141413] text-[10px] font-mono font-semibold uppercase tracking-[0.06em]">
              <Building2 className="w-3 h-3 text-[#C2410C]" /> Authorized
            </span>
          </div>

          {/* Unified Portal Switcher */}
          <div className="grid grid-cols-3 gap-1 p-1 rounded-md bg-[#EFECE5] border border-[#DFDBD2] text-[11px] font-semibold">
            <button
              type="button"
              onClick={() => onSwitchPortal('customer')}
              className="py-1.5 rounded-[4px] text-[#5D5B55] hover:text-[#141413] transition-colors"
            >
              Customer
            </button>
            <button
              type="button"
              className="py-1.5 rounded-[4px] bg-white text-[#141413] shadow-[0_1px_2px_rgba(20,20,19,0.08)]"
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
              {mode === 'forgot' ? 'Reset manager password' : 'Manager portal sign in'}
            </h1>
            <p className="text-[12.5px] text-[#6E6B63] mt-1">
              Dedicated workspace for <b>Depot Managers</b>, <b>Logistics Managers</b>, and <b>Administrators</b>.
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
            <div>
              <label className="block text-[#4F4D47] font-medium mb-1">
                {mode === 'forgot' ? 'Registered email' : 'Email or registered phone'}
              </label>
              <div className="relative">
                <Mail className="w-3.5 h-3.5 text-[#8A877F] absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  required
                  type={mode === 'forgot' ? 'email' : 'text'}
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  className="input-dark pl-8"
                  placeholder="manager@company.com or phone"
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

            <button
              type="submit"
              disabled={busy}
              className="w-full py-2.5 rounded-md bg-[#141413] hover:bg-[#2A2A27] text-[#FBFBF9] font-semibold inline-flex items-center justify-center gap-2 transition-all hover:shadow-md disabled:opacity-55"
            >
              {busy ? 'Verifying…' : mode === 'forgot' ? 'Send reset link' : 'Sign in to control tower'}
              {!busy && <ArrowRight className="w-3.5 h-3.5" />}
            </button>
          </form>

          <div className="p-3 rounded-md bg-[#FAF9F6] border border-[#E2DFD7] text-[11px] text-[#5D5B55] flex items-start gap-2">
            <ShieldCheck className="w-4 h-4 text-[#C2410C] shrink-0 mt-0.5" />
            <span>
              Unrestricted public manager signup is disabled. New Depot or Logistics Managers must be approved by the Administrator before signing in.
            </span>
          </div>
        </div>

        <div className="flex items-center justify-between text-[11px] text-[#8A877F] font-mono">
          <span>MARGVIA · Operations</span>
          <button onClick={() => onSwitchPortal('staff')} className="hover:text-[#141413] underline">
            Request access
          </button>
        </div>
      </div>

      {/* Right: Animated 3D South India Fleet Corridor Map */}
      <AnimatedFleetHero variant="manager" />
    </div>
  );
}
