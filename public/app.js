/* ─── Browser Together · Client App ─── */

const socket = io();

// ── State ──────────────────────────────────────────
let myColor = '#6366f1';
let myName = '';
let myId = null;
let cursors = {};       // { id: DOMElement }
let sidebarOpen = true;
let selfCursorEl = null;

// ── Elements ──────────────────────────────────────
const joinModal     = document.getElementById('join-modal');
const app           = document.getElementById('app');
const nameInput     = document.getElementById('name-input');
const joinBtn       = document.getElementById('join-btn');
const colorDot      = document.getElementById('cursor-preview');

const canvas        = document.getElementById('browser-canvas');
const ctx           = canvas.getContext('2d');
const cursorsLayer  = document.getElementById('cursors');
const loadOverlay   = document.getElementById('loading-overlay');
const canvasHint    = document.getElementById('canvas-hint');
const canvasWrap    = document.getElementById('canvas-wrap');

const urlInput      = document.getElementById('url-input');
const btnBack       = document.getElementById('btn-back');
const btnForward    = document.getElementById('btn-forward');
const btnReload     = document.getElementById('btn-reload');
const progressBar   = document.getElementById('progress-bar');

const sidebar       = document.getElementById('sidebar');
const btnSidebar    = document.getElementById('btn-sidebar');
const btnCloseSidebar = document.getElementById('btn-close-sidebar');
const participantsList = document.getElementById('participants-list');
const onlineCount   = document.getElementById('online-count');

const chatLog       = document.getElementById('chat-messages');
const chatInput     = document.getElementById('chat-input');
const btnSend       = document.getElementById('btn-send');

const btnQr         = document.getElementById('btn-qr');
const qrModal       = document.getElementById('qr-modal');
const btnCloseQr    = document.getElementById('btn-close-qr');
const qrImage       = document.getElementById('qr-image');
const qrUrlText     = document.getElementById('qr-url-text');
const btnCopy       = document.getElementById('btn-copy');
const badgeOnline   = document.getElementById('badge-online');
const notifs        = document.getElementById('notifications');

// ── Join Flow ─────────────────────────────────────
nameInput.addEventListener('input', () => {
  joinBtn.disabled = nameInput.value.trim().length < 1;
});
nameInput.addEventListener('keydown', e => { if (e.key === 'Enter') joinBtn.click(); });

joinBtn.addEventListener('click', () => {
  myName = nameInput.value.trim();
  joinModal.classList.remove('active');
  joinModal.classList.add('hidden');
  app.classList.remove('hidden');
  app.classList.add('active');
  socket.emit('join', { name: myName });
  initSelfCursor();
});

// ── Socket: Welcome (color assignment) ───────────
socket.on('welcome', ({ color }) => {
  myColor = color;
  colorDot.style.background = color;
  // Update self-cursor color if already created
  if (selfCursorEl) {
    selfCursorEl.querySelector('.cursor-dot').style.background = color;
    selfCursorEl.querySelector('.cursor-label').style.background = color;
  }
});

socket.on('connect', () => { myId = socket.id; });

// ── Self-Cursor (visible on your own canvas) ──────
function initSelfCursor() {
  selfCursorEl = document.createElement('div');
  selfCursorEl.className = 'cursor-el';
  selfCursorEl.style.display = 'none';
  selfCursorEl.style.zIndex = '10';
  selfCursorEl.innerHTML = `
    <div class="cursor-dot" style="background:${myColor}"></div>
    <div class="cursor-label" style="background:${myColor}">You</div>
  `;
  cursorsLayer.appendChild(selfCursorEl);
}

// ── Socket: Session State ─────────────────────────
socket.on('session-state', ({ url, title, isLoading, participants }) => {
  urlInput.value = url;
  document.title = `${title} · Browser Together`;
  setLoading(isLoading);
  renderParticipants(participants);
});

// ── Socket: Frame Streaming ───────────────────────
const img = new Image();
img.onload = () => ctx.drawImage(img, 0, 0);

socket.on('frame', (base64) => {
  img.src = 'data:image/jpeg;base64,' + base64;
});

// ── Socket: Page Info ─────────────────────────────
socket.on('page-info', ({ url, title }) => {
  urlInput.value = url;
  document.title = `${title} · Browser Together`;
});

// ── Socket: Loading ───────────────────────────────
socket.on('loading', (state) => setLoading(state));

function setLoading(state) {
  loadOverlay.classList.toggle('hidden', !state);
  progressBar.classList.toggle('loading', state);
}

// ── Socket: Participants ──────────────────────────
socket.on('participants-updated', (list) => renderParticipants(list));

function renderParticipants(list) {
  onlineCount.textContent = list.length;
  participantsList.innerHTML = '';
  list.forEach(p => {
    const el = document.createElement('div');
    el.className = 'participant-item';
    const isYou = p.id === myId;
    el.innerHTML = `
      <span class="p-dot" style="background:${p.color}"></span>
      <span class="p-name">${escHtml(p.name)}</span>
      ${isYou ? '<span class="p-you">You</span>' : ''}
    `;
    participantsList.appendChild(el);
  });
}

// ── Socket: Cursors ───────────────────────────────
socket.on('cursor', ({ id, name, color, x, y }) => {
  let el = cursors[id];
  if (!el) {
    el = document.createElement('div');
    el.className = 'cursor-el';
    el.innerHTML = `
      <div class="cursor-dot" style="background:${color}"></div>
      <div class="cursor-label" style="background:${color}">${escHtml(name)}</div>
    `;
    cursorsLayer.appendChild(el);
    cursors[id] = el;
  }
  const rect = canvas.getBoundingClientRect();
  el.style.left = (x * rect.width) + 'px';
  el.style.top  = (y * rect.height) + 'px';
});

socket.on('cursor-remove', ({ id }) => {
  if (cursors[id]) { cursors[id].remove(); delete cursors[id]; }
});

// ── Socket: Notifications ─────────────────────────
socket.on('notify', ({ msg, color }) => showNotif(msg, color));

function showNotif(msg, color) {
  const el = document.createElement('div');
  el.className = 'notif';
  el.innerHTML = `<span style="color:${color};font-weight:600;margin-right:6px">●</span>${escHtml(msg)}`;
  notifs.appendChild(el);
  setTimeout(() => {
    el.classList.add('out');
    el.addEventListener('animationend', () => el.remove());
  }, 3500);
}

// ── Socket: Chat ──────────────────────────────────
socket.on('chat-message', ({ name, color, message, time }) => {
  const isEmpty = chatLog.querySelector('.chat-empty');
  if (isEmpty) isEmpty.remove();

  const el = document.createElement('div');
  el.className = 'chat-msg';
  el.innerHTML = `
    <div class="chat-meta">
      <span class="chat-name" style="color:${color}">${escHtml(name)}</span>
      <span class="chat-time">${time}</span>
    </div>
    <div class="chat-text">${escHtml(message)}</div>
  `;
  chatLog.appendChild(el);
  chatLog.scrollTop = chatLog.scrollHeight;
});

// ── Navigation Controls ───────────────────────────
btnBack.addEventListener('click', () => socket.emit('nav-back'));
btnForward.addEventListener('click', () => socket.emit('nav-forward'));
btnReload.addEventListener('click', () => socket.emit('nav-reload'));

urlInput.addEventListener('keydown', e => {
  if (e.key === 'Enter') {
    socket.emit('navigate', { url: urlInput.value });
    canvas.focus();
  }
});

// ── Canvas: Mouse ─────────────────────────────────
function canvasCoords(e) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: (e.clientX - rect.left) / rect.width,
    y: (e.clientY - rect.top) / rect.height,
  };
}

canvas.addEventListener('click', (e) => {
  canvasHint.classList.add('gone');
  canvas.focus();
  const c = canvasCoords(e);
  socket.emit('mouse-event', { type: 'click', ...c, button: 'left' });
});

canvas.addEventListener('contextmenu', (e) => {
  e.preventDefault();
  const c = canvasCoords(e);
  socket.emit('mouse-event', { type: 'click', ...c, button: 'right' });
});

canvas.addEventListener('dblclick', (e) => {
  const c = canvasCoords(e);
  socket.emit('mouse-event', { type: 'dblclick', ...c });
});

canvas.addEventListener('mousemove', (e) => {
  const rect = canvas.getBoundingClientRect();
  // Update self-cursor position
  if (selfCursorEl) {
    selfCursorEl.style.display = 'flex';
    selfCursorEl.style.left = (e.clientX - rect.left) + 'px';
    selfCursorEl.style.top  = (e.clientY - rect.top)  + 'px';
  }
  const c = canvasCoords(e);
  socket.emit('mouse-move', c);
  socket.emit('mouse-event', { type: 'mousemove', ...c });
});

canvas.addEventListener('mouseleave', () => {
  if (selfCursorEl) selfCursorEl.style.display = 'none';
});

canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  const c = canvasCoords(e);
  socket.emit('mouse-event', { type: 'wheel', ...c, deltaX: e.deltaX, deltaY: e.deltaY });
}, { passive: false });

// ── Canvas: Touch (mobile) ───────────────────────
let lastTouch = null;
canvas.addEventListener('touchstart', (e) => {
  e.preventDefault();
  const t = e.touches[0];
  lastTouch = t;
  const c = canvasCoords(t);
  socket.emit('mouse-event', { type: 'click', ...c, button: 'left' });
  canvasHint.classList.add('gone');
}, { passive: false });

canvas.addEventListener('touchmove', (e) => {
  e.preventDefault();
  const t = e.touches[0];
  const c = canvasCoords(t);
  socket.emit('mouse-move', c);
  if (lastTouch) {
    const dy = t.clientY - lastTouch.clientY;
    socket.emit('mouse-event', { type: 'wheel', ...c, deltaX: 0, deltaY: -dy * 2 });
  }
  lastTouch = t;
}, { passive: false });

// ── Canvas: Keyboard ─────────────────────────────
// Key names that need special Playwright handling
const SPECIAL_KEYS = new Set([
  'Enter','Backspace','Delete','Tab','Escape','ArrowUp','ArrowDown','ArrowLeft','ArrowRight',
  'Home','End','PageUp','PageDown','F1','F2','F3','F4','F5','F6','F7','F8','F9','F10','F11','F12',
]);

canvas.addEventListener('keydown', (e) => {
  // Don't capture if a text field in our UI is focused
  if (document.activeElement !== canvas) return;
  e.preventDefault();
  e.stopPropagation();

  const key = e.key;
  if (key.length === 1 && !e.ctrlKey && !e.altKey && !e.metaKey) {
    socket.emit('keyboard', { action: 'type', text: key });
  } else if (SPECIAL_KEYS.has(key)) {
    let combo = '';
    if (e.ctrlKey) combo += 'Control+';
    if (e.altKey) combo += 'Alt+';
    if (e.shiftKey) combo += 'Shift+';
    if (e.metaKey) combo += 'Meta+';
    combo += key;
    socket.emit('keyboard', { action: 'press', key: combo });
  } else if (e.ctrlKey || e.altKey || e.metaKey) {
    let combo = '';
    if (e.ctrlKey) combo += 'Control+';
    if (e.altKey) combo += 'Alt+';
    if (e.shiftKey && key.length > 1) combo += 'Shift+';
    if (e.metaKey) combo += 'Meta+';
    combo += key;
    socket.emit('keyboard', { action: 'press', key: combo });
  }
});

// ── Sidebar ───────────────────────────────────────
btnSidebar.addEventListener('click', () => toggleSidebar());
btnCloseSidebar.addEventListener('click', () => toggleSidebar(false));

function toggleSidebar(force) {
  const open = force !== undefined ? force : sidebar.classList.contains('collapsed');
  sidebar.classList.toggle('collapsed', !open);
  sidebarOpen = open;
}

// ── Chat ──────────────────────────────────────────
function sendChat() {
  const msg = chatInput.value.trim();
  if (!msg) return;
  socket.emit('chat', { message: msg });
  chatInput.value = '';
}
btnSend.addEventListener('click', sendChat);
chatInput.addEventListener('keydown', e => { if (e.key === 'Enter') sendChat(); });

// ── QR Modal ─────────────────────────────────────
btnQr.addEventListener('click', async () => {
  qrModal.classList.remove('hidden');
  qrModal.classList.add('active');
  if (!qrImage.src || qrImage.src === window.location.href) {
    const res = await fetch('/api/qr');
    const { qr, url } = await res.json();
    qrImage.src = qr;
    qrUrlText.textContent = url;
  }
});

btnCloseQr.addEventListener('click', () => {
  qrModal.classList.remove('active');
  qrModal.classList.add('hidden');
});
qrModal.addEventListener('click', (e) => {
  if (e.target === qrModal) {
    qrModal.classList.remove('active');
    qrModal.classList.add('hidden');
  }
});

btnCopy.addEventListener('click', () => {
  navigator.clipboard.writeText(qrUrlText.textContent).then(() => {
    btnCopy.textContent = 'Copied!';
    setTimeout(() => (btnCopy.textContent = 'Copy'), 1800);
  });
});

// ── Utility ──────────────────────────────────────
function escHtml(s) {
  return String(s)
    .replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
    .replace(/"/g,'&quot;').replace(/'/g,'&#39;');
}
