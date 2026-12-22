import React, { Suspense, lazy } from 'react';
import { ShieldAlert } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { LoadingState } from './EmptyState';

const LoginPage = lazy(() => import('../pages/LoginPage'));

export default function ProtectedRoute({ allowedRoles = null, onFallback, children }) {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen bg-[#F6F5F1] flex items-center justify-center">
        <LoadingState text="Checking session…" />
      </div>
    );
  }

  if (!user) {
    return (
      <Suspense fallback={<div className="min-h-screen bg-[#F6F5F1] flex items-center justify-center"><LoadingState text="Loading…" /></div>}>
        <LoginPage />
      </Suspense>
    );
  }

  if (allowedRoles && !allowedRoles.includes(user.role)) {
    return (
      <div className="card p-7 max-w-md mx-auto mt-16 text-center space-y-3 border-[#FECACA] bg-[#FEF2F2]/50">
        <div className="w-10 h-10 rounded-md border border-[#FECACA] bg-white text-[#B91C1C] flex items-center justify-center mx-auto">
          <ShieldAlert className="w-5 h-5" />
        </div>
        <h3 className="text-sm font-semibold text-[#141413]">Access restricted</h3>
        <p className="text-xs text-[#5D5B55] leading-relaxed">
          Signed in as <b>{user.role}</b>. This view requires <b>{allowedRoles.join(' or ')}</b> access.
        </p>
        {onFallback && (
          <button onClick={onFallback} className="btn-primary mx-auto">
            Back to allowed view
          </button>
        )}
      </div>
    );
  }

  return children;
}
