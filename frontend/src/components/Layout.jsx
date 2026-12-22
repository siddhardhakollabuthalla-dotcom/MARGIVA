import React, { useEffect, useState } from 'react';
import {
  AlertOctagon,
  BarChart3,
  Bell,
  Boxes,
  Building2,
  ClipboardCheck,
  LayoutDashboard,
  LogOut,
  MapPin,
  Menu,
  PackageCheck,
  Route,
  Search,
  Settings,
  ShieldCheck,
  Smartphone,
  Truck,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import StatusBadge from './StatusBadge';

const ALL_ROLES = ['Administrator', 'Logistics Manager', 'Depot Manager', 'Driver'];
const MANAGE_ROLES = ['Administrator', 'Logistics Manager', 'Depot Manager'];
const ADMIN_ONLY = ['Administrator'];
const CUSTOMER_ONLY = ['Customer'];

export const NAV_GROUPS = [
  {
    label: 'Customer',
    items: [
      { key: 'customer-portal', label: 'My orders', icon: PackageCheck, roles: CUSTOMER_ONLY },
    ],
  },
  {
    label: 'Administration',
    items: [
      { key: 'admin', label: 'Admin console', icon: ShieldCheck, roles: ADMIN_ONLY },
    ],
  },
  {
    label: 'Operations',
    items: [
      { key: 'manager-portal', label: 'Manager hub', icon: LayoutDashboard, roles: ['Logistics Manager', 'Depot Manager'] },
      { key: 'dashboard', label: 'Overview', icon: LayoutDashboard, roles: MANAGE_ROLES },
      { key: 'tracking', label: 'Live map', icon: MapPin, roles: ALL_ROLES },
      { key: 'optimization', label: 'Route planner', icon: Route, roles: MANAGE_ROLES },
      { key: 'emergency', label: 'Breakdowns', icon: AlertOctagon, badge: true, roles: MANAGE_ROLES },
      { key: 'dispatch', label: 'Dispatch board', icon: ClipboardCheck, roles: MANAGE_ROLES },
      { key: 'deliveries', label: 'Deliveries', icon: ClipboardCheck, roles: ALL_ROLES },
    ],
  },
  {
    label: 'Assets & freight',
    items: [
      { key: 'depots', label: 'My depots', icon: Building2, roles: MANAGE_ROLES },
      { key: 'depot-approvals', label: 'Depot network', icon: Building2, roles: ['Administrator', 'Logistics Manager'] },
      { key: 'vehicles', label: 'Vehicles', icon: Truck, roles: MANAGE_ROLES },
      { key: 'drivers', label: 'Drivers', icon: UserCheck, roles: MANAGE_ROLES },
      { key: 'cargo', label: 'Cargo ledger', icon: Boxes, roles: MANAGE_ROLES },
      { key: 'customers', label: 'Customers', icon: Users, roles: MANAGE_ROLES },
    ],
  },
  {
    label: 'System',
    items: [
      { key: 'analytics', label: 'Reports', icon: BarChart3, roles: MANAGE_ROLES },
      { key: 'driver-portal', label: 'Driver view', icon: Smartphone, roles: ALL_ROLES },
      { key: 'settings', label: 'Settings', icon: Settings, roles: MANAGE_ROLES },
    ],
  },
];

export default function Layout({
  activePage,
  onNavigate,
  openEmergencies = 0,
  onSimulateBreakdown,
  simBusy = false,
  children,
}) {
  const { user, authProvider, logout, canManage } = useAuth();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [searchResults, setSearchResults] = useState(null);
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifications, setNotifications] = useState([]);

  const unreadCount = notifications.filter((n) => !n.is_read).length;

  useEffect(() => {
    api.get('/api/notifications').then(setNotifications).catch(() => {});
  }, [openEmergencies]);

  const toggleNotifications = () => {
    setNotifOpen((prev) => {
      const next = !prev;
      if (next) {
        api.get('/api/notifications').then(setNotifications).catch(() => {});
      }
      return next;
    });
  };

  useEffect(() => {
    const trimmed = searchTerm.trim();
    if (trimmed.length < 2) {
      setSearchResults(null);
      return;
    }
    const timer = setTimeout(() => {
      api
        .get(`/api/dashboard/search?q=${encodeURIComponent(trimmed)}`)
        .then(setSearchResults)
        .catch(() => {});
    }, 220);
    return () => clearTimeout(timer);
  }, [searchTerm]);

  const markAllRead = async () => {
    await api.post('/api/notifications/read-all');
    setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
  };

  return (
    <div className="min-h-screen bg-[#F6F5F1] text-[#141413] flex">
      {sidebarOpen && (
        <div
          className="fixed inset-0 bg-[#141413]/35 z-30 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Left Rail */}
      <aside
        className={`fixed lg:sticky top-0 left-0 z-40 h-screen w-[228px] bg-[#EFECE5] border-r border-[#DFDBD2] flex flex-col transition-transform duration-150 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        <div className="h-14 px-4 border-b border-[#DFDBD2] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="relative w-7 h-7 rounded-[4px] bg-[#141413] text-[#F6F5F1] flex items-center justify-center font-bold text-xs tracking-tighter">
              M
              <span className="absolute -top-[1px] -right-[1px] w-2 h-2 bg-[#C2410C] rounded-tr-[4px]" />
            </div>
            <div className="leading-none">
              <div className="text-[13px] font-extrabold tracking-[0.06em] text-[#141413]">MARGVIA</div>
              <div className="text-[10px] text-[#6E6B63] mt-0.5 font-medium">Dispatch control</div>
            </div>
          </div>
          <button className="lg:hidden text-[#5D5B55]" onClick={() => setSidebarOpen(false)}>
            <X className="w-4 h-4" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-2.5 py-3 space-y-4">
          {NAV_GROUPS.map((group) => {
            const visible = group.items.filter((it) => !user?.role || it.roles.includes(user.role));
            if (visible.length === 0) return null;
            return (
              <div key={group.label}>
                <div className="px-2.5 pb-1.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-[#8A877F]">
                  {group.label}
                </div>
                <div className="space-y-0.5">
                  {visible.map((item) => {
                    const Icon = item.icon;
                    const active = activePage === item.key;
                    return (
                      <button
                        key={item.key}
                        onClick={() => {
                          onNavigate(item.key);
                          setSidebarOpen(false);
                        }}
                        className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-[5px] text-[12.5px] transition-colors ${
                          active
                            ? 'bg-white text-[#141413] font-semibold border border-[#DDD8CE] shadow-[0_1px_2px_rgba(20,20,19,0.04)]'
                            : 'text-[#4F4D47] hover:text-[#141413] hover:bg-[#E6E2D9] font-medium border border-transparent'
                        }`}
                      >
                        <span className="flex items-center gap-2.5 truncate">
                          <Icon className={`w-[15px] h-[15px] shrink-0 ${active ? 'text-[#141413]' : 'text-[#75726A]'}`} />
                          <span className="truncate">{item.label}</span>
                        </span>
                        {item.badge && openEmergencies > 0 && (
                          <span className="px-1.5 py-[1px] text-[10px] font-semibold rounded-[3px] bg-[#B91C1C] text-white tabular-nums">
                            {openEmergencies}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </nav>

        <div className="p-3 border-t border-[#DFDBD2] bg-[#E9E5DC]/50">
          <div className="flex items-center gap-2.5 px-1 pb-2.5">
            <div className="w-7 h-7 rounded-[4px] bg-white border border-[#D4D0C5] flex items-center justify-center text-[11px] font-bold text-[#141413]">
              {(user?.full_name || 'U').slice(0, 1).toUpperCase()}
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-[12px] font-semibold text-[#141413] truncate leading-tight">{user?.full_name}</div>
              <div className="text-[10.5px] text-[#6E6B63] truncate">
                {user?.role} · {authProvider === 'supabase' ? 'Supabase' : 'Local'}
              </div>
            </div>
          </div>
          <button
            onClick={logout}
            className="w-full flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-[5px] text-[11.5px] font-medium text-[#5D5B55] hover:text-[#B91C1C] hover:bg-white border border-transparent hover:border-[#DFDBD2] transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign out
          </button>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-20 h-14 bg-[#F6F5F1]/95 backdrop-blur border-b border-[#E2DFD7] px-4 lg:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 flex-1 min-w-0">
            <button
              className="lg:hidden text-[#5D5B55] hover:text-[#141413]"
              onClick={() => setSidebarOpen(true)}
            >
              <Menu className="w-5 h-5" />
            </button>
            {canManage && (
              <div className="relative flex-1 max-w-sm hidden sm:block">
                <Search className="w-3.5 h-3.5 text-[#8A877F] absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  onBlur={() => setTimeout(() => setSearchResults(null), 180)}
                  placeholder="Find truck, depot, customer, cargo…"
                  className="input-dark pl-8 py-1.5 text-[12px]"
                />
                {searchResults && (
                  <div className="absolute left-0 right-0 mt-1 bg-white border border-[#D4D0C5] rounded-md shadow-lg p-1.5 max-h-80 overflow-y-auto z-50">
                    {Object.entries(searchResults).every(([, arr]) => arr.length === 0) ? (
                      <div className="text-xs text-[#6E6B63] p-2">No matches.</div>
                    ) : (
                      Object.entries(searchResults).map(([group, items]) =>
                        items.length ? (
                          <div key={group} className="mb-1.5 last:mb-0">
                            <div className="text-[10px] uppercase tracking-[0.06em] text-[#8A877F] px-2 py-1 font-semibold">
                              {group}
                            </div>
                            {items.map((it) => (
                              <button
                                key={`${group}-${it.id}`}
                                onClick={() => {
                                  const pageMap = {
                                    vehicles: 'vehicles',
                                    depots: 'depots',
                                    customers: 'customers',
                                    drivers: 'drivers',
                                    cargo: 'cargo',
                                  };
                                  onNavigate(pageMap[group] || 'dashboard');
                                  setSearchTerm('');
                                  setSearchResults(null);
                                }}
                                className="w-full text-left px-2 py-1.5 rounded hover:bg-[#F3F1EB] flex flex-col"
                              >
                                <span className="text-xs font-medium text-[#141413]">{it.label}</span>
                                <span className="text-[11px] text-[#6E6B63]">{it.sub}</span>
                              </button>
                            ))}
                          </div>
                        ) : null
                      )
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="flex items-center gap-2">
            {canManage && onSimulateBreakdown && (
              <button
                onClick={onSimulateBreakdown}
                disabled={simBusy}
                className="btn-danger py-1.5 px-3"
              >
                <AlertOctagon className="w-3.5 h-3.5" />
                <span className="hidden md:inline">
                  {simBusy ? 'Triggering…' : 'Simulate breakdown'}
                </span>
              </button>
            )}

            <div className="relative">
              <button
                onClick={toggleNotifications}
                className="relative p-1.5 rounded-md bg-white border border-[#D4D0C5] text-[#4F4D47] hover:text-[#141413] hover:bg-[#F3F1EB]"
                aria-label="Notifications"
              >
                <Bell className="w-4 h-4" />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-[#B91C1C] text-[9.5px] font-bold text-white flex items-center justify-center tabular-nums">
                    {unreadCount > 9 ? '9+' : unreadCount}
                  </span>
                )}
              </button>
              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 max-w-[90vw] bg-white border border-[#D4D0C5] rounded-md shadow-xl z-50 overflow-hidden">
                  <div className="px-3.5 py-2 border-b border-[#E2DFD7] flex items-center justify-between bg-[#FAF9F6]">
                    <span className="text-xs font-semibold text-[#141413]">Activity feed</span>
                    <button onClick={markAllRead} className="text-[11px] font-medium text-[#1D4ED8] hover:underline">
                      Mark all read
                    </button>
                  </div>
                  <div className="max-h-72 overflow-y-auto divide-y divide-[#EEEDE8]">
                    {notifications.length === 0 ? (
                      <div className="p-4 text-xs text-[#6E6B63] text-center">No alerts.</div>
                    ) : (
                      notifications.map((n) => (
                        <button
                          type="button"
                          key={n.id}
                          onClick={async () => {
                            if (!n.is_read) {
                              await api.put(`/api/notifications/${n.id}/read`).catch(() => {});
                              setNotifications((prev) => prev.map((x) => (x.id === n.id ? { ...x, is_read: true } : x)));
                            }
                            if (n.action_page) {
                              onNavigate(n.action_page);
                              setNotifOpen(false);
                            }
                          }}
                          className={`w-full text-left p-3 text-xs hover:bg-[#F3F1EB] transition-colors ${n.is_read ? 'opacity-65' : 'bg-[#FAF9F6]'}`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-[#141413]">{n.title}</span>
                            {n.notif_type === 'emergency' && <StatusBadge status="Critical" />}
                          </div>
                          <div className="text-[#5D5B55] mt-1 leading-snug">{n.message}</div>
                          <div className="text-[10px] text-[#8A877F] mt-1 font-mono">
                            {new Date(n.created_at).toLocaleString()}
                            {n.action_page ? ` · Open ${n.action_page}` : ''}
                          </div>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        <main className="flex-1 p-4 lg:p-6 max-w-[1440px] w-full mx-auto overflow-x-hidden">
          {children}
        </main>
      </div>
    </div>
  );
}
