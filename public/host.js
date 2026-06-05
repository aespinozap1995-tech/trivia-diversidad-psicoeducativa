const socket = io();
const letters = ['A', 'B', 'C', 'D'];
let roomCode = null;
let latestState = null;
let tick = null;
let defaultQuestions = [];
let questionBank = [];
let editingQuestionIndex = null;

const els = {
  setup: document.getElementById('setup'),
  lobby: document.getElementById('lobby'),
  game: document.getElementById('game'),
  finished: document.getElementById('finished'),
  unitSelect: document.getElementById('unitSelect'),
  timeInput: document.getElementById('timeInput'),
  countInput: document.getElementById('countInput'),
  timeValue: document.getElementById('timeValue'),
  countValue: document.getElementById('countValue'),
  questionCountLabel: document.getElementById('questionCountLabel'),
  questionForm: document.getElementById('questionForm'),
  questionUnitInput: document.getElementById('questionUnitInput'),
  categoryInput: document.getElementById('categoryInput'),
  questionInput: document.getElementById('questionInput'),
  optionInputs: [...document.querySelectorAll('.option-input')],
  answerSelect: document.getElementById('answerSelect'),
  explanationInput: document.getElementById('explanationInput'),
  saveQuestionBtn: document.getElementById('saveQuestionBtn'),
  questionFormStatus: document.getElementById('questionFormStatus'),
  cancelEditBtn: document.getElementById('cancelEditBtn'),
  resetQuestionsBtn: document.getElementById('resetQuestionsBtn'),
  questionList: document.getElementById('questionList'),
  createBtn: document.getElementById('createBtn'),
  resumeRoomBtn: document.getElementById('resumeRoomBtn'),
  startBtn: document.getElementById('startBtn'),
  homeBtn: document.getElementById('homeBtn'),
  resetBtn: document.getElementById('resetBtn'),
  againBtn: document.getElementById('againBtn'),
  previousQuestionBtn: document.getElementById('previousQuestionBtn'),
  pauseBtn: document.getElementById('pauseBtn'),
  resumeBtn: document.getElementById('resumeBtn'),
  revealBtn: document.getElementById('revealBtn'),
  nextQuestionBtn: document.getElementById('nextQuestionBtn'),
  qrImage: document.getElementById('qrImage'),
  joinUrl: document.getElementById('joinUrl'),
  playerCount: document.getElementById('playerCount'),
  playersList: document.getElementById('playersList'),
  roundLabel: document.getElementById('roundLabel'),
  timer: document.getElementById('timer'),
  progressFill: document.getElementById('progressFill'),
  category: document.getElementById('category'),
  questionText: document.getElementById('questionText'),
  hostOptions: document.getElementById('hostOptions'),
  answerCount: document.getElementById('answerCount'),
  bars: document.getElementById('bars'),
  leaderboard: document.getElementById('leaderboard'),
  finalLeaderboard: document.getElementById('finalLeaderboard')
};

function show(view) {
  [els.setup, els.lobby, els.game, els.finished].forEach(el => el.hidden = true);
  view.hidden = false;
  els.homeBtn.hidden = view === els.setup;
}

function selectedQuestions() {
  const unit = els.unitSelect.value;
  return unit === 'all' ? questionBank : questionBank.filter(question => question.unit === unit);
}

function updateSliders() {
  const totalQuestions = Math.max(1, selectedQuestions().length);
  els.countInput.max = totalQuestions;
  if (Number(els.countInput.value) > totalQuestions) els.countInput.value = totalQuestions;
  els.timeValue.textContent = `${els.timeInput.value} s`;
  els.countValue.textContent = els.countInput.value;
}

async function loadQuestions() {
  const res = await fetch('/api/questions');
  const payload = await res.json();
  defaultQuestions = Array.isArray(payload) ? payload : payload.fallback || [];
  questionBank = defaultQuestions;
  renderQuestionEditor();
}

function renderQuestionEditor() {
  const selected = selectedQuestions();
  els.createBtn.disabled = selected.length < 1;
  els.questionCountLabel.textContent = `${selected.length} de ${questionBank.length} preguntas`;
  els.questionList.innerHTML = questionBank.map((question, index) => `
    <div class="question-row">
      <div>
        <strong>${index + 1}. ${escapeHtml(question.q)}</strong>
        <span>${escapeHtml(question.unit)} - ${escapeHtml(question.cat)} - Correcta: ${letters[question.ans]}</span>
      </div>
      <div class="question-actions">
        <button class="icon-btn" type="button" data-edit="${index}">Editar</button>
        <button class="icon-btn danger" type="button" data-delete="${index}">Eliminar</button>
      </div>
    </div>
  `).join('');
  updateSliders();
  updateResumeButton();
}

function clearQuestionForm() {
  editingQuestionIndex = null;
  els.questionForm.reset();
  els.questionUnitInput.value = els.unitSelect.value === 'all' ? 'Unidad 1' : els.unitSelect.value;
  els.saveQuestionBtn.textContent = 'Guardar pregunta';
  els.cancelEditBtn.hidden = true;
}

function showQuestionStatus(message) {
  els.questionFormStatus.textContent = message;
  clearTimeout(showQuestionStatus.timer);
  showQuestionStatus.timer = setTimeout(() => {
    els.questionFormStatus.textContent = '';
  }, 2600);
}

function fillQuestionForm(index) {
  const question = questionBank[index];
  editingQuestionIndex = index;
  els.questionUnitInput.value = question.unit || 'Unidad 1';
  els.categoryInput.value = question.cat;
  els.questionInput.value = question.q;
  els.optionInputs.forEach((input, optIndex) => { input.value = question.opts[optIndex]; });
  els.answerSelect.value = String(question.ans);
  els.explanationInput.value = question.explanation || '';
  els.saveQuestionBtn.textContent = 'Actualizar pregunta';
  els.cancelEditBtn.hidden = false;
  els.questionUnitInput.focus();
}

function questionFromForm() {
  return {
    id: editingQuestionIndex === null ? null : questionBank[editingQuestionIndex].id,
    unit: els.questionUnitInput.value,
    cat: els.categoryInput.value.trim(),
    q: els.questionInput.value.trim(),
    opts: els.optionInputs.map(input => input.value.trim()),
    ans: Number(els.answerSelect.value),
    explanation: els.explanationInput.value.trim(),
    difficulty: 'media',
    active: true
  };
}

function isValidQuestion(question) {
  return question.unit && question.cat && question.q && question.opts.length === 4 && question.opts.every(Boolean)
    && Number.isInteger(question.ans) && question.ans >= 0 && question.ans <= 3;
}

async function saveQuestionToServer(question, isNew) {
  const url = isNew ? '/api/questions' : `/api/questions/${encodeURIComponent(question.id)}`;
  const res = await fetch(url, {
    method: isNew ? 'POST' : 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(question)
  });
  const payload = await res.json();
  if (!res.ok) throw new Error(payload.error || 'No se pudo guardar en Supabase.');
  return payload;
}

async function deleteQuestionFromServer(question) {
  if (!question.id) throw new Error('Esta pregunta pertenece al banco local. Configure Supabase para eliminarla de forma persistente.');
  const res = await fetch(`/api/questions/${encodeURIComponent(question.id)}`, { method: 'DELETE' });
  const payload = await res.json();
  if (!res.ok) throw new Error(payload.error || 'No se pudo eliminar en Supabase.');
}

function renderPeople(players) {
  els.playerCount.textContent = `${players.length} conectados`;
  els.playersList.innerHTML = players.length
    ? players.map(p => `<div class="person"><strong>${escapeHtml(p.name)}</strong><span>${p.score} pts</span></div>`).join('')
    : '<p class="muted">Aun no hay participantes conectados.</p>';
}

function renderLeaderboard(target, players) {
  target.innerHTML = players.length
    ? players.map((p, index) => `<div class="rank"><strong>${index + 1}. ${escapeHtml(p.name)}</strong><span>${p.score} pts</span></div>`).join('')
    : '<p class="muted">Sin respuestas todavia.</p>';
}

function renderOptions(question, state) {
  els.hostOptions.innerHTML = question.opts.map((opt, index) => {
    const isCorrect = state.status === 'reveal' && question.ans === index;
    return `<div class="answer ${isCorrect ? 'correct' : ''}">
      <span class="letter">${letters[index]}</span>
      <span>${escapeHtml(opt)}</span>
    </div>`;
  }).join('');
}

function updateResumeButton() {
  const savedRoom = localStorage.getItem('diversidadTriviaRoom');
  els.resumeRoomBtn.hidden = !savedRoom;
}

function renderBars(state) {
  const total = Math.max(1, state.answers.total);
  els.answerCount.textContent = `${state.answers.total} respuestas`;
  els.bars.innerHTML = letters.map((letter, index) => {
    const count = state.answers.counts[index] || 0;
    const width = Math.round((count / total) * 100);
    return `<div class="bar-row">
      <strong>${letter}</strong>
      <div class="bar-track"><span style="width:${width}%"></span></div>
      <span>${count}</span>
    </div>`;
  }).join('');
}

function renderState(state) {
  latestState = state;
  roomCode = state.code;
  localStorage.setItem('diversidadTriviaRoom', roomCode);
  updateResumeButton();
  els.resetBtn.hidden = false;
  els.qrImage.src = state.qr;
  els.joinUrl.textContent = state.url;

  renderPeople(state.players);
  renderLeaderboard(els.leaderboard, state.leaderboard);
  renderBars(state);

  if (state.status === 'lobby') show(els.lobby);
  if (state.status === 'finished') {
    renderLeaderboard(els.finalLeaderboard, state.leaderboard);
    show(els.finished);
  }
  if ((state.status === 'question' || state.status === 'paused' || state.status === 'reveal') && state.current) {
    show(els.game);
    els.roundLabel.textContent = `Pregunta ${state.idx + 1} / ${state.total}`;
    els.progressFill.style.width = `${Math.round((state.idx / state.total) * 100)}%`;
    els.category.textContent = `${state.current.unit} - ${state.current.cat}`;
    els.questionText.textContent = state.current.q;
    renderOptions(state.current, state);
    renderGameControls(state);
    if (state.status === 'paused') {
      clearInterval(tick);
      els.timer.textContent = 'II';
      els.timer.classList.remove('urgent');
      els.roundLabel.textContent = `Pausada - Pregunta ${state.idx + 1} / ${state.total}`;
    } else if (state.status === 'reveal') {
      clearInterval(tick);
      els.timer.textContent = 'OK';
      els.timer.classList.remove('urgent');
      els.progressFill.style.width = `${Math.round(((state.idx + 1) / state.total) * 100)}%`;
    } else {
      startTick(state.current.startsAt, state.current.endsAt, state.cfg.time);
    }
  }
}

function renderGameControls(state) {
  const canNavigate = state.status === 'question' || state.status === 'paused' || state.status === 'reveal';
  els.previousQuestionBtn.disabled = !canNavigate || state.idx <= 0;
  els.nextQuestionBtn.disabled = !canNavigate;
  els.pauseBtn.hidden = state.status !== 'question';
  els.resumeBtn.hidden = state.status !== 'paused';
  els.revealBtn.disabled = state.status !== 'question' && state.status !== 'paused';
  els.nextQuestionBtn.textContent = state.idx + 1 >= state.total ? 'Finalizar' : 'Siguiente';
}

function startTick(startsAt, endsAt, total) {
  clearInterval(tick);
  const paint = () => {
    if (!latestState || latestState.status !== 'question') return;
    const now = Date.now();
    const preparing = now < startsAt;
    const left = Math.max(0, Math.ceil(((preparing ? startsAt : endsAt) - now) / 1000));
    els.timer.textContent = left;
    els.roundLabel.textContent = preparing
      ? `Preparate - Pregunta ${latestState.idx + 1} / ${latestState.total}`
      : `Pregunta ${latestState.idx + 1} / ${latestState.total}`;
    els.progressFill.style.width = preparing
      ? '0%'
      : `${Math.round(((total - left) / total) * 100)}%`;
    els.timer.classList.toggle('urgent', !preparing && left <= 3);
  };
  paint();
  tick = setInterval(paint, 250);
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;'
  }[char]));
}

els.unitSelect.addEventListener('change', () => {
  if (editingQuestionIndex === null) els.questionUnitInput.value = els.unitSelect.value === 'all' ? 'Unidad 1' : els.unitSelect.value;
  renderQuestionEditor();
});
els.timeInput.addEventListener('input', updateSliders);
els.countInput.addEventListener('input', updateSliders);
els.createBtn.addEventListener('click', () => {
  const questions = selectedQuestions();
  socket.emit('host:create', {
    unit: els.unitSelect.value,
    time: Number(els.timeInput.value),
    count: Number(els.countInput.value),
    questions
  }, (state) => {
    if (state?.error) {
      alert(state.error);
      return;
    }
    renderState(state);
  });
});
els.startBtn.addEventListener('click', () => socket.emit('host:start', roomCode));
els.resumeRoomBtn.addEventListener('click', () => {
  const savedRoom = localStorage.getItem('diversidadTriviaRoom');
  if (!savedRoom) return;
  socket.emit('host:watch', savedRoom, (res) => {
    if (res?.error) {
      localStorage.removeItem('diversidadTriviaRoom');
      updateResumeButton();
      alert('La sala anterior ya no esta disponible.');
      return;
    }
    renderState(res);
  });
});
els.homeBtn.addEventListener('click', () => {
  if ((latestState?.status === 'question' || latestState?.status === 'paused') && !confirm('Hay una trivia en curso. Volver al inicio no detiene la sala actual. Continuar?')) return;
  show(els.setup);
  renderQuestionEditor();
});
els.resetBtn.addEventListener('click', () => {
  if (confirm('Reiniciar sala y puntajes?')) socket.emit('host:reset', roomCode);
});
els.againBtn.addEventListener('click', () => socket.emit('host:reset', roomCode));
els.previousQuestionBtn.addEventListener('click', () => socket.emit('host:previous', roomCode));
els.pauseBtn.addEventListener('click', () => socket.emit('host:pause', roomCode));
els.resumeBtn.addEventListener('click', () => socket.emit('host:resume', roomCode));
els.revealBtn.addEventListener('click', () => socket.emit('host:reveal', roomCode));
els.nextQuestionBtn.addEventListener('click', () => socket.emit('host:next', roomCode));

socket.on('host:state', renderState);

els.questionForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const question = questionFromForm();
  if (!isValidQuestion(question)) {
    alert('Completa unidad, categoria, pregunta, cuatro opciones y respuesta correcta.');
    return;
  }
  const isNew = editingQuestionIndex === null;
  try {
    const saved = await saveQuestionToServer(question, isNew);
    if (isNew) questionBank.push(saved);
    else questionBank[editingQuestionIndex] = saved;
    clearQuestionForm();
    renderQuestionEditor();
    showQuestionStatus(isNew ? 'Pregunta guardada en el banco.' : 'Pregunta actualizada.');
  } catch (error) {
    alert(error.message);
  }
});

els.cancelEditBtn.addEventListener('click', clearQuestionForm);
els.resetQuestionsBtn.addEventListener('click', async () => {
  if (!confirm('Recargar preguntas desde el servidor o banco base?')) return;
  await loadQuestions();
  clearQuestionForm();
  showQuestionStatus('Banco recargado.');
});
els.questionList.addEventListener('click', async (event) => {
  const editIndex = event.target.dataset.edit;
  const deleteIndex = event.target.dataset.delete;
  if (editIndex !== undefined) fillQuestionForm(Number(editIndex));
  if (deleteIndex !== undefined) {
    if (questionBank.length <= 1) {
      alert('Debe quedar al menos una pregunta.');
      return;
    }
    if (!confirm('Eliminar esta pregunta?')) return;
    try {
      const index = Number(deleteIndex);
      await deleteQuestionFromServer(questionBank[index]);
      questionBank.splice(index, 1);
      clearQuestionForm();
      renderQuestionEditor();
      showQuestionStatus('Pregunta eliminada.');
    } catch (error) {
      alert(error.message);
    }
  }
});

loadQuestions().then(() => {
  clearQuestionForm();
  updateResumeButton();
});
