const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { v4: uuidv4 } = require('uuid');
const db = require('../db');
const { requireCreator } = require('../middleware/auth');
const { getCreatorQueue, getPublicQueue, findPosition } = require('../queue');

const router = express.Router();

const MAX_DURATION_SECONDS = 15;
const CREATOR_SHARE_PERCENT = Number(process.env.CREATOR_SHARE_PERCENT || 70);

const uploadDir = path.join(__dirname, '..', '..', 'uploads');
fs.mkdirSync(uploadDir, { recursive: true });

const upload = multer({
  storage: multer.diskStorage({
    destination: uploadDir,
    filename: (req, file, cb) => cb(null, `${uuidv4()}${path.extname(file.originalname) || '.webm'}`)
  }),
  limits: { fileSize: 4 * 1024 * 1024 } // ~4MB is generous for a 15s compressed clip
});

async function broadcastQueue(io, creator) {
  const [creatorQueue, publicQueue] = await Promise.all([
    getCreatorQueue(creator.id),
    getPublicQueue(creator.id)
  ]);
  io.to(`creator-dash:${creator.slug}`).emit('queue:update', { queue: creatorQueue });
  io.to(`creator:${creator.slug}`).emit('queue:public-update', { queue: publicQueue });
}

async function getCreatorBySlug(slug) {
  const { rows } = await db.query('SELECT * FROM creators WHERE slug = $1', [slug.toLowerCase()]);
  return rows[0] || null;
}

// Public queue snapshot for the viewer page (positions + bids, no audio).
router.get('/queue/:slug', async (req, res) => {
  const creator = await getCreatorBySlug(req.params.slug);
  if (!creator) return res.status(404).json({ error: 'No creator with that link' });
  const queue = await getPublicQueue(creator.id);
  res.json({ queue, topBid: queue[0]?.bidCredits || 0 });
});

router.post('/:slug/submit', upload.single('audio'), async (req, res) => {
  const client = await db.pool.connect();
  try {
    const creator = await getCreatorBySlug(req.params.slug);
    if (!creator) return res.status(404).json({ error: 'No creator with that link' });

    const { deviceId, viewerName, bidCredits, durationSeconds } = req.body;
    const bid = Math.floor(Number(bidCredits));
    const duration = Number(durationSeconds);

    if (!req.file) return res.status(400).json({ error: 'No audio was uploaded' });
    if (!deviceId || !viewerName) return res.status(400).json({ error: 'deviceId and viewerName are required' });
    if (!Number.isFinite(bid) || bid <= 0) return res.status(400).json({ error: 'Bid must be a positive number of credits' });
    if (!Number.isFinite(duration) || duration <= 0 || duration > MAX_DURATION_SECONDS + 1) {
      return res.status(400).json({ error: `Voice messages must be ${MAX_DURATION_SECONDS} seconds or less` });
    }

    const blocked = await db.query('SELECT 1 FROM blocked_viewers WHERE creator_id = $1 AND device_id = $2', [
      creator.id,
      deviceId
    ]);
    if (blocked.rows.length) return res.status(403).json({ error: 'This creator has blocked you from sending messages' });

    await client.query('BEGIN');
    const wallet = await client.query('SELECT * FROM viewer_wallets WHERE device_id = $1 FOR UPDATE', [deviceId]);
    if (!wallet.rows[0]) throw Object.assign(new Error('Wallet not found'), { status: 404 });
    if (wallet.rows[0].balance_credits < bid) {
      throw Object.assign(new Error('Not enough credits for that bid'), { status: 400 });
    }

    await client.query('UPDATE viewer_wallets SET balance_credits = balance_credits - $2 WHERE device_id = $1', [
      deviceId,
      bid
    ]);
    const inserted = await client.query(
      `INSERT INTO voice_messages (creator_id, device_id, viewer_name, audio_path, duration_seconds, bid_credits)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
      [creator.id, deviceId, viewerName, req.file.filename, duration, bid]
    );
    await client.query(
      `INSERT INTO transactions (actor_type, actor_id, type, amount_credits, reference)
       VALUES ('viewer', $1, 'hold', $2, $3)`,
      [deviceId, bid, String(inserted.rows[0].id)]
    );
    await client.query('COMMIT');

    const io = req.app.get('io');
    await broadcastQueue(io, creator);
    io.to(`creator-dash:${creator.slug}`).emit('queue:new-message', { id: inserted.rows[0].id });

    const queue = await getCreatorQueue(creator.id);
    res.json({ id: inserted.rows[0].id, position: findPosition(queue.map((q) => ({ id: q.id })), inserted.rows[0].id) });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    fs.unlink(req.file?.path || '', () => {});
    console.error(err);
    res.status(err.status || 500).json({ error: err.status ? err.message : 'Could not submit voice message' });
  } finally {
    client.release();
  }
});

router.post('/:id/raise-bid', async (req, res) => {
  const client = await db.pool.connect();
  try {
    const { deviceId, newBid } = req.body || {};
    const bid = Math.floor(Number(newBid));
    await client.query('BEGIN');

    const msgRes = await client.query('SELECT * FROM voice_messages WHERE id = $1 FOR UPDATE', [req.params.id]);
    const msg = msgRes.rows[0];
    if (!msg) throw Object.assign(new Error('Message not found'), { status: 404 });
    if (msg.device_id !== deviceId) throw Object.assign(new Error('Not your message'), { status: 403 });
    if (msg.status !== 'pending') throw Object.assign(new Error('That message already left the queue'), { status: 409 });
    if (!Number.isFinite(bid) || bid <= msg.bid_credits) {
      throw Object.assign(new Error('New bid must be higher than the current bid'), { status: 400 });
    }

    const extra = bid - msg.bid_credits;
    const wallet = await client.query('SELECT * FROM viewer_wallets WHERE device_id = $1 FOR UPDATE', [deviceId]);
    if (!wallet.rows[0] || wallet.rows[0].balance_credits < extra) {
      throw Object.assign(new Error('Not enough credits to raise this bid'), { status: 400 });
    }

    await client.query('UPDATE viewer_wallets SET balance_credits = balance_credits - $2 WHERE device_id = $1', [
      deviceId,
      extra
    ]);
    await client.query('UPDATE voice_messages SET bid_credits = $2 WHERE id = $1', [req.params.id, bid]);
    await client.query(
      `INSERT INTO transactions (actor_type, actor_id, type, amount_credits, reference)
       VALUES ('viewer', $1, 'hold', $2, $3)`,
      [deviceId, extra, req.params.id]
    );
    await client.query('COMMIT');

    const creator = await db.query('SELECT * FROM creators WHERE id = $1', [msg.creator_id]);
    const io = req.app.get('io');
    await broadcastQueue(io, creator.rows[0]);
    res.json({ ok: true, bidCredits: bid });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    res.status(err.status || 500).json({ error: err.status ? err.message : 'Could not raise bid' });
  } finally {
    client.release();
  }
});

async function resolveMessage(req, res, status, { refund, block }) {
  const client = await db.pool.connect();
  try {
    await client.query('BEGIN');
    const msgRes = await client.query(
      `SELECT * FROM voice_messages WHERE id = $1 AND creator_id = $2 FOR UPDATE`,
      [req.params.id, req.creatorId]
    );
    const msg = msgRes.rows[0];
    if (!msg) throw Object.assign(new Error('Message not found'), { status: 404 });
    if (msg.status !== 'pending') throw Object.assign(new Error('Message already resolved'), { status: 409 });

    await client.query('UPDATE voice_messages SET status = $2, played_at = now() WHERE id = $1', [msg.id, status]);

    if (refund) {
      await client.query('UPDATE viewer_wallets SET balance_credits = balance_credits + $2 WHERE device_id = $1', [
        msg.device_id,
        msg.bid_credits
      ]);
      await client.query(
        `INSERT INTO transactions (actor_type, actor_id, type, amount_credits, reference)
         VALUES ('viewer', $1, 'refund', $2, $3)`,
        [msg.device_id, msg.bid_credits, String(msg.id)]
      );
    } else {
      // Heard: release the held credits, split between creator and platform.
      const creatorShare = Math.round((msg.bid_credits * CREATOR_SHARE_PERCENT) / 100);
      const platformShare = msg.bid_credits - creatorShare;
      await client.query('UPDATE creators SET balance_credits = balance_credits + $2 WHERE id = $1', [
        req.creatorId,
        creatorShare
      ]);
      await client.query(
        `INSERT INTO transactions (actor_type, actor_id, type, amount_credits, reference)
         VALUES ('creator', $1, 'earn', $2, $3)`,
        [req.creatorId, creatorShare, String(msg.id)]
      );
      await client.query(
        `INSERT INTO transactions (actor_type, actor_id, type, amount_credits, reference)
         VALUES ('platform', 'platform', 'fee', $1, $2)`,
        [platformShare, String(msg.id)]
      );
    }

    if (block) {
      await client.query(
        `INSERT INTO blocked_viewers (creator_id, device_id) VALUES ($1, $2)
         ON CONFLICT DO NOTHING`,
        [req.creatorId, msg.device_id]
      );
    }

    await client.query('COMMIT');
    return msg;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

router.post('/:id/play', requireCreator, async (req, res) => {
  try {
    const msg = await resolveMessage(req, res, 'played', { refund: false, block: false });
    const creator = await db.query('SELECT * FROM creators WHERE id = $1', [req.creatorId]);
    const io = req.app.get('io');
    await broadcastQueue(io, creator.rows[0]);
    res.json({ ok: true, audioUrl: `/uploads/${msg.audio_path}` });
  } catch (err) {
    console.error(err);
    res.status(err.status || 500).json({ error: err.status ? err.message : 'Could not mark as played' });
  }
});

router.post('/:id/skip', requireCreator, async (req, res) => {
  try {
    await resolveMessage(req, res, 'skipped', { refund: true, block: false });
    const creator = await db.query('SELECT * FROM creators WHERE id = $1', [req.creatorId]);
    await broadcastQueue(req.app.get('io'), creator.rows[0]);
    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(err.status || 500).json({ error: err.status ? err.message : 'Could not skip message' });
  }
});

router.post('/:id/block', requireCreator, async (req, res) => {
  try {
    await resolveMessage(req, res, 'blocked', { refund: true, block: true });
    const creator = await db.query('SELECT * FROM creators WHERE id = $1', [req.creatorId]);
    await broadcastQueue(req.app.get('io'), creator.rows[0]);
    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(err.status || 500).json({ error: err.status ? err.message : 'Could not block viewer' });
  }
});

module.exports = router;
