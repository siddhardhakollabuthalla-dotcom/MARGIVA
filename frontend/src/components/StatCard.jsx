import React from 'react';

export default function StatCard({ label, value, subtitle, accent = 'neutral' }) {
  const valueTone = {
    red: 'text-[#B91C1C]',
    amber: 'text-[#B45309]',
    green: 'text-[#15803D]',
    blue: 'text-[#141413]',
    cyan: 'text-[#0F766E]',
    neutral: 'text-[#141413]',
  };

  return (
    <div className="bg-white border border-[#E2DFD7] rounded-md px-4 py-3.5">
      <div className="text-[11px] font-medium text-[#6E6B63] tracking-[0.01em] truncate">{label}</div>
      <div className={`text-[22px] font-semibold leading-tight mt-1 tabular-nums tracking-[-0.02em] ${valueTone[accent] || valueTone.neutral}`}>
        {value}
      </div>
      {subtitle && <div className="text-[11px] text-[#8A877F] mt-1 truncate">{subtitle}</div>}
    </div>
  );
}
