import React, { createContext, useCallback, useContext, useState } from 'react';
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';

const ToastContext = createContext(null);

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);

  const remove = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const notify = useCallback(
    (type, title, message = '', duration = 4500) => {
      const id = `${Date.now()}-${Math.random()}`;
      setToasts((prev) => [...prev.slice(-4), { id, type, title, message }]);
      if (duration > 0) {
        setTimeout(() => remove(id), duration);
      }
    },
    [remove]
  );

  const toast = {
    success: (title, msg) => notify('success', title, msg),
    error: (title, msg) => notify('error', title, msg, 6000),
    warning: (title, msg) => notify('warning', title, msg, 5500),
    emergency: (title, msg) => notify('emergency', title, msg, 8000),
    info: (title, msg) => notify('info', title, msg),
  };

  const iconMap = {
    success: <CheckCircle2 className="w-4 h-4 text-[#15803D] shrink-0 mt-0.5" />,
    error: <XCircle className="w-4 h-4 text-[#B91C1C] shrink-0 mt-0.5" />,
    warning: <AlertTriangle className="w-4 h-4 text-[#B45309] shrink-0 mt-0.5" />,
    emergency: <AlertTriangle className="w-4 h-4 text-[#B91C1C] shrink-0 mt-0.5" />,
    info: <Info className="w-4 h-4 text-[#1D4ED8] shrink-0 mt-0.5" />,
  };

  const stripeMap = {
    success: 'border-l-[#15803D]',
    error: 'border-l-[#B91C1C]',
    warning: 'border-l-[#B45309]',
    emergency: 'border-l-[#B91C1C] bg-[#FEF2F2]',
    info: 'border-l-[#141413]',
  };

  return (
    <ToastContext.Provider value={toast}>
      {children}
      <div className="fixed bottom-4 right-4 z-[9999] flex flex-col gap-2 w-80 max-w-[92vw]">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`bg-white border border-[#D4D0C5] border-l-[3px] rounded-md p-3 shadow-lg flex items-start gap-2.5 ${stripeMap[t.type] || ''}`}
          >
            {iconMap[t.type]}
            <div className="flex-1 min-w-0">
              <div className="text-xs font-semibold text-[#141413]">{t.title}</div>
              {t.message && <div className="text-[11.5px] text-[#5D5B55] mt-0.5 leading-snug">{t.message}</div>}
            </div>
            <button onClick={() => remove(t.id)} className="text-[#8A877F] hover:text-[#141413]">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  return useContext(ToastContext);
}
