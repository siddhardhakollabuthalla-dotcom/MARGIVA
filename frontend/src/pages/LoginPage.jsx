import React, { useState } from 'react';
import { MailCheck } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';

const DEMO_ACCOUNTS = [
  { label: 'Admin', email: 'siddhardhakollabuthalla@gmail.com', pwd: '', role: 'Enter password' },
  { label: 'Manager', email: 'manager@fleetopt.local', pwd: 'manager123', role: 'Operations' },
  { label: 'Driver', email: 'driver@fleetopt.local', pwd: 'driver123', role: 'Mobile view' },
];

export default function LoginPage() {
  const { login, register, resetPassword, updatePassword, passwordRecovery, supabaseEnabled } = useAuth();
  const toast = useToast();
  const [mode, setMode] = useState('login');
  const [email, setEmail] = useState('siddhardhakollabuthalla@gmail.com');
  const [password, setPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [confirmationEmail, setConfirmationEmail] = useState(null);
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setConfirmationEmail(null);
    try {
      if (passwordRecovery) {
        await updatePassword(newPassword);
        toast.success('Password updated', 'Signed in with your new password.');
      } else if (mode === 'login') {
        await login(email, password);
        toast.success('Signed in', 'Welcome to MARGVIA.');
      } else if (mode === 'register') {
        const res = await register({ email, password, full_name: fullName, phone });
        if (res?.needsEmailConfirmation) {
          setConfirmationEmail(res.email);
          toast.info('Verify email', 'Check your inbox to activate your account.');
        } else {
          toast.success('Account created', 'Driver access granted.');
        }
      } else if (mode === 'forgot') {
        await resetPassword(email);
        toast.success('Reset sent', 'Check your inbox for a reset link.');
        setMode('login');
      }
    } catch (err) {
      toast.error('Sign in failed', err.message);
    } finally {
      setBusy(false);
    }
  };

  const quickLogin = async (acc) => {
    setEmail(acc.email);
    setPassword(acc.pwd);
    if (!acc.pwd) {
      toast.info('Admin email filled', 'Enter your administrator password to sign in.');
      return;
    }
    setBusy(true);
    try {
      await login(acc.email, acc.pwd);
      toast.success(`Signed in as ${acc.label}`);
    } catch (err) {
      toast.error('Login failed', err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F6F5F1] flex flex-col lg:flex-row">
      {/* Left: Pure white auth form */}
      <div className="lg:w-[460px] xl:w-[500px] bg-white border-r border-[#E2DFD7] flex flex-col justify-between p-8 lg:p-12">
        <div className="flex items-center gap-2.5">
          <div className="relative w-8 h-8 rounded-[4px] bg-[#141413] text-[#F6F5F1] flex items-center justify-center font-bold text-sm tracking-tighter">
            M
            <span className="absolute -top-[1px] -right-[1px] w-2 h-2 bg-[#C2410C] rounded-tr-[4px]" />
          </div>
          <span className="text-[14px] font-extrabold tracking-[0.07em] text-[#141413]">MARGVIA</span>
        </div>

        <div className="my-10 lg:my-0">
          <h1 className="text-[22px] font-bold text-[#141413] tracking-[-0.025em]">
            {passwordRecovery
              ? 'Set a new password'
              : mode === 'register'
              ? 'Create driver account'
              : mode === 'forgot'
              ? 'Reset password'
              : 'Sign in to dispatch'}
          </h1>
          <p className="text-[12.5px] text-[#6E6B63] mt-1">
            {supabaseEnabled ? 'Supabase Auth protected workspace.' : 'Local workspace access.'}
          </p>

          {confirmationEmail ? (
            <div className="mt-6 p-4 border border-[#BBF7D0] bg-[#F0FDF4] rounded-md space-y-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#166534]">
                <MailCheck className="w-4 h-4" /> Confirmation email sent
              </div>
              <p className="text-xs text-[#15803D] leading-relaxed">
                Open the link sent to <b>{confirmationEmail}</b>, then return here to sign in.
              </p>
              <button onClick={() => { setConfirmationEmail(null); setMode('login'); }} className="btn-primary mt-1">
                Back to sign in
              </button>
            </div>
          ) : (
            <>
              <form onSubmit={handleSubmit} className="space-y-3.5 mt-6">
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
                          <label className="text-[11.5px] font-medium text-[#4F4D47] block mb-1">Full name</label>
                          <input required value={fullName} onChange={(e) => setFullName(e.target.value)} className="input-dark" />
                        </div>
                        <div>
                          <label className="text-[11.5px] font-medium text-[#4F4D47] block mb-1">Phone</label>
                          <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+91-98480-00000" className="input-dark" />
                        </div>
                      </>
                    )}
                    <div>
                      <label className="text-[11.5px] font-medium text-[#4F4D47] block mb-1">Work email</label>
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
                    {mode === 'register' && (
                      <p className="text-[11px] text-[#6E6B63]">
                        Self-registered accounts default to <b>Driver</b> access until updated by an administrator.
                      </p>
                    )}
                  </>
                )}

                <button type="submit" disabled={busy} className="btn-primary w-full justify-center py-2.5 text-[12.5px]">
                  {busy
                    ? 'Working…'
                    : passwordRecovery
                    ? 'Save new password'
                    : mode === 'register'
                    ? 'Create account'
                    : mode === 'forgot'
                    ? 'Send reset link'
                    : 'Continue'}
                </button>
              </form>

              {!passwordRecovery && (
                <div className="mt-4 text-[12px] text-[#6E6B63]">
                  {mode === 'login' ? (
                    <>Need an account? <button type="button" onClick={() => setMode('register')} className="text-[#141413] font-semibold hover:underline">Register</button></>
                  ) : (
                    <>Already registered? <button type="button" onClick={() => setMode('login')} className="text-[#141413] font-semibold hover:underline">Sign in</button></>
                  )}
                </div>
              )}

              {mode === 'login' && !passwordRecovery && (
                <div className="mt-7 pt-5 border-t border-[#E2DFD7]">
                  <div className="text-[10.5px] uppercase tracking-[0.07em] font-semibold text-[#8A877F] mb-2">
                    Demo credentials
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {DEMO_ACCOUNTS.map((acc) => (
                      <button
                        key={acc.email}
                        type="button"
                        disabled={busy}
                        onClick={() => quickLogin(acc)}
                        className="px-2.5 py-2 rounded-[4px] border border-[#E2DFD7] hover:border-[#141413] bg-[#FAF9F6] text-left transition-colors"
                      >
                        <div className="text-[11.5px] font-semibold text-[#141413]">{acc.label}</div>
                        <div className="text-[10px] text-[#6E6B63]">{acc.role}</div>
                      </button>
                    ))}
                  </div>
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
          {/* Subtle survey grid */}
          {[60, 120, 180, 240, 300].map((y) => (
            <line key={`h-${y}`} x1="0" y1={y} x2="640" y2={y} stroke="#DCD7CC" strokeWidth="1" />
          ))}
          {[80, 160, 240, 320, 400, 480, 560].map((x) => (
            <line key={`v-${x}`} x1={x} y1="0" x2={x} y2="360" stroke="#DCD7CC" strokeWidth="1" />
          ))}

          {/* Corridor spines */}
          <polyline points="110,275 295,180 520,92" fill="none" stroke="#141413" strokeWidth="2.5" />
          <polyline points="295,180 215,96" fill="none" stroke="#8A877F" strokeWidth="1.5" strokeDasharray="5,5" />
          <polyline points="295,180 410,255" fill="none" stroke="#8A877F" strokeWidth="1.5" strokeDasharray="5,5" />
          <polyline points="110,275 225,292" fill="none" stroke="#8A877F" strokeWidth="1.5" strokeDasharray="4,4" />
          <polyline points="520,92 565,165" fill="none" stroke="#8A877F" strokeWidth="1.5" strokeDasharray="4,4" />

          {/* Secondary customer nodes */}
          {[[215,96],[410,255],[225,292],[565,165],[175,235],[360,150],[460,130],[250,210]].map(([cx, cy], i) => (
            <circle key={i} cx={cx} cy={cy} r="4.5" fill="#EFECE5" stroke="#5D5B55" strokeWidth="1.8" />
          ))}

          {/* Breakdown marker callout */}
          <circle cx="242" cy="208" r="14" fill="none" stroke="#C2410C" strokeWidth="1.5" strokeDasharray="3,3" />
          <rect x="236" y="202" width="12" height="12" rx="2" fill="#C2410C" />
          <text x="256" y="230" fontSize="10" fontFamily="IBM Plex Mono, monospace" fill="#9A3412" fontWeight="600">
            AP39TA5699 · RECOVERY
          </text>

          {/* 3 Depot Squares */}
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
            <div className="font-semibold text-[#141413]">Multi-Depot Routing &amp; Breakdown Recovery</div>
            <div className="text-[#6E6B63] mt-0.5">Capacity checks, cargo redistribution, and live reassignment across 3 depots.</div>
          </div>
          <div className="font-mono text-[10.5px] text-[#6E6B63] whitespace-nowrap">
            3 DEPOTS · 10 TRUCKS · 20 STOPS
          </div>
        </div>
      </div>
    </div>
  );
}
