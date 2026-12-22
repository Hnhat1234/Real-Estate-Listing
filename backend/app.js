const crypto = require('node:crypto');
const express = require('express');
const authRoutes = require('./src/modules/auth/routes');
const listingRoutes = require('./src/modules/listings/routes');
const adminRoutes = require('./src/modules/admin/routes');
const locationRoutes = require('./src/modules/locations/routes');

const app = express();

app.use((req, res, next) => {
  req.id = req.get('x-request-id') || crypto.randomUUID();
  res.setHeader('x-request-id', req.id);
  next();
});

app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', process.env.WEB_ORIGIN || 'http://localhost:3000');
  res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  next();
});

app.use(express.json({ limit: '1mb' }));

app.get(['/health', '/v1/health'], (req, res) => {
  res.json({ status: 'ok' });
});

app.use('/', authRoutes);
app.use('/v1', authRoutes);
app.use('/', listingRoutes);
app.use('/v1', listingRoutes);
app.use('/', adminRoutes);
app.use('/v1', adminRoutes);
app.use('/', locationRoutes);
app.use('/v1', locationRoutes);

app.use((req, res) => {
  res.status(404).json({
    error: {
      code: 'NOT_FOUND',
      message: 'Route not found.',
      details: null,
      requestId: req.id,
    },
  });
});

app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);

  const isApp = Boolean(err && err.isAppError);
  const isTooLarge = err?.status === 413 && err.type === 'entity.too.large';
  const status = isApp ? err.status : isTooLarge ? 413 : err?.status === 400 ? 400 : 500;
  const defaultCodes = { 400: 'VALIDATION_FAILED', 413: 'PAYLOAD_TOO_LARGE' };
  const code = isApp ? err.code : defaultCodes[status] || 'INTERNAL_ERROR';
  const message = status === 500 ? 'Internal server error.'
    : isTooLarge ? 'JSON body exceeds the 1 MiB limit.' : err.message;

  if (status >= 500) {
    console.error(JSON.stringify({ level: 'error', requestId: req.id, message: err.message, stack: err.stack }));
  }

  res.status(status).json({
    error: {
      code,
      message,
      details: err.details ?? null,
      requestId: req.id,
    },
  });
});

const port = Number(process.env.PORT) || 3001;

if (require.main === module) {
  app.listen(port, () => {
    console.log(`backend listening on http://localhost:${port}`);
  });
}

module.exports = app;
