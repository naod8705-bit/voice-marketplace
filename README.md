# Voice Attention Marketplace — MVP

"Pay to be heard." Viewers record a short voice message for a livestream
creator and bid credits for priority. The creator only earns when they
actually press play (or, in auto-play mode, when their queue auto-advances
to it). If a message is skipped or the viewer is blocked, the credits are
refunded in full.

This is the **MVP scope**, matching what was asked for first: creators can
register, get a link, and manage a live queue; viewers can record, bid, and
compete for position. **Credits are simulated** — there is no real payment
processor wired in yet. See "Going from MVP to real money" below before you
take real payments.

## What's included

- Creator accounts (register/login), each with a unique link `/yourname`
- Priority queue ordered by bid (ties broken by whoever joined first)
- Live bidding — viewers can raise their bid to retake the top spot
- Manual mode (creator taps Play/Skip/Block) and Auto-play mode
  (dashboard auto-advances through the queue)
- Simulated wallets: a "+credits" button on the viewer page fakes a top-up
  so you can test the experience without a payment processor
- Full transaction ledger (every hold/refund/earn/fee is logged)
- Real-time updates via Socket.io on both the viewer page and dashboard

## Project structure

```
server.js              Express app, Socket.io rooms, routing
src/schema.sql          Postgres schema
src/db.js               Postgres connection pool
src/migrate.js          Run this once to create tables
src/queue.js            Shared priority-queue queries
src/middleware/auth.js  JWT auth for creators
src/routes/creators.js  Register/login/dashboard/queue-control endpoints
src/routes/wallet.js    Viewer wallet + simulated credit top-ups
src/routes/voice.js     Submit/bid/play/skip/block + payout logic
public/                 Viewer page, creator dashboard, landing page
uploads/                Voice clips land here (see storage note below)
```

## Run it locally

You'll need Node 18+ and a Postgres database.

```bash
npm install
cp .env.example .env        # fill in DATABASE_URL and JWT_SECRET
npm run migrate             # creates tables
npm start                   # http://localhost:3000
```

Register a creator at `/register`, then open `/yourslug` in another tab (or
your phone) to try the viewer flow.

## Deploying to Railway

1. Push this project to a GitHub repo.
2. In Railway: **New Project → Deploy from GitHub repo**, pick the repo.
3. Add a **PostgreSQL** plugin to the project — Railway sets `DATABASE_URL`
   for you automatically.
4. In your service's **Variables**, add:
   - `JWT_SECRET` — generate one with `openssl rand -hex 32`
   - `CREATOR_SHARE_PERCENT` — optional, defaults to `70`
5. Railway will run `npm install` and `npm start` automatically (it reads
   `package.json`). The tables are created automatically on first boot —
   `npm start` runs the migration before starting the server, so there's
   no manual step here.
6. Your app will be live at the Railway-provided URL. Point your own domain
   at it later if you want clean `platform.com/creatorname` links.

**Note on the `uploads/` folder:** Railway's filesystem is ephemeral —
files can disappear on redeploy. That's fine for early testing, but before
real users rely on it, move voice clips to object storage (e.g. Cloudflare
R2, AWS S3, Backblaze B2) instead of local disk. The multer config in
`src/routes/voice.js` is the only place that needs to change.

## Going from MVP to real money

The product brief also describes a full payment stack: real card/Apple
Pay/PayPal/Telebirr purchases, and creator payouts settled through crypto
(USDT, custodial wallets) or bank transfer. That's a meaningfully bigger
lift than the MVP, for two reasons:

1. **It's a different engineering project.** Real payment collection means
   integrating Stripe/PayPal/etc. properly (webhooks, idempotency, refund
   handling). Real payouts — especially anything routed through a custodial
   crypto wallet on the creator's behalf — mean you're holding and moving
   other people's money, which is exactly the part of this system where
   bugs are most expensive.
2. **It's a regulatory question, not just a technical one.** In most
   countries, a platform that collects money from one group of users and
   later pays out to another group (i.e. what "viewer buys credits → creator
   withdraws cash/crypto" actually is) can trigger money-transmitter /
   payment-institution / virtual-asset-service-provider licensing
   requirements, plus KYC/AML obligations on payouts. This is true whether
   the settlement rail is a bank or crypto. It's worth a short conversation
   with a lawyer who covers fintech/payments in the countries you plan to
   operate in — before you connect real payment rails — so you pick a
   structure (e.g. partnering with an existing licensed payout provider
   like Stripe Connect, rather than custodying funds yourself) that doesn't
   require you to become a licensed money transmitter on day one.

When you're ready for that step, the ledger (`transactions` table) and
wallet split logic in `src/routes/voice.js` are already structured so a
real processor can slot in underneath them — `add-demo-credits` becomes a
Stripe/PayPal webhook handler, and creator withdrawals become calls to
whatever payout provider you choose.

## Safety features not yet built

The brief also calls for AI moderation, profanity/spam detection, and a
report flow. The MVP ships with manual block (creator can block a device id
after hearing a bad message) and a hard per-clip duration cap, but nothing
automated yet. Worth adding before opening this up publicly.
