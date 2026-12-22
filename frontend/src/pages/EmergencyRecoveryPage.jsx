import React, { useCallback, useEffect, useState } from 'react';
import { AlertOctagon, ArrowRightLeft, CheckCircle2, MapPin, RefreshCcw, Route, ShieldAlert, Truck } from 'lucide-react';
import { api } from '../api/client';
import { EmptyState, LoadingState } from '../components/EmptyState';
import FleetMap from '../components/FleetMap';
import StatusBadge from '../components/StatusBadge';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';

export default function EmergencyRecoveryPage({ refreshKey = 0, onRefreshAll }) {
  const { canManage } = useAuth();
  const toast = useToast();

  const [breakdowns, setBreakdowns] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [tracking, setTracking] = useState(null);
  const [candidatesData, setCandidatesData] = useState(null);
  const [plan, setPlan] = useState(null);
  const [editedTransfers, setEditedTransfers] = useState([]);
  const [reoptResult, setReoptResult] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');

  const loadData = useCallback(async () => {
    try {
      const [bds, trk] = await Promise.all([
        api.get('/api/emergency/breakdowns'),
        api.get('/api/tracking/vehicles'),
      ]);
      setBreakdowns(bds);
      setTracking(trk);
      if (bds.length > 0 && !selectedId) {
        setSelectedId(bds[0].id);
      } else if (bds.length > 0 && !bds.find((b) => b.id === selectedId)) {
        setSelectedId(bds[0].id);
      }
    } finally {
      setLoading(false);
    }
  }, [selectedId]);

  useEffect(() => {
    loadData();
  }, [loadData, refreshKey]);

  const activeBreakdown = breakdowns.find((b) => b.id === selectedId) || null;

  useEffect(() => {
    if (!activeBreakdown) {
      setCandidatesData(null);
      return;
    }
    api
      .get(`/api/emergency/candidates/${activeBreakdown.vehicle_id}`)
      .then(setCandidatesData)
      .catch(() => {});
  }, [activeBreakdown?.id, activeBreakdown?.vehicle_id]);

  const handleSimulate = async () => {
    setBusy('simulate');
    setPlan(null);
    setReoptResult(null);
    try {
      const bd = await api.post('/api/emergency/breakdown', {
        reason: 'Engine overheating & turbocharger pressure loss on NH-16',
        severity: 'Critical',
        reported_by_source: 'simulation',
      });
      toast.emergency(`Breakdown: ${bd.registration_number}`, `${bd.undelivered_weight_tons} t awaiting transfer.`);
      await loadData();
      setSelectedId(bd.id);
      onRefreshAll?.();
    } catch (err) {
      toast.error('Simulation failed', err.message);
    } finally {
      setBusy('');
    }
  };

  const handleGeneratePlan = async () => {
    if (!activeBreakdown) return;
    setBusy('plan');
    try {
      const p = await api.post('/api/emergency/redistribute', { breakdown_id: activeBreakdown.id });
      setPlan(p);
      setEditedTransfers(p.proposed_transfers.map((t) => ({ ...t })));
      toast.info('Redistribution plan ready', 'Review assignments before confirming transfer.');
    } catch (err) {
      toast.error('Planning failed', err.message);
    } finally {
      setBusy('');
    }
  };

  const updateTransferTarget = (idx, newVehId) => {
    const cand = candidatesData?.candidates?.find((c) => c.vehicle_id === Number(newVehId));
    setEditedTransfers((prev) =>
      prev.map((row, i) =>
        i === idx
          ? {
              ...row,
              to_vehicle_id: Number(newVehId),
              to_registration: cand?.registration_number || row.to_registration,
              to_vehicle_type: cand?.vehicle_type || row.to_vehicle_type,
            }
          : row
      )
    );
  };

  const handleConfirmTransfer = async () => {
    if (!activeBreakdown || editedTransfers.length === 0) return;
    setBusy('confirm');
    try {
      const res = await api.post('/api/emergency/confirm-transfer', {
        breakdown_id: activeBreakdown.id,
        transfers: editedTransfers.map((t) => ({
          cargo_id: t.cargo_id,
          to_vehicle_id: t.to_vehicle_id,
          weight_tons: Number(t.weight_tons),
        })),
        notes: 'Confirmed by manager from Breakdown Recovery desk',
      });
      toast.success('Transfer confirmed', `${res.broken_vehicle_remaining_tons} t remaining on ${activeBreakdown.registration_number}.`);
      setPlan(null);
      await loadData();
      onRefreshAll?.();
    } catch (err) {
      toast.error('Transfer rejected', err.message);
    } finally {
      setBusy('');
    }
  };

  const handleReoptimize = async () => {
    if (!activeBreakdown) return;
    setBusy('reopt');
    try {
      const res = await api.post('/api/emergency/reoptimize', {
        breakdown_id: activeBreakdown.id,
        return_to_depot: true,
      });
      setReoptResult(res);
      toast.success('Recovery routes active', `+${res.additional_distance_km} km (est. ₹${Math.round(res.additional_cost_estimate).toLocaleString('en-IN')}).`);
      await loadData();
      onRefreshAll?.();
    } catch (err) {
      toast.error('Re-optimization failed', err.message);
    } finally {
      setBusy('');
    }
  };

  const handleResetDemo = async () => {
    setBusy('reset');
    try {
      await api.post('/api/simulation/reset');
      setSelectedId(null);
      setCandidatesData(null);
      setPlan(null);
      setEditedTransfers([]);
      setReoptResult(null);
      toast.success('Scenario reset', 'Initial corridor data restored.');
      await loadData();
      onRefreshAll?.();
    } catch (err) {
      toast.error('Reset failed', err.message);
    } finally {
      setBusy('');
    }
  };

  if (loading) return <LoadingState text="Loading breakdown incidents…" />;

  const candidateIds = (candidatesData?.candidates || []).map((c) => c.vehicle_id);
  const previewAddedByVeh = {};
  editedTransfers.forEach((t) => {
    previewAddedByVeh[t.to_vehicle_id] = (previewAddedByVeh[t.to_vehicle_id] || 0) + Number(t.weight_tons || 0);
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-col md:flex-row md:items-end md:justify-between gap-3">
        <div>
          <h1 className="text-[20px] font-bold text-[#141413] tracking-[-0.02em]">Breakdown recovery</h1>
          <p className="text-xs text-[#6E6B63] mt-0.5">
            Rank compatible replacement trucks, confirm physical cargo transfer, and recalculate affected routes.
          </p>
        </div>
        {canManage && (
          <div className="flex flex-wrap gap-2">
            <button onClick={handleResetDemo} disabled={!!busy} className="btn-secondary">
              <RefreshCcw className="w-3.5 h-3.5" /> Reset scenario
            </button>
            <button onClick={handleSimulate} disabled={!!busy} className="btn-danger">
              <AlertOctagon className="w-3.5 h-3.5" />
              {busy === 'simulate' ? 'Triggering…' : 'Simulate breakdown'}
            </button>
          </div>
        )}
      </div>

      {breakdowns.length === 0 ? (
        <div className="card">
          <EmptyState
            icon={ShieldAlert}
            title="No active breakdown incidents"
            description="All vehicles are operating normally. Use 'Simulate breakdown' to run the full replacement, cargo transfer, and re-routing workflow."
            action={
              canManage && (
                <button onClick={handleSimulate} disabled={!!busy} className="btn-danger">
                  <AlertOctagon className="w-3.5 h-3.5" /> Simulate breakdown
                </button>
              )
            }
          />
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
          <div className="xl:col-span-3 space-y-2">
            <div className="text-[10.5px] font-semibold uppercase tracking-[0.06em] text-[#8A877F] px-1">
              Incidents ({breakdowns.length})
            </div>
            {breakdowns.map((b) => (
              <button
                key={b.id}
                onClick={() => {
                  setSelectedId(b.id);
                  setPlan(null);
                  setReoptResult(null);
                }}
                className={`w-full text-left card p-3 transition-colors ${
                  selectedId === b.id ? 'border-[#B91C1C] bg-[#FEF2F2]/60' : 'hover:border-[#CBC6BA]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs font-semibold text-[#141413]">{b.registration_number}</span>
                  <StatusBadge status={b.status} />
                </div>
                <div className="text-[11px] text-[#6E6B63] mt-1 font-mono">{b.incident_code} · {b.undelivered_weight_tons} t</div>
                <div className="text-[11.5px] text-[#4F4D47] mt-1 truncate">{b.reason}</div>
              </button>
            ))}
          </div>

          {activeBreakdown && (
            <div className="xl:col-span-9 space-y-4">
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="card p-4 border-l-[3px] border-l-[#B91C1C]">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="text-[10.5px] font-semibold uppercase tracking-[0.06em] text-[#B91C1C]">Incident report</div>
                      <h2 className="text-lg font-bold font-mono text-[#141413] mt-0.5">{activeBreakdown.registration_number}</h2>
                      <div className="text-xs text-[#5D5B55]">{activeBreakdown.vehicle_type} · Driver: {activeBreakdown.driver_name || 'Unassigned'}</div>
                    </div>
                    <StatusBadge status={activeBreakdown.status} />
                  </div>

                  <div className="grid grid-cols-2 gap-3 mt-4 text-xs border-t border-b border-[#EEEDE8] py-3">
                    <div>
                      <div className="text-[11px] text-[#6E6B63]">GPS coordinates</div>
                      <div className="font-mono text-[#141413] mt-0.5 flex items-center gap-1 tabular-nums">
                        <MapPin className="w-3.5 h-3.5 text-[#B91C1C]" />
                        {activeBreakdown.latitude.toFixed(4)}, {activeBreakdown.longitude.toFixed(4)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-[#6E6B63]">Undelivered cargo</div>
                      <div className="font-semibold text-[#C2410C] mt-0.5 tabular-nums">
                        {activeBreakdown.undelivered_weight_tons} t ({activeBreakdown.pending_destinations_count} stops)
                      </div>
                    </div>
                  </div>

                  <div className="mt-3">
                    <div className="text-[10.5px] font-semibold uppercase tracking-[0.06em] text-[#8A877F] mb-2">
                      Remaining load on unit
                    </div>
                    {activeBreakdown.remaining_cargo.length === 0 ? (
                      <div className="text-xs text-[#166534] bg-[#F0FDF4] border border-[#BBF7D0] rounded px-3 py-2 flex items-center gap-2">
                        <CheckCircle2 className="w-4 h-4" />
                        All undelivered cargo has been transferred.
                      </div>
                    ) : (
                      <div className="divide-y divide-[#EEEDE8] border border-[#E2DFD7] rounded overflow-hidden">
                        {activeBreakdown.remaining_cargo.map((c) => (
                          <div key={c.id} className="flex items-center justify-between text-xs px-3 py-2 bg-[#FAF9F6]">
                            <div className="min-w-0">
                              <span className="font-medium text-[#141413]">{c.goods_name}</span>
                              <span className="text-[#6E6B63] ml-2">→ {c.destination_customer_name}</span>
                            </div>
                            <span className="font-mono font-semibold text-[#141413] tabular-nums ml-2">{c.weight_tons} t</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {canManage && (
                    <div className="flex flex-wrap gap-2 mt-4">
                      {activeBreakdown.remaining_cargo.length > 0 && (
                        <button onClick={handleGeneratePlan} disabled={!!busy} className="btn-primary">
                          <ArrowRightLeft className="w-3.5 h-3.5" />
                          {busy === 'plan' ? 'Calculating…' : 'Propose redistribution'}
                        </button>
                      )}
                      {activeBreakdown.status === 'Recovered' && (
                        <button onClick={handleReoptimize} disabled={!!busy} className="btn-success">
                          <Route className="w-3.5 h-3.5" />
                          {busy === 'reopt' ? 'Recalculating…' : 'Recalculate recovery routes'}
                        </button>
                      )}
                    </div>
                  )}
                </div>

                <div className="card p-3">
                  <FleetMap
                    depots={tracking?.depots || []}
                    customers={tracking?.customers || []}
                    vehicles={tracking?.vehicles || []}
                    routes={tracking?.routes || []}
                    highlightVehicleId={activeBreakdown.vehicle_id}
                    candidateIds={candidateIds}
                    height="330px"
                  />
                </div>
              </div>

              {candidatesData && (
                <div className="card overflow-hidden">
                  <div className="px-4 py-3 border-b border-[#E2DFD7] bg-[#FAF9F6] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                    <div>
                      <h3 className="text-[13px] font-semibold text-[#141413] flex items-center gap-1.5">
                        <Truck className="w-4 h-4 text-[#15803D]" /> Replacement candidates
                      </h3>
                      <p className="text-[11.5px] text-[#5D5B55] mt-0.5">{candidatesData.summary}</p>
                    </div>
                    <StatusBadge
                      status={candidatesData.single_truck_feasible ? 'Confirmed' : candidatesData.multi_truck_feasible ? 'partial' : 'infeasible'}
                    />
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full">
                      <thead>
                        <tr>
                          <th className="table-head">Rank</th>
                          <th className="table-head">Truck</th>
                          <th className="table-head">Type</th>
                          <th className="table-head text-right">Dist</th>
                          <th className="table-head text-right">ETA</th>
                          <th className="table-head text-right">Free cap</th>
                          <th className="table-head">Compat.</th>
                          <th className="table-head text-right">Score</th>
                          <th className="table-head">Assessment</th>
                        </tr>
                      </thead>
                      <tbody>
                        {candidatesData.candidates.map((c, idx) => (
                          <tr key={c.vehicle_id} className={idx === 0 && c.can_take_full_load ? 'bg-[#F0FDF4]' : 'hover:bg-[#FAF9F6]'}>
                            <td className="table-cell font-mono font-semibold text-[#5D5B55]">#{idx + 1}</td>
                            <td className="table-cell font-mono text-[12px] font-semibold text-[#141413]">{c.registration_number}</td>
                            <td className="table-cell text-[#4F4D47]">{c.vehicle_type}</td>
                            <td className="table-cell text-right tabular-nums">{c.distance_km} km</td>
                            <td className="table-cell text-right tabular-nums text-[#5D5B55]">{c.eta_minutes} min</td>
                            <td className="table-cell text-right tabular-nums font-semibold text-[#15803D]">
                              {c.free_capacity_tons} t <span className="text-[#8A877F] font-normal">/ {c.max_capacity_tons} t</span>
                            </td>
                            <td className="table-cell"><StatusBadge status={c.is_fully_compatible ? 'Confirmed' : 'partial'} /></td>
                            <td className="table-cell text-right font-mono font-semibold">{c.suitability_score}</td>
                            <td className="table-cell text-xs text-[#4F4D47]">{c.recommendation}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {plan && (
                <div className="card overflow-hidden border-[#141413]">
                  <div className="px-4 py-3 border-b border-[#E2DFD7] bg-[#FAF9F6] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                    <div>
                      <h3 className="text-[13px] font-semibold text-[#141413]">Proposed cargo transfer (requires approval)</h3>
                      <p className="text-[11.5px] text-[#5D5B55] mt-0.5">
                        {plan.strategy} · {plan.total_allocated_tons} t / {plan.total_undelivered_tons} t allocated · conservation {plan.conservation_check_passed ? 'verified' : 'warning'}
                      </p>
                    </div>
                    <button onClick={handleConfirmTransfer} disabled={!!busy} className="btn-success">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      {busy === 'confirm' ? 'Committing…' : 'Confirm transfer'}
                    </button>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full">
                      <thead>
                        <tr>
                          <th className="table-head">Cargo</th>
                          <th className="table-head">Destination</th>
                          <th className="table-head text-right">Weight</th>
                          <th className="table-head">Receiving truck</th>
                          <th className="table-head text-right">Load after</th>
                        </tr>
                      </thead>
                      <tbody>
                        {editedTransfers.map((t, idx) => {
                          const targetCand = candidatesData?.candidates?.find((c) => c.vehicle_id === t.to_vehicle_id);
                          const afterLoad = (targetCand?.current_cargo_tons || 0) + (previewAddedByVeh[t.to_vehicle_id] || 0);
                          const overCap = targetCand && afterLoad > targetCand.max_capacity_tons + 0.01;
                          return (
                            <tr key={`${t.cargo_id}-${idx}`}>
                              <td className="table-cell font-medium">
                                {t.goods_name}
                                {t.is_split && <span className="ml-1.5 text-[10px] font-mono px-1.5 py-0.5 bg-[#FEF3C7] text-[#92400E] rounded-[3px]">SPLIT</span>}
                              </td>
                              <td className="table-cell text-[#4F4D47]">{t.destination_customer_name}</td>
                              <td className="table-cell text-right font-mono font-semibold tabular-nums">{t.weight_tons} t</td>
                              <td className="table-cell">
                                <select
                                  value={t.to_vehicle_id}
                                  onChange={(e) => updateTransferTarget(idx, e.target.value)}
                                  className="input-dark py-1 text-xs max-w-[260px]"
                                >
                                  {(candidatesData?.candidates || []).map((c) => (
                                    <option key={c.vehicle_id} value={c.vehicle_id}>
                                      {c.registration_number} ({c.vehicle_type} · {c.free_capacity_tons} t free)
                                    </option>
                                  ))}
                                </select>
                              </td>
                              <td className={`table-cell text-right font-mono text-xs font-semibold tabular-nums ${overCap ? 'text-[#B91C1C]' : 'text-[#15803D]'}`}>
                                {targetCand ? `${afterLoad.toFixed(1)} / ${targetCand.max_capacity_tons} t` : '—'}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {(reoptResult || activeBreakdown.additional_distance_km > 0) && (
                <div className="card p-4 border-l-[3px] border-l-[#15803D] bg-[#F0FDF4]/60 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="text-[10.5px] font-semibold uppercase tracking-[0.06em] text-[#166534]">Recovery routes active</div>
                    <div className="text-[13px] text-[#141413] mt-0.5 tabular-nums">
                      Added distance: <b>+{reoptResult?.additional_distance_km ?? activeBreakdown.additional_distance_km} km</b> · Est. recovery cost: <b>₹{Math.round(reoptResult?.additional_cost_estimate ?? activeBreakdown.additional_cost_estimate).toLocaleString('en-IN')}</b>
                    </div>
                  </div>
                  <StatusBadge status="Recovered" />
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
