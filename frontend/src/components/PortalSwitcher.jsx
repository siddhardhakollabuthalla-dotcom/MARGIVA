import React from 'react';

const PORTALS = [
  { key: 'customer', label: 'Customer' },
  { key: 'manager', label: 'Manager' },
  { key: 'driver', label: 'Driver' },
  { key: 'admin', label: 'Admin' },
];

export default function PortalSwitcher({ active, onSwitchPortal }) {
  if (!onSwitchPortal) return null;
  return (
    <div
      role="tablist"
      aria-label="Login portal selector"
      className="grid grid-cols-4 gap-1 p-1 rounded-md bg-[#EFECE5] border border-[#DFDBD2] text-[11px] font-semibold"
    >
      {PORTALS.map((p) => {
        const isCurrent = p.key === active;
        return (
          <button
            key={p.key}
            role="tab"
            aria-selected={isCurrent}
            type="button"
            onClick={() => !isCurrent && onSwitchPortal(p.key)}
            className={`py-1.5 px-1 rounded-[4px] transition-all truncate ${
              isCurrent
                ? 'bg-white text-[#141413] shadow-[0_1px_2px_rgba(20,20,19,0.09)]'
                : 'text-[#5D5B55] hover:text-[#141413]'
            }`}
          >
            {p.label}
          </button>
        );
      })}
    </div>
  );
}
