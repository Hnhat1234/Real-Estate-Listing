const express = require('express');
const { requireAuth, requireRole } = require('../../middleware/auth');
const {
  validateUserId, validateChange, parseUserQuery,
  parseAdminListingQuery, validateListingId, validateModerationReason,
  parseAdminImageQuery, validateImageId, validateModerationDecision,
} = require('./validation');
const accounts = require('./service');
const listings = require('./listings-service');
const images = require('./images-service');

const router = express.Router();
router.use('/admin', requireAuth, requireRole('admin'));

router.get('/admin/users', async (req, res) => {
  res.json(await accounts.listUsers(parseUserQuery(req.query)));
});

router.get('/admin/users/:id', async (req, res) => {
  res.json(await accounts.getUser(validateUserId(req.params.id)));
});

router.patch('/admin/users/:id/role', async (req, res) => {
  const id = validateUserId(req.params.id);
  const change = validateChange(req.body, 'role');
  res.json(await accounts.changeRole(req.user, id, change, req.id));
});

router.patch('/admin/users/:id/status', async (req, res) => {
  const id = validateUserId(req.params.id);
  const change = validateChange(req.body, 'status');
  res.json(await accounts.changeStatus(req.user, id, change, req.id));
});

router.get('/admin/listings', async (req, res) => {
  res.json(await listings.listListings(parseAdminListingQuery(req.query)));
});

router.post('/admin/listings/:id/archive', async (req, res) => {
  const id = validateListingId(req.params.id);
  const reason = validateModerationReason(req.body);
  res.json(await listings.archiveListing(req.user, id, reason, req.id));
});

router.post('/admin/listings/:id/unarchive', async (req, res) => {
  const id = validateListingId(req.params.id);
  const reason = validateModerationReason(req.body);
  res.json(await listings.unarchiveListing(req.user, id, reason, req.id));
});

router.get('/admin/images', async (req, res) => {
  res.json(await images.listImages(parseAdminImageQuery(req.query)));
});

router.get('/admin/images/:imageId', async (req, res) => {
  res.json(await images.getImage(validateImageId(req.params.imageId)));
});

router.post('/admin/images/:imageId/reprocess', async (req, res) => {
  const id = validateImageId(req.params.imageId);
  const reason = validateModerationReason(req.body);
  res.status(202).json(await images.moderateImage(req.user, id, 'reprocess', reason, req.id));
});

router.patch('/admin/images/:imageId/moderation', async (req, res) => {
  const id = validateImageId(req.params.imageId);
  const { decision, reason } = validateModerationDecision(req.body);
  res.json(await images.moderateImage(req.user, id, decision, reason, req.id));
});

module.exports = router;
