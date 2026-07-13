const db = require('./db');

// Priority order: highest bid first, ties broken by whoever joined first.
const QUEUE_ORDER_SQL = 'ORDER BY bid_credits DESC, created_at ASC';

async function getCreatorQueue(creatorId) {
  const { rows } = await db.query(
    `SELECT id, viewer_name, audio_path, duration_seconds, bid_credits, status, created_at
     FROM voice_messages
     WHERE creator_id = $1 AND status = 'pending'
     ${QUEUE_ORDER_SQL}`,
    [creatorId]
  );
  return rows;
}

// Public-facing view for the viewer page: no audio paths, no other viewers'
// names beyond what's needed to show competition.
async function getPublicQueue(creatorId) {
  const rows = await getCreatorQueue(creatorId);
  return rows.map((row, index) => ({
    position: index + 1,
    bidCredits: row.bid_credits,
    durationSeconds: Number(row.duration_seconds)
  }));
}

function findPosition(queue, messageId) {
  const idx = queue.findIndex((m) => m.id === messageId);
  return idx === -1 ? null : idx + 1;
}

module.exports = { getCreatorQueue, getPublicQueue, findPosition };
