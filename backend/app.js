const crypto = require('node:crypto');
const express = require('express');

const app = express();

app.use((req, res, next) => {
  req.id = req.get('x-request-id') || crypto.randomUUID();
  res.setHeader('x-request-id', req.id);
  next();
});

app.use(express.json({ limit: '1mb' }));

app.get('/health', (req, res) => {
  res.json({ status: 'ok' });
});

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

  const status = err.status || 500;
  const code = err.code || (status === 400 ? 'VALIDATION_FAILED' : 'INTERNAL_ERROR');
  const message = status === 500 ? 'Internal server error.' : err.message;

  if (status === 500) {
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
