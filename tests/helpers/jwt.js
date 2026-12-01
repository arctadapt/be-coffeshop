const { findActiveUserSession, createSession } = require('../../utils/authSession');
const { signAccessToken, signRefreshToken, signResetToken } = require('../../utils/authToken');
const sessions = new Map();
async function getSession(user) {
  if (!sessions.has(user.id)) {
    const account = await findActiveUserSession(user.id);
    const { session, scope } = await createSession(account);
    sessions.set(user.id, { id: session.id, payload: { id: user.id, ...scope } });
  }
  return sessions.get(user.id);
}
module.exports = {
  async generateAccessToken(user) { const s = await getSession(user); return signAccessToken(s.payload, s.id); },
  async generateRefreshToken(user) { const s = await getSession(user); return signRefreshToken(s.payload, s.id); },
  generateResetToken: signResetToken,
};
