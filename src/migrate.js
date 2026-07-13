require('dotenv').config();
const fs = require('fs');
const path = require('path');
const { pool } = require('./db');

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// On a fresh Railway deploy the Postgres plugin can take a few seconds
// longer to accept connections than the app takes to boot, so retry a
// handful of times instead of crashing on the first attempt.
async function migrate(attempt = 1) {
  const sql = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
  try {
    console.log(`Applying schema (attempt ${attempt})...`);
    await pool.query(sql);
    console.log('Done. Tables are ready.');
    await pool.end();
  } catch (err) {
    if (attempt >= 5) throw err;
    console.log(`Database not ready yet (${err.code || err.message}), retrying in 3s...`);
    await wait(3000);
    return migrate(attempt + 1);
  }
}

migrate().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});
