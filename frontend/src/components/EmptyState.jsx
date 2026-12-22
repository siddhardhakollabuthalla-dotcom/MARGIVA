import React from 'react';
import { Loader2 } from 'lucide-react';

export function LoadingState({ text = 'Loading…' }) {
  return (
    <div className="flex items-center justify-center py-12 text-[#6E6B63] gap-2 text-xs font-medium">
      <Loader2 className="w-4 h-4 animate-spin text-[#141413]" />
      <span>{text}</span>
    </div>
  );
}

export function EmptyState({ icon: Icon, title, description, action }) {
  return (
    <div className="flex flex-col items-center justify-center py-14 px-4 text-center">
      {Icon && (
        <div className="w-10 h-10 rounded-md border border-[#E2DFD7] bg-[#FAF9F6] flex items-center justify-center text-[#6E6B63] mb-3">
          <Icon className="w-5 h-5" />
        </div>
      )}
      <div className="text-[13px] font-semibold text-[#141413]">{title}</div>
      {description && <div className="text-xs text-[#6E6B63] mt-1 max-w-sm leading-relaxed">{description}</div>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
