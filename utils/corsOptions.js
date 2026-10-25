const isLoopbackOrigin = (origin) => {
  try {
    const url = new URL(origin);
    return ['http:', 'https:'].includes(url.protocol)
      && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  } catch {
    return false;
  }
};

const createCorsOptions = (env = process.env) => {
  const allowedOrigins = (env.CORS_ORIGINS || '')
    .split(',')
    .map(origin => origin.trim().replace(/\/$/, '').toLowerCase())
    .filter(Boolean);
  const localDevelopment = env.NODE_ENV !== 'production' && !env.VERCEL;
  if (allowedOrigins.length === 0 && !localDevelopment) {
    console.error('CORS_ORIGINS is not set: every browser origin will be refused. '
      + 'Set CORS_ORIGINS=https://your-site,https://your-domain on the backend.');
  }

  return {
    origin: (origin, callback) => {
      if (!origin || allowedOrigins.includes(origin)
        || (localDevelopment && isLoopbackOrigin(origin))) {
        return callback(null, true);
      }
      return callback(new Error('Not allowed by CORS'));
    },
  };
};

module.exports = { createCorsOptions };
