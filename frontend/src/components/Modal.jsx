import React from 'react';
import { X } from 'lucide-react';

export default function Modal({ open, onClose, title, children, maxWidth = 'max-w-xl' }) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[5000] flex items-center justify-center p-4 bg-[#141413]/45 backdrop-blur-[1px]">
      <div className={`bg-white border border-[#D4D0C5] rounded-md w-full ${maxWidth} max-h-[90vh] flex flex-col shadow-xl`}>
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#E2DFD7]">
          <h3 className="text-[14px] font-semibold text-[#141413] tracking-[-0.01em]">{title}</h3>
          <button onClick={onClose} className="text-[#6E6B63] hover:text-[#141413] p-1 rounded hover:bg-[#F3F1EB]">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-5 overflow-y-auto flex-1">{children}</div>
      </div>
    </div>
  );
}
