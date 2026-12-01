import { PersistedStoreState, UserAccount } from '../types/inventory';

export interface ServerStatus {
  setupRequired: boolean;
}

export interface AuthenticatedServerState {
  user: UserAccount;
  state: PersistedStoreState;
  revision: number;
}

let currentRevision = 0;

export class ServerApiError extends Error {
  constructor(message: string, public readonly status: number) {
    super(message);
    this.name = 'ServerApiError';
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    ...init,
    credentials: 'same-origin',
    headers: {
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...init?.headers,
    },
  });
  const payload = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) {
    throw new ServerApiError(payload.error || `ERP server request failed (${response.status}).`, response.status);
  }
  return payload;
}

export function getServerStatus(): Promise<ServerStatus> {
  return request('/api/status');
}

export function getServerSession(): Promise<AuthenticatedServerState> {
  return request<AuthenticatedServerState>('/api/session').then((result) => {
    currentRevision = result.revision;
    return result;
  });
}

export function loginToServer(username: string, password: string): Promise<AuthenticatedServerState> {
  return request<AuthenticatedServerState>('/api/login', {
    method: 'POST',
    body: JSON.stringify({ username, password }),
  }).then((result) => {
    currentRevision = result.revision;
    return result;
  });
}

export function setupServerAdmin(
  user: Pick<UserAccount, 'username' | 'name'>,
  password: string,
  initialState: PersistedStoreState,
  setupToken?: string
): Promise<AuthenticatedServerState> {
  return request<AuthenticatedServerState>('/api/setup', {
    method: 'POST',
    body: JSON.stringify({ user, password, initialState }),
    headers: setupToken ? { 'X-Initial-Admin-Token': setupToken } : undefined,
  }).then((result) => {
    currentRevision = result.revision;
    return result;
  });
}

export function uploadBomWorkbook(file: File): Promise<{ id: string; filename: string }> {
  return request<{ id: string; filename: string }>('/api/bom-uploads', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/octet-stream',
      'X-File-Name': encodeURIComponent(file.name),
    },
    body: file,
  });
}

export function logoutFromServer(): Promise<{ ok: boolean }> {
  return request('/api/logout', { method: 'POST' });
}

export function saveServerState(
  state: Omit<PersistedStoreState, 'users'>
): Promise<{ ok: boolean }> {
  return request<{ ok: boolean; revision: number }>('/api/state', {
    method: 'PUT',
    body: JSON.stringify({ state, revision: currentRevision }),
  }).then((result) => {
    currentRevision = result.revision;
    return result;
  });
}

export function getServerRevision(): number {
  return currentRevision;
}

export async function fetchServerState(): Promise<{
  state: PersistedStoreState;
  revision: number;
}> {
  const result = await request<{ state: PersistedStoreState; revision: number }>('/api/state');
  currentRevision = result.revision;
  return result;
}

export async function checkServerRevision(): Promise<number> {
  const result = await request<{ revision: number }>('/api/version');
  return result.revision;
}

export function createServerUser(
  user: UserAccount,
  password: string
): Promise<{ user: UserAccount }> {
  return request<{ user: UserAccount; revision: number }>('/api/users', {
    method: 'POST',
    body: JSON.stringify({ user, password }),
  }).then((result) => {
    currentRevision = result.revision;
    return result;
  });
}

export function updateServerUser(
  user: UserAccount,
  password?: string
): Promise<{ user: UserAccount }> {
  return request<{ user: UserAccount; revision: number }>(`/api/users/${encodeURIComponent(user.id)}`, {
    method: 'PUT',
    body: JSON.stringify({ user, password }),
  }).then((result) => {
    currentRevision = result.revision;
    return result;
  });
}

export function setServerUserActive(userId: string, isActive: boolean): Promise<{ ok: boolean; revision: number }> {
  return request<{ ok: boolean; revision: number }>(`/api/users/${encodeURIComponent(userId)}/active`, {
    method: 'PATCH',
    body: JSON.stringify({ isActive }),
  }).then((result) => {
    currentRevision = result.revision;
    return result;
  });
}

export function deleteServerUser(userId: string): Promise<{ ok: boolean; revision: number }> {
  return request<{ ok: boolean; revision: number }>(`/api/users/${encodeURIComponent(userId)}`, { method: 'DELETE' })
    .then((result) => {
      currentRevision = result.revision;
      return result;
    });
}

export function changeServerPassword(
  currentPassword: string,
  newPassword: string
): Promise<{ ok: boolean }> {
  return request<{ ok: boolean; revision: number }>('/api/password/change', {
    method: 'POST',
    body: JSON.stringify({ currentPassword, newPassword }),
  }).then((result) => {
    currentRevision = result.revision;
    return result;
  });
}
