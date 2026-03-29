const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const { chromium } = require('playwright');
const QRCode = require('qrcode');
const os = require('os');
const fs = require('fs');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { maxHttpBufferSize: 5e6 });

const PORT = 3000;
const W = 1280;
const H = 720;
const FPS = 30;
const STATE_FILE = path.join(__dirname, '.browser-state.json');

const COLORS = [
  '#6366f1','#8b5cf6','#ec4899','#f97316',
  '#10b981','#06b6d4','#eab308','#ef4444',
];

let playwrightBrowser = null;
let page = null;
let isLoading = false;
let participants = {};
let colorIndex = 0;
let currentUrl = 'https://www.google.com';
let currentTitle = 'Google';

function getLocalIP() {
  for (const ifaces of Object.values(os.networkInterfaces())) {
    for (const iface of ifaces) {
      if (iface.family === 'IPv4' && !iface.internal) return iface.address;
    }
  }
  return 'localhost';
}

function participantsList() {
  return Object.entries(participants).map(([id, p]) => ({ id, ...p }));
}

let browserCtx = null;

async function saveState() {
  if (!browserCtx) return;
  try {
    const state = await browserCtx.storageState();
    fs.writeFileSync(STATE_FILE, JSON.stringify(state));
  } catch (_) {}
}

async function startBrowser() {
  playwrightBrowser = await chromium.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
  });

  const hasState = fs.existsSync(STATE_FILE);
  if (hasState) console.log('  ♻️  Restoring saved session (cookies/logins)...');

  browserCtx = await playwrightBrowser.newContext({
    viewport: { width: W, height: H },
    userAgent:
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
    storageState: hasState ? STATE_FILE : undefined,
  });

  // Auto-save session state every 30s
  setInterval(saveState, 30_000);
  page = await browserCtx.newPage();

  page.on('framenavigated', async (frame) => {
    if (frame !== page.mainFrame()) return;
    currentUrl = page.url();
    try { currentTitle = await page.title(); } catch { currentTitle = currentUrl; }
    io.emit('page-info', { url: currentUrl, title: currentTitle });
  });
  page.on('load', () => { isLoading = false; io.emit('loading', false); });

  await page.goto('https://www.google.com');

  // Screenshot loop
  setInterval(async () => {
    if (!page) return;
    try {
      const buf = await page.screenshot({ type: 'jpeg', quality: 70 });
      io.emit('frame', buf.toString('base64'));
    } catch (_) {}
  }, Math.floor(1000 / FPS));

  console.log('✅ Headless browser started');
}

app.use(express.static(path.join(__dirname, 'public')));

app.get('/api/qr', async (_req, res) => {
  const url = `http://${getLocalIP()}:${PORT}`;
  const qr = await QRCode.toDataURL(url, {
    width: 256, margin: 1,
    color: { dark: '#818cf8', light: '#00000000' },
  });
  res.json({ qr, url });
});

io.on('connection', (socket) => {
  const color = COLORS[colorIndex++ % COLORS.length];
  socket.emit('welcome', { color });

  socket.on('join', ({ name }) => {
    participants[socket.id] = { name: (name || 'Guest').trim().slice(0, 24), color };
    socket.emit('session-state', { url: currentUrl, title: currentTitle, isLoading, participants: participantsList() });
    io.emit('participants-updated', participantsList());
    io.emit('notify', { msg: `${participants[socket.id].name} joined`, color });
  });

  // Navigation
  const navigateTo = async (url) => {
    if (!page) return;
    let u = url.trim();
    if (!u.startsWith('http://') && !u.startsWith('https://')) {
      u = u.includes('.') && !u.includes(' ') ? 'https://' + u : `https://www.google.com/search?q=${encodeURIComponent(u)}`;
    }
    isLoading = true; io.emit('loading', true);
    try { await page.goto(u, { waitUntil: 'domcontentloaded', timeout: 30000 }); }
    catch { isLoading = false; io.emit('loading', false); }
  };

  socket.on('navigate', ({ url }) => navigateTo(url));
  socket.on('nav-back', async () => { try { await page.goBack({ timeout: 10000 }); } catch (_) {} });
  socket.on('nav-forward', async () => { try { await page.goForward({ timeout: 10000 }); } catch (_) {} });
  socket.on('nav-reload', async () => {
    isLoading = true; io.emit('loading', true);
    try { await page.reload({ waitUntil: 'domcontentloaded', timeout: 30000 }); }
    catch { isLoading = false; io.emit('loading', false); }
  });

  // Mouse
  socket.on('mouse-move', ({ x, y }) => {
    const p = participants[socket.id]; if (!p) return;
    socket.broadcast.emit('cursor', { id: socket.id, name: p.name, color: p.color, x, y });
  });

  socket.on('mouse-event', async ({ type, x, y, button, deltaX, deltaY }) => {
    if (!page) return;
    const rx = Math.round(x * W), ry = Math.round(y * H);
    try {
      if (type === 'click') await page.mouse.click(rx, ry, { button: button || 'left' });
      else if (type === 'dblclick') await page.mouse.dblclick(rx, ry);
      else if (type === 'mousemove') await page.mouse.move(rx, ry);
      else if (type === 'wheel') { await page.mouse.move(rx, ry); await page.mouse.wheel(deltaX || 0, deltaY || 0); }
    } catch (_) {}
  });

  // Keyboard
  socket.on('keyboard', async ({ action, key, text }) => {
    if (!page) return;
    try {
      if (action === 'type' && text) await page.keyboard.type(text);
      else if (action === 'press' && key) await page.keyboard.press(key);
    } catch (_) {}
  });

  // Chat
  socket.on('chat', ({ message }) => {
    const p = participants[socket.id]; if (!p || !message.trim()) return;
    io.emit('chat-message', {
      name: p.name, color: p.color, message: message.trim().slice(0, 200),
      time: new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }),
    });
  });

  socket.on('disconnect', () => {
    const p = participants[socket.id];
    if (p) {
      io.emit('notify', { msg: `${p.name} left`, color: p.color });
      delete participants[socket.id];
      io.emit('participants-updated', participantsList());
      io.emit('cursor-remove', { id: socket.id });
    }
  });
});

async function main() {
  console.log('\n🚀 Starting Browser Together...\n');
  try { await startBrowser(); } catch (e) {
    console.error('❌ Failed to launch browser:', e.message);
    console.error('   Run: npx playwright install chromium');
    process.exit(1);
  }
  server.listen(PORT, '0.0.0.0', () => {
    const ip = getLocalIP();
    console.log(`\n  🌐 Browser Together is live!\n`);
    console.log(`  Local:    http://localhost:${PORT}`);
    console.log(`  Network:  http://${ip}:${PORT}`);
    console.log(`\n  Share the Network URL with your friends on WiFi!`);
    console.log(`  Press Ctrl+C to stop.\n`);
  });
}

// Save session on clean shutdown
process.on('SIGINT', async () => {
  console.log('\n  💾 Saving session state...');
  await saveState();
  console.log('  ✅ Session saved. Bye!');
  process.exit(0);
});

main().catch(console.error);
