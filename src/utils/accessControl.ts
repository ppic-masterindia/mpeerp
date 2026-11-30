import { Role, UserAccount } from '../types/inventory';

export const ALL_ROLES: Role[] = [
  'admin',
  'planning',
  'store',
  'quality',
  'production',
  'warehouse',
  'viewer',
];

const ROLE_PRIORITY: Role[] = [
  'admin',
  'planning',
  'store',
  'quality',
  'production',
  'warehouse',
  'viewer',
];

/**
 * Normalizes a user's assigned roles into a deduplicated, priority-ordered list.
 * Backward-compatible with legacy UserAccount records that only define `role`.
 */
export function getUserRoles(user: Pick<UserAccount, 'role' | 'roles'> | null | undefined): Role[] {
  if (!user) return [];
  const raw = Array.isArray(user.roles) && user.roles.length > 0 ? user.roles : [user.role];
  const unique = Array.from(new Set(raw.filter(Boolean)));
  if (unique.length === 0) return [user.role];
  return unique.sort((a, b) => ROLE_PRIORITY.indexOf(a) - ROLE_PRIORITY.indexOf(b));
}

export function resolveRoles(role: Role, roles?: Role[]): Role[] {
  if (Array.isArray(roles) && roles.length > 0) {
    const unique = Array.from(new Set(roles));
    return unique.sort((a, b) => ROLE_PRIORITY.indexOf(a) - ROLE_PRIORITY.indexOf(b));
  }
  return [role];
}

export function hasRole(userRoles: Role[], ...allowed: Role[]): boolean {
  return allowed.some((r) => userRoles.includes(r));
}

export function hasRoleOrAdmin(userRoles: Role[], ...allowed: Role[]): boolean {
  return userRoles.includes('admin') || allowed.some((r) => userRoles.includes(r));
}

export function pickPrimaryRole(roles: Role[]): Role {
  if (!roles || roles.length === 0) return 'viewer';
  for (const r of ROLE_PRIORITY) {
    if (roles.includes(r)) return r;
  }
  return roles[0];
}
