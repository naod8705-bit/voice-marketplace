require('dotenv').config();
const path = require('path');
const express = require('express');
const cors = require('cors');
const http = require('http');
const { Server } = require('socket.io');
const jwt = require('jsonwebtoken');

const { SECRET } = require('./src/middleware/auth');
const creatorRoutes = require('./src/routes/creators');
const walletRoutes = require('./src/routes/wallet');
const voiceRoutes = require('./src/routes/voice');
const db = require('./src/db');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });
app.set('io', io);

app.use(cors());
app.use(express.json());
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));
app.use(express.static(path.join(__dirname, 'public')));

app.use('/api/creators', creatorRoutes);
app.use('/api/wallet', walletRoutes);
app.use('/api/voice', voiceRoutes);

app.get('/api/health', (req, res) => res.json({ ok: true }));

// Creator dashboard + auth pages
app.get('/dashboard', (req, res) => res.sendFile(path.join(__dirname, 'public/creator/dashboard.html')));
app.get('/register', (req, res) => res.sendFile(path.join(__dirname, 'public/creator/register.html')));
app.get('/login', (req, res) => res.sendFile(path.join(__dirname, 'public/creator/login.html')));

// Public viewer page: platform.com/:slug — kept last so it never shadows
// the routes above. We confirm the slug is real before rendering.
app.get('/:slug', async (req, res, next) => {
  const reserved = ['api', 'uploads', 'dashboard', 'register', 'login', 'favicon.ico'];
  if (reserved.includes(req.params.slug)) return next();
  try {
    const { rows } = await db.query('SELECT 1 FROM creators WHERE slug = $1', [req.params.slug.toLowerCase()]);
    if (!rows.length) return res.status(404).sendFile(path.join(__dirname, 'public/404.html'));
    res.sendFile(path.join(__dirname, 'public/viewer.html'));
  } catch (err) {
    next(err);
  }
});

// --- Socket.io rooms ---
// Two kinds of listeners per creator:
//  - "creator:<slug>"       public viewers watching the live queue/top bid
//  - "creator-dash:<slug>"  the authenticated creator's own dashboard
io.on('connection', (socket) => {
  socket.on('join:viewer', ({ slug }) => {
    if (slug) socket.join(`creator:${slug}`);
  });

  socket.on('join:dashboard', ({ token, slug }) => {
    try {
      const payload = jwt.verify(token, SECRET);
      if (payload.creatorId) socket.join(`creator-dash:${slug}`);
    } catch (err) {
      // Silently ignore — dashboard just won't get live updates.
    }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Voice marketplace listening on :${PORT}`));
