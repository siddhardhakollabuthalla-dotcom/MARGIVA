import React, { useEffect, useState } from 'react';
import { RefreshCcw } from 'lucide-react';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { isSupabaseConfigured } from '../lib/supabase';

export default function SettingsPage({ onRefreshAll }) {
  const { canManage } = useAuth();
  const toast = useToast();
  const [health, setHealth] = useState(null);
  const [sim, setSim] = useState({ enabled: true, speed_multiplier: 8, tick_seconds: 2 });

  useEffect(() => {
    api.get('/api/health').then(setHealth).catch(() => {});
    api.get('/api/simulation/status').then(setSim).catch(() => {});
  }, []);

  const saveSim = async (e) => {
    e.preventDefault();
    try {
      const updated = await api.put('/api/simulation/config', {
        enabled: sim.enabled,
        speed_multiplier: Number(sim.speed_multiplier),
        tick_seconds: Number(sim.tick_seconds),
      });
      setSim((s) => ({ ...s, ...updated }));
      toast.success('Settings saved');
    } catch (err) {
      toast.error('Failed to save', err.message);
    }
  };

  const resetScenario = async () => {
    if (!window.confirm('Reset database to initial demo scenario (3 depots, 10 trucks, 20 customers)?')) return;
    try {
      await api.post('/api/simulation/reset');
      toast.success('Scenario reset');
      onRefreshAll?.();
    } catch (err) {
      toast.error('Reset failed', err.message);
    }
  };

  return (
    <div className="space-y-5 max-w-xl">
      <div>
        <h1 className="text-[20px] font-bold text-[#141413] tracking-[-0.02em]">Settings</h1>
        <p className="text-xs text-[#6E6B63] mt-0.5">System status &amp; GPS simulation controls</p>
      </div>

      <div className="card overflow-hidden">
        <div className="px-4 py-2.5 border-b border-[#E2DFD7] bg-[#FAF9F6] text-xs font-semibold text-[#141413]">Environment</div>
        <div className="divide-y divide-[#EEEDE8] text-xs">
          <div className="flex justify-between px-4 py-2.5"><span className="text-[#6E6B63]">API status</span><span className="font-mono font-semibold text-[#15803D]">{health?.status || '—'}</span></div>
          <div className="flex justify-between px-4 py-2.5"><span className="text-[#6E6B63]">Database</span><span className="font-mono text-[#141413]">{health?.database_mode || '—'}</span></div>
          <div className="flex justify-between px-4 py-2.5"><span className="text-[#6E6B63]">GPS mode</span><span className="font-mono text-[#B45309]">{health?.gps_mode || 'simulated'}</span></div>
          <div className="flex justify-between px-4 py-2.5"><span className="text-[#6E6B63]">WebSocket clients</span><span className="font-mono text-[#141413] tabular-nums">{health?.ws_clients ?? 0}</span></div>
          <div className="flex justify-between px-4 py-2.5"><span className="text-[#6E6B63]">Supabase client</span><span className={`font-semibold ${isSupabaseConfigured ? 'text-[#15803D]' : 'text-[#6E6B63]'}`}>{isSupabaseConfigured ? 'Configured' : 'Not configured'}</span></div>
        </div>
      </div>

      <form onSubmit={saveSim} className="card p-4 space-y-4">
        <div className="text-[13px] font-semibold text-[#141413]">GPS simulation</div>
        <label className="flex items-center gap-2 text-xs text-[#3F3E3A] cursor-pointer">
          <input type="checkbox" checked={!!sim.enabled} onChange={(e) => setSim({ ...sim, enabled: e.target.checked })} className="accent-[#141413]" />
          Enable background GPS ticks
        </label>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="text-[11px] font-medium text-[#5D5B55] block mb-1">Tick interval (s)</label>
            <input type="number" step="0.5" min="0.5" max="15" className="input-dark" value={sim.tick_seconds} onChange={(e) => setSim({ ...sim, tick_seconds: e.target.value })} />
          </div>
          <div>
            <label className="text-[11px] font-medium text-[#5D5B55] block mb-1">Speed multiplier</label>
            <input type="number" step="1" min="1" max="40" className="input-dark" value={sim.speed_multiplier} onChange={(e) => setSim({ ...sim, speed_multiplier: e.target.value })} />
          </div>
        </div>
        <div className="flex flex-wrap gap-2 pt-1">
          <button type="submit" disabled={!canManage} className="btn-primary">Save</button>
          <button type="button" onClick={resetScenario} disabled={!canManage} className="btn-secondary">
            <RefreshCcw className="w-3.5 h-3.5" /> Reset scenario
          </button>
        </div>
      </form>
    </div>
  );
}
