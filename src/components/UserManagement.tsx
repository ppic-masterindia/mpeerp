import React, { useMemo, useState } from 'react';
import {
  Bell,
  Check,
  Copy,
  Eye,
  EyeOff,
  Edit3,
  Lock,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserPlus,
  UserX,
} from 'lucide-react';
import { POSITION_PRESETS, ROLE_META, USER_PROFILES } from '../data/publicSeedData';
import { AdminNotification, Role, UserAccount } from '../types/inventory';
import {
  ALL_ROLES,
  getUserRoles,
  pickPrimaryRole,
  resolveRoles,
} from '../utils/accessControl';
import { formatTimestamp } from '../utils/storage';

interface UserManagementProps {
  role: Role;
  roles?: Role[];
  currentUserId: string;
  users: UserAccount[];
  notifications: AdminNotification[];
  onMarkNotificationRead: (id: string) => void;
  onMarkAllNotificationsRead: () => void;
  onClearNotifications: () => void;
  onCreateUser: (payload: {
    name: string;
    employeeCode: string;
    position: string;
    role: Role;
    roles: Role[];
    department: string;
    username: string;
    password: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  onUpdateUser: (
    userId: string,
    payload: {
      name: string;
      employeeCode: string;
      position: string;
      role: Role;
      roles: Role[];
      department: string;
      username: string;
      password: string;
    }
  ) => Promise<{ ok: boolean; error?: string }>;
  onToggleActive: (userId: string) => void;
  onDeleteUser: (user: UserAccount) => void;
}

const ROLE_LABELS: Record<Role, string> = {
  admin: 'Admin (Full ERP Control)',
  planning: 'Planning & Purchase (VA01 / MD04 / PO)',
  store: 'Store · MPKS (101 Inward / 261 Issue / Bloc / 122)',
  quality: 'Quality Dept (321/350 Gate · RM & FG)',
  production: 'Production · MPKP (CO11N / 131 / 311 / 262 / 551)',
  warehouse: 'Warehouse · MPKW (311 / 601 / 651 / Bloc)',
  viewer: 'Viewer (Read-Only Audit)',
};

function inferRoleFromCustomPosition(pos: string): Role {
  const p = pos.toLowerCase();
  if (p.includes('admin') || p.includes('plant manager')) return 'admin';
  if (
    p.includes('warehouse') ||
    p.includes('mpkw') ||
    p.includes('fg dispatch') ||
    p.includes('finished goods')
  ) {
    return 'warehouse';
  }
  if (p.includes('quality') || p.includes('iql') || p.includes('fqc') || /\b(qa|qc)\b/.test(p)) {
    return 'quality';
  }
  if (
    p.includes('production') ||
    p.includes('mpkp') ||
    p.includes('press') ||
    p.includes('assembly') ||
    p.includes('line')
  ) {
    return 'production';
  }
  if (
    p.includes('plan') ||
    p.includes('mrp') ||
    p.includes('purchase') ||
    p.includes('procurement')
  ) {
    return 'planning';
  }
  if (p.includes('store') || p.includes('mpks') || p.includes('keeper') || p.includes('receiving')) {
    return 'store';
  }
  return 'viewer';
}

export const UserManagement: React.FC<UserManagementProps> = ({
  role,
  roles,
  currentUserId,
  users,
  notifications,
  onMarkNotificationRead,
  onMarkAllNotificationsRead,
  onClearNotifications,
  onCreateUser,
  onUpdateUser,
  onToggleActive,
  onDeleteUser,
}) => {
  const isAdmin = resolveRoles(role, roles).includes('admin');

  const [editingUserId, setEditingUserId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [employeeCode, setEmployeeCode] = useState('');
  const [selectedPresetId, setSelectedPresetId] = useState<string>(POSITION_PRESETS[0].id);
  const [customPosition, setCustomPosition] = useState('');
  const [assignedRoles, setAssignedRoles] = useState<Role[]>([POSITION_PRESETS[0].role]);
  const [department, setDepartment] = useState(POSITION_PRESETS[0].department);
  const [username, setUsername] = useState('');
  const [usernameEdited, setUsernameEdited] = useState(false);
  const [password, setPassword] = useState('');
  const [showFormPassword, setShowFormPassword] = useState(true);
  const [formError, setFormError] = useState<string | null>(null);
  const [formSuccess, setFormSuccess] = useState<string | null>(null);
  const [oneTimeCredentials, setOneTimeCredentials] = useState<{
    username: string;
    password: string;
  } | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | Role>('all');

  const primaryRole = useMemo(() => pickPrimaryRole(assignedRoles), [assignedRoles]);

  const filteredUsers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return users.filter((u) => {
      const uRoles = getUserRoles(u);
      if (roleFilter !== 'all' && !uRoles.includes(roleFilter)) return false;
      if (!q) return true;
      return (
        u.name.toLowerCase().includes(q) ||
        u.employeeCode.toLowerCase().includes(q) ||
        u.position.toLowerCase().includes(q) ||
        u.department.toLowerCase().includes(q) ||
        u.username.toLowerCase().includes(q) ||
        uRoles.some((r) => r.includes(q))
      );
    });
  }, [users, searchQuery, roleFilter]);

  const counts = useMemo(
    () => ({
      all: users.length,
      store: users.filter((u) => getUserRoles(u).includes('store')).length,
      production: users.filter((u) => getUserRoles(u).includes('production')).length,
      warehouse: users.filter((u) => getUserRoles(u).includes('warehouse')).length,
      quality: users.filter((u) => getUserRoles(u).includes('quality')).length,
      planning: users.filter((u) => getUserRoles(u).includes('planning')).length,
      admin: users.filter((u) => getUserRoles(u).includes('admin')).length,
      viewer: users.filter((u) => getUserRoles(u).includes('viewer')).length,
    }),
    [users]
  );

  const combinedPermissions = useMemo(() => {
    const perms = new Set<string>();
    assignedRoles.forEach((r) => {
      USER_PROFILES[r]?.permissionsSummary.forEach((p) => perms.add(p));
    });
    return Array.from(perms);
  }, [assignedRoles]);

  if (!isAdmin) {
    return (
      <div className="bg-white border border-slate-200 rounded-lg p-8 max-w-2xl">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-md bg-slate-100 border border-slate-200 flex items-center justify-center shrink-0">
            <Lock className="w-5 h-5 text-slate-600" />
          </div>
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              Admin Clearance Required · User &amp; Login Access
            </h2>
            <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">
              Creating operator login credentials and assigning multi-role permissions is restricted
              to Admin users.
            </p>
          </div>
        </div>
      </div>
    );
  }

  const activePreset = POSITION_PRESETS.find((p) => p.id === selectedPresetId);
  const effectivePosition =
    selectedPresetId === 'custom' ? customPosition.trim() : activePreset?.position || '';

  const resetForm = () => {
    setEditingUserId(null);
    setName('');
    setEmployeeCode('');
    setSelectedPresetId(POSITION_PRESETS[0].id);
    setCustomPosition('');
    setAssignedRoles([POSITION_PRESETS[0].role]);
    setDepartment(POSITION_PRESETS[0].department);
    setUsername('');
    setUsernameEdited(false);
    setPassword('');
    setFormError(null);
  };

  const toggleRoleSelection = (targetRole: Role) => {
    setFormError(null);
    setAssignedRoles((prev) => {
      if (prev.includes(targetRole)) {
        if (prev.length === 1) return prev; // Keep at least one role selected
        return prev.filter((r) => r !== targetRole);
      }
      return [...prev, targetRole];
    });
  };

  const handlePresetChange = (presetId: string) => {
    setSelectedPresetId(presetId);
    setFormError(null);
    if (presetId !== 'custom') {
      const preset = POSITION_PRESETS.find((p) => p.id === presetId);
      if (preset) {
        setAssignedRoles([preset.role]);
        setDepartment(preset.department);
        if (!usernameEdited && name.trim()) {
          const first = name.trim().split(/\s+/)[0].toLowerCase().replace(/[^a-z0-9]/g, '');
          if (first) setUsername(`${first}.${preset.role}`);
        }
      }
    }
  };

  const handleNameChange = (val: string) => {
    setName(val);
    if (!usernameEdited && !editingUserId) {
      const first = val.trim().split(/\s+/)[0].toLowerCase().replace(/[^a-z0-9]/g, '');
      setUsername(first ? `${first}.${primaryRole}` : '');
    }
  };

  const handleGeneratePassword = () => {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%';
    const random = crypto.getRandomValues(new Uint32Array(16));
    const generated = Array.from(random, (value) => alphabet[value % alphabet.length]).join('');
    setPassword(generated);
    setShowFormPassword(true);
  };

  const handleStartEdit = (user: UserAccount) => {
    const uRoles = getUserRoles(user);
    setEditingUserId(user.id);
    setName(user.name);
    setEmployeeCode(user.employeeCode);
    const matchingPreset = POSITION_PRESETS.find(
      (p) => p.position.toLowerCase() === user.position.toLowerCase() && p.role === user.role
    );
    if (matchingPreset) {
      setSelectedPresetId(matchingPreset.id);
      setCustomPosition('');
    } else {
      setSelectedPresetId('custom');
      setCustomPosition(user.position);
    }
    setAssignedRoles(uRoles);
    setDepartment(user.department);
    setUsername(user.username);
    setUsernameEdited(true);
    setPassword('');
    setFormError(null);
    setFormSuccess(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setFormSuccess(null);

    if (name.trim().length < 2) {
      setFormError('Enter the operator full name.');
      return;
    }
    if (!employeeCode.trim()) {
      setFormError('Employee code is required (e.g., EMP-245).');
      return;
    }
    if (!effectivePosition) {
      setFormError('Specify a plant position or designation.');
      return;
    }
    if (assignedRoles.length === 0) {
      setFormError('Select at least one access role for this user.');
      return;
    }
    if (username.trim().length < 3 || /\s/.test(username.trim())) {
      setFormError('Username must be at least 3 characters with no spaces.');
      return;
    }
    if ((!editingUserId || password.trim()) && password.trim().length < 12) {
      setFormError('Passwords must be at least 12 characters.');
      return;
    }

    const normalizedRoles = Array.from(new Set(assignedRoles));
    const resolvedPrimary = pickPrimaryRole(normalizedRoles);

    const payload = {
      name: name.trim(),
      employeeCode: employeeCode.trim().toUpperCase(),
      position: effectivePosition,
      role: resolvedPrimary,
      roles: normalizedRoles,
      department: department.trim() || 'Plant Operations',
      username: username.trim().toLowerCase(),
      password: password.trim(),
    };

    const res = await (editingUserId
      ? onUpdateUser(editingUserId, payload)
      : onCreateUser(payload));

    if (!res.ok) {
      setFormError(res.error || 'Unable to save login credentials.');
      return;
    }
    if (payload.password) {
      setOneTimeCredentials({ username: payload.username, password: payload.password });
    }

    const rolesSummary = normalizedRoles.map((r) => ROLE_META[r].shortLabel.toUpperCase()).join(' + ');
    setFormSuccess(
      editingUserId
        ? `Updated login credentials and access (${rolesSummary}) for ${payload.name}.`
        : `Created login "${payload.username}" for ${payload.name} (${rolesSummary}).`
    );
    resetForm();
  };

  const passwordNotifications = notifications.filter((n) => n.type === 'PASSWORD_CHANGED');
  const unreadCount = passwordNotifications.filter((n) => !n.read).length;

  return (
    <div className="space-y-5">
      {/* Password Change Notifications Panel */}
      {passwordNotifications.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-3 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-slate-50/70">
            <div className="flex items-center gap-2">
              <Bell className="w-4 h-4 text-amber-600 shrink-0" />
              <h2 className="text-sm font-semibold text-slate-900">
                Operator Password Change Alerts ({passwordNotifications.length})
              </h2>
              {unreadCount > 0 && (
                <span className="px-1.5 py-0.5 text-[11px] font-mono font-semibold text-amber-800 bg-amber-100 border border-amber-200 rounded tabular-nums">
                  {unreadCount} Unread
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={onMarkAllNotificationsRead}
                  className="px-2.5 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded hover:bg-slate-50 whitespace-nowrap"
                >
                  Mark All Read
                </button>
              )}
              <button
                type="button"
                onClick={onClearNotifications}
                className="px-2.5 py-1 text-xs font-medium text-slate-600 bg-white border border-slate-200 rounded hover:bg-slate-50 whitespace-nowrap"
              >
                Clear History
              </button>
            </div>
          </div>
          <div className="divide-y divide-slate-100 max-h-56 overflow-y-auto">
            {passwordNotifications.map((ntf) => (
              <div
                key={ntf.id}
                className={`px-5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                  !ntf.read ? 'bg-amber-50/50' : ''
                }`}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-xs text-slate-900">
                    <span className="font-semibold">{ntf.userName}</span>
                    <span className="font-mono text-slate-500">{ntf.employeeCode}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono text-slate-600">{ntf.username}</span>
                    {!ntf.read && (
                      <span className="text-[11px] font-semibold text-amber-700">New</span>
                    )}
                  </div>
                  <div className="text-xs text-slate-500 mt-0.5">
                    {ntf.userPosition} ({ntf.userRole.toUpperCase()}) changed their login password
                  </div>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <span className="font-mono text-xs text-slate-500 tabular-nums">
                    {formatTimestamp(ntf.timestamp)}
                  </span>
                  {!ntf.read && (
                    <button
                      type="button"
                      onClick={() => onMarkNotificationRead(ntf.id)}
                      className="px-2 py-1 text-[11px] font-medium text-slate-700 bg-white border border-slate-200 rounded hover:bg-slate-50 whitespace-nowrap"
                    >
                      Mark Read
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Create / Edit Login Credentials Form with Multi-Role Checkboxes */}
      <form
        onSubmit={handleSubmit}
        className="bg-white border border-slate-200 rounded-lg p-5 space-y-4"
      >
        <div className="pb-3 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              {editingUserId
                ? 'Edit Operator Login & Multi-Role Access'
                : 'Create Operator Login & Assign Multiple Accesses'}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Assign one or multiple department roles to the same operator account.
            </p>
          </div>
          {editingUserId && (
            <button
              type="button"
              onClick={resetForm}
              className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 border border-slate-200 rounded-md hover:bg-slate-200 transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto"
            >
              Cancel Edit
            </button>
          )}
        </div>

        {formError && (
          <div className="p-2.5 bg-red-50 border border-red-200 rounded-md text-xs text-red-800">
            {formError}
          </div>
        )}

        {formSuccess && (
          <div className="p-2.5 bg-emerald-50 border border-emerald-200 rounded-md flex items-center gap-2 text-xs text-emerald-900">
            <UserCheck className="w-4 h-4 text-emerald-700 shrink-0" />
            <span>{formSuccess}</span>
          </div>
        )}
        {oneTimeCredentials && (
          <div className="p-3 bg-amber-50 border border-amber-200 rounded-md text-xs text-amber-950 space-y-2">
            <div className="font-semibold">Share this new password with the user now. It cannot be viewed again.</div>
            <div className="font-mono break-all">
              {oneTimeCredentials.username} · {oneTimeCredentials.password}
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(
                      `${oneTimeCredentials.username}\t${oneTimeCredentials.password}`
                    );
                  } catch {
                    setFormError('Clipboard access was denied. Select and copy the displayed credentials manually.');
                  }
                }}
                className="inline-flex items-center gap-1 px-2 py-1 bg-white border border-amber-300 rounded"
              >
                <Copy className="w-3 h-3" />
                Copy once
              </button>
              <button
                type="button"
                onClick={() => setOneTimeCredentials(null)}
                className="px-2 py-1 bg-white border border-amber-300 rounded"
              >
                Hide
              </button>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <div className="lg:col-span-8 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Employee Full Name
                </label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => handleNameChange(e.target.value)}
                  placeholder="e.g., Suresh Patil"
                  className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-md focus:outline-none focus:border-red-600"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Employee Code
                </label>
                <input
                  type="text"
                  value={employeeCode}
                  onChange={(e) => setEmployeeCode(e.target.value)}
                  placeholder="e.g., EMP-245"
                  className="w-full px-3 py-1.5 text-xs font-mono border border-slate-300 rounded-md focus:outline-none focus:border-red-600"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Plant Position / Job Title
                </label>
                <select
                  value={selectedPresetId}
                  onChange={(e) => handlePresetChange(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-md bg-white focus:outline-none focus:border-red-600"
                >
                  {POSITION_PRESETS.map((preset) => (
                    <option key={preset.id} value={preset.id}>
                      {preset.position} ({ROLE_META[preset.role].deptLabel})
                    </option>
                  ))}
                  <option value="custom">Custom Position Title...</option>
                </select>
              </div>

              {selectedPresetId === 'custom' ? (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Custom Position Title
                  </label>
                  <input
                    type="text"
                    value={customPosition}
                    onChange={(e) => {
                      const val = e.target.value;
                      setCustomPosition(val);
                      if (!editingUserId && assignedRoles.length <= 1) {
                        setAssignedRoles([inferRoleFromCustomPosition(val)]);
                      }
                    }}
                    placeholder="e.g., Store & Quality Coordinator"
                    className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-md focus:outline-none focus:border-red-600"
                    required
                  />
                </div>
              ) : (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Department / Work Bay
                  </label>
                  <input
                    type="text"
                    value={department}
                    onChange={(e) => setDepartment(e.target.value)}
                    className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-md focus:outline-none focus:border-red-600"
                  />
                </div>
              )}

              {selectedPresetId === 'custom' && (
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Department / Work Bay
                  </label>
                  <input
                    type="text"
                    value={department}
                    onChange={(e) => setDepartment(e.target.value)}
                    placeholder="e.g., Stores & Planning"
                    className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-md focus:outline-none focus:border-red-600"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Login Username
                </label>
                <input
                  type="text"
                  value={username}
                  onChange={(e) => {
                    setUsername(e.target.value);
                    setUsernameEdited(true);
                  }}
                  placeholder="e.g., employee.store"
                  className="w-full px-3 py-1.5 text-xs font-mono border border-slate-300 rounded-md focus:outline-none focus:border-red-600"
                  required
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-medium text-slate-700">
                    {editingUserId ? 'New Password (optional)' : 'Login Password'}
                  </label>
                  <button
                    type="button"
                    onClick={handleGeneratePassword}
                    className="text-[11px] font-medium text-red-700 hover:underline"
                  >
                    Generate Password
                  </button>
                </div>
                <div className="relative">
                  <input
                    type={showFormPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={editingUserId ? 'Leave blank to keep unchanged' : 'At least 12 characters'}
                    className="w-full pl-3 pr-9 py-1.5 text-xs font-mono border border-slate-300 rounded-md focus:outline-none focus:border-red-600"
                    required={!editingUserId}
                  />
                  <button
                    type="button"
                    onClick={() => setShowFormPassword((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                    aria-label={showFormPassword ? 'Hide password' : 'Show password'}
                  >
                    {showFormPassword ? (
                      <EyeOff className="w-3.5 h-3.5" />
                    ) : (
                      <Eye className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
              </div>
            </div>

            {/* Multi-Role Access Selection */}
            <div className="pt-2 border-t border-slate-200 space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-slate-800">
                  Assigned System Access (Select one or multiple)
                </label>
                <span className="font-mono text-[11px] text-slate-500">
                  {assignedRoles.length} selected
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {ALL_ROLES.map((r) => {
                  const checked = assignedRoles.includes(r);
                  const meta = ROLE_META[r];
                  return (
                    <label
                      key={r}
                      className={`flex items-start gap-2 px-3 py-2 rounded-md border text-xs cursor-pointer transition-colors ${
                        checked
                          ? 'bg-red-50/70 border-red-400 text-slate-900'
                          : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleRoleSelection(r)}
                        className="mt-0.5 rounded border-slate-300 text-red-700 focus:ring-red-600"
                      />
                      <div className="min-w-0 leading-snug">
                        <div className={`font-semibold ${checked ? meta.badgeTextClass : 'text-slate-800'}`}>
                          {meta.deptLabel}
                        </div>
                        <div className="text-[11px] text-slate-500">{ROLE_LABELS[r]}</div>
                      </div>
                    </label>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Live Combined Access Preview */}
          <div className="lg:col-span-4 bg-slate-50 border border-slate-200 rounded-md p-4 space-y-3">
            <div>
              <div className="text-[11px] font-medium text-slate-500">
                Combined Access Profile ({assignedRoles.length}{' '}
                {assignedRoles.length === 1 ? 'role' : 'roles'})
              </div>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {assignedRoles.map((r) => (
                  <span
                    key={r}
                    className={`px-2 py-0.5 text-[11px] font-mono font-semibold bg-white border border-slate-200 rounded ${ROLE_META[r].badgeTextClass}`}
                  >
                    {ROLE_META[r].shortLabel.toUpperCase()}
                  </span>
                ))}
              </div>
              <div className="text-xs text-slate-600 mt-1.5">
                Position: {effectivePosition || '—'}
              </div>
            </div>

            <div className="pt-2.5 border-t border-slate-200 space-y-1.5">
              <div className="text-[11px] font-semibold text-slate-700">
                Permissions Available on Login
              </div>
              <ul className="space-y-1 max-h-48 overflow-y-auto pr-1">
                {combinedPermissions.map((perm) => (
                  <li key={perm} className="flex items-start gap-1.5 text-xs text-slate-600">
                    <Check className="w-3.5 h-3.5 text-emerald-700 shrink-0 mt-0.5" />
                    <span>{perm}</span>
                  </li>
                ))}
              </ul>
            </div>

            <button
              type="submit"
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-red-700 hover:bg-red-800 rounded-md transition-colors whitespace-nowrap"
            >
              {editingUserId ? (
                <ShieldCheck className="w-4 h-4" />
              ) : (
                <UserPlus className="w-4 h-4" />
              )}
              <span>{editingUserId ? 'Save Login & Access Changes' : 'Create Operator Login'}</span>
            </button>
          </div>
        </div>
      </form>

      {/* Registered Users Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-col sm:flex-row sm:items-center gap-3 flex-1">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search name, code, position, role, or username..."
                className="w-full pl-9 pr-3 py-1.5 text-xs border border-slate-300 rounded-md focus:outline-none focus:border-red-600"
                aria-label="Search operator logins"
              />
            </div>

            <div className="inline-flex flex-wrap items-center p-1 bg-slate-100 rounded-md border border-slate-200 self-start sm:self-auto">
              {(
                [
                  { id: 'all', label: `All (${counts.all})` },
                  { id: 'store', label: `Store (${counts.store})` },
                  { id: 'production', label: `Production (${counts.production})` },
                  { id: 'warehouse', label: `Warehouse (${counts.warehouse})` },
                  { id: 'quality', label: `Quality (${counts.quality})` },
                  { id: 'planning', label: `Planning (${counts.planning})` },
                  { id: 'admin', label: `Admin (${counts.admin})` },
                  { id: 'viewer', label: `Viewer (${counts.viewer})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setRoleFilter(tab.id)}
                  className={`px-2 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                    roleFilter === tab.id
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <button
            type="button"
            onClick={resetForm}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 self-start lg:self-auto"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New Account</span>
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                <th className="py-2.5 px-4">Operator &amp; Code</th>
                <th className="py-2.5 px-4">Position &amp; Department</th>
                <th className="py-2.5 px-4">Assigned Access</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Login Username &amp; Password</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Status</th>
                <th className="py-2.5 px-4 text-right whitespace-nowrap">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-xs">
              {filteredUsers.map((user) => {
                const isSelf = user.id === currentUserId;
                const uRoles = getUserRoles(user);

                return (
                  <tr key={user.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-2.5 px-4 align-top">
                      <div className="font-medium text-slate-900 text-sm">
                        {user.name}
                        {isSelf && (
                          <span className="ml-2 text-xs font-normal text-red-700">
                            (Signed In)
                          </span>
                        )}
                      </div>
                      <div className="font-mono text-[11px] text-slate-500 mt-0.5 tabular-nums">
                        {user.employeeCode} · Created {formatTimestamp(user.createdAt)}
                      </div>
                    </td>

                    <td className="py-2.5 px-4 align-top">
                      <div className="font-medium text-slate-800">{user.position}</div>
                      <div className="text-[11px] text-slate-500 mt-0.5">{user.department}</div>
                    </td>

                    <td className="py-2.5 px-4 align-top">
                      <div className="flex flex-wrap gap-1">
                        {uRoles.map((r) => (
                          <span
                            key={r}
                            className={`px-1.5 py-0.5 text-[11px] font-semibold bg-slate-50 border border-slate-200 rounded whitespace-nowrap ${
                              (ROLE_META[r] || ROLE_META.viewer).badgeTextClass
                            }`}
                          >
                            {(ROLE_META[r] || ROLE_META.viewer).deptLabel}
                          </span>
                        ))}
                      </div>
                    </td>

                    <td className="py-2.5 px-4 align-top whitespace-nowrap font-mono text-xs">
                      <div className="text-slate-900 font-medium">{user.username}</div>
                      <div className="mt-0.5 text-[11px] text-slate-500">Password stored securely</div>
                    </td>

                    <td className="py-2.5 px-4 align-top whitespace-nowrap">
                      <span
                        className={`text-xs font-medium ${
                          user.isActive ? 'text-emerald-700' : 'text-red-700'
                        }`}
                      >
                        {user.isActive ? 'Active' : 'Disabled'}
                      </span>
                    </td>

                    <td className="py-2.5 px-4 text-right align-top whitespace-nowrap">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleStartEdit(user)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded hover:bg-slate-50 transition-colors whitespace-nowrap"
                        >
                          <Edit3 className="w-3 h-3" />
                          <span>Edit Access</span>
                        </button>
                        <button
                          type="button"
                          disabled={isSelf}
                          onClick={() => onToggleActive(user.id)}
                          title={
                            isSelf
                              ? 'Cannot disable currently signed-in admin'
                              : user.isActive
                                ? 'Disable login access'
                                : 'Re-enable login access'
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded hover:bg-slate-50 transition-colors whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed"
                        >
                          {user.isActive ? (
                            <>
                              <UserX className="w-3 h-3" />
                              <span>Disable</span>
                            </>
                          ) : (
                            <>
                              <UserCheck className="w-3 h-3" />
                              <span>Enable</span>
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          disabled={isSelf}
                          onClick={() => onDeleteUser(user)}
                          title={isSelf ? 'Cannot delete active session' : 'Delete operator account'}
                          className="p-1.5 text-slate-500 hover:text-red-700 hover:bg-red-50 rounded border border-transparent hover:border-red-200 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                          aria-label={`Delete ${user.name}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
