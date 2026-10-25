const test = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');

process.env.jwt_key = 'test-key-test-key-test-key';
const { requireGoogleRegistration } = require('../middleware/googleRegistration');
const { signAccessToken, signRegistrationToken } = require('../utils/tokens');

const response = () => ({ statusCode: 200, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; return this; } });
const run = (body) => {
  const req = { body };
  const res = response();
  let called = false;
  requireGoogleRegistration(req, res, () => { called = true; });
  return { req, res, called };
};

test('rejects registration without a Google token', () => {
  const { res, called } = run({ email: 'a@b.com' });
  assert.equal(called, false);
  assert.equal(res.statusCode, 401);
  assert.equal(res.body.code, 'GOOGLE_AUTH_REQUIRED');
});

test('rejects a login-style token or a forged token', () => {
  assert.equal(run({ registrationToken: signAccessToken('abc') }).called, false);
  const forged = jwt.sign({ email: 'x@y.com' }, 'other-key', { algorithm: 'HS256', issuer: 'technozion-api', audience: 'tz-register' });
  assert.equal(run({ registrationToken: forged }).called, false);
  const noAlg = jwt.sign({ email: 'x@y.com' }, '', { algorithm: 'none', issuer: 'technozion-api', audience: 'tz-register' });
  assert.equal(run({ registrationToken: noAlg }).called, false);
  const noAudience = jwt.sign({ email: 'x@y.com', purpose: 'tz-register' }, process.env.jwt_key);
  assert.equal(run({ registrationToken: noAudience }).called, false);
});

test('verified email and name override whatever the body claims', () => {
  const token = signRegistrationToken({ email: 'real@nitw.ac.in', name: 'Real Name' });
  const { req, called } = run({ registrationToken: token, email: 'fake@nitw.ac.in', name: 'Fake' });
  assert.equal(called, true);
  assert.equal(req.body.email, 'real@nitw.ac.in');
  assert.equal(req.body.name, 'Real Name');
  assert.equal(req.body.registrationToken, undefined);
});
