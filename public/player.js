const socket = io({ reconnectionAttempts: 5 });
const params = new URLSearchParams(location.search);
const roomCode = params.get('room');
const letters = ['A', 'B', 'C', 'D'];
let playerId = localStorage.getItem('diversidadTriviaPlayerId');
let selected = null;
let currentQuestion = null;
let tick = null;

if (!playerId) {
  playerId = crypto.randomUUID();
  localStorage.setItem('diversidadTriviaPlayerId', playerId);
}

const els = {
  join: document.getElementById('join'),
  waiting: document.getElementById('waiting'),
  question: document.getElementById('question'),
  reveal: document.getElementById('reveal'),
  final: document.getElementById('final'),
  nameInput: document.getElementById('nameInput'),
  joinBtn: document.getElementById('joinBtn'),
  joinError: document.getElementById('joinError'),
  playerRound: document.getElementById('playerRound'),
  playerTimer: document.getElementById('playerTimer'),
  playerCategory: document.getElementById('playerCategory'),
  playerQuestion: document.getElementById('playerQuestion'),
  playerOptions: document.getElementById('playerOptions'),
  sentStatus: document.getElementById('sentStatus'),
  correctText: document.getElementById('correctText'),
  personalResult: document.getElementById('personalResult'),
  answerExplanation: document.getElementById('answerExplanation'),
  playerFinal: document.getElementById('playerFinal')
};

function show(view) {
  [els.join, els.waiting, els.question, els.reveal, els.final].forEach(el => el.hidden = true);
  view.hidden = false;
}

function setJoinLoading(loading) {
  els.joinBtn.disabled = loading;
  els.joinBtn.textContent = loading ? 'Entrando...' : 'Entrar';
}

function joinRoom() {
  const name = els.nameInput.value.trim();
  if (!roomCode) {
    els.joinError.textContent = 'El QR no incluye una sala valida.';
    return;
  }
  if (!name) {
    els.joinError.textContent = 'Escribe tu nombre para entrar.';
    return;
  }
  if (!socket.connected) {
    els.joinError.textContent = 'Sin conexion con el servidor. Espera un momento y vuelve a intentar.';
    return;
  }

  setJoinLoading(true);
  els.joinError.textContent = '';
  localStorage.setItem('diversidadTriviaName', name);

  let responded = false;
  const timeout = setTimeout(() => {
    if (responded) return;
    responded = true;
    setJoinLoading(false);
    els.joinError.textContent = 'No hubo respuesta del servidor. Verifica tu conexion a internet y vuelve a intentar.';
  }, 6000);

  socket.emit('player:join', { code: roomCode, playerId, name }, (res) => {
    if (responded) return;
    responded = true;
    clearTimeout(timeout);
    setJoinLoading(false);
    if (res?.error) {
      els.joinError.textContent = res.error;
      return;
    }
    if (res.current) renderQuestion(res.current);
    else show(els.waiting);
  });
}

function renderQuestion(question) {
  currentQuestion = question;
  selected = null;
  els.playerRound.textContent = `Pregunta ${question.idx + 1} / ${question.total}`;
  els.playerCategory.textContent = `${question.unit || ''} - ${question.cat}`;
  els.playerQuestion.textContent = question.q;
  els.sentStatus.textContent = '';
  els.playerOptions.innerHTML = question.opts.map((opt, index) => `<button class="answer" data-choice="${index}">
    <span class="letter">${letters[index]}</span>
    <span>${escapeHtml(opt)}</span>
  </button>`).join('');
  [...els.playerOptions.querySelectorAll('button')].forEach(btn => {
    btn.disabled = Date.now() < question.startsAt;
    btn.addEventListener('click', () => answer(Number(btn.dataset.choice), btn));
  });
  show(els.question);
  startTick(question.startsAt, question.endsAt);
}

function answer(choice, btn) {
  if (selected !== null) return;
  selected = choice;
  btn.classList.add('selected');
  [...els.playerOptions.querySelectorAll('button')].forEach(item => item.disabled = true);
  socket.emit('player:answer', { code: roomCode, playerId, choice }, (res) => {
    els.sentStatus.textContent = res?.error || 'Respuesta registrada.';
  });
}

function renderReveal(result) {
  clearInterval(tick);
  els.correctText.textContent = result.correctText;
  const wasCorrect = selected === result.ans;
  els.personalResult.textContent = selected === null
    ? 'No alcanzaste a responder esta pregunta.'
    : wasCorrect ? 'Tu respuesta fue correcta.' : 'Tu respuesta fue incorrecta.';
  els.answerExplanation.textContent = result.explanation || '';
  
  els.reveal.classList.remove('reveal-correct', 'reveal-wrong');
  if (selected !== null) {
    if (wasCorrect) {
      els.reveal.classList.add('reveal-correct');
    } else {
      els.reveal.classList.add('reveal-wrong');
    }
  }
  show(els.reveal);
}

function renderFinal(result) {
  clearInterval(tick);
  els.playerFinal.innerHTML = result.leaderboard.map((p, index) => `<div class="rank">
    <strong>${index + 1}. ${escapeHtml(p.name)}</strong>
    <span>${p.score} pts</span>
  </div>`).join('');
  show(els.final);
}

function startTick(startsAt, endsAt) {
  clearInterval(tick);
  const paint = () => {
    const now = Date.now();
    const preparing = now < startsAt;
    const left = Math.max(0, Math.ceil(((preparing ? startsAt : endsAt) - now) / 1000));
    els.playerTimer.textContent = left;
    if (selected === null) {
      els.sentStatus.textContent = preparing ? 'Preparate. La pregunta inicia en unos segundos.' : '';
    }
    [...els.playerOptions.querySelectorAll('button')].forEach(btn => {
      if (selected === null) btn.disabled = preparing;
    });
    if (!preparing && left <= 3) {
      els.playerTimer.classList.add('urgent');
    } else {
      els.playerTimer.classList.remove('urgent');
    }
  };
  paint();
  tick = setInterval(paint, 250);
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;'
  }[char]));
}

els.nameInput.value = localStorage.getItem('diversidadTriviaName') || '';
els.joinBtn.addEventListener('click', joinRoom);
// keyup cubre teclados virtuales de Android e iOS que no siempre disparan keydown
els.nameInput.addEventListener('keyup', event => {
  if (event.key === 'Enter') joinRoom();
});

// Indicador de estado de conexion
socket.on('connect', () => {
  els.joinError.textContent = '';
  els.joinBtn.disabled = false;
});
socket.on('disconnect', () => {
  els.joinError.textContent = 'Conexion perdida. Verifica tu internet.';
});
socket.on('connect_error', () => {
  els.joinError.textContent = 'No se puede conectar al servidor. Verifica tu conexion a internet.';
});

socket.on('game:question', renderQuestion);
socket.on('game:reveal', renderReveal);
socket.on('game:finished', renderFinal);
socket.on('game:paused', () => show(els.waiting));
socket.on('game:lobby', () => show(els.waiting));
