import React, { useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CalendarRange,
  CheckCircle2,
  ClipboardCheck,
  Eye,
  EyeOff,
  Factory,
  KeyRound,
  PackageCheck,
  ShieldCheck,
  Warehouse,
  Eye as ViewerEye,
} from 'lucide-react';
import { ROLE_META, USER_PROFILES } from '../data/publicSeedData';
import { Role, UserAccount } from '../types/inventory';
import { getUserRoles } from '../utils/accessControl';

interface LoginModalProps {
  currentUserId: string | null;
  users: UserAccount[];
  isOpen: boolean;
  onLoginUser: (username: string, password: string) => Promise<void>;
  onClose?: () => void;
}

const ROLE_ICONS: Record<Role, React.ReactNode> = {
  admin: <ShieldCheck className="w-4 h-4 text-slate-900" />,
  planning: <CalendarRange className="w-4 h-4 text-indigo-700" />,
  store: <PackageCheck className="w-4 h-4 text-red-700" />,
  quality: <ClipboardCheck className="w-4 h-4 text-teal-700" />,
  production: <Factory className="w-4 h-4 text-amber-700" />,
  warehouse: <Warehouse className="w-4 h-4 text-emerald-700" />,
  viewer: <ViewerEye className="w-4 h-4 text-slate-600" />,
};

const ROLE_LABELS: Record<Role, string> = {
  admin: 'Admin · Full ERP Access (MPKS / MPKP / MPKW)',
  planning: 'Planning Dept · MRP & PO',
  store: 'Store (MPKS) · Inward / Issue / Bloc Loc',
  quality: 'Quality Dept · IQL (MPKS) & FG QC (MPKP)',
  production: 'Production (MPKP) · 131/311 FG Output / Returns',
  warehouse: 'Warehouse (MPKW) · FG Dispatch / Customer Return',
  viewer: 'Viewer · Read-Only Audit',
};

export const LoginModal: React.FC<LoginModalProps> = ({
  currentUserId,
  users,
  isOpen,
  onLoginUser,
  onClose,
}) => {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [logoError, setLogoError] = useState(false);
  const [deptFilter, setDeptFilter] = useState<'all' | Role>('all');

  if (!isOpen) return null;

  const isStandaloneGate = currentUserId === null;
  const activeUsers = users.filter((u) => u.isActive);
  const visibleDirectoryUsers =
    deptFilter === 'all'
      ? activeUsers
      : activeUsers.filter((u) => getUserRoles(u).includes(deptFilter));

  const handleCredentialLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    try {
      await onLoginUser(username.trim(), password);
      setUsername('');
      setPassword('');
    } catch (loginError) {
      setError(loginError instanceof Error ? loginError.message : 'Unable to sign in.');
    }
  };

  return (
    <div
      className={
        isStandaloneGate
          ? 'min-h-screen bg-[#f4f6f9] flex flex-col justify-center py-8 px-4 sm:px-6 lg:px-8'
          : 'fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-[2px] flex items-center justify-center p-4 overflow-y-auto'
      }
      role="dialog"
      aria-modal="true"
      aria-labelledby="rbac-login-title"
    >
      <div
        className={
          isStandaloneGate
            ? 'w-full max-w-5xl mx-auto'
            : 'w-full max-w-5xl bg-[#f4f6f9] border border-slate-200 rounded-xl p-5 sm:p-7 shadow-2xl my-8'
        }
      >
        {/* Architectural Obsidian Masthead */}
        <div className="bg-[#0B1220] text-white rounded-xl px-6 py-5 border border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-sm">
          <div className="flex items-start sm:items-center gap-4">
            <div className="w-12 h-12 rounded-lg bg-white border border-slate-700 overflow-hidden shrink-0 flex items-center justify-center">
              {!logoError ? (
                <img
                  src="/assets/aistudio/the_master_store_logo_44dd67db.jpg"
                  alt="Mpee Kitchenette Master logo"
                  referrerPolicy="no-referrer"
                  onError={() => setLogoError(true)}
                  className="w-full h-full object-cover"
                />
              ) : (
                <span className="text-xs font-bold text-red-600">MK</span>
              )}
            </div>
            <div>
              <p className="text-[11px] font-mono font-semibold text-red-400 tracking-wider uppercase">
                Mpee Kitchenette · Manufacturing ERP
              </p>
              <h1
                id="rbac-login-title"
                className="mt-0.5 text-xl sm:text-2xl font-display font-semibold text-white tracking-tight"
              >
                {isStandaloneGate ? 'Operator Sign-In & Role Access' : 'Switch Operator Account'}
              </h1>
              <p className="mt-1 text-xs text-slate-300 max-w-2xl">
                Sign in with your Admin-issued credentials. Workspace modules, T-Codes, and store
                locations enforce your plant permissions automatically.
              </p>
            </div>
          </div>
          {!isStandaloneGate && onClose && (
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 text-xs font-medium text-slate-200 bg-slate-800 border border-slate-700 rounded-md hover:bg-slate-700 transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto"
            >
              Cancel
            </button>
          )}
        </div>

        <div className="mt-5 grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Credential Sign-In Form */}
          <form
            onSubmit={handleCredentialLogin}
            className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-4 shadow-2xs"
          >
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-200">
              <div className="flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-slate-700" />
                <h2 className="text-sm font-display font-semibold text-slate-900">
                  Sign In with Credentials
                </h2>
              </div>
            </div>

            {error && (
              <div className="p-3 bg-red-50 border border-red-200 rounded-md flex items-start gap-2 text-xs text-red-800">
                <AlertCircle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            {successMsg && (
              <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-md flex items-start gap-2 text-xs text-emerald-900">
                <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                <span>{successMsg}</span>
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Username
              </label>
              <input
                type="text"
                value={username}
                onChange={(e) => {
                  setUsername(e.target.value);
                  setError(null);
                  setSuccessMsg(null);
                }}
                placeholder="Enter your username"
                autoComplete="username"
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:border-red-600"
                required
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Password
              </label>
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    setError(null);
                  }}
                  placeholder="Enter password"
                  autoComplete="current-password"
                  className="w-full pl-3 pr-9 py-2 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:border-red-600"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-red-700 hover:bg-red-800 rounded-md inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
            >
              <span>Sign In to ERP Console</span>
              <ArrowRight className="w-4 h-4" />
            </button>

            <div className="pt-3 border-t border-slate-200 text-[11px] text-slate-600">
              Login accounts are created and managed by your administrator. Passwords are never shown in the operator directory.
            </div>
          </form>

          {/* Active Operator Directory (Quick Access) */}
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-4 shadow-2xs">
            <div className="pb-3 border-b border-slate-200 space-y-3">
              <div>
                <h2 className="text-sm font-display font-semibold text-slate-900">
                  Department Operator Directory ({activeUsers.length})
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  ERP movements operate by factory location: Store (MPKS), Production (MPKP),
                  Warehouse (MPKW), Quality (321/350 Gate), and Planning (PO / MRP).
                </p>
              </div>

              <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 border border-slate-200 rounded-md">
                {(
                  [
                    { id: 'all', label: 'All' },
                    { id: 'store', label: 'Store (MPKS)' },
                    { id: 'production', label: 'Production (MPKP)' },
                    { id: 'warehouse', label: 'Warehouse (MPKW)' },
                    { id: 'quality', label: 'Quality' },
                    { id: 'planning', label: 'Planning' },
                    { id: 'admin', label: 'Admin' },
                    { id: 'viewer', label: 'Viewer' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setDeptFilter(tab.id)}
                    className={`px-2.5 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap ${
                      deptFilter === tab.id
                        ? 'bg-white text-slate-900 shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="divide-y divide-slate-200 max-h-[430px] overflow-y-auto pr-1">
              {visibleDirectoryUsers.map((account) => {
                const isActiveSession = account.id === currentUserId;
                const accountRoles = getUserRoles(account);
                const roleMeta = USER_PROFILES[account.role] || USER_PROFILES.viewer;
                const roleStyle = ROLE_META[account.role] || ROLE_META.viewer;

                return (
                  <div
                    key={account.id}
                    className="py-3.5 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-2">
                        {ROLE_ICONS[account.role]}
                        <span className="text-sm font-semibold text-slate-900 truncate">
                          {account.name}
                        </span>
                        <span className="text-xs font-mono text-slate-500 tabular-nums">
                          {account.employeeCode}
                        </span>
                        {isActiveSession && (
                          <span className="text-xs font-semibold text-red-700">· Current</span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-600">
                        <span>{account.position}</span>
                        <span className="text-slate-300">·</span>
                        {accountRoles.map((r, idx) => {
                          const style = ROLE_META[r] || ROLE_META.viewer;
                          return (
                            <span
                              key={r}
                              className={`text-[11px] font-semibold ${style.badgeTextClass}`}
                            >
                              {idx > 0 ? '+ ' : ''}
                              {accountRoles.length === 1 ? ROLE_LABELS[r] : style.deptLabel}
                            </span>
                          );
                        })}
                      </div>
                      <div className="text-[11px] text-slate-500 truncate">
                        <span className="font-mono text-slate-700">{account.username}</span> ·{' '}
                        {roleMeta.permissionsSummary[0]}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setUsername(account.username);
                          setPassword('');
                          setError(null);
                        }}
                        className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 hover:border-slate-300 transition-colors whitespace-nowrap"
                      >
                        Fill User
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
