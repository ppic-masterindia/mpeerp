import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { query, withTransaction } from './database.js';

const EMPTY_STATE = {
  materials: [],
  transactions: [],
  notifications: [],
  purchaseOrders: [],
  salesOrders: [],
  plannedOrders: [],
  productionOrders: [],
  fgConfirmations: [],
  customerProfiles: [],
  supplierProfiles: [],
  bomItems: [],
  poRetentionMonths: 5,
  poAutoDeleteEnabled: true,
};

const STATE_COLLECTIONS = [
  { property: 'materials', table: 'materials', fields: { sku: 'sku', name: 'name' } },
  { property: 'transactions', table: 'inventory_transactions', fields: { material_id: 'materialId', occurred_at: 'timestamp' } },
  { property: 'notifications', table: 'notifications', fields: { user_id: 'userId', notification_type: 'type', occurred_at: 'timestamp' } },
  { property: 'purchaseOrders', table: 'purchase_orders', fields: { po_number: 'poNumber', supplier: 'supplier', status: 'status', order_date: 'orderDate' } },
  { property: 'salesOrders', table: 'sales_orders', fields: { so_number: 'soNumber', customer: 'customer', order_date: 'orderDate' } },
  { property: 'plannedOrders', table: 'planned_orders', fields: { order_number: 'planOrderNumber' } },
  { property: 'productionOrders', table: 'production_orders', fields: { order_number: 'prodOrderNumber' } },
  { property: 'fgConfirmations', table: 'fg_confirmations', fields: { confirmation_number: 'confirmationNumber' } },
  { property: 'supplierProfiles', table: 'suppliers', fields: { name: 'supplierName' } },
  { property: 'customerProfiles', table: 'customers', fields: { name: 'customerName' } },
  { property: 'bomItems', table: 'bom_items', fields: { fg_code: 'fgCode', rm_code: 'rmCode' } },
];

const SETTING_KEYS = [
  'poRetentionMonths',
  'poAutoDeleteEnabled',
  'lastPoCleanupAt',
  'lastPoCleanupCount',
  'skipDemoSeed',
];

const USER_ROLES = new Set(['admin', 'planning', 'store', 'quality', 'production', 'warehouse', 'viewer']);

async function insertAuditLog(client, actorUserId, action, resourceType, resourceId, details = {}) {
  await client.query(
    `INSERT INTO public.audit_logs
      (id, actor_user_id, action, resource_type, resource_id, details)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb)`,
    [randomUUID(), actorUserId, action, resourceType, resourceId, JSON.stringify(details)]
  );
}

function normalizeState(state = {}) {
  const normalized = { ...EMPTY_STATE };
  for (const [key, value] of Object.entries(state)) {
    if (key in EMPTY_STATE || SETTING_KEYS.includes(key)) {
      normalized[key] = value;
    }
  }
  for (const { property } of STATE_COLLECTIONS) {
    if (!Array.isArray(normalized[property])) {
      throw new TypeError(`ERP state field "${property}" must be an array.`);
    }
  }
  return normalized;
}

function mapDbUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    username: row.username,
    name: row.name,
    employeeCode: row.employee_code,
    position: row.position,
    role: row.role,
    roles: row.roles || [],
    department: row.department,
    isActive: row.is_active,
    createdAt: new Date(row.created_at).toISOString(),
    passwordHash: row.password_hash,
  };
}

function projectionExpression(column, field) {
  const raw = `NULLIF(entry.data->>'${field}', '')`;
  if (column === 'order_date') return `${raw}::date`;
  if (column === 'occurred_at') return `${raw}::timestamptz`;
  return `entry.data->>'${field}'`;
}

export function publicUser(user) {
  const { password, passwordHash, ...safeUser } = user;
  return safeUser;
}

export function validatePersistedUser(user) {
  return user && typeof user === 'object' &&
    typeof user.id === 'string' && typeof user.username === 'string' &&
    user.username.trim().length >= 3 && user.username.trim().length <= 64 &&
    !/\s/.test(user.username.trim()) &&
    typeof user.name === 'string' && user.name.trim().length >= 2 &&
    typeof user.employeeCode === 'string' && user.employeeCode.trim().length > 0 &&
    typeof user.position === 'string' && typeof user.department === 'string' &&
    USER_ROLES.has(user.role) && typeof user.isActive === 'boolean' &&
    (!user.roles || (Array.isArray(user.roles) && user.roles.every((role) => USER_ROLES.has(role))));
}

export async function getUserCount(client) {
  const result = await (client || { query }).query('SELECT count(*)::int AS count FROM public.users');
  return result.rows[0].count;
}

export async function getUserById(id, client) {
  const runner = client || { query };
  const result = await runner.query('SELECT * FROM public.users WHERE id = $1', [id]);
  return mapDbUser(result.rows[0]);
}

export async function getUserByUsername(username) {
  const result = await query('SELECT * FROM public.users WHERE username = $1', [username]);
  return mapDbUser(result.rows[0]);
}

export async function listUsers() {
  const result = await query('SELECT * FROM public.users ORDER BY created_at DESC, id');
  return result.rows.map(mapDbUser);
}

export async function insertUser(client, user, passwordHash) {
  const result = await client.query(
    `INSERT INTO public.users
      (id, username, name, employee_code, position, role, roles, department, is_active, created_at, password_hash)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
     RETURNING *`,
    [
      user.id,
      user.username.trim().toLowerCase(),
      user.name.trim(),
      user.employeeCode,
      user.position,
      user.role,
      user.roles || [user.role],
      user.department,
      user.isActive,
      user.createdAt || new Date().toISOString(),
      passwordHash,
    ]
  );
  return mapDbUser(result.rows[0]);
}

export async function updateUser(client, user, passwordHash) {
  const values = [
    user.id,
    user.username.trim().toLowerCase(),
    user.name.trim(),
    user.employeeCode,
    user.position,
    user.role,
    user.roles || [user.role],
    user.department,
    user.isActive,
  ];
  const passwordSql = passwordHash ? ', password_hash = $10' : '';
  if (passwordHash) values.push(passwordHash);
  const result = await client.query(
    `UPDATE public.users
     SET username = $2, name = $3, employee_code = $4, position = $5,
         role = $6, roles = $7, department = $8, is_active = $9${passwordSql}
     WHERE id = $1
     RETURNING *`,
    values
  );
  return mapDbUser(result.rows[0]);
}

export async function saveSession(client, tokenHash, userId, ttlMs) {
  await client.query(
    `INSERT INTO public.erp_sessions (token_hash, user_id, expires_at)
     VALUES ($1, $2, now() + ($3 * interval '1 millisecond'))`,
    [tokenHash, userId, ttlMs]
  );
}

export async function getSessionUser(tokenHash, ttlMs) {
  const result = await query(
    `WITH active_session AS (
       UPDATE public.erp_sessions
       SET expires_at = now() + ($2 * interval '1 millisecond')
       WHERE token_hash = $1 AND expires_at > now()
       RETURNING user_id
     )
     SELECT u.*
     FROM active_session s
     JOIN public.users u ON u.id = s.user_id
     WHERE u.is_active = true`,
    [tokenHash, ttlMs]
  );
  return mapDbUser(result.rows[0]);
}

export async function deleteSession(tokenHash) {
  await query('DELETE FROM public.erp_sessions WHERE token_hash = $1', [tokenHash]);
}

export async function deleteExpiredSessions() {
  await query('DELETE FROM public.erp_sessions WHERE expires_at <= now()');
}

export async function getStateAndRevision(client) {
  const runner = client || { query };
  const revisionResult = await runner.query(
    `SELECT revision
     FROM public.erp_state
     WHERE id = 'main'${client ? ' FOR UPDATE' : ''}`
  );
  if (!revisionResult.rows[0]) {
    return { state: normalizeState(), revision: 0 };
  }
  const projections = STATE_COLLECTIONS.map((spec) =>
    `COALESCE((SELECT jsonb_agg(data ORDER BY position) FROM public.${spec.table}), '[]'::jsonb) AS "${spec.property}"`
  );
  const recordsResult = await runner.query(
    `SELECT ${projections.join(', ')},
       (SELECT COALESCE(jsonb_object_agg(key, value), '{}'::jsonb) FROM public.settings) AS settings`
  );
  const recordRow = recordsResult.rows[0];
  const settings = recordRow.settings || {};
  const state = {};
  for (const { property } of STATE_COLLECTIONS) {
    state[property] = recordRow[property] || [];
  }
  for (const key of SETTING_KEYS) {
    if (Object.hasOwn(settings, key)) state[key] = settings[key];
  }
  return {
    state: normalizeState(state),
    revision: Number(revisionResult.rows[0].revision || 0),
  };
}

async function replaceEntityTable(client, state, spec) {
  const records = state[spec.property];
  const ids = records.map((record) => record?.id);
  if (ids.some((id) => typeof id !== 'string' || id.length === 0)) {
    throw new TypeError(`Every record in "${spec.property}" must have a non-empty id.`);
  }
  if (new Set(ids).size !== ids.length) {
    throw new TypeError(`Records in "${spec.property}" must have unique ids.`);
  }

  const currentResult = await client.query(
    `SELECT id, position, data FROM public.${spec.table}`
  );
  const currentById = new Map(
    currentResult.rows.map((row) => [row.id, { position: row.position, data: row.data }])
  );
  await client.query(
    `DELETE FROM public.${spec.table}
     WHERE NOT (id = ANY($1::text[]))`,
    [ids]
  );
  if (records.length === 0) return;

  const rows = records
    .map((data, position) => ({ id: data.id, position, data }))
    .filter(({ id, position, data }) => {
      const current = currentById.get(id);
      return !current || current.position !== position ||
        !isDeepStrictEqual(current.data, data);
    });
  if (rows.length === 0) return;

  const projectedFields = Object.entries(spec.fields);
  const insertColumns = ['id', 'position', ...projectedFields.map(([column]) => column), 'data'];
  const selectColumns = [
    `entry.data->>'id'`,
    'entry.position',
    ...projectedFields.map(([column, field]) => projectionExpression(column, field)),
    'entry.data',
  ];
  const updateColumns = [
    'position',
    ...projectedFields.map(([column]) => column),
    'data',
  ];
  const updateClause = updateColumns.map((column) => `${column} = EXCLUDED.${column}`).join(', ');

  await client.query(
    `INSERT INTO public.${spec.table} (${insertColumns.join(', ')})
     SELECT ${selectColumns.join(', ')}
     FROM jsonb_to_recordset($1::jsonb) AS entry(id text, position integer, data jsonb)
     ON CONFLICT (id) DO UPDATE SET ${updateClause}`,
    [JSON.stringify(rows)]
  );
}

async function replaceSettings(client, state) {
  const currentResult = await client.query(
    'SELECT key, value FROM public.settings WHERE key = ANY($1::text[])',
    [SETTING_KEYS]
  );
  const currentSettings = new Map(currentResult.rows.map((row) => [row.key, row.value]));
  for (const key of SETTING_KEYS) {
    if (state[key] === undefined) {
      if (currentSettings.has(key)) {
        await client.query('DELETE FROM public.settings WHERE key = $1', [key]);
      }
      continue;
    }
    if (JSON.stringify(currentSettings.get(key)) === JSON.stringify(state[key])) continue;
    await client.query(
      `INSERT INTO public.settings (key, value)
       VALUES ($1, $2::jsonb)
       ON CONFLICT (key) DO UPDATE
       SET value = EXCLUDED.value, updated_at = now()`,
      [key, JSON.stringify(state[key])]
    );
  }
}

export async function saveStateInTransaction(client, state, revision, changedFields) {
  const normalized = normalizeState(state);
  const changed = changedFields ? new Set(changedFields) : null;
  for (const spec of STATE_COLLECTIONS) {
    if (changed && !changed.has(spec.property)) continue;
    await replaceEntityTable(client, normalized, spec);
  }
  if (!changed || SETTING_KEYS.some((key) => changed.has(key))) {
    await replaceSettings(client, normalized);
  }
  await client.query(
    `UPDATE public.erp_state
     SET revision = $1, updated_at = now()
     WHERE id = 'main'`,
    [revision]
  );
}

async function bumpRevision(client) {
  const result = await client.query(
    `UPDATE public.erp_state
     SET revision = revision + 1, updated_at = now()
     WHERE id = 'main'
     RETURNING revision`
  );
  return Number(result.rows[0]?.revision || 0);
}

export async function createInitialAdmin({ user, passwordHash, state, tokenHash, sessionTtlMs }) {
  return withTransaction(async (client) => {
    await client.query("SELECT pg_advisory_xact_lock(hashtext('mpee-erp-initial-admin'))");
    if (await getUserCount(client)) return { alreadyInitialized: true };

    const current = await getStateAndRevision(client);
    const importedDataExists = current.revision > 0 ||
      Object.keys(current.state).some((key) => {
        const value = current.state[key];
        return Array.isArray(value) ? value.length > 0 : value !== EMPTY_STATE[key];
      });
    const nextRevision = current.revision + 1;
    await insertUser(client, user, passwordHash);
    await saveStateInTransaction(client, importedDataExists ? current.state : state, nextRevision);
    await saveSession(client, tokenHash, user.id, sessionTtlMs);
    await insertAuditLog(client, user.id, 'auth.initial_admin.created', 'user', user.id);
    return { alreadyInitialized: false, revision: nextRevision };
  });
}

export async function createUserRecord(user, passwordHash, actorUserId) {
  return withTransaction(async (client) => {
    const savedUser = await insertUser(client, user, passwordHash);
    const revision = await bumpRevision(client);
    await insertAuditLog(client, actorUserId, 'user.created', 'user', savedUser.id, {
      username: savedUser.username,
      role: savedUser.role,
    });
    return { user: savedUser, revision };
  });
}

export async function updateUserRecord(user, passwordHash, actorUserId) {
  return withTransaction(async (client) => {
    const updatedUser = await updateUser(client, user, passwordHash);
    if (!updatedUser) return { user: null, revision: null };
    const revision = await bumpRevision(client);
    await insertAuditLog(client, actorUserId, 'user.updated', 'user', updatedUser.id, {
      username: updatedUser.username,
      role: updatedUser.role,
      passwordChanged: Boolean(passwordHash),
    });
    return { user: updatedUser, revision };
  });
}

export async function updateUserStatus(userId, isActive, actorUserId) {
  return withTransaction(async (client) => {
    const result = await client.query(
      'UPDATE public.users SET is_active = $2 WHERE id = $1 RETURNING id',
      [userId, isActive]
    );
    if (result.rowCount === 0) return null;
    const revision = await bumpRevision(client);
    await insertAuditLog(client, actorUserId, 'user.status_changed', 'user', userId, {
      isActive,
    });
    return { revision };
  });
}

export async function removeUserRecord(userId, actorUserId) {
  return withTransaction(async (client) => {
    const result = await client.query('DELETE FROM public.users WHERE id = $1', [userId]);
    if (result.rowCount === 0) return null;
    const revision = await bumpRevision(client);
    await insertAuditLog(client, actorUserId, 'user.deleted', 'user', userId);
    return { revision };
  });
}

export async function changeUserPassword(userId, passwordHash, actorUserId) {
  return withTransaction(async (client) => {
    const result = await client.query(
      'UPDATE public.users SET password_hash = $2 WHERE id = $1 RETURNING id',
      [userId, passwordHash]
    );
    if (result.rowCount === 0) return null;
    const revision = await bumpRevision(client);
    await insertAuditLog(client, actorUserId, 'user.password_changed', 'user', userId);
    return { revision };
  });
}

export async function saveSharedState(state, expectedRevision, changedFields, actorUserId) {
  return withTransaction(async (client) => {
    if (!changedFields.length) {
      const current = await client.query(
        `SELECT revision FROM public.erp_state WHERE id = 'main'`
      );
      const revision = Number(current.rows[0]?.revision || 0);
      return { conflict: revision !== expectedRevision, revision };
    }
    const updated = await client.query(
      `UPDATE public.erp_state
       SET revision = revision + 1, updated_at = now()
       WHERE id = 'main' AND revision = $1
       RETURNING revision`,
      [expectedRevision]
    );
    if (!updated.rows[0]) {
      const current = await client.query(
        `SELECT revision FROM public.erp_state WHERE id = 'main'`
      );
      return { conflict: true, revision: Number(current.rows[0]?.revision || 0) };
    }
    const revision = Number(updated.rows[0].revision);
    await saveStateInTransaction(client, state, revision, changedFields);
    await insertAuditLog(client, actorUserId, 'erp.state.updated', 'erp_state', 'main', {
      changedFields,
      revision,
    });
    return { conflict: false, revision, state: normalizeState(state) };
  });
}

export async function importLegacyDatabase(legacy) {
  return withTransaction(async (client) => {
    await client.query("SELECT pg_advisory_xact_lock(hashtext('mpee-erp-initial-admin'))");
    const current = await getStateAndRevision(client);
    if (await getUserCount(client) || current.revision > 0 ||
        Object.keys(current.state).some((key) => {
          const value = current.state[key];
          return Array.isArray(value) ? value.length > 0 : value !== EMPTY_STATE[key];
        })) {
      throw new Error('Legacy import refused because the database already contains ERP data.');
    }

    const users = legacy?.state?.users;
    const hashes = legacy?.passwordHashes;
    if (!Array.isArray(users) || !hashes || typeof hashes !== 'object' ||
        !legacy.state || typeof legacy.state !== 'object') {
      throw new Error('Legacy database does not contain valid ERP state and password hashes.');
    }
    for (const user of users) {
      const passwordHash = hashes[user.id];
      if (typeof passwordHash !== 'string' || !passwordHash.includes(':')) {
        throw new Error('A legacy account is missing a valid password hash.');
      }
      await insertUser(client, user, passwordHash);
    }

    const state = normalizeState(legacy.state);
    const revision = Number.isInteger(legacy.revision) && legacy.revision > 0 ? legacy.revision : 1;
    await saveStateInTransaction(client, state, revision);
    await insertAuditLog(client, null, 'legacy.imported', 'erp_state', 'main', {
      usersImported: users.length,
      revision,
    });
    return { usersImported: users.length, revision };
  });
}
