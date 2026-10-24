const jwt = require('jsonwebtoken');

// Every token is pinned to HS256 and carries an issuer + audience, so a registration token
// can never be replayed as a login token (or the reverse) even though they share one key.
const ISSUER = 'technozion-api';
const ACCESS_AUDIENCE = 'tz-access';
const REGISTER_AUDIENCE = 'tz-register';
const ALGORITHMS = ['HS256'];

const sign = (payload, audience, expiresIn) =>
  jwt.sign(payload, process.env.jwt_key, { algorithm: 'HS256', issuer: ISSUER, audience, expiresIn });
const verify = (token, audience) =>
  jwt.verify(token, process.env.jwt_key, { algorithms: ALGORITHMS, issuer: ISSUER, audience });

const signAccessToken = (userId) => sign({ id: String(userId) }, ACCESS_AUDIENCE, '1h');
const verifyAccessToken = (token) => verify(token, ACCESS_AUDIENCE);

const signRegistrationToken = ({ email, name }) => sign({ email, name }, REGISTER_AUDIENCE, '2h');
const verifyRegistrationToken = (token) => {
  const decoded = verify(token, REGISTER_AUDIENCE);
  if (!decoded.email) throw new Error('Registration token has no email');
  return decoded;
};

module.exports = { signAccessToken, verifyAccessToken, signRegistrationToken, verifyRegistrationToken };
