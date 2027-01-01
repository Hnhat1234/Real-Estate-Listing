const express = require('express');
const { requireAuth } = require('../../middleware/auth');
const {
  validateRegisterBody,
  validateLoginBody,
  validateRefreshBody,
  validateResetPasswordBody,
  validateVerifyEmailBody,
  validateUpdateProfileBody,
  validateChangePasswordBody,
} = require('./validation');
const auth = require('./service');

const router = express.Router();

router.post('/auth/register', async (req, res) => {
  await auth.register(validateRegisterBody(req.body));
  res.status(202).json({ message: 'Check your email to verify your account.' });
});

router.post('/auth/login', async (req, res) => {
  res.json(await auth.login(validateLoginBody(req.body)));
});

router.post('/auth/refresh', async (req, res) => {
  res.json(await auth.refresh(validateRefreshBody(req.body)));
});

router.post('/auth/logout', requireAuth, async (req, res) => {
  await auth.logout(req.user, validateRefreshBody(req.body));
  res.status(204).end();
});

router.post('/auth/reset-password', async (req, res) => {
  await auth.resetPassword(validateResetPasswordBody(req.body));
  res.status(204).end();
});

router.post('/auth/verify-email', async (req, res) => {
  await auth.verifyEmail(validateVerifyEmailBody(req.body));
  res.status(204).end();
});

router.patch('/me', requireAuth, async (req, res) => {
  res.json(await auth.updateMe(req.user, validateUpdateProfileBody(req.body)));
});

router.patch('/me/password', requireAuth, async (req, res) => {
  await auth.changePassword(req.user, validateChangePasswordBody(req.body));
  res.status(204).end();
});

router.get('/me', requireAuth, (req, res) => {
  res.json(auth.getMe(req.user));
});

module.exports = router;
