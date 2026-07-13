const jwt = require('jsonwebtoken');

const SECRET = process.env.JWT_SECRET || 'dev-secret-change-me';

function requireCreator(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'Missing auth token' });

  try {
    const payload = jwt.verify(token, SECRET);
    req.creatorId = payload.creatorId;
    next();
  } catch (err) {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }
}

function signCreatorToken(creatorId) {
  return jwt.sign({ creatorId }, SECRET, { expiresIn: '30d' });
}

module.exports = { requireCreator, signCreatorToken, SECRET };
