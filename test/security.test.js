const test = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');

process.env.jwt_key = 'test-key-test-key-test-key-test-key';
const { isOurCloudinaryUrl } = require('../middleware/registrationChecks');
const { signAccessToken, verifyAccessToken, signRegistrationToken, verifyRegistrationToken } = require('../utils/tokens');

const ok = 'https://res.cloudinary.com/dpjrslhwg/image/upload/v1712345678/abc_123.jpg';

test('accepts a normal Cloudinary delivery URL', () => {
  assert.equal(isOurCloudinaryUrl(ok), true);
});

test('rejects other clouds, hosts, schemes and sneaky URL parts', () => {
  const bad = [
    'https://res.cloudinary.com/someone-else/image/upload/v1/a.jpg',
    'http://res.cloudinary.com/dpjrslhwg/image/upload/v1/a.jpg',
    'https://evil.com/dpjrslhwg/image/upload/v1/a.jpg',
    'https://res.cloudinary.com.evil.com/dpjrslhwg/image/upload/v1/a.jpg',
    'https://user:pw@res.cloudinary.com/dpjrslhwg/image/upload/v1/a.jpg',
    'https://res.cloudinary.com:8443/dpjrslhwg/image/upload/v1/a.jpg',
    `${ok}?x=<script>`,
    `${ok}#frag`,
    'https://res.cloudinary.com/dpjrslhwg/image/fetch/https://evil.com/a.jpg',
    'https://res.cloudinary.com/dpjrslhwg/image/upload/../../other/a.jpg',
    'https://res.cloudinary.com/dpjrslhwg/video/upload/v1/a.mp4',
    'javascript:alert(1)', '', null, undefined, 42, {}, [ok],
    `${ok}${'a'.repeat(500)}`,
  ];
  for (const value of bad) assert.equal(isOurCloudinaryUrl(value), false, String(value));
});

test('access tokens round-trip and cannot be used as registration tokens (or vice versa)', () => {
  const access = signAccessToken('507f1f77bcf86cd799439011');
  assert.equal(verifyAccessToken(access).id, '507f1f77bcf86cd799439011');
  assert.throws(() => verifyRegistrationToken(access));

  const registration = signRegistrationToken({ email: 'a@b.com', name: 'A' });
  assert.equal(verifyRegistrationToken(registration).email, 'a@b.com');
  assert.throws(() => verifyAccessToken(registration));
});

test('rejects unsigned, wrong-key, wrong-issuer and expired tokens', () => {
  const claims = { id: 'x' };
  const opts = { algorithm: 'HS256', issuer: 'technozion-api', audience: 'tz-access' };
  assert.throws(() => verifyAccessToken(jwt.sign(claims, '', { ...opts, algorithm: 'none' })));
  assert.throws(() => verifyAccessToken(jwt.sign(claims, 'other-key', opts)));
  assert.throws(() => verifyAccessToken(jwt.sign(claims, process.env.jwt_key, { ...opts, issuer: 'someone' })));
  assert.throws(() => verifyAccessToken(jwt.sign(claims, process.env.jwt_key, { ...opts, expiresIn: -10 })));
  assert.throws(() => verifyAccessToken(jwt.sign(claims, process.env.jwt_key))); // legacy token: no iss/aud
});

const { v2: cloudinary } = require('cloudinary');
const { folderFor, signUpload } = require('../utils/uploads');
const creds = { apiKey: 'key', apiSecret: 'secret-for-tests', cloudName: 'dpjrslhwg' };

test('upload signatures cover a private, random, per-email path and verify against the secret', () => {
  const a = signUpload({ email: 'A@x.com', kind: 'id', ...creds });
  const b = signUpload({ email: 'a@x.com', kind: 'id', ...creds });
  assert.equal(a.params.type, 'authenticated');
  assert.equal(a.params.allowed_formats, 'jpg,png,webp,pdf');
  assert.ok(a.params.public_id.startsWith(`${folderFor('a@x.com')}/id-`));
  assert.notEqual(a.params.public_id, b.params.public_id); // random suffix: no overwriting
  assert.equal(a.signature, cloudinary.utils.api_sign_request(a.params, creds.apiSecret));
  assert.notEqual(folderFor('a@x.com'), folderFor('b@x.com'));
  assert.equal(JSON.stringify(a).includes(creds.apiSecret), false); // secret never leaves the server
});

test('rejects unknown upload kinds', () => {
  for (const kind of ['avatar', '../x', undefined, {}]) {
    assert.throws(() => signUpload({ email: 'a@x.com', kind, ...creds }), /Invalid upload kind/);
  }
});

test('with REQUIRE_SIGNED_UPLOADS, only private files in the registrant\'s own folder pass', () => {
  const mine = `https://res.cloudinary.com/dpjrslhwg/image/authenticated/v1/${folderFor('a@x.com')}/id-abc.jpg`;
  const theirs = `https://res.cloudinary.com/dpjrslhwg/image/authenticated/v1/${folderFor('b@x.com')}/id-abc.jpg`;
  const publicPreset = 'https://res.cloudinary.com/dpjrslhwg/image/upload/v1/abc.jpg';
  process.env.REQUIRE_SIGNED_UPLOADS = 'true';
  try {
    assert.equal(isOurCloudinaryUrl(mine, { email: 'a@x.com' }), true);
    assert.equal(isOurCloudinaryUrl(theirs, { email: 'a@x.com' }), false);
    assert.equal(isOurCloudinaryUrl(publicPreset, { email: 'a@x.com' }), false);
    assert.equal(isOurCloudinaryUrl(mine), false);
  } finally {
    delete process.env.REQUIRE_SIGNED_UPLOADS;
  }
  assert.equal(isOurCloudinaryUrl(publicPreset, { email: 'a@x.com' }), true); // rollout mode
});
