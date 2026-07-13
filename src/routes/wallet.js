const express = require('express');
const { v4: uuidv4, validate: isUuid } = require('uuid');
const db = require('../db');

const router = express.Router();

// MVP guardrail: this endpoint fabricates credits instead of charging a
// real card. Cap it so nobody mistakes it for a real top-up, and remove it
// entirely once a real payment processor (Stripe/PayPal/etc.) is wired in.
const DEMO_TOPUP_CAP = 5000;

router.post('/ensure', async (req, res) => {
  let { deviceId, displayName } = req.body || {};
  if (!deviceId || !isUuid(deviceId)) deviceId = uuidv4();

  const { rows } = await db.query(
    `INSERT INTO viewer_wallets (device_id, display_name)
     VALUES ($1, $2)
     ON CONFLICT (device_id) DO UPDATE SET
       display_name = COALESCE(EXCLUDED.display_name, viewer_wallets.display_name)
     RETURNING *`,
    [deviceId, displayName || null]
  );
  const w = rows[0];
  res.json({ deviceId: w.device_id, displayName: w.display_name, balanceCredits: w.balance_credits });
});

router.get('/:deviceId', async (req, res) => {
  const { rows } = await db.query('SELECT * FROM viewer_wallets WHERE device_id = $1', [req.params.deviceId]);
  if (!rows[0]) return res.status(404).json({ error: 'Wallet not found' });
  const w = rows[0];
  res.json({ deviceId: w.device_id, displayName: w.display_name, balanceCredits: w.balance_credits });
});

// DEMO ONLY. Simulates a credit purchase with no real payment processor.
router.post('/:deviceId/add-demo-credits', async (req, res) => {
  const amount = Math.floor(Number(req.body?.amount));
  if (!Number.isFinite(amount) || amount <= 0 || amount > DEMO_TOPUP_CAP) {
    return res.status(400).json({ error: `Amount must be between 1 and ${DEMO_TOPUP_CAP} demo credits` });
  }
  const { rows } = await db.query(
    `UPDATE viewer_wallets SET balance_credits = balance_credits + $2
     WHERE device_id = $1 RETURNING balance_credits`,
    [req.params.deviceId, amount]
  );
  if (!rows[0]) return res.status(404).json({ error: 'Wallet not found' });

  await db.query(
    `INSERT INTO transactions (actor_type, actor_id, type, amount_credits, reference)
     VALUES ('viewer', $1, 'purchase', $2, 'demo-topup')`,
    [req.params.deviceId, amount]
  );
  res.json({ balanceCredits: rows[0].balance_credits });
});

module.exports = router;
