const http = require('http');
const fs = require('fs');
const path = require('path');
const express = require('express');
const QRCode = require('qrcode');
const { Server } = require('socket.io');

const PORT = process.env.PORT || 3050;
const BASE_URL = process.env.RENDER_EXTERNAL_URL || `http://localhost:${PORT}`;
const SUPABASE_URL = process.env.SUPABASE_URL || '';
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY || '';
const ADMIN_KEY = process.env.ADMIN_KEY || '';
const QUESTIONS_TABLE = process.env.SUPABASE_QUESTIONS_TABLE || 'questions';

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.json({ limit: '1mb' }));
app.use(express.static(path.join(__dirname, 'public')));
app.get('/', (_req, res) => res.sendFile(path.join(__dirname, 'public', 'host.html')));
app.get('/player', (_req, res) => res.sendFile(path.join(__dirname, 'public', 'player.html')));
app.get('/health', (_req, res) => res.json({ ok: true, sessions: sessions.size, supabase: hasSupabase() }));

const MAX_QUESTIONS_PER_BANK = 300;
const QUESTION_START_DELAY_MS = 4000;
const SESSION_TTL_MS = 2 * 60 * 60 * 1000;
const FINISHED_SESSION_TTL_MS = 15 * 60 * 1000;
const FILE_QUESTIONS = loadFileQuestions();
const sessions = new Map();

function hasSupabase() {
  return Boolean(SUPABASE_URL && SUPABASE_KEY && /^https?:\/\//.test(SUPABASE_URL));
}

function requireAdmin(req, res, next) {
  if (!ADMIN_KEY) return next();
  if (req.get('x-admin-key') === ADMIN_KEY) return next();
  return res.status(401).json({ error: 'Clave de administracion requerida.' });
}

function loadFileQuestions() {
  const file = path.join(__dirname, 'preguntas.json');
  const raw = fs.readFileSync(file, 'utf8');
  return validateQuestionBank(JSON.parse(raw));
}

function normalizeQuestion(question, index = 0) {
  const opts = question.opts || [question.option_a, question.option_b, question.option_c, question.option_d];
  const ans = Number.isInteger(question.ans) ? question.ans : question.correct_index;
  const clean = {
    id: question.id || null,
    unit: String(question.unit || 'Unidad 1').trim().slice(0, 30),
    cat: String(question.cat || question.category || '').trim().slice(0, 80),
    q: String(question.q || question.question || '').trim().slice(0, 260),
    opts: Array.isArray(opts) ? opts.map(opt => String(opt).trim().slice(0, 150)) : [],
    ans: Number(ans),
    explanation: String(question.explanation || '').trim().slice(0, 360),
    difficulty: String(question.difficulty || 'media').trim().slice(0, 20),
    active: question.active !== false
  };
  const valid = clean.unit && clean.cat && clean.q && clean.opts.length === 4
    && clean.opts.every(Boolean) && Number.isInteger(clean.ans) && clean.ans >= 0 && clean.ans <= 3;
  if (!valid) throw new Error(`Pregunta invalida en la posicion ${index + 1}.`);
  return clean;
}

function validateQuestionBank(questions) {
  if (!Array.isArray(questions)) throw new Error('El banco debe contener una lista de preguntas.');
  if (questions.length < 1) throw new Error('Debe existir al menos una pregunta.');
  if (questions.length > MAX_QUESTIONS_PER_BANK) {
    throw new Error(`El banco no puede tener mas de ${MAX_QUESTIONS_PER_BANK} preguntas.`);
  }
  return questions.map(normalizeQuestion);
}

function toDbQuestion(question) {
  return {
    unit: question.unit,
    category: question.cat,
    question: question.q,
    option_a: question.opts[0],
    option_b: question.opts[1],
    option_c: question.opts[2],
    option_d: question.opts[3],
    correct_index: question.ans,
    explanation: question.explanation || '',
    difficulty: question.difficulty || 'media',
    active: question.active !== false
  };
}

function fromDbQuestion(row) {
  return normalizeQuestion({
    id: row.id,
    unit: row.unit,
    category: row.category,
    question: row.question,
    option_a: row.option_a,
    option_b: row.option_b,
    option_c: row.option_c,
    option_d: row.option_d,
    correct_index: row.correct_index,
    explanation: row.explanation,
    difficulty: row.difficulty,
    active: row.active
  });
}

async function supabaseRequest(pathname, options = {}) {
  const url = `${SUPABASE_URL.replace(/\/$/, '')}/rest/v1/${pathname}`;
  const res = await fetch(url, {
    ...options,
    headers: {
      apikey: SUPABASE_KEY,
      Authorization: `Bearer ${SUPABASE_KEY}`,
      'Content-Type': 'application/json',
      Prefer: 'return=representation',
      ...(options.headers || {})
    }
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) throw new Error(data?.message || data?.error || `Supabase ${res.status}`);
  return data;
}

async function getQuestions() {
  if (!hasSupabase()) return FILE_QUESTIONS;
  const rows = await supabaseRequest(`${QUESTIONS_TABLE}?select=*&order=unit.asc,category.asc,created_at.asc`);
  const questions = rows.map(fromDbQuestion).filter(q => q.active);
  return questions.length ? questions : FILE_QUESTIONS;
}

app.get('/api/questions', async (_req, res) => {
  try {
    res.json(await getQuestions());
  } catch (error) {
    console.warn(`No se pudo leer Supabase. Usando preguntas.json: ${error.message}`);
    res.json(FILE_QUESTIONS);
  }
});

app.post('/api/questions', requireAdmin, async (req, res) => {
  try {
    const question = normalizeQuestion(req.body);
    if (!hasSupabase()) return res.status(503).json({ error: 'Supabase no esta configurado en el servidor.' });
    const rows = await supabaseRequest(QUESTIONS_TABLE, { method: 'POST', body: JSON.stringify(toDbQuestion(question)) });
    res.status(201).json(fromDbQuestion(rows[0]));
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

app.put('/api/questions/:id', requireAdmin, async (req, res) => {
  try {
    if (!hasSupabase()) return res.status(503).json({ error: 'Supabase no esta configurado en el servidor.' });
    const question = normalizeQuestion({ ...req.body, id: req.params.id });
    const rows = await supabaseRequest(`${QUESTIONS_TABLE}?id=eq.${encodeURIComponent(req.params.id)}`, {
      method: 'PATCH',
      body: JSON.stringify(toDbQuestion(question))
    });
    res.json(fromDbQuestion(rows[0]));
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

app.delete('/api/questions/:id', requireAdmin, async (req, res) => {
  try {
    if (!hasSupabase()) return res.status(503).json({ error: 'Supabase no esta configurado en el servidor.' });
    await supabaseRequest(`${QUESTIONS_TABLE}?id=eq.${encodeURIComponent(req.params.id)}`, { method: 'DELETE' });
    res.json({ ok: true });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

function makeCode() {
  return Math.random().toString(36).slice(2, 8).toUpperCase();
}

function shuffle(items) {
  return [...items].sort(() => Math.random() - 0.5);
}

function publicPlayer(player) {
  return { id: player.id, name: player.name, score: player.score, answered: player.answered };
}

function leaderboard(session) {
  return [...session.players.values()]
    .map(publicPlayer)
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
}

function hostState(session) {
  const current = session.questions[session.idx];
  return {
    code: session.code,
    qr: session.qr,
    url: session.url,
    cfg: session.cfg,
    status: session.status,
    idx: session.idx,
    total: session.questions.length || session.cfg.count,
    players: [...session.players.values()].map(publicPlayer),
    leaderboard: leaderboard(session),
    current: current ? questionPayload(session, true) : null,
    answers: answerStats(session)
  };
}

function questionPayload(session, includeAnswer = false) {
  const question = session.questions[session.idx];
  if (!question) return null;
  const payload = {
    idx: session.idx,
    total: session.questions.length,
    cat: question.cat,
    unit: question.unit,
    q: question.q,
    opts: question.opts,
    explanation: question.explanation,
    startsAt: session.startsAt,
    endsAt: session.endsAt
  };
  if (includeAnswer && (session.status === 'reveal' || session.status === 'finished')) payload.ans = question.ans;
  return payload;
}

function answerStats(session) {
  const counts = [0, 0, 0, 0];
  for (const answer of session.answers.values()) counts[answer.choice]++;
  return { total: session.answers.size, counts };
}

function emitHost(session) {
  io.to(`host:${session.code}`).emit('host:state', hostState(session));
}

function emitPlayers(session, event, data) {
  io.to(`room:${session.code}`).emit(event, data);
}

function getSession(code) {
  return sessions.get(String(code || '').toUpperCase());
}

async function createSession(cfg) {
  const bank = cfg.questions ? validateQuestionBank(cfg.questions) : await getQuestions();
  const selectedUnit = String(cfg.unit || 'all');
  const questionBank = selectedUnit === 'all' ? bank : bank.filter(q => q.unit === selectedUnit);
  if (!questionBank.length) throw new Error('No hay preguntas activas para la unidad seleccionada.');
  const code = makeCode();
  const url = `${BASE_URL}/player?room=${code}`;
  const qr = await QRCode.toDataURL(url, { margin: 1, width: 360 });
  const session = {
    code,
    url,
    qr,
    cfg: {
      unit: selectedUnit,
      time: Math.max(5, Math.min(45, Number(cfg.time) || 15)),
      count: Math.max(1, Math.min(questionBank.length, Number(cfg.count) || 8))
    },
    status: 'lobby',
    createdAt: Date.now(),
    updatedAt: Date.now(),
    players: new Map(),
    questionBank,
    questions: [],
    idx: 0,
    answers: new Map(),
    scoredRounds: new Set(),
    startsAt: null,
    endsAt: null,
    remainingMs: null,
    timer: null
  };
  sessions.set(code, session);
  return session;
}

function touchSession(session) {
  session.updatedAt = Date.now();
}

function startSession(session) {
  clearTimeout(session.timer);
  touchSession(session);
  session.questions = shuffle(session.questionBank).slice(0, session.cfg.count);
  session.idx = 0;
  session.scoredRounds = new Set();
  for (const player of session.players.values()) {
    player.score = 0;
    player.answered = 0;
  }
  startRound(session);
}

function startRound(session) {
  session.status = 'question';
  touchSession(session);
  session.answers = new Map();
  session.remainingMs = null;
  session.startsAt = Date.now() + QUESTION_START_DELAY_MS;
  session.endsAt = session.startsAt + session.cfg.time * 1000;
  emitPlayers(session, 'game:question', questionPayload(session));
  emitHost(session);
  clearTimeout(session.timer);
  session.timer = setTimeout(() => endRound(session), QUESTION_START_DELAY_MS + session.cfg.time * 1000 + 250);
}

function endRound(session) {
  if (session.status !== 'question') return;
  const question = session.questions[session.idx];
  session.status = 'reveal';
  touchSession(session);
  clearTimeout(session.timer);
  session.remainingMs = null;
  if (!session.scoredRounds.has(session.idx)) {
    for (const [playerId, answer] of session.answers.entries()) {
      const player = session.players.get(playerId);
      if (!player) continue;
      player.answered++;
      if (answer.choice === question.ans) player.score++;
    }
    session.scoredRounds.add(session.idx);
  }
  const result = {
    idx: session.idx,
    ans: question.ans,
    correctText: question.opts[question.ans],
    explanation: question.explanation,
    answers: answerStats(session),
    leaderboard: leaderboard(session)
  };
  emitPlayers(session, 'game:reveal', result);
  emitHost(session);
}

function pauseRound(session) {
  if (session.status !== 'question') return;
  const now = Date.now();
  session.status = 'paused';
  session.remainingMs = Math.max(0, session.endsAt - now);
  session.startsAt = now;
  session.endsAt = now + session.remainingMs;
  touchSession(session);
  clearTimeout(session.timer);
  emitPlayers(session, 'game:paused', { idx: session.idx });
  emitHost(session);
}

function resumeRound(session) {
  if (session.status !== 'paused') return;
  const remainingMs = Math.max(0, Number(session.remainingMs) || session.cfg.time * 1000);
  session.status = 'question';
  session.remainingMs = null;
  session.startsAt = Date.now();
  session.endsAt = session.startsAt + remainingMs;
  touchSession(session);
  emitPlayers(session, 'game:question', questionPayload(session));
  emitHost(session);
  clearTimeout(session.timer);
  session.timer = setTimeout(() => endRound(session), remainingMs + 250);
}

function goToRound(session, nextIdx) {
  if (!session.questions.length) return;
  clearTimeout(session.timer);
  session.idx = Math.max(0, Math.min(nextIdx, session.questions.length - 1));
  startRound(session);
}

function nextRound(session) {
  if (!session.questions.length) return;
  clearTimeout(session.timer);
  if (session.idx + 1 >= session.questions.length) finishSession(session);
  else goToRound(session, session.idx + 1);
}

function previousRound(session) {
  if (!session.questions.length || session.idx <= 0) return;
  goToRound(session, session.idx - 1);
}

function finishSession(session) {
  session.status = 'finished';
  touchSession(session);
  clearTimeout(session.timer);
  session.startsAt = null;
  session.endsAt = null;
  session.remainingMs = null;
  const final = { leaderboard: leaderboard(session), total: session.questions.length };
  emitPlayers(session, 'game:finished', final);
  emitHost(session);
}

io.on('connection', (socket) => {
  socket.on('host:create', async (cfg, cb) => {
    try {
      const session = await createSession(cfg || {});
      socket.join(`host:${session.code}`);
      cb?.(hostState(session));
    } catch (error) {
      cb?.({ error: error.message });
    }
  });

  socket.on('host:watch', (code, cb) => {
    const session = getSession(code);
    if (!session) return cb?.({ error: 'Sala no encontrada' });
    socket.join(`host:${session.code}`);
    cb?.(hostState(session));
  });

  socket.on('host:start', (code) => {
    const session = getSession(code);
    if (!session) return;
    startSession(session);
  });

  socket.on('host:reset', (code) => {
    const session = getSession(code);
    if (!session) return;
    clearTimeout(session.timer);
    session.status = 'lobby';
    touchSession(session);
    session.questions = [];
    session.idx = 0;
    session.answers = new Map();
    session.scoredRounds = new Set();
    session.startsAt = null;
    session.endsAt = null;
    session.remainingMs = null;
    for (const player of session.players.values()) {
      player.score = 0;
      player.answered = 0;
    }
    emitPlayers(session, 'game:lobby', { code: session.code });
    emitHost(session);
  });

  socket.on('host:pause', (code) => {
    const session = getSession(code);
    if (!session) return;
    pauseRound(session);
  });

  socket.on('host:resume', (code) => {
    const session = getSession(code);
    if (!session) return;
    resumeRound(session);
  });

  socket.on('host:reveal', (code) => {
    const session = getSession(code);
    if (!session) return;
    if (session.status === 'paused') resumeRound(session);
    endRound(session);
  });

  socket.on('host:next', (code) => {
    const session = getSession(code);
    if (!session) return;
    nextRound(session);
  });

  socket.on('host:previous', (code) => {
    const session = getSession(code);
    if (!session) return;
    previousRound(session);
  });

  socket.on('player:join', ({ code, playerId, name }, cb) => {
    const session = getSession(code);
    if (!session) return cb?.({ error: 'Sala no encontrada' });
    const id = String(playerId || socket.id);
    const cleanName = String(name || 'Participante').trim().slice(0, 32) || 'Participante';
    const existing = session.players.get(id);
    session.players.set(id, {
      id,
      name: cleanName,
      score: existing?.score || 0,
      answered: existing?.answered || 0
    });
    socket.data = { code: session.code, playerId: id };
    touchSession(session);
    socket.join(`room:${session.code}`);
    cb?.({
      ok: true,
      playerId: id,
      status: session.status,
      current: session.status === 'question' ? questionPayload(session) : null,
      leaderboard: leaderboard(session)
    });
    emitHost(session);
  });

  socket.on('player:answer', ({ code, playerId, choice }, cb) => {
    const session = getSession(code);
    if (!session || session.status !== 'question') return cb?.({ error: 'La pregunta ya cerro' });
    if (Date.now() < session.startsAt) return cb?.({ error: 'La pregunta aun no inicia' });
    const id = String(playerId || socket.data.playerId || '');
    if (!session.players.has(id)) return cb?.({ error: 'Participante no registrado' });
    if (session.answers.has(id)) return cb?.({ error: 'Ya respondiste' });
    const selected = Number(choice);
    if (!Number.isInteger(selected) || selected < 0 || selected > 3) return cb?.({ error: 'Respuesta invalida' });
    session.answers.set(id, { choice: selected, at: Date.now() });
    touchSession(session);
    cb?.({ ok: true });
    emitHost(session);
  });

  socket.on('disconnect', () => {
    const session = getSession(socket.data?.code);
    if (session) emitHost(session);
  });
});

setInterval(() => {
  const now = Date.now();
  for (const [code, session] of sessions.entries()) {
    const ttl = session.status === 'finished' ? FINISHED_SESSION_TTL_MS : SESSION_TTL_MS;
    if (now - session.updatedAt > ttl) {
      clearTimeout(session.timer);
      sessions.delete(code);
    }
  }
}, 5 * 60 * 1000).unref();

server.listen(PORT, () => {
  console.log(`Servidor corriendo en puerto ${PORT}`);
  console.log(`URL base: ${BASE_URL}`);
  console.log(`Supabase: ${hasSupabase() ? 'configurado' : 'no configurado, usando preguntas.json'}`);
});
