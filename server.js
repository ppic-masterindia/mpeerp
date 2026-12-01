import 'dotenv/config';
import crypto from 'node:crypto';
import path from 'node:path';
import { promisify } from 'node:util';
import express from 'express';
import {
  DatabaseUnavailableError,
  initializeDatabase,
  verifyDatabaseSchema,
  withTransaction,
} from './server/database.js';
import {
  changeUserPassword,
  createInitialAdmin,
  createUserRecord,
  deleteExpiredSessions,
  deleteSession,
  getSessionUser,
  getStateAndRevision,
  getUserById,
  getUserByUsername,
  getUserCount,
  listUsers,
  publicUser,
  removeUserRecord,
  saveSession,
  saveSharedState,
  updateUserRecord,
  updateUserStatus,
  validatePersistedUser,
} from './server/erpRepository.js';
import {
  checkSupabaseStorage,
  deleteBomFile,
  ensureSupabaseStorageBucket,
  uploadBomFile,
} from './src/lib/supabase.js';

const scrypt = promisify(crypto.scrypt);
const app = express();
const PORT = Number(process.env.PORT) || 3000;
const SESSION_TTL_MS = 8 * 60 * 60 * 1000;
const STARTED_AT = new Date().toISOString();
const STATE_FIELDS = new Set([
  'materials', 'transactions', 'notifications', 'purchaseOrders', 'salesOrders',
  'plannedOrders', 'productionOrders', 'fgConfirmations', 'customerProfiles',
  'supplierProfiles', 'bomItems', 'poRetentionMonths', 'poAutoDeleteEnabled',
  'lastPoCleanupAt', 'lastPoCleanupCount', 'skipDemoSeed',
]);
const ROLE_STATE_FIELDS = {
  planning: new Set(['materials', 'transactions', 'notifications', 'purchaseOrders', 'salesOrders', 'plannedOrders', 'productionOrders', 'customerProfiles', 'supplierProfiles', 'bomItems']),
  store: new Set(['materials', 'transactions', 'notifications', 'purchaseOrders', 'supplierProfiles', 'plannedOrders']),
  quality: new Set(['materials', 'transactions', 'notifications', 'purchaseOrders', 'fgConfirmations']),
  production: new Set(['materials', 'transactions', 'notifications', 'plannedOrders', 'productionOrders', 'fgConfirmations']),
  warehouse: new Set(['materials', 'transactions', 'notifications', 'salesOrders', 'plannedOrders', 'customerProfiles']),
};
const sessionsCleanupInterval = 60 * 60 * 1000;
const loginFailures = new Map();

app.set('trust proxy', 1);
app.use(express.json({ limit: '25mb' }));
app.use((req, _res, next) => {
  try {
    req.cookies = Object.fromEntries(
      (req.headers.cookie || '')
        .split(';')
        .map((part) => part.trim().split('='))
        .filter(([name]) => name)
        .map(([name, ...value]) => [name, decodeURIComponent(value.join('='))])
    );
    next();
  } catch (error) {
    next(error);
  }
});

function logError(event, error, details = {}) {
  console.error(JSON.stringify({
    level: 'error',
    event,
    message: error instanceof Error ? error.message : String(error),
    ...details,
  }));
}

function isAdmin(user) {
  return user.role === 'admin' || user.roles?.includes('admin');
}

function requireAdmin(req, res, next) {
  if (!isAdmin(req.user)) {
    console.warn(JSON.stringify({
      level: 'warn',
      event: 'auth.authorization_denied',
      path: req.path,
    }));
    return res.status(403).json({ error: 'Administrator access is required.' });
  }
  next();
}

function requireBomUploadAccess(req, res, next) {
  const roles = new Set([req.user.role, ...(req.user.roles || [])]);
  if (!roles.has('admin') && !roles.has('planning')) {
    console.warn(JSON.stringify({
      level: 'warn',
      event: 'auth.bom_upload_denied',
      path: req.path,
    }));
    return res.status(403).json({ error: 'Planning or administrator access is required to upload BOM workbooks.' });
  }
  next();
}

async function requireUser(req, res, next) {
  try {
    const token = req.cookies?.mpee_session;
    if (!token) {
      console.warn(JSON.stringify({
        level: 'warn',
        event: 'auth.session_missing',
        path: req.path,
      }));
      return res.status(401).json({ error: 'Sign in to continue.' });
    }
    const user = await getSessionUser(
      crypto.createHash('sha256').update(token).digest('hex'),
      SESSION_TTL_MS
    );
    if (!user) {
      console.warn(JSON.stringify({
        level: 'warn',
        event: 'auth.session_invalid',
        path: req.path,
      }));
      return res.status(401).json({ error: 'This account is disabled or no longer exists.' });
    }
    req.user = user;
    next();
  } catch (error) {
    next(error);
  }
}

function setSessionCookie(res, token, req) {
  res.cookie('mpee_session', token, {
    httpOnly: true,
    sameSite: 'strict',
    secure: req.secure,
    maxAge: SESSION_TTL_MS,
    path: '/',
  });
}

function clearSessionCookie(res, req) {
  res.clearCookie('mpee_session', {
    httpOnly: true,
    sameSite: 'strict',
    secure: req.secure,
    path: '/',
  });
}

function isRateLimited(ip) {
  const failure = loginFailures.get(ip);
  if (!failure) return false;
  if (failure.blockedUntil && failure.blockedUntil > Date.now()) return true;
  if (failure.blockedUntil) loginFailures.delete(ip);
  return false;
}

function recordLoginFailure(ip) {
  const failure = loginFailures.get(ip) || { count: 0, blockedUntil: 0 };
  failure.count += 1;
  if (failure.count >= 10) failure.blockedUntil = Date.now() + 15 * 60 * 1000;
  loginFailures.set(ip, failure);
}

async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const derivedKey = await scrypt(password, salt, 64);
  return `${salt.toString('hex')}:${derivedKey.toString('hex')}`;
}

async function verifyPassword(password, storedHash) {
  if (typeof storedHash !== 'string') return false;
  const [saltHex, keyHex] = storedHash.split(':');
  if (!saltHex || !keyHex) return false;
  const expected = Buffer.from(keyHex, 'hex');
  const actual = await scrypt(password, Buffer.from(saltHex, 'hex'), expected.length);
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

function validSetupToken(providedToken) {
  const expectedToken = process.env.INITIAL_ADMIN_SETUP_TOKEN;
  if (!expectedToken || typeof providedToken !== 'string') return false;
  const expected = Buffer.from(expectedToken);
  const provided = Buffer.from(providedToken);
  return expected.length === provided.length && crypto.timingSafeEqual(expected, provided);
}

function isLocalRequest(req) {
  return process.env.NODE_ENV !== 'production' &&
    ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress);
}

function validUser(user) {
  return validatePersistedUser(user) &&
    typeof user.employeeCode === 'string' && user.employeeCode.trim().length > 0;
}

function isUniqueViolation(error) {
  return error?.code === '23505';
}

async function sessionView(user) {
  const [{ state, revision }, users] = await Promise.all([
    getStateAndRevision(),
    listUsers(),
  ]);
  return {
    user: publicUser(user),
    state: { ...state, users: users.map(publicUser) },
    revision,
  };
}

async function checkHealth() {
  const [databaseResult, storageResult] = await Promise.allSettled([
    verifyDatabaseSchema(),
    checkSupabaseStorage(),
  ]);

  const database = databaseResult.status === 'fulfilled'
    ? databaseResult.value
    : { connected: false, missingTables: [] };
  const storage = storageResult.status === 'fulfilled'
    ? storageResult.value
    : { connected: false };

  if (databaseResult.status === 'rejected') {
    logError('database.health_check_failed', databaseResult.reason);
  }
  if (storageResult.status === 'rejected') {
    logError('storage.health_check_failed', storageResult.reason);
  }

  const databaseReady = database.connected && database.missingTables.length === 0;
  const healthy = databaseReady && storage.connected;
  return {
    healthy,
    payload: {
      status: healthy ? 'ok' : 'degraded',
      database: databaseReady ? 'connected' : 'disconnected',
      storage: storage.connected ? 'connected' : 'disconnected',
      ...(database.missingTables.length ? { missingTables: database.missingTables } : {}),
    },
  };
}

app.get('/api/health', async (_req, res, next) => {
  try {
    const result = await checkHealth();
    res.status(result.healthy ? 200 : 503).json(result.payload);
  } catch (error) {
    next(error);
  }
});

app.get('/api/test-supabase', async (_req, res, next) => {
  try {
    const result = await checkHealth();
    res.status(result.healthy ? 200 : 503).json({
      success: result.healthy,
      database: result.payload.database,
      storage: result.payload.storage,
      ...(result.payload.missingTables ? { missingTables: result.payload.missingTables } : {}),
    });
  } catch (error) {
    next(error);
  }
});

app.get('/api/status', async (_req, res, next) => {
  try {
    res.json({ setupRequired: (await getUserCount()) === 0 });
  } catch (error) {
    next(error);
  }
});

app.post('/api/setup', async (req, res, next) => {
  try {
    if (!isLocalRequest(req) && !validSetupToken(req.get('X-Initial-Admin-Token'))) {
      console.warn(JSON.stringify({
        level: 'warn',
        event: 'auth.setup_token_rejected',
        path: req.path,
      }));
      return res.status(403).json({
        error: 'A valid initial administrator setup token is required for hosted setup.',
      });
    }

    const { user, password, initialState } = req.body || {};
    if (!user || typeof user.username !== 'string' || user.username.trim().length < 3 ||
        user.username.trim().length > 64 ||
        /\s/.test(user.username.trim()) || typeof user.name !== 'string' ||
        user.name.trim().length < 2 || user.name.trim().length > 120 ||
        typeof password !== 'string' || password.length < 12 || password.length > 1024) {
      return res.status(400).json({ error: 'Enter an admin name, username, and password of at least 12 characters.' });
    }

    const admin = {
      id: crypto.randomUUID(),
      username: user.username.trim().toLowerCase(),
      name: user.name.trim(),
      employeeCode: 'ADMIN-001',
      position: 'System Administrator',
      role: 'admin',
      roles: ['admin'],
      department: 'Administration',
      isActive: true,
      createdAt: new Date().toISOString(),
    };
    const token = crypto.randomBytes(32).toString('base64url');
    const result = await createInitialAdmin({
      user: admin,
      passwordHash: await hashPassword(password),
      state: initialState && typeof initialState === 'object' && !Array.isArray(initialState)
        ? initialState
        : {},
      tokenHash: crypto.createHash('sha256').update(token).digest('hex'),
      sessionTtlMs: SESSION_TTL_MS,
    });
    if (result.alreadyInitialized) {
      return res.status(409).json({ error: 'Initial administrator setup is already complete.' });
    }

    setSessionCookie(res, token, req);
    res.json(await sessionView({ ...admin, passwordHash: '' }));
  } catch (error) {
    next(error);
  }
});

app.post('/api/login', async (req, res, next) => {
  try {
    const ip = req.ip || 'unknown';
    if (isRateLimited(ip)) {
      return res.status(429).json({ error: 'Too many failed sign-in attempts. Try again in 15 minutes.' });
    }
    const username = typeof req.body?.username === 'string' ? req.body.username.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const user = username ? await getUserByUsername(username) : null;
    const valid = user && user.isActive && await verifyPassword(password, user.passwordHash);
    if (!valid) {
      recordLoginFailure(ip);
      console.warn(JSON.stringify({
        level: 'warn',
        event: 'auth.login_failed',
      }));
      return res.status(401).json({ error: 'Invalid username or password.' });
    }

    loginFailures.delete(ip);
    const token = crypto.randomBytes(32).toString('base64url');
    await withTransaction((client) => saveSession(
      client,
      crypto.createHash('sha256').update(token).digest('hex'),
      user.id,
      SESSION_TTL_MS
    ));
    setSessionCookie(res, token, req);
    res.json(await sessionView(user));
  } catch (error) {
    next(error);
  }
});

app.post('/api/logout', async (req, res, next) => {
  try {
    const token = req.cookies?.mpee_session;
    if (token) {
      await deleteSession(crypto.createHash('sha256').update(token).digest('hex'));
    }
    clearSessionCookie(res, req);
    res.json({ ok: true });
  } catch (error) {
    next(error);
  }
});

app.get('/api/session', requireUser, async (req, res, next) => {
  try {
    res.json(await sessionView(req.user));
  } catch (error) {
    next(error);
  }
});

app.get('/api/state', requireUser, async (_req, res, next) => {
  try {
    const [{ state, revision }, users] = await Promise.all([
      getStateAndRevision(),
      listUsers(),
    ]);
    res.json({ state: { ...state, users: users.map(publicUser) }, revision });
  } catch (error) {
    next(error);
  }
});

app.get('/api/version', async (_req, res) => {
  const deployment = {
    version: process.env.APP_VERSION || '0.0.0',
    commit: process.env.RENDER_GIT_COMMIT || process.env.COMMIT_SHA || 'unknown',
    startedAt: STARTED_AT,
  };
  try {
    const { revision } = await getStateAndRevision();
    res.json({
      ...deployment,
      status: 'ok',
      database: 'connected',
      revision,
    });
  } catch (error) {
    logError('database.version_check_failed', error);
    res.status(503).json({
      ...deployment,
      status: 'degraded',
      database: 'disconnected',
    });
  }
});

app.put('/api/state', requireUser, async (req, res, next) => {
  try {
    const incoming = req.body?.state;
    if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming)) {
      return res.status(400).json({ error: 'Invalid ERP state payload.' });
    }
    if (!Number.isInteger(req.body?.revision) || req.body.revision < 0) {
      return res.status(400).json({ error: 'Invalid ERP state revision.' });
    }

    const fields = Object.keys(incoming)
      .filter((key) => key !== 'activeRole' && key !== 'activeUserId' && key !== 'users');
    if (fields.some((key) => !STATE_FIELDS.has(key))) {
      return res.status(400).json({ error: 'ERP state contains an unsupported field.' });
    }

    const current = await getStateAndRevision();
    if (req.body.revision !== current.revision) {
      return res.status(409).json({
        error: 'Shared ERP data changed on another computer. The latest data will sync shortly; retry this change.',
      });
    }
    const changedFields = fields.filter((key) =>
      JSON.stringify(incoming[key]) !== JSON.stringify(current.state[key])
    );
    const roles = new Set([req.user.role, ...(req.user.roles || [])]);
    if (!roles.has('admin')) {
      const allowed = new Set();
      roles.forEach((role) => {
        (ROLE_STATE_FIELDS[role] || new Set()).forEach((field) => allowed.add(field));
      });
      if (changedFields.some((field) => !allowed.has(field))) {
        return res.status(403).json({ error: 'Your assigned role cannot modify this ERP data.' });
      }
    }

    const result = await saveSharedState(
      { ...current.state, ...incoming },
      req.body.revision,
      changedFields,
      req.user.id
    );
    if (result.conflict) {
      return res.status(409).json({
        error: 'Shared ERP data changed on another computer. The latest data will sync shortly; retry this change.',
      });
    }
    res.json({ ok: true, revision: result.revision });
  } catch (error) {
    next(error);
  }
});

app.post(
  '/api/bom-uploads',
  requireUser,
  requireBomUploadAccess,
  express.raw({ type: 'application/octet-stream', limit: '10mb' }),
  async (req, res, next) => {
    if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
      return res.status(400).json({ error: 'A non-empty Excel workbook is required.' });
    }

    let submittedFilename;
    try {
      submittedFilename = decodeURIComponent(req.get('X-File-Name') || '');
    } catch {
      return res.status(400).json({ error: 'The workbook filename is invalid.' });
    }

    const filename = submittedFilename
      .split(/[\\/]/)
      .pop()
      ?.replace(/[\u0000-\u001f\u007f]/g, '')
      .trim();
    const extension = path.extname(filename || '').toLowerCase();
    const contentTypes = {
      '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      '.xls': 'application/vnd.ms-excel',
    };
    if (!filename || filename.length > 255 || !contentTypes[extension]) {
      return res.status(400).json({ error: 'Upload a valid .xlsx or .xls workbook.' });
    }

    const id = crypto.randomUUID();
    const storagePath = `bom/${id}${extension}`;
    const contentType = contentTypes[extension];
    const sha256 = crypto.createHash('sha256').update(req.body).digest('hex');
    let uploaded = false;
    try {
      await uploadBomFile(storagePath, req.body, contentType);
      uploaded = true;
      const saved = await withTransaction(async (client) => {
        const uploadResult = await client.query(
          `INSERT INTO public.bom_uploads
            (id, uploaded_by, original_filename, storage_path, content_type, size_bytes, sha256)
           VALUES ($1, $2, $3, $4, $5, $6, $7)
           RETURNING created_at`,
          [id, req.user.id, filename, storagePath, contentType, req.body.length, sha256]
        );
        await client.query(
          `INSERT INTO public.audit_logs
            (id, actor_user_id, action, resource_type, resource_id, details)
           VALUES ($1, $2, $3, $4, $5, $6::jsonb)`,
          [
            crypto.randomUUID(),
            req.user.id,
            'bom.workbook.uploaded',
            'bom_upload',
            id,
            JSON.stringify({ filename, sizeBytes: req.body.length, sha256 }),
          ]
        );
        return uploadResult.rows[0];
      });
      res.status(201).json({
        id,
        filename,
        sizeBytes: req.body.length,
        uploadedAt: new Date(saved.created_at).toISOString(),
      });
    } catch (error) {
      if (uploaded) {
        try {
          await deleteBomFile(storagePath);
        } catch (cleanupError) {
          logError('storage.bom_upload_cleanup_failed', cleanupError, { uploadId: id });
        }
      }
      logError('storage.bom_upload_failed', error, { userId: req.user.id });
      next(error);
    }
  }
);

app.post('/api/users', requireUser, requireAdmin, async (req, res, next) => {
  try {
    const { user, password } = req.body || {};
    if (!validUser(user) || typeof password !== 'string' || password.length < 12 || password.length > 1024) {
      return res.status(400).json({ error: 'A valid account and password of at least 12 characters are required.' });
    }
    const safeUser = { ...user, id: crypto.randomUUID(), username: user.username.trim().toLowerCase() };
    const result = await createUserRecord(safeUser, await hashPassword(password), req.user.id);
    res.json({ user: publicUser(result.user), revision: result.revision });
  } catch (error) {
    if (isUniqueViolation(error)) return res.status(409).json({ error: 'Username or employee code is already assigned.' });
    next(error);
  }
});

app.put('/api/users/:id', requireUser, requireAdmin, async (req, res, next) => {
  try {
    const existing = await getUserById(req.params.id);
    if (!existing) return res.status(404).json({ error: 'Account not found.' });
    const { user, password } = req.body || {};
    if (!validUser(user) || user.id !== existing.id) {
      return res.status(400).json({ error: 'Invalid account details.' });
    }
    const otherUsers = (await listUsers()).filter((candidate) => candidate.id !== existing.id);
    if (otherUsers.some((candidate) =>
      candidate.username.toLowerCase() === user.username.toLowerCase() ||
      candidate.employeeCode?.toLowerCase() === user.employeeCode?.toLowerCase()
    )) {
      return res.status(409).json({ error: 'Username or employee code is already assigned.' });
    }
    if (!user.isActive && isAdmin(existing)) {
      const activeAdmins = (await listUsers()).filter((candidate) => candidate.isActive && isAdmin(candidate));
      if (activeAdmins.length <= 1) {
        return res.status(400).json({ error: 'The last active admin cannot be disabled or downgraded.' });
      }
    }
    if (!isAdmin(user) && isAdmin(existing)) {
      const activeAdmins = (await listUsers()).filter((candidate) => candidate.isActive && isAdmin(candidate));
      if (activeAdmins.length <= 1) {
        return res.status(400).json({ error: 'The last active admin cannot be disabled or downgraded.' });
      }
    }
    if (typeof password === 'string' && password.length &&
        (password.length < 12 || password.length > 1024)) {
      return res.status(400).json({ error: 'Passwords must be 12 to 1024 characters.' });
    }

    const safeUser = { ...user, username: user.username.trim().toLowerCase() };
    const passwordHash = typeof password === 'string' && password.length
      ? await hashPassword(password)
      : null;
    const result = await updateUserRecord(safeUser, passwordHash, req.user.id);
    if (!result.user) return res.status(404).json({ error: 'Account not found.' });
    res.json({ user: publicUser(result.user), revision: result.revision });
  } catch (error) {
    if (isUniqueViolation(error)) return res.status(409).json({ error: 'Username or employee code is already assigned.' });
    next(error);
  }
});

app.patch('/api/users/:id/active', requireUser, requireAdmin, async (req, res, next) => {
  try {
    const target = await getUserById(req.params.id);
    if (!target) return res.status(404).json({ error: 'Account not found.' });
    if (target.id === req.user.id) return res.status(400).json({ error: 'You cannot disable your own account.' });
    const nextActive = Boolean(req.body?.isActive);
    if (!nextActive && isAdmin(target)) {
      const activeAdmins = (await listUsers()).filter((user) => user.isActive && isAdmin(user));
      if (activeAdmins.length <= 1) return res.status(400).json({ error: 'The last active admin cannot be disabled.' });
    }
    const result = await updateUserStatus(target.id, nextActive, req.user.id);
    if (!result) return res.status(404).json({ error: 'Account not found.' });
    res.json({ ok: true, revision: result.revision });
  } catch (error) {
    next(error);
  }
});

app.delete('/api/users/:id', requireUser, requireAdmin, async (req, res, next) => {
  try {
    const target = await getUserById(req.params.id);
    if (!target) return res.status(404).json({ error: 'Account not found.' });
    if (target.id === req.user.id) return res.status(400).json({ error: 'You cannot delete your own account.' });
    if (isAdmin(target)) {
      const activeAdmins = (await listUsers()).filter((user) => user.isActive && isAdmin(user));
      if (activeAdmins.length <= 1) {
        return res.status(400).json({ error: 'The last active admin cannot be deleted.' });
      }
    }
    const result = await removeUserRecord(target.id, req.user.id);
    if (!result) return res.status(404).json({ error: 'Account not found.' });
    res.json({ ok: true, revision: result.revision });
  } catch (error) {
    next(error);
  }
});

app.post('/api/password/change', requireUser, async (req, res, next) => {
  try {
    const { currentPassword, newPassword } = req.body || {};
    if (typeof newPassword !== 'string' || newPassword.length < 12 || newPassword.length > 1024) {
      return res.status(400).json({ error: 'New passwords must be 12 to 1024 characters.' });
    }
    if (!await verifyPassword(currentPassword, req.user.passwordHash)) {
      return res.status(401).json({ error: 'Current password is incorrect.' });
    }
    const result = await changeUserPassword(req.user.id, await hashPassword(newPassword), req.user.id);
    if (!result) return res.status(401).json({ error: 'This account no longer exists.' });
    res.json({ ok: true, revision: result.revision });
  } catch (error) {
    next(error);
  }
});

app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'API route not found.' });
});

app.use(express.static(path.join(process.cwd(), 'dist')));
app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api/')) return next();
  res.sendFile(path.join(process.cwd(), 'dist', 'index.html'));
});

app.use((error, req, res, _next) => {
  const status = Number.isInteger(error?.status) && error.status >= 400 && error.status <= 599
    ? error.status
    : 500;
  logError('api.request_failed', error, {
    method: req.method,
    path: req.path,
    status,
  });
  res.status(status).json({
    error: status >= 500
      ? 'The ERP server could not complete the request.'
      : error.message,
  });
});

async function start() {
  if (!process.env.DATABASE_URL) {
    logError('database.configuration_missing', new DatabaseUnavailableError('DATABASE_URL is not configured.'));
  } else {
    try {
      const result = await initializeDatabase();
      if (result.missingTables.length) {
        logError('database.schema_incomplete', new Error('ERP database tables are missing.'), {
          missingTables: result.missingTables,
        });
      } else {
        console.info(JSON.stringify({ level: 'info', event: 'database.ready' }));
      }
    } catch (error) {
      logError('database.initialization_failed', error);
    }
  }

  try {
    await ensureSupabaseStorageBucket();
    console.info(JSON.stringify({ level: 'info', event: 'storage.bucket_ready' }));
  } catch (error) {
    logError('storage.initialization_failed', error);
  }

  if (process.env.DATABASE_URL) {
    setInterval(() => {
      deleteExpiredSessions().catch((error) => logError('auth.session_cleanup_failed', error));
    }, sessionsCleanupInterval).unref();
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.info(JSON.stringify({
      level: 'info',
      event: 'server.listening',
      port: PORT,
    }));
  });
}

start().catch((error) => {
  logError('server.start_failed', error);
  process.exitCode = 1;
});
