const express = require('express')
const mongoose = require('mongoose')
const cors = require('cors')
const helmet = require('helmet')
const dotenv = require('dotenv')
dotenv.config();
// const whitelist = ['https://technozion.nitw.ac.in/', 'http://localhost:3000'];

// const corsOptions = {
//   origin: function (origin, callback) {
//     if (whitelist.indexOf(origin) !== -1 || !origin) {
//       callback(null, true);
//     } else {
//       callback(new Error('Not allowed by CORS'));
//     }
//   }
// };

// app.use(cors(corsOptions)); // to prevent access from untrusted origins
const REQUIRED_ENV = ['MONGO_URI', 'jwt_key'];
const missingEnv = REQUIRED_ENV.filter((key) => !process.env[key] || !process.env[key].trim());
if (missingEnv.length > 0) {
  console.error(`Missing required environment variable(s): ${missingEnv.join(', ')}`);
  console.error('Add them to BACKEND/.env (see .env.example) and restart.');
  process.exit(1);
}
const isProduction = process.env.NODE_ENV === 'production' || !!process.env.VERCEL;
if (isProduction) {
  // Fail closed: an empty CORS list allows every origin, and a short key is guessable.
  const prodMissing = ['CORS_ORIGINS', 'GOOGLE_CLIENT_ID'].filter((key) => !process.env[key] || !process.env[key].trim());
  if (prodMissing.length > 0) {
    console.error(`Missing required production environment variable(s): ${prodMissing.join(', ')}`);
    process.exit(1);
  }
  if (process.env.jwt_key.length < 32) {
    console.error('jwt_key must be at least 32 characters in production.');
    process.exit(1);
  }
} else if (process.env.jwt_key.length < 16) {
  console.warn('Warning: jwt_key is very short. Use a long random string in production.');
}
// Query operators ($ne, $gt, ...) inside user-supplied filter values are rejected, not executed.
mongoose.set('sanitizeFilter', true);
const app = express();
app.disable('x-powered-by');
app.use(helmet());
// Rate limiting keys on req.ip, so Express must know how many proxies sit in front of it.
// Wrong value = everyone shares one IP (site-wide lockout) or IPs can be spoofed.
// Vercel is 1 hop; elsewhere set TRUST_PROXY (e.g. TRUST_PROXY=1 on Render/Railway).
if (process.env.TRUST_PROXY) {
  const hops = Number(process.env.TRUST_PROXY);
  app.set('trust proxy', Number.isNaN(hops) ? process.env.TRUST_PROXY : hops);
} else if (process.env.VERCEL) {
  app.set('trust proxy', 1);
}
const { createCorsOptions } = require('./utils/corsOptions');
app.use(cors(createCorsOptions()));

// Registration payloads are small JSON (uploads go straight to Cloudinary), so keep the cap tight.
app.use(express.json({ limit: '20kb' }));
app.use(express.urlencoded({ extended: false, limit: '20kb' }));

const authRoutes = require('./routes/auth')
app.use('/api/auth', (req, res, next) => { res.set('Cache-Control', 'no-store'); next(); })
app.use('/api/auth', authRoutes)

const eventRoutes = require('./routes/events')
app.use('/api/events', eventRoutes)

const userRoutes = require('./routes/users')
app.use('/api/users', userRoutes)

const uploadRoutes = require('./routes/uploads')
app.use('/api/uploads', uploadRoutes)
//add enrollment routes here
app.get('/api/health', (req, res) => {
  res.json({ ok: true, service: 'Technozion BE' });
});
app.use((req, res) => res.status(404).json({ message: 'Not found' }));
// Last resort: never leak error text or stack traces to the client.
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  if (err.message === 'Not allowed by CORS') return res.status(403).json({ message: 'Origin not allowed' });
  if (err.type === 'entity.too.large') return res.status(413).json({ message: 'Request too large' });
  if (err.type === 'entity.parse.failed') return res.status(400).json({ message: 'Invalid JSON' });
  console.error('Unhandled error:', err);
  res.status(500).json({ message: 'Server error' });
});
const PORT = process.env.PORT || 5000;
mongoose.connection.on('error', (err) => console.error('MongoDB error:', err.message));
mongoose.connection.on('disconnected', () => console.warn('MongoDB disconnected'));
const start = async () => {
  try {
    await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 10000 });
    console.log('MongoDB connected');
  } catch (err) {
    console.error('MongoDB connection failed:', err.message);
    process.exit(1);
  }
  app.listen(PORT, () => console.log(`Server running on port ${PORT}`));
};
start();
module.exports = app