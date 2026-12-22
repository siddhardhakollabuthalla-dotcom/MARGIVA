import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { api, clearAuth, getStoredUser, getToken, setAuth, setTokenGetter } from '../api/client';
import { isSupabaseConfigured, supabase } from '../lib/supabase';

const AuthContext = createContext(null);

const PENDING_REQ_KEY = 'margvia_pending_role_req';

function savePendingRoleReq(req) {
  try {
    localStorage.setItem(PENDING_REQ_KEY, JSON.stringify(req));
  } catch {
    // ignore storage errors
  }
}

function takePendingRoleReq(email) {
  try {
    const raw = localStorage.getItem(PENDING_REQ_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed?.email && parsed.email.toLowerCase() === (email || '').toLowerCase()) {
      localStorage.removeItem(PENDING_REQ_KEY);
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null);
  const [user, setUser] = useState(getStoredUser());
  const [authProvider, setAuthProvider] = useState(null); // 'supabase' | 'local' | null
  const [passwordRecovery, setPasswordRecovery] = useState(false);
  const [loading, setLoading] = useState(true);

  const sessionTokenRef = useRef(null);
  const manualAuthSyncRef = useRef(false);

  useEffect(() => {
    setTokenGetter(() => sessionTokenRef.current || null);
    return () => setTokenGetter(null);
  }, []);

  const syncProfileFromBackend = useCallback(async (accessToken, providerLabel, emailHint = '') => {
    if (providerLabel === 'supabase') {
      const pending = takePendingRoleReq(emailHint);
      if (pending) {
        const res = await api.post('/api/auth/supabase-request', pending, accessToken);
        if (res.status === 'pending_approval') {
          throw new Error(res.message || 'Account pending Administrator approval.');
        }
      }
    }
    const profile = await api.get('/api/auth/me', accessToken);
    setUser(profile);
    setAuthProvider(providerLabel);
    if (providerLabel === 'local') {
      setAuth(accessToken, profile);
    } else {
      // Keep user metadata cache light; session token is managed by supabase-js
      setAuth(null, profile);
    }
    return profile;
  }, []);

  useEffect(() => {
    let active = true;

    const handleUnauthorized = () => {
      if (!sessionTokenRef.current) {
        clearAuth();
        setUser(null);
        setAuthProvider(null);
      }
    };
    window.addEventListener('fleetopt:unauthorized', handleUnauthorized);

    const bootstrap = async () => {
      // 1. Check active Supabase session first when configured
      if (isSupabaseConfigured && supabase) {
        const { data } = await supabase.auth.getSession();
        if (data?.session?.access_token) {
          sessionTokenRef.current = data.session.access_token;
          if (active) setSession(data.session);
          try {
            await syncProfileFromBackend(data.session.access_token, 'supabase', data.session.user?.email);
          } catch (err) {
            const msg = String(err?.message || '').toLowerCase();
            // Only force sign-out when access is explicitly denied/pending/expired,
            // NOT on transient cold-start network errors after a page refresh.
            if (/(pending|declined|rejected|suspended|disabled|expired|invalid|authentication)/i.test(msg)) {
              await supabase.auth.signOut();
              sessionTokenRef.current = null;
              if (active) {
                setSession(null);
                setUser(null);
                setAuthProvider(null);
              }
            } else if (active) {
              setAuthProvider('supabase');
            }
          }
          if (active) setLoading(false);
          return;
        }
      }

      // 2. Fallback to local demo JWT stored in localStorage
      const localToken = getToken();
      if (localToken) {
        try {
          await syncProfileFromBackend(localToken, 'local');
        } catch {
          clearAuth();
          if (active) {
            setUser(null);
            setAuthProvider(null);
          }
        }
      }
      if (active) setLoading(false);
    };

    bootstrap();

    // Subscribe to Supabase Auth lifecycle events (auto token refresh, sign-in/out, password recovery)
    let subscription = null;
    if (isSupabaseConfigured && supabase) {
      const { data } = supabase.auth.onAuthStateChange((event, nextSession) => {
        if (event === 'PASSWORD_RECOVERY') {
          setPasswordRecovery(true);
        }
        if (event === 'SIGNED_OUT') {
          sessionTokenRef.current = null;
          setSession(null);
          setUser(null);
          setAuthProvider(null);
          clearAuth();
          return;
        }
        if (nextSession?.access_token) {
          sessionTokenRef.current = nextSession.access_token;
          setSession(nextSession);
          // Skip redundant sync while login() / register() is already syncing
          if (!manualAuthSyncRef.current) {
            setTimeout(() => {
              syncProfileFromBackend(nextSession.access_token, 'supabase', nextSession.user?.email).catch(() => {});
            }, 0);
          }
        }
      });
      subscription = data.subscription;
    }

    return () => {
      active = false;
      window.removeEventListener('fleetopt:unauthorized', handleUnauthorized);
      subscription?.unsubscribe();
    };
  }, [syncProfileFromBackend]);

  const login = async (identifier, password) => {
    const raw = (identifier || '').trim();
    const isEmail = raw.includes('@');
    const normalized = isEmail ? raw.toLowerCase() : raw;

    // Try Supabase Auth first for email logins; fall back to backend DB auth for phone logins
    // or accounts whose passwords are managed by the Admin Console.
    if (isEmail && isSupabaseConfigured && supabase) {
      manualAuthSyncRef.current = true;
      try {
        const { data, error } = await supabase.auth.signInWithPassword({
          email: normalized,
          password,
        });
        if (!error && data?.session?.access_token) {
          sessionTokenRef.current = data.session.access_token;
          setSession(data.session);
          try {
            const profile = await syncProfileFromBackend(data.session.access_token, 'supabase', data.session.user?.email || normalized);
            return profile;
          } catch (syncErr) {
            await supabase.auth.signOut();
            sessionTokenRef.current = null;
            setSession(null);
            setUser(null);
            setAuthProvider(null);
            throw syncErr;
          }
        }
        if (error?.message && /confirm/i.test(error.message)) {
          throw new Error('Please confirm your email address from your inbox before signing in.');
        }
      } finally {
        manualAuthSyncRef.current = false;
      }
    }

    // Backend DB auth (supports email OR registered phone number)
    const localData = await api.post('/api/auth/login', {
      email: isEmail ? normalized : undefined,
      identifier: normalized,
      password,
    });
    sessionTokenRef.current = null;
    setSession(null);
    setAuth(localData.access_token, localData.user);
    setUser(localData.user);
    setAuthProvider('local');
    return localData.user;
  };

  const register = async ({
    email,
    password,
    full_name,
    phone,
    role = 'Customer',
    business_name,
    address,
    city,
    state,
    requested_depot_id,
    license_number,
    license_expiry_date,
    experience_years,
    emergency_contact,
    vehicle,
  }) => {
    const normalized = email.trim().toLowerCase();
    const needsApproval = role !== 'Customer';

    const driverExtra =
      role === 'Driver'
        ? {
            license_number: license_number || undefined,
            license_expiry_date: license_expiry_date || undefined,
            experience_years: experience_years !== undefined && experience_years !== '' ? Number(experience_years) : undefined,
            emergency_contact: emergency_contact || undefined,
            vehicle: vehicle || undefined,
          }
        : {};

    if (isSupabaseConfigured && supabase) {
      // Security: user_metadata.requested_role is treated strictly as untrusted INTENT on the server.
      // Any role other than 'Customer' ALWAYS starts locked as 'Pending' until Admin approves.
      const { data, error } = await supabase.auth.signUp({
        email: normalized,
        password,
        options: {
          data: {
            full_name,
            phone: phone || '',
            requested_role: role,
            requested_depot_id: requested_depot_id ? Number(requested_depot_id) : null,
          },
        },
      });
      if (error) throw new Error(error.message);

      if (!data.session) {
        savePendingRoleReq({
          email: normalized,
          requested_role: role,
          full_name,
          phone,
          business_name,
          address,
          requested_depot_id: requested_depot_id ? Number(requested_depot_id) : null,
          ...driverExtra,
        });
        return {
          needsEmailConfirmation: true,
          needsApproval,
          requestedRole: role,
          email: normalized,
        };
      }

      const reqRes = await api.post(
        '/api/auth/supabase-request',
        {
          requested_role: role,
          full_name,
          phone,
          business_name,
          address,
          requested_depot_id: requested_depot_id ? Number(requested_depot_id) : null,
          ...driverExtra,
        },
        data.session.access_token
      );

      if (reqRes.status === 'pending_approval') {
        await supabase.auth.signOut();
        sessionTokenRef.current = null;
        setSession(null);
        setUser(null);
        setAuthProvider(null);
        return {
          pendingApproval: true,
          requestedRole: role,
          message: reqRes.message,
          email: normalized,
        };
      }

      sessionTokenRef.current = data.session.access_token;
      setSession(data.session);
      const profile = await syncProfileFromBackend(data.session.access_token, 'supabase');
      return profile;
    }

    const localData = await api.post('/api/auth/register', {
      email: normalized,
      password,
      full_name,
      phone,
      role,
      business_name,
      address,
      city,
      state,
      requested_depot_id: requested_depot_id ? Number(requested_depot_id) : null,
      ...driverExtra,
    });
    if (localData.status === 'pending_approval' || !localData.access_token) {
      return {
        pendingApproval: true,
        requestedRole: role,
        message: localData.message,
        email: normalized,
      };
    }
    setAuth(localData.access_token, localData.user);
    setUser(localData.user);
    setAuthProvider('local');
    return localData.user;
  };

  const resetPassword = async (email) => {
    if (!isSupabaseConfigured || !supabase) {
      throw new Error('Password reset requires Supabase Auth configuration.');
    }
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
      redirectTo: window.location.origin,
    });
    if (error) throw new Error(error.message);
  };

  const updatePassword = async (newPassword) => {
    if (!isSupabaseConfigured || !supabase) {
      throw new Error('Supabase Auth is not configured.');
    }
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    if (error) throw new Error(error.message);
    setPasswordRecovery(false);
  };

  const changePassword = async (currentPassword, newPassword) => {
    await api.post('/api/auth/change-password', {
      current_password: currentPassword || undefined,
      new_password: newPassword,
    });
    if (isSupabaseConfigured && supabase && authProvider === 'supabase') {
      await supabase.auth.updateUser({ password: newPassword });
    }
  };

  const logout = async () => {
    if (isSupabaseConfigured && supabase && authProvider === 'supabase') {
      await supabase.auth.signOut();
    }
    sessionTokenRef.current = null;
    setSession(null);
    clearAuth();
    setUser(null);
    setAuthProvider(null);
  };

  const canManage = user && ['Administrator', 'Logistics Manager', 'Depot Manager'].includes(user.role);
  const isAdmin = user?.role === 'Administrator';
  const isManager = user && ['Logistics Manager', 'Depot Manager'].includes(user.role);
  const isDriver = user?.role === 'Driver';
  const isCustomer = user?.role === 'Customer';

  return (
    <AuthContext.Provider
      value={{
        session,
        user,
        authProvider,
        supabaseEnabled: isSupabaseConfigured,
        passwordRecovery,
        loading,
        login,
        register,
        resetPassword,
        updatePassword,
        changePassword,
        logout,
        canManage,
        isAdmin,
        isManager,
        isDriver,
        isCustomer,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
