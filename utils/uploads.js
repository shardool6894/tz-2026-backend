const crypto = require('node:crypto');
const { v2: cloudinary } = require('cloudinary');

const KINDS = ['id', 'payment'];
const ALLOWED_FORMATS = 'jpg,png,webp,pdf';

// Each registrant uploads into a folder only they can sign for, so one person's files can't be
// passed off as another's. The folder is derived from the verified email, never from client input.
const folderFor = (email) =>
  `tz/${crypto.createHash('sha256').update(String(email).trim().toLowerCase()).digest('hex').slice(0, 24)}`;

// Parameters the browser must send to Cloudinary unchanged; any change invalidates the signature.
// The public_id is chosen here (random suffix), so a client can neither overwrite an existing
// file nor pick its own path. `type: authenticated` keeps the file private (not reachable by URL).
const signUpload = ({ email, kind, apiKey, apiSecret, cloudName, now = Date.now() }) => {
  if (!KINDS.includes(kind)) throw Object.assign(new Error('Invalid upload kind'), { status: 400 });
  const params = {
    allowed_formats: ALLOWED_FORMATS,
    public_id: `${folderFor(email)}/${kind}-${crypto.randomBytes(12).toString('hex')}`,
    timestamp: Math.floor(now / 1000),
    type: 'authenticated',
  };
  const signature = cloudinary.utils.api_sign_request(params, apiSecret);
  return { cloudName, apiKey, signature, params };
};

// Admin-only viewing. Private files have no public URL; this mints a signed one on demand, which
// only someone holding the API secret can do. (Cloudinary signed URLs do not expire on their own.)
const signedDeliveryUrl = (publicId, { cloudName, apiKey, apiSecret }) => {
  cloudinary.config({ cloud_name: cloudName, api_key: apiKey, api_secret: apiSecret, secure: true });
  return cloudinary.url(publicId, { type: 'authenticated', sign_url: true, secure: true });
};

module.exports = { folderFor, signUpload, signedDeliveryUrl, KINDS, ALLOWED_FORMATS };
