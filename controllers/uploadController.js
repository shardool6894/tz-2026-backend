const { signUpload } = require('../utils/uploads');

// POST /api/uploads/sign  { kind: 'id' | 'payment' }  (after requireGoogleRegistration)
// Only someone who just proved ownership of a Google email can get a signature, and the
// signature only covers a private, random-named file inside that email's own folder.
const signUploadRequest = (req, res) => {
  const { CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET } = process.env;
  if (!CLOUDINARY_CLOUD_NAME || !CLOUDINARY_API_KEY || !CLOUDINARY_API_SECRET) {
    console.error('Cloudinary credentials are not configured');
    return res.status(500).json({ message: 'Uploads are not configured on the server' });
  }
  try {
    res.set('Cache-Control', 'no-store');
    res.json(signUpload({
      email: req.body.email,
      kind: req.body.kind,
      cloudName: CLOUDINARY_CLOUD_NAME,
      apiKey: CLOUDINARY_API_KEY,
      apiSecret: CLOUDINARY_API_SECRET,
    }));
  } catch (err) {
    if (err.status === 400) return res.status(400).json({ message: err.message });
    console.error('signUpload error:', err);
    res.status(500).json({ message: 'Server error' });
  }
};

module.exports = { signUploadRequest };
