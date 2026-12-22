import React, { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { api, createFleetWebSocket } from './api/client';
import { LoadingState } from './components/EmptyState';
import Layout from './components/Layout';
import ProtectedRoute from './components/ProtectedRoute';
import { useAuth } from './context/AuthContext';
import { useToast } from './context/ToastContext';

const AdminDashboardPage = lazy(() => import('./pages/AdminDashboardPage'));
const AdminLoginPage = lazy(() => import('./pages/AdminLoginPage'));
const AnalyticsPage = lazy(() => import('./pages/AnalyticsPage'));
const CargoPage = lazy(() => import('./pages/CargoPage'));
const CustomerLoginPage = lazy(() => import('./pages/CustomerLoginPage'));
const CustomerPortalPage = lazy(() => import('./pages/CustomerPortalPage'));
const CustomersPage = lazy(() => import('./pages/CustomersPage'));
const DashboardPage = lazy(() => import('./pages/DashboardPage'));
const DeliveriesPage = lazy(() => import('./pages/DeliveriesPage'));
const DepotNetworkPage = lazy(() => import('./pages/DepotNetworkPage'));
const DepotsPage = lazy(() => import('./pages/DepotsPage'));
const DispatchBoardPage = lazy(() => import('./pages/DispatchBoardPage'));
const DriverLoginPage = lazy(() => import('./pages/DriverLoginPage'));
const DriverPortalPage = lazy(() => import('./pages/DriverPortalPage'));
const DriversPage = lazy(() => import('./pages/DriversPage'));
const EmergencyRecoveryPage = lazy(() => import('./pages/EmergencyRecoveryPage'));
const LiveTrackingPage = lazy(() => import('./pages/LiveTrackingPage'));
const LoginPage = lazy(() => import('./pages/LoginPage'));
const ManagerDashboardPage = lazy(() => import('./pages/ManagerDashboardPage'));
const ManagerLoginPage = lazy(() => import('./pages/ManagerLoginPage'));
const RouteOptimizationPage = lazy(() => import('./pages/RouteOptimizationPage'));
const SettingsPage = lazy(() => import('./pages/SettingsPage'));
const VehiclesPage = lazy(() => import('./pages/VehiclesPage'));

const MANAGE_ROLES = ['Administrator', 'Logistics Manager', 'Depot Manager'];
const MANAGER_ONLY = ['Logistics Manager', 'Depot Manager', 'Administrator'];
const ALL_ROLES = ['Administrator', 'Logistics Manager', 'Depot Manager', 'Driver'];
const ADMIN_ONLY = ['Administrator'];
const CUSTOMER_ONLY = ['Customer'];

const ROUTE_ROLES = {
  admin: ADMIN_ONLY,
  'depot-approvals': ['Administrator', 'Logistics Manager'],
  'manager-portal': MANAGER_ONLY,
  'customer-portal': CUSTOMER_ONLY,
  dashboard: MANAGE_ROLES,
  depots: MANAGE_ROLES,
  vehicles: MANAGE_ROLES,
  drivers: MANAGE_ROLES,
  cargo: MANAGE_ROLES,
  customers: MANAGE_ROLES,
  optimization: MANAGE_ROLES,
  tracking: ALL_ROLES,
  emergency: MANAGE_ROLES,
  deliveries: ALL_ROLES,
  dispatch: MANAGE_ROLES,
  analytics: MANAGE_ROLES,
  'driver-portal': ALL_ROLES,
  settings: MANAGE_ROLES,
};

export default function App() {
  const { user, loading, isAdmin, isManager, isDriver, isCustomer, passwordRecovery } = useAuth();
  const toast = useToast();
  const [activePage, setActivePage] = useState('dashboard');
  const [refreshKey, setRefreshKey] = useState(0);
  const [openEmergencies, setOpenEmergencies] = useState(0);
  const [liveUpdates, setLiveUpdates] = useState(null);
  const [simBusy, setSimBusy] = useState(false);
  const [portalMode, setPortalMode] = useState(() => {
    const p = window.location.pathname.toLowerCase();
    if (p.includes('/admin')) return 'admin';
    if (p.includes('/driver') || p.includes('/staff')) return 'driver';
    if (p.includes('/manager')) return 'manager';
    return 'customer';
  });

  const switchPortal = (mode) => {
    setPortalMode(mode);
    const pathMap = {
      customer: '/customer/login',
      manager: '/manager/login',
      driver: '/driver/login',
      admin: '/admin/login',
    };
    const nextPath = pathMap[mode] || '/customer/login';
    if (window.location.pathname !== nextPath) {
      window.history.pushState({}, '', nextPath);
    }
  };

  const bumpRefresh = useCallback(() => setRefreshKey((k) => k + 1), []);

  useEffect(() => {
    if (user && isAdmin) {
      setActivePage('admin');
    } else if (user && isCustomer) {
      setActivePage('customer-portal');
    } else if (user && isDriver) {
      setActivePage('driver-portal');
    } else if (user && isManager) {
      setActivePage('manager-portal');
    } else if (user) {
      setActivePage('dashboard');
    }
  }, [user?.id, isAdmin, isManager, isDriver, isCustomer]);

  useEffect(() => {
    // Avoid duplicating /api/dashboard/summary when DashboardPage loads it itself
    // or slowing down Admin Console initial paint with an extra heavy overview call.
    if (!user || isDriver || isCustomer || activePage === 'dashboard' || activePage === 'admin') return;
    api
      .get('/api/dashboard/summary')
      .then((s) => setOpenEmergencies(s?.kpis?.open_emergencies || 0))
      .catch(() => {});
  }, [user, isDriver, isCustomer, activePage, refreshKey]);

  // Authenticated WebSocket listener for live GPS & emergency push alerts (internal fleet roles only)
  useEffect(() => {
    if (!user || isCustomer) return;
    const ws = createFleetWebSocket((msg) => {
      if (msg.event === 'location_update') {
        setLiveUpdates(msg.data);
      } else if (msg.event === 'emergency_alert') {
        toast.emergency(
          `BREAKDOWN: ${msg.data.registration_number}`,
          `${msg.data.undelivered_weight_tons}t cargo awaits recovery.`
        );
        bumpRefresh();
      } else if (['transfer_confirmed', 'route_update', 'delivery_update', 'simulation_reset'].includes(msg.event)) {
        bumpRefresh();
      }
    });
    return () => {
      ws?.close();
    };
  }, [user, toast, bumpRefresh]);

  const handleGlobalSimulateBreakdown = async () => {
    setSimBusy(true);
    try {
      const bd = await api.post('/api/emergency/breakdown', {
        reason: 'Simulated highway engine failure (Demo Scenario)',
        severity: 'Critical',
        reported_by_source: 'simulation',
      });
      toast.emergency(`Breakdown triggered: ${bd.registration_number}`, 'Opening Emergency Recovery Center...');
      bumpRefresh();
      setActivePage('emergency');
    } catch (err) {
      toast.error('Cannot simulate breakdown', err.message);
    } finally {
      setSimBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#F6F5F1] flex items-center justify-center">
        <LoadingState text="Loading MARGVIA…" />
      </div>
    );
  }

  if (!user || passwordRecovery) {
    return (
      <Suspense
        fallback={
          <div className="min-h-screen bg-[#F6F5F1] flex items-center justify-center">
            <LoadingState text="Loading MARGVIA…" />
          </div>
        }
      >
        {passwordRecovery ? (
          <LoginPage onSwitchPortal={switchPortal} />
        ) : portalMode === 'admin' ? (
          <AdminLoginPage onSwitchPortal={switchPortal} />
        ) : portalMode === 'driver' ? (
          <DriverLoginPage onSwitchPortal={switchPortal} />
        ) : portalMode === 'manager' ? (
          <ManagerLoginPage onSwitchPortal={switchPortal} />
        ) : (
          <CustomerLoginPage onSwitchPortal={switchPortal} />
        )}
      </Suspense>
    );
  }

  const renderPage = () => {
    switch (activePage) {
      case 'admin':
        return <AdminDashboardPage onNavigate={setActivePage} />;
      case 'customer-portal':
        return <CustomerPortalPage />;
      case 'manager-portal':
        return <ManagerDashboardPage onNavigate={setActivePage} refreshKey={refreshKey} />;
      case 'dashboard':
        return (
          <DashboardPage
            onNavigate={setActivePage}
            refreshKey={refreshKey}
            onEmergencyCount={setOpenEmergencies}
          />
        );
      case 'depots':
        return <DepotsPage onRefreshAll={bumpRefresh} />;
      case 'depot-approvals':
        return <DepotNetworkPage onRefreshAll={bumpRefresh} />;
      case 'vehicles':
        return <VehiclesPage onRefreshAll={bumpRefresh} />;
      case 'drivers':
        return <DriversPage />;
      case 'cargo':
        return <CargoPage />;
      case 'customers':
        return <CustomersPage />;
      case 'optimization':
        return <RouteOptimizationPage onRefreshAll={bumpRefresh} />;
      case 'tracking':
        return <LiveTrackingPage refreshKey={refreshKey} liveUpdates={liveUpdates} />;
      case 'emergency':
        return <EmergencyRecoveryPage refreshKey={refreshKey} onRefreshAll={bumpRefresh} />;
      case 'deliveries':
        return <DeliveriesPage refreshKey={refreshKey} />;
      case 'dispatch':
        return <DispatchBoardPage />;
      case 'analytics':
        return <AnalyticsPage />;
      case 'driver-portal':
        return <DriverPortalPage onRefreshAll={bumpRefresh} />;
      case 'settings':
        return <SettingsPage onRefreshAll={bumpRefresh} />;
      default:
        return <DashboardPage onNavigate={setActivePage} refreshKey={refreshKey} />;
    }
  };

  return (
    <ProtectedRoute>
      <Layout
        activePage={activePage}
        onNavigate={setActivePage}
        openEmergencies={openEmergencies}
        onSimulateBreakdown={handleGlobalSimulateBreakdown}
        simBusy={simBusy}
      >
        <ProtectedRoute
          allowedRoles={ROUTE_ROLES[activePage] || MANAGE_ROLES}
          onFallback={() => setActivePage(isAdmin ? 'admin' : isCustomer ? 'customer-portal' : isDriver ? 'driver-portal' : isManager ? 'manager-portal' : 'dashboard')}
        >
          <Suspense fallback={<LoadingState text="Loading view…" />}>
            {renderPage()}
          </Suspense>
        </ProtectedRoute>
      </Layout>
    </ProtectedRoute>
  );
}
