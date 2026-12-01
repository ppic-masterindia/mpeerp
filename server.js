import supabase from './src/supabase.js';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import express from 'express';

const scrypt = promisify(crypto.scrypt);
const app = express();
const PORT = Number(process.env.PORT) || 3000;
const DATA_DIR = process.env.ERP_DATA_DIR || path.join(process.cwd(), '.erp-data');
const DATA_FILE = path.join(DATA_DIR, 'erp-state.json');
const SESSION_TTL_MS = 8 * 60 * 60 * 1000;
const ROLES = new Set(['admin', 'planning', 'store', 'quality', 'production', 'warehouse', 'viewer']);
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
const sessions = new Map();
const loginFailures = new Map();
let database = { state: null, passwordHashes: {}, revision: 0 };
let writeQueue = Promise.resolve();

app.set('trust proxy', 1);
app.use(express.json({ limit: '100mb' }));
app.use((req, _res, next) => {
  req.cookies = Object.fromEntries(
    (req.headers.cookie || '')
      .split(';')
      .map((part) => part.trim().split('='))
      .filter(([name]) => name)
      .map(([name, ...value]) => [name, decodeURIComponent(value.join('='))])
  );
  next();
});

function publicUser(user) {
  const { password, passwordHash, ...safeUser } = user;
  return safeUser;
}

function validUser(user) {
  return user && typeof user === 'object' &&
    typeof user.id === 'string' && typeof user.username === 'string' &&
    user.username.trim().length >= 3 && user.username.trim().length <= 64 &&
    !/\s/.test(user.username.trim()) &&
    typeof user.name === 'string' && user.name.trim().length >= 2 &&
    typeof user.employeeCode === 'string' && user.employeeCode.trim().length > 0 &&
    typeof user.position === 'string' && typeof user.department === 'string' &&
    ROLES.has(user.role) && typeof user.isActive === 'boolean' &&
    (!user.roles || (Array.isArray(user.roles) && user.roles.every((role) => ROLES.has(role))));
}

function requireUser(req, res, next) {
  const token = req.cookies?.mpee_session;
  const session = token && sessions.get(token);
  if (!session || session.expiresAt < Date.now()) {
    if (token) sessions.delete(token);
    return res.status(401).json({ error: 'Sign in to continue.' });
  }
  const user = database.state?.users?.find((candidate) => candidate.id === session.userId);
  if (!user || !user.isActive) {
    sessions.delete(token);
    return res.status(401).json({ error: 'This account is disabled or no longer exists.' });
  }
  session.expiresAt = Date.now() + SESSION_TTL_MS;
  req.user = user;
  next();
}

function requireAdmin(req, res, next) {
  if (req.user.role !== 'admin' && !req.user.roles?.includes('admin')) {
    return res.status(403).json({ error: 'Administrator access is required.' });
  }
  next();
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

function createSession(userId, req, res) {
  const token = crypto.randomBytes(32).toString('base64url');
  sessions.set(token, { userId, expiresAt: Date.now() + SESSION_TTL_MS });
  setSessionCookie(res, token, req);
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

async function persistDatabase() {
  const snapshot = JSON.stringify(database);
  writeQueue = writeQueue.then(async () => {
    await fs.mkdir(DATA_DIR, { recursive: true });
    const temporaryFile = `${DATA_FILE}.${crypto.randomUUID()}.tmp`;
    await fs.writeFile(temporaryFile, snapshot, { encoding: 'utf8', mode: 0o600 });
    await fs.rename(temporaryFile, DATA_FILE);
  });
  return writeQueue;
}

function sessionView(req) {
  return {
    user: publicUser(req.user),
    state: { ...database.state, users: database.state.users.map(publicUser) },
    revision: database.revision,
  };
}

app.get('/api/status', (_req, res) => {
  res.json({ setupRequired: !database.state?.users?.length });
});

app.post('/api/setup', async (req, res, next) => {
  try {
    /*
    if (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.ip)) {
      return res.status(403).json({ error: 'Create the first administrator from the ERP server computer.' });
    }
    */
    if (database.state?.users?.length) {
      return res.status(409).json({ error: 'Initial administrator setup is already complete.' });
    }
    const { user, password, initialState } = req.body || {};
    if (!user || typeof user.username !== 'string' || user.username.trim().length < 3 ||
        user.username.trim().length > 64 ||
        /\s/.test(user.username.trim()) || typeof user.name !== 'string' ||
        user.name.trim().length < 2 || user.name.trim().length > 120 ||
        typeof password !== 'string' || password.length < 12 || password.length > 1024) {
      return res.status(400).json({ error: 'Enter an admin name, username, and password of at least 12 characters.' });
    }

    const importedState = initialState && typeof initialState === 'object' ? initialState : {};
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
    database = {
      state: {
        ...importedState,
        users: [admin],
        activeRole: null,
        activeUserId: null,
      },
      passwordHashes: { [admin.id]: await hashPassword(password) },
      revision: 1,
    };
    await persistDatabase();
    createSession(admin.id, req, res);
    res.json(sessionView({ user: admin }));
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
    const user = database.state?.users?.find((candidate) => candidate.username.toLowerCase() === username);
    const valid = user && user.isActive && await verifyPassword(password, database.passwordHashes[user.id]);
    if (!valid) {
      recordLoginFailure(ip);
      return res.status(401).json({ error: 'Invalid username or password.' });
    }
    loginFailures.delete(ip);
    createSession(user.id, req, res);
    res.json(sessionView({ user }));
  } catch (error) {
    next(error);
  }
});

app.post('/api/logout', (req, res) => {
  const token = req.cookies?.mpee_session;
  if (token) sessions.delete(token);
  res.clearCookie('mpee_session', { httpOnly: true, sameSite: 'strict', secure: req.secure, path: '/' });
  res.json({ ok: true });
});

app.get('/api/session', requireUser, (req, res) => {
  res.json(sessionView(req));
});

app.get('/api/state', requireUser, (_req, res) => {
  res.json({ state: { ...database.state, users: database.state.users.map(publicUser) }, revision: database.revision });
});

app.get('/api/version', requireUser, (_req, res) => {
  res.json({ revision: database.revision });
});

app.put('/api/state', requireUser, async (req, res, next) => {
  try {
    const incoming = req.body?.state;
    if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming)) {
      return res.status(400).json({ error: 'Invalid ERP state payload.' });
    }
    if (req.body?.revision !== database.revision) {
      return res.status(409).json({ error: 'Shared ERP data changed on another computer. The latest data will sync shortly; retry this change.' });
    }
    const fields = Object.keys(incoming).filter((key) => key !== 'activeRole' && key !== 'activeUserId' && key !== 'users');
    if (fields.some((key) => !STATE_FIELDS.has(key))) {
      return res.status(400).json({ error: 'ERP state contains an unsupported field.' });
    }
    const changedFields = fields.filter((key) =>
      JSON.stringify(incoming[key]) !== JSON.stringify(database.state[key])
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
    database.state = {
      ...incoming,
      users: database.state.users,
      activeRole: null,
      activeUserId: null,
    };
    database.revision += 1;
    await persistDatabase();
    res.json({ ok: true, revision: database.revision });
  } catch (error) {
    next(error);
  }
});

app.post('/api/users', requireUser, requireAdmin, async (req, res, next) => {
  try {
    const { user, password } = req.body || {};
    if (!validUser(user) || typeof password !== 'string' || password.length < 12 || password.length > 1024) {
      return res.status(400).json({ error: 'A valid account and password of at least 12 characters are required.' });
    }
    const duplicate = database.state.users.some((existing) =>
      existing.username.toLowerCase() === user.username.toLowerCase() ||
      existing.employeeCode?.toLowerCase() === user.employeeCode?.toLowerCase()
    );
    if (duplicate) return res.status(409).json({ error: 'Username or employee code is already assigned.' });
    const safeUser = { ...user, id: crypto.randomUUID(), username: user.username.trim().toLowerCase() };
    database.state.users = [safeUser, ...database.state.users];
    database.passwordHashes[safeUser.id] = await hashPassword(password);
    database.revision += 1;
    await persistDatabase();
    res.json({ user: publicUser(safeUser), revision: database.revision });
  } catch (error) {
    next(error);
  }
});

app.put('/api/users/:id', requireUser, requireAdmin, async (req, res, next) => {
  try {
    const index = database.state.users.findIndex((user) => user.id === req.params.id);
    if (index < 0) return res.status(404).json({ error: 'Account not found.' });
    const existing = database.state.users[index];
    const { user, password } = req.body || {};
    if (!validUser(user) || user.id !== existing.id) {
      return res.status(400).json({ error: 'Invalid account details.' });
    }
    if (database.state.users.some((other) =>
      other.id !== existing.id &&
      (other.username.toLowerCase() === user.username.toLowerCase() ||
       other.employeeCode?.toLowerCase() === user.employeeCode?.toLowerCase())
    )) {
      return res.status(409).json({ error: 'Username or employee code is already assigned.' });
    }
    if (!user.isActive || (user.role !== 'admin' && !user.roles?.includes('admin'))) {
      const activeAdmins = database.state.users.filter((candidate) =>
        candidate.isActive && (candidate.role === 'admin' || candidate.roles?.includes('admin'))
      );
      if ((existing.role === 'admin' || existing.roles?.includes('admin')) && activeAdmins.length <= 1) {
        return res.status(400).json({ error: 'The last active admin cannot be disabled or downgraded.' });
      }
    }
    const safeUser = { ...user, username: user.username.trim().toLowerCase() };
    database.state.users[index] = safeUser;
    if (typeof password === 'string' && password.length) {
      if (password.length < 12 || password.length > 1024) return res.status(400).json({ error: 'Passwords must be 12 to 1024 characters.' });
      database.passwordHashes[safeUser.id] = await hashPassword(password);
    }
    database.revision += 1;
    await persistDatabase();
    res.json({ user: publicUser(safeUser), revision: database.revision });
  } catch (error) {
    next(error);
  }
});

app.patch('/api/users/:id/active', requireUser, requireAdmin, async (req, res, next) => {
  try {
    const target = database.state.users.find((user) => user.id === req.params.id);
    if (!target) return res.status(404).json({ error: 'Account not found.' });
    if (target.id === req.user.id) return res.status(400).json({ error: 'You cannot disable your own account.' });
    const nextActive = Boolean(req.body?.isActive);
    if (!nextActive && (target.role === 'admin' || target.roles?.includes('admin'))) {
      const activeAdmins = database.state.users.filter((user) =>
        user.isActive && (user.role === 'admin' || user.roles?.includes('admin'))
      );
      if (activeAdmins.length <= 1) return res.status(400).json({ error: 'The last active admin cannot be disabled.' });
    }
    target.isActive = nextActive;
    database.revision += 1;
    await persistDatabase();
    res.json({ ok: true, revision: database.revision });
  } catch (error) {
    next(error);
  }
});

app.delete('/api/users/:id', requireUser, requireAdmin, async (req, res, next) => {
  try {
    const target = database.state.users.find((user) => user.id === req.params.id);
    if (!target) return res.status(404).json({ error: 'Account not found.' });
    if (target.id === req.user.id) return res.status(400).json({ error: 'You cannot delete your own account.' });
    if ((target.role === 'admin' || target.roles?.includes('admin')) &&
        database.state.users.filter((user) => user.isActive && (user.role === 'admin' || user.roles?.includes('admin'))).length <= 1) {
      return res.status(400).json({ error: 'The last active admin cannot be deleted.' });
    }
    database.state.users = database.state.users.filter((user) => user.id !== target.id);
    delete database.passwordHashes[target.id];
    database.revision += 1;
    await persistDatabase();
    res.json({ ok: true, revision: database.revision });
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
    if (!await verifyPassword(currentPassword, database.passwordHashes[req.user.id])) {
      return res.status(401).json({ error: 'Current password is incorrect.' });
    }
    database.passwordHashes[req.user.id] = await hashPassword(newPassword);
    database.revision += 1;
    await persistDatabase();
    res.json({ ok: true, revision: database.revision });
  } catch (error) {
    next(error);
  }
});

app.use(express.static(path.join(process.cwd(), 'dist')));
app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api/')) return next();
  res.sendFile(path.join(process.cwd(), 'dist', 'index.html'));
});

app.use((error, _req, res, _next) => {
  console.error('ERP server request failed:', error);
  res.status(500).json({ error: 'The ERP server could not complete the request.' });
});

async function start() {
  try {
    const raw = await fs.readFile(DATA_FILE, 'utf8');
    const loaded = JSON.parse(raw);
    if (loaded && typeof loaded === 'object') {
      database = {
        state: loaded.state || null,
        passwordHashes: loaded.passwordHashes || {},
        revision: Number.isInteger(loaded.revision) ? loaded.revision : 0,
      };
    }
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  app.get('/api/test-supabase', requireUser, requireAdmin, async (_req, res, next) => {
    if (!supabase) {
      return res.status(503).json({ error: 'Supabase is not configured on this server.' });
    }

    try {
      const { error } = await supabase
        .from('test_connection')
        .select('*')
        .limit(1);

      if (error) return next(error);
      res.json({ success: true });
    } catch (error) {
      next(error);
    }
  });
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`ERP server listening on http://localhost:${PORT}`);
  });
}

start().catch((error) => {
  console.error('Unable to start ERP server:', error);
  process.exitCode = 1;
});
