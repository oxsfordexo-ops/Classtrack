import 'dotenv/config';
import express from 'express';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import multer from 'multer';
import Database from 'better-sqlite3';
import bcrypt from 'bcryptjs';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, writeFile, unlink } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const isProduction = process.env.NODE_ENV === 'production';
const port = Number(process.env.PORT || 3000);
const dataDir = path.resolve(process.env.DATA_DIR || path.join(rootDir, 'data'));
const uploadsDir = path.join(dataDir, 'uploads');
await mkdir(uploadsDir, { recursive: true });

const db = new Database(path.join(dataDir, 'classtrack.sqlite'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
db.pragma('busy_timeout = 5000');
db.exec(`
  CREATE TABLE IF NOT EXISTS profiles (
    id TEXT PRIMARY KEY,
    full_name TEXT NOT NULL,
    email TEXT NOT NULL COLLATE NOCASE UNIQUE,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('student', 'teacher', 'staff')),
    created_by TEXT REFERENCES profiles(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS subjects (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    code TEXT NOT NULL,
    teacher_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
    created_at TEXT NOT NULL,
    UNIQUE (teacher_id, code)
  );
  CREATE TABLE IF NOT EXISTS enrollments (
    id TEXT PRIMARY KEY,
    subject_id TEXT NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
    student_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    added_by TEXT REFERENCES profiles(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL,
    UNIQUE (subject_id, student_id)
  );
  CREATE TABLE IF NOT EXISTS score_entries (
    id TEXT PRIMARY KEY,
    student_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    subject_id TEXT NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
    category TEXT NOT NULL CHECK (category IN ('Activity', 'Performance', 'Quiz', 'Exam')),
    activity_title TEXT NOT NULL,
    score REAL NOT NULL CHECK (score >= 0),
    max_score REAL NOT NULL CHECK (max_score > 0 AND score <= max_score),
    evidence_path TEXT NOT NULL,
    notes TEXT,
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS subjects_teacher_idx ON subjects(teacher_id);
  CREATE INDEX IF NOT EXISTS enrollments_student_idx ON enrollments(student_id);
  CREATE INDEX IF NOT EXISTS enrollments_subject_idx ON enrollments(subject_id);
  CREATE INDEX IF NOT EXISTS scores_student_subject_idx ON score_entries(student_id, subject_id);
  CREATE INDEX IF NOT EXISTS scores_created_idx ON score_entries(created_at DESC);
  CREATE INDEX IF NOT EXISTS sessions_expiry_idx ON sessions(expires_at);
`);

const now = () => new Date().toISOString();
const publicProfile = (row) => ({ id: row.id, full_name: row.full_name, role: row.role });
const hashToken = (token) => createHash('sha256').update(token).digest('hex');
const cookieName = 'classtrack_session';
const cookieOptions = (maxAge) => `${cookieName}=; HttpOnly; Path=/; SameSite=Strict; Max-Age=${maxAge}${isProduction ? '; Secure' : ''}`;

// Bootstrap the first staff account once. Remove the credentials from the host's
// environment after the first successful startup.
if (db.prepare('SELECT COUNT(*) AS count FROM profiles').get().count === 0) {
  const { INITIAL_STAFF_NAME, INITIAL_STAFF_EMAIL, INITIAL_STAFF_PASSWORD } = process.env;
  if (INITIAL_STAFF_NAME && INITIAL_STAFF_EMAIL && INITIAL_STAFF_PASSWORD) {
    if (INITIAL_STAFF_PASSWORD.length < 10) throw new Error('INITIAL_STAFF_PASSWORD must contain at least 10 characters.');
    const id = randomUUID();
    const passwordHash = await bcrypt.hash(INITIAL_STAFF_PASSWORD, 12);
    db.prepare('INSERT INTO profiles (id, full_name, email, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(id, INITIAL_STAFF_NAME.trim(), INITIAL_STAFF_EMAIL.trim().toLowerCase(), passwordHash, 'staff', now());
    console.log(`Created initial staff account: ${INITIAL_STAFF_EMAIL}`);
  } else {
    console.warn('No accounts exist yet. Set INITIAL_STAFF_NAME, INITIAL_STAFF_EMAIL, and INITIAL_STAFF_PASSWORD to bootstrap the first staff moderator.');
  }
}

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(helmet({ contentSecurityPolicy: false, crossOriginEmbedderPolicy: false }));
app.use(express.json({ limit: '100kb' }));

const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: 'draft-7', legacyHeaders: false, message: { error: 'Too many sign-in attempts. Please try again in 15 minutes.' } });
const allowedImageTypes = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 8, fieldSize: 2048 },
  fileFilter: (_req, file, callback) => allowedImageTypes.has(file.mimetype)
    ? callback(null, true)
    : callback(new Error('Evidence must be a JPG, PNG, WEBP, or GIF image.')),
});

app.use('/api', (req, res, next) => {
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
    const origin = req.get('origin');
    if (origin) {
      try {
        if (new URL(origin).host !== req.get('host')) return res.status(403).json({ error: 'Request origin was not allowed.' });
      } catch { return res.status(403).json({ error: 'Invalid request origin.' }); }
    }
  }
  next();
});

app.use('/api', (req, _res, next) => {
  const cookieHeader = req.headers.cookie || '';
  const tokenPart = cookieHeader.split(';').map((item) => item.trim()).find((item) => item.startsWith(`${cookieName}=`));
  let token = '';
  try { token = tokenPart ? decodeURIComponent(tokenPart.slice(cookieName.length + 1)) : ''; }
  catch { return next(); }
  if (!token) return next();
  const session = db.prepare('SELECT user_id, expires_at FROM sessions WHERE token_hash = ?').get(hashToken(token));
  if (!session || session.expires_at <= Date.now()) {
    if (session) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(token));
    return next();
  }
  req.user = db.prepare('SELECT id, full_name, email, role FROM profiles WHERE id = ?').get(session.user_id) || null;
  req.sessionTokenHash = hashToken(token);
  next();
});

function requireAuth(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Please sign in to continue.' });
  next();
}
function requireRole(...roles) {
  return (req, res, next) => roles.includes(req.user?.role)
    ? next()
    : res.status(403).json({ error: 'Your account does not have permission to do that.' });
}
function sendError(res, error, fallback = 'The request could not be completed.') {
  const message = String(error?.message || fallback);
  if (message.includes('UNIQUE constraint failed')) return res.status(409).json({ error: 'That email address or subject code is already in use.' });
  if (message.includes('FOREIGN KEY constraint failed')) return res.status(400).json({ error: 'The selected account or subject no longer exists.' });
  return res.status(400).json({ error: message || fallback });
}

app.get('/api/health', (_req, res) => res.json({ status: 'ok' }));

app.post('/api/auth/login', loginLimiter, async (req, res) => {
  try {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    if (!email || !password) return res.status(400).json({ error: 'Enter your email address and password.' });
    const account = db.prepare('SELECT id, full_name, email, password_hash, role FROM profiles WHERE email = ?').get(email);
    if (!account || !(await bcrypt.compare(password, account.password_hash))) return res.status(401).json({ error: 'The email address or password is incorrect.' });
    const token = randomUUID() + randomUUID();
    const expiresAt = Date.now() + 7 * 24 * 60 * 60 * 1000;
    db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)').run(hashToken(token), account.id, expiresAt);
    res.setHeader('Set-Cookie', `${cookieName}=${encodeURIComponent(token)}; HttpOnly; Path=/; SameSite=Strict; Max-Age=${7 * 24 * 60 * 60}${isProduction ? '; Secure' : ''}`);
    return res.json({ user: publicProfile(account) });
  } catch (error) { return sendError(res, error, 'Unable to sign in.'); }
});

app.post('/api/auth/logout', (req, res) => {
  if (req.sessionTokenHash) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(req.sessionTokenHash);
  res.setHeader('Set-Cookie', cookieOptions(0));
  res.json({ ok: true });
});

app.get('/api/me', requireAuth, (req, res) => res.json({ user: publicProfile(req.user) }));

app.get('/api/data', requireAuth, (req, res) => {
  const { id, role } = req.user;
  let subjects;
  let enrollments;
  let scores;
  let profiles;
  if (role === 'staff') {
    subjects = db.prepare('SELECT * FROM subjects ORDER BY name').all();
    enrollments = db.prepare('SELECT * FROM enrollments ORDER BY created_at DESC').all();
    scores = db.prepare('SELECT * FROM score_entries ORDER BY created_at DESC').all();
    profiles = db.prepare('SELECT id, full_name, role FROM profiles ORDER BY full_name').all();
  } else if (role === 'teacher') {
    subjects = db.prepare('SELECT * FROM subjects WHERE teacher_id = ? ORDER BY name').all(id);
    const subjectIds = subjects.map((subject) => subject.id);
    if (subjectIds.length) {
      const placeholders = subjectIds.map(() => '?').join(',');
      enrollments = db.prepare(`SELECT * FROM enrollments WHERE subject_id IN (${placeholders}) ORDER BY created_at DESC`).all(...subjectIds);
      scores = db.prepare(`SELECT * FROM score_entries WHERE subject_id IN (${placeholders}) ORDER BY created_at DESC`).all(...subjectIds);
    } else { enrollments = []; scores = []; }
    const studentIds = [...new Set(enrollments.map((item) => item.student_id))];
    const visibleIds = [id, ...studentIds];
    const visiblePlaceholders = visibleIds.map(() => '?').join(',');
    profiles = db.prepare(`SELECT id, full_name, role FROM profiles WHERE id IN (${visiblePlaceholders}) ORDER BY full_name`).all(...visibleIds);
  } else {
    subjects = db.prepare(`SELECT s.* FROM subjects s JOIN enrollments e ON e.subject_id = s.id WHERE e.student_id = ? ORDER BY s.name`).all(id);
    enrollments = db.prepare('SELECT * FROM enrollments WHERE student_id = ?').all(id);
    scores = db.prepare('SELECT * FROM score_entries WHERE student_id = ? ORDER BY created_at DESC').all(id);
    profiles = [{ id, full_name: req.user.full_name, role }];
  }
  res.json({ subjects, enrollments, scores, profiles });
});

app.post('/api/accounts', requireAuth, async (req, res) => {
  try {
    const { fullName, email, password, role, subjectId } = req.body || {};
    const normalizedEmail = String(email || '').trim().toLowerCase();
    const name = String(fullName || '').trim();
    const chosenRole = String(role || '');
    if (name.length < 2 || name.length > 100) return res.status(400).json({ error: 'Enter a name between 2 and 100 characters.' });
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) return res.status(400).json({ error: 'Enter a valid email address.' });
    if (typeof password !== 'string' || password.length < 8 || password.length > 128) return res.status(400).json({ error: 'Password must be between 8 and 128 characters.' });
    if (req.user.role === 'staff' && chosenRole !== 'teacher') return res.status(403).json({ error: 'Staff moderators can create teacher accounts only.' });
    if (req.user.role === 'teacher' && chosenRole !== 'student') return res.status(403).json({ error: 'Teachers can create student accounts only.' });
    if (!['student', 'teacher'].includes(chosenRole)) return res.status(400).json({ error: 'Invalid account role.' });
    if (chosenRole === 'student') {
      if (!subjectId) return res.status(400).json({ error: 'Choose a subject for this student.' });
      const subject = db.prepare('SELECT id FROM subjects WHERE id = ? AND teacher_id = ?').get(subjectId, req.user.id);
      if (!subject) return res.status(403).json({ error: 'You can only enroll students in your own subjects.' });
    }
    const id = randomUUID();
    const passwordHash = await bcrypt.hash(password, 12);
    const createAccount = db.transaction(() => {
      db.prepare('INSERT INTO profiles (id, full_name, email, password_hash, role, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(id, name, normalizedEmail, passwordHash, chosenRole, req.user.id, now());
      if (chosenRole === 'student') {
        db.prepare('INSERT INTO enrollments (id, subject_id, student_id, added_by, created_at) VALUES (?, ?, ?, ?, ?)')
          .run(randomUUID(), subjectId, id, req.user.id, now());
      }
    });
    createAccount();
    return res.status(201).json({ user: { id, full_name: name, role: chosenRole } });
  } catch (error) { return sendError(res, error, 'Unable to create this account.'); }
});

app.post('/api/subjects', requireAuth, requireRole('teacher'), (req, res) => {
  try {
    const name = String(req.body?.name || '').trim();
    const code = String(req.body?.code || '').trim().toUpperCase();
    if (name.length < 2 || name.length > 80) return res.status(400).json({ error: 'Subject name must be between 2 and 80 characters.' });
    if (code.length < 1 || code.length > 20) return res.status(400).json({ error: 'Enter a subject code up to 20 characters.' });
    const subject = { id: randomUUID(), name, code, teacher_id: req.user.id, created_at: now() };
    db.prepare('INSERT INTO subjects (id, name, code, teacher_id, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(subject.id, subject.name, subject.code, subject.teacher_id, subject.created_at);
    return res.status(201).json({ subject });
  } catch (error) { return sendError(res, error, 'Unable to create this subject.'); }
});

app.post('/api/scores', requireAuth, requireRole('student'), upload.single('evidence'), async (req, res) => {
  let savedPath = '';
  try {
    const { subjectId, category, activityTitle, score, maxScore, notes } = req.body || {};
    const numericScore = Number(score);
    const numericMax = Number(maxScore);
    if (!['Activity', 'Performance', 'Quiz', 'Exam'].includes(category)) return res.status(400).json({ error: 'Choose a valid score category.' });
    if (String(activityTitle || '').trim().length < 1 || String(activityTitle).length > 120) return res.status(400).json({ error: 'Enter an activity or assessment name.' });
    if (!Number.isFinite(numericScore) || !Number.isFinite(numericMax) || numericScore < 0 || numericMax <= 0 || numericScore > numericMax) return res.status(400).json({ error: 'Enter a valid score that does not exceed the maximum score.' });
    if (!req.file) return res.status(400).json({ error: 'Attach a photo as evidence for this score.' });
    const image = req.file.buffer;
    const validImage = req.file.mimetype === 'image/jpeg' ? image[0] === 0xff && image[1] === 0xd8 && image[2] === 0xff
      : req.file.mimetype === 'image/png' ? image.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
      : req.file.mimetype === 'image/gif' ? ['GIF87a', 'GIF89a'].includes(image.subarray(0, 6).toString('ascii'))
      : req.file.mimetype === 'image/webp' ? image.subarray(0, 4).toString('ascii') === 'RIFF' && image.subarray(8, 12).toString('ascii') === 'WEBP'
      : false;
    if (!validImage) return res.status(400).json({ error: 'The evidence file does not match a supported image format.' });
    const enrolled = db.prepare('SELECT 1 FROM enrollments WHERE subject_id = ? AND student_id = ?').get(subjectId, req.user.id);
    if (!enrolled) return res.status(403).json({ error: 'You can only submit scores for subjects assigned to your account.' });
    const id = randomUUID();
    const extensions = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/gif': '.gif' };
    const filename = `${id}${extensions[req.file.mimetype]}`;
    savedPath = path.join(uploadsDir, filename);
    await writeFile(savedPath, req.file.buffer, { flag: 'wx' });
    const entry = {
      id, student_id: req.user.id, subject_id: subjectId, category,
      activity_title: String(activityTitle).trim(), score: numericScore, max_score: numericMax,
      evidence_path: filename, notes: String(notes || '').trim().slice(0, 500) || null, created_at: now(),
    };
    db.prepare('INSERT INTO score_entries (id, student_id, subject_id, category, activity_title, score, max_score, evidence_path, notes, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(entry.id, entry.student_id, entry.subject_id, entry.category, entry.activity_title, entry.score, entry.max_score, entry.evidence_path, entry.notes, entry.created_at);
    return res.status(201).json({ score: entry });
  } catch (error) {
    if (savedPath && existsSync(savedPath)) unlink(savedPath).catch(() => {});
    return sendError(res, error, 'Unable to save this score.');
  }
});

app.get('/api/evidence/:scoreId', requireAuth, (req, res) => {
  const entry = db.prepare('SELECT id, student_id, subject_id, evidence_path FROM score_entries WHERE id = ?').get(req.params.scoreId);
  if (!entry) return res.status(404).send('Evidence not found.');
  const allowed = req.user.role === 'staff'
    || (req.user.role === 'student' && entry.student_id === req.user.id)
    || (req.user.role === 'teacher' && Boolean(db.prepare('SELECT 1 FROM subjects WHERE id = ? AND teacher_id = ?').get(entry.subject_id, req.user.id)));
  if (!allowed) return res.status(403).send('You are not allowed to view this evidence.');
  const filePath = path.join(uploadsDir, path.basename(entry.evidence_path));
  if (!existsSync(filePath)) return res.status(404).send('Evidence file is missing.');
  res.setHeader('Cache-Control', 'private, no-store');
  return res.sendFile(filePath);
});

// A small maintenance sweep keeps expired login tokens out of the sessions table.
setInterval(() => db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(Date.now()), 60 * 60 * 1000).unref();

app.use((error, _req, res, _next) => {
  if (error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: 'The evidence image must be 5 MB or smaller.' });
  return res.status(400).json({ error: error.message || 'The upload could not be processed.' });
});

if (!isProduction) {
  const { createServer: createViteServer } = await import('vite');
  const vite = await createViteServer({ server: { middlewareMode: true }, appType: 'custom' });
  app.use(vite.middlewares);
  app.use('*', async (req, res, next) => {
    if (req.method !== 'GET' || req.path.startsWith('/api/')) return next();
    try {
      const template = await vite.transformIndexHtml(req.originalUrl, await import('node:fs/promises').then((fs) => fs.readFile(path.join(rootDir, 'index.html'), 'utf-8')));
      res.status(200).set({ 'Content-Type': 'text/html' }).end(template);
    } catch (error) { vite.ssrFixStacktrace(error); next(error); }
  });
} else {
  app.use(express.static(path.join(rootDir, 'dist'), { index: false, maxAge: '1h' }));
  app.use((req, res, next) => {
    if (req.method !== 'GET' || req.path.startsWith('/api/')) return next();
    return res.sendFile(path.join(rootDir, 'dist', 'index.html'));
  });
}

app.listen(port, '0.0.0.0', () => {
  console.log(`ClassTrack server listening on http://localhost:${port}`);
  console.log(`Persistent data directory: ${dataDir}`);
});
