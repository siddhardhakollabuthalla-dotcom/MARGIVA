import React, { useState } from 'react';
import { ArrowRight, Building2, Eye, EyeOff, Mail, ShieldCheck } from 'lucide-react';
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
        toast.success(`Signed in as ${profile?.role}`, `Welcome to MARGIVA Manager Portal.`);
      }
    } catch (err) {
      setErrorMsg(err.message || 'Authentication failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#0F2744] flex flex-col justify-center items-center p-6">
      <div className="w-full max-w-md bg-white rounded-lg border border-[#DCE3EA] shadow-xl p-7 space-y-5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded bg-[#0F2744] text-white flex items-center justify-center font-bold text-sm">M</div>
            <div>
              <div className="font-extrabold tracking-[0.06em] text-[#0F2744] text-sm leading-none">MARGIVA</div>
              <div className="text-[10px] text-[#64748B] mt-0.5">Manager Control Tower</div>
            </div>
          </div>
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#E0F2FE] text-[#0369A1] text-[10px] font-semibold">
            <Building2 className="w-3 h-3" /> Authorized Only
          </span>
        </div>

        <div>
          <h1 className="text-[21px] font-bold text-[#0F2744]">
            {mode === 'forgot' ? 'Reset Manager Password' : 'Manager Portal Sign In'}
          </h1>
          <p className="text-xs text-[#64748B] mt-1">
            Dedicated workspace for <b>Depot Managers</b>, <b>Logistics Managers</b>, and <b>Administrators</b>.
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
          <div>
            <label className="block text-[#334155] font-medium mb-1">
              {mode === 'forgot' ? 'Registered email' : 'Email or registered phone'}
            </label>
            <div className="relative">
              <Mail className="w-3.5 h-3.5 text-[#94A3B8] absolute left-2.5 top-1/2 -translate-y-1/2" />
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

          <button
            type="submit"
            disabled={busy}
            className="w-full py-2.5 rounded-md bg-[#0D9488] hover:bg-[#0F766E] text-white font-semibold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
          >
            {busy ? 'Verifying…' : mode === 'forgot' ? 'Send Reset Link' : 'Sign In to Manager Portal'}
            {!busy && <ArrowRight className="w-3.5 h-3.5" />}
          </button>
        </form>

        <div className="p-3 rounded-md bg-[#F8FAFC] border border-[#E2E8F0] text-[11px] text-[#475569] flex items-start gap-2">
          <ShieldCheck className="w-4 h-4 text-[#0D9488] shrink-0 mt-0.5" />
          <span>
            Unrestricted public manager signup is disabled. New Depot or Logistics Managers must be approved by the Administrator before signing in.
          </span>
        </div>

        <div className="flex items-center justify-between text-xs text-[#64748B] pt-2 border-t border-[#E2E8F0]">
          <button onClick={() => onSwitchPortal('customer')} className="text-[#0F2744] font-semibold hover:underline">
            Customer Portal
          </button>
          <button onClick={() => onSwitchPortal('staff')} className="hover:text-[#0F2744] underline">
            Driver / Request Access
          </button>
        </div>
      </div>
    </div>
  );
}
