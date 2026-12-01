const { createHash, createHmac, timingSafeEqual } = require('crypto');
const hashResetToken = token => createHash('sha256').update(token).digest('hex');
const hashOtp = (token, otp) => createHmac('sha256', process.env.JWT_REFRESH_SECRET).update(`${hashResetToken(token)}:${String(otp)}`).digest('hex');
function verifyOtp(token, otp, stored) {
  if (typeof stored !== 'string' || !/^[a-f0-9]{64}$/.test(stored) || !/^\d{6}$/.test(String(otp))) return false;
  return timingSafeEqual(Buffer.from(stored, 'hex'), Buffer.from(hashOtp(token, otp), 'hex'));
}
module.exports = { hashResetToken, hashOtp, verifyOtp };
