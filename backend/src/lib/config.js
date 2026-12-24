function getConfig() {
  const dbHost = process.env.DB_HOST;
  const sslFlag = process.env.DB_SSL;
  const useSsl =
    sslFlag === 'true' ||
    sslFlag === '1' ||
    (sslFlag !== 'false' && /\.rds\.amazonaws\.com$/i.test(dbHost || ''));

  return {
    db: {
      host: dbHost,
      port: Number(process.env.DB_PORT || 5432),
      database: process.env.DB_NAME,
      user: process.env.DB_USER,
      password: process.env.DB_PASSWORD,
      ssl: useSsl ? { rejectUnauthorized: false } : false,
    },
    jwt: {
      secret: process.env.AUTH_JWT_SECRET,
      issuer: process.env.AUTH_JWT_ISSUER || 'real-estate-api',
      audience: process.env.AUTH_JWT_AUDIENCE || 'real-estate-web',
      kid: process.env.AUTH_JWT_KID || '2026-12',
      accessTtlSeconds: Number(process.env.ACCESS_TOKEN_TTL_SECONDS || 900),
      refreshTtlDays: Number(process.env.REFRESH_TOKEN_TTL_DAYS || 30),
    },
    password: {
      minLength: Number(process.env.PASSWORD_MIN_LENGTH || 12),
      maxLength: 128,
    },
    login: {
      maxAttempts: Number(process.env.LOGIN_MAX_ATTEMPTS || 5),
      lockMinutes: Number(process.env.LOGIN_LOCK_MINUTES || 15),
    },
    media: {
      bucket: process.env.MEDIA_BUCKET,
      region: process.env.REGION || 'us-east-1',
      publicBaseUrl: process.env.MEDIA_PUBLIC_BASE_URL || null,
      uploadExpiresSeconds: Number(process.env.MEDIA_UPLOAD_TTL_SECONDS || 300),
      maxImageBytes: Math.min(Number(process.env.MAX_IMAGE_BYTES || 5242880), 5242880),
      maxImagesPerListing: Number(process.env.MAX_IMAGES_PER_LISTING || 30),
    },
    email: {
      senderFunctionName: process.env.EMAIL_SENDER_FUNCTION_NAME,
      siteUrl: process.env.SITE_URL || process.env.WEB_ORIGIN || 'http://localhost:3000',
    },
    webOrigin: process.env.WEB_ORIGIN || 'http://localhost:3000',
    nodeEnv: process.env.NODE_ENV || 'development',
  };
}

module.exports = { getConfig };
