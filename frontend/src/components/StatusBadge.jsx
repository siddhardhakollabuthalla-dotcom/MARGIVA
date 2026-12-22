import React from 'react';

const DOT_STYLES = {
  Available: { dot: 'bg-[#15803D]', text: 'text-[#14532D]' },
  Active: { dot: 'bg-[#15803D]', text: 'text-[#14532D]' },
  Delivered: { dot: 'bg-[#15803D]', text: 'text-[#14532D]' },
  Completed: { dot: 'bg-[#15803D]', text: 'text-[#14532D]' },
  Recovered: { dot: 'bg-[#15803D]', text: 'text-[#14532D]' },
  Confirmed: { dot: 'bg-[#15803D]', text: 'text-[#14532D]' },
  Approved: { dot: 'bg-[#15803D]', text: 'text-[#14532D]' },
  Verified: { dot: 'bg-[#15803D]', text: 'text-[#14532D]' },
  valid: { dot: 'bg-[#15803D]', text: 'text-[#14532D]' },
  optimal: { dot: 'bg-[#15803D]', text: 'text-[#14532D]' },

  'In Transit': { dot: 'bg-[#1D4ED8]', text: 'text-[#1E3A8A]' },
  Assigned: { dot: 'bg-[#0F766E]', text: 'text-[#134E4A]' },
  Loading: { dot: 'bg-[#0F766E]', text: 'text-[#134E4A]' },
  Delivering: { dot: 'bg-[#1D4ED8]', text: 'text-[#1E3A8A]' },
  Arrived: { dot: 'bg-[#1D4ED8]', text: 'text-[#1E3A8A]' },
  Reassigned: { dot: 'bg-[#6D28D9]', text: 'text-[#4C1D95]' },
  'On Duty': { dot: 'bg-[#1D4ED8]', text: 'text-[#1E3A8A]' },

  Idle: { dot: 'bg-[#78716C]', text: 'text-[#44403C]' },
  Pending: { dot: 'bg-[#B45309]', text: 'text-[#78350F]' },
  Delayed: { dot: 'bg-[#B45309]', text: 'text-[#78350F]' },
  'Awaiting Transfer': { dot: 'bg-[#C2410C]', text: 'text-[#7C2D12]' },
  'Under Maintenance': { dot: 'bg-[#B45309]', text: 'text-[#78350F]' },
  Maintenance: { dot: 'bg-[#B45309]', text: 'text-[#78350F]' },
  'Candidates Identified': { dot: 'bg-[#B45309]', text: 'text-[#78350F]' },
  'Transfer Pending': { dot: 'bg-[#C2410C]', text: 'text-[#7C2D12]' },
  partial: { dot: 'bg-[#B45309]', text: 'text-[#78350F]' },
  High: { dot: 'bg-[#C2410C]', text: 'text-[#7C2D12]' },
  Medium: { dot: 'bg-[#0F766E]', text: 'text-[#134E4A]' },
  Low: { dot: 'bg-[#78716C]', text: 'text-[#44403C]' },

  Breakdown: { dot: 'bg-[#B91C1C]', text: 'text-[#991B1B]', tint: 'bg-[#FEE2E2]/80 border-[#FECACA]' },
  Critical: { dot: 'bg-[#B91C1C]', text: 'text-[#991B1B]', tint: 'bg-[#FEE2E2]/80 border-[#FECACA]' },
  Rejected: { dot: 'bg-[#B91C1C]', text: 'text-[#991B1B]', tint: 'bg-[#FEE2E2]/80 border-[#FECACA]' },
  Suspended: { dot: 'bg-[#B91C1C]', text: 'text-[#991B1B]', tint: 'bg-[#FEE2E2]/80 border-[#FECACA]' },
  expired: { dot: 'bg-[#B91C1C]', text: 'text-[#991B1B]', tint: 'bg-[#FEE2E2]/80 border-[#FECACA]' },
  expiring_soon: { dot: 'bg-[#B45309]', text: 'text-[#78350F]', tint: 'bg-[#FEF3C7]/70 border-[#FDE68A]' },
  'Pending Verification': { dot: 'bg-[#B45309]', text: 'text-[#78350F]', tint: 'bg-[#FEF3C7]/70 border-[#FDE68A]' },
  Disrupted: { dot: 'bg-[#B91C1C]', text: 'text-[#991B1B]', tint: 'bg-[#FEE2E2]/80 border-[#FECACA]' },
  Cancelled: { dot: 'bg-[#78716C]', text: 'text-[#57534E]' },
  Unresolved: { dot: 'bg-[#B91C1C]', text: 'text-[#991B1B]', tint: 'bg-[#FEE2E2]/80 border-[#FECACA]' },
  infeasible: { dot: 'bg-[#B91C1C]', text: 'text-[#991B1B]', tint: 'bg-[#FEE2E2]/80 border-[#FECACA]' },
};

export default function StatusBadge({ status, className = '' }) {
  const s = DOT_STYLES[status] || { dot: 'bg-[#78716C]', text: 'text-[#44403C]' };
  const base = s.tint || 'bg-[#F6F5F1] border-[#E2DFD7]';
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-[4px] text-[11px] font-medium border whitespace-nowrap ${base} ${s.text} ${className}`}
    >
      <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${s.dot}`} />
      {status}
    </span>
  );
}
