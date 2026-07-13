const express = require('express');
const bcrypt = require('bcryptjs');
const db = require('../db');
const { requireCreator, signCreatorToken } = require('../middleware/auth');
const { getCreatorQueue } = require('../queue');

const router = express.Router();
const SLUG_RE = /^[a-z0-9_-]{3,30}$/;

function publicCreator(row) {
  return {
    id: row.id,
    slug: row.slug,
    displayName: row.display_name,
    isLive: row.is_live,
    autoPlay: row.auto_play,
    balanceCredits: row.balance_credits
  };
}

router.post('/register', async (req, res) => {
  const { slug, displayName, email, password } = req.body || {};
  if (!slug || !displayName || !email || !password) {
    return res.status(400).json({ error: 'slug, displayName, email and password are all required' });
  }
  const cleanSlug = String(slug).toLowerCase().trim();
  if (!SLUG_RE.test(cleanSlug)) {
    return res.status(400).json({ error: 'Link name must be 3-30 characters: letters, numbers, - or _' });
  }
  if (String(password).length < 8) {
    return res.status(400).json({ error: 'Password must be at least 8 characters' });
  }

  try {
    const hash = await bcrypt.hash(password, 10);
    const { rows } = await db.query(
      `INSERT INTO creators (slug, display_name, email, password_hash)
       VALUES ($1, $2, $3, $4) RETURNING *`,
      [cleanSlug, displayName, String(email).toLowerCase().trim(), hash]
    );
    const creator = rows[0];
    res.json({ token: signCreatorToken(creator.id), creator: publicCreator(creator) });
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ error: 'That link name or email is already taken' });
    }
    console.error(err);
    res.status(500).json({ error: 'Could not create account' });
  }
});

router.post('/login', async (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) return res.status(400).json({ error: 'Email and password are required' });

  const { rows } = await db.query('SELECT * FROM creators WHERE email = $1', [String(email).toLowerCase().trim()]);
  const creator = rows[0];
  if (!creator || !(await bcrypt.compare(password, creator.password_hash))) {
    return res.status(401).json({ error: 'Incorrect email or password' });
  }
  res.json({ token: signCreatorToken(creator.id), creator: publicCreator(creator) });
});

router.get('/me', requireCreator, async (req, res) => {
  const { rows } = await db.query('SELECT * FROM creators WHERE id = $1', [req.creatorId]);
  if (!rows[0]) return res.status(404).json({ error: 'Creator not found' });
  res.json({ creator: publicCreator(rows[0]) });
});

router.patch('/me', requireCreator, async (req, res) => {
  const { autoPlay, isLive } = req.body || {};
  const { rows } = await db.query(
    `UPDATE creators SET
       auto_play = COALESCE($2, auto_play),
       is_live = COALESCE($3, is_live)
     WHERE id = $1 RETURNING *`,
    [req.creatorId, typeof autoPlay === 'boolean' ? autoPlay : null, typeof isLive === 'boolean' ? isLive : null]
  );
  const creator = rows[0];
  req.app.get('io').to(`creator:${creator.slug}`).emit('creator:status', {
    isLive: creator.is_live
  });
  res.json({ creator: publicCreator(creator) });
});

router.get('/by-slug/:slug', async (req, res) => {
  const { rows } = await db.query('SELECT * FROM creators WHERE slug = $1', [req.params.slug.toLowerCase()]);
  if (!rows[0]) return res.status(404).json({ error: 'No creator with that link' });
  const c = rows[0];
  res.json({ slug: c.slug, displayName: c.display_name, isLive: c.is_live });
});

router.get('/me/queue', requireCreator, async (req, res) => {
  const queue = await getCreatorQueue(req.creatorId);
  res.json({ queue });
});

router.get('/me/blocked', requireCreator, async (req, res) => {
  const { rows } = await db.query(
    `SELECT b.device_id, w.display_name, b.created_at
     FROM blocked_viewers b JOIN viewer_wallets w ON w.device_id = b.device_id
     WHERE b.creator_id = $1 ORDER BY b.created_at DESC`,
    [req.creatorId]
  );
  res.json({ blocked: rows });
});

router.delete('/me/blocked/:deviceId', requireCreator, async (req, res) => {
  await db.query('DELETE FROM blocked_viewers WHERE creator_id = $1 AND device_id = $2', [
    req.creatorId,
    req.params.deviceId
  ]);
  res.json({ ok: true });
});

module.exports = router;
