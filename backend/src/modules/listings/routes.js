const express = require('express');
const { requireAuth, optionalAuth, requireRole } = require('../../middleware/auth');
const { getConfig } = require('../../lib/config');
const { notFoundError } = require('../../lib/errors');
const {
  isUuid,
  validateCreateListing,
  validateUpdateListing,
  parseListingQuery,
  parseMyListingsQuery,
  validateImageUpload,
  validateReorderImages,
} = require('./validation');
const listings = require('./service');

const router = express.Router();

const uploadBody = express.raw({
  type: ['image/jpeg', 'image/png'],
  limit: getConfig().media.maxImageBytes,
});

function uploadMetadata(req) {
  const contentType = (req.get('x-upload-content-type') || req.get('content-type') || '')
    .split(';')[0]
    .trim()
    .toLowerCase();
  const bodyLength = Buffer.isBuffer(req.body) && req.body.length > 0 ? req.body.length : null;
  const sizeBytes = bodyLength ?? Number(req.get('x-upload-size-bytes'));
  return { contentType, sizeBytes };
}

function listingIdParam(req) {
  const id = req.params.id;
  if (!isUuid(id)) {
    throw notFoundError('LISTING_NOT_FOUND', 'Listing not found.');
  }
  return id;
}

function imageIdParam(req) {
  const id = req.params.imageId;
  if (!isUuid(id)) {
    throw notFoundError('IMAGE_NOT_FOUND', 'Image not found.');
  }
  return id;
}

router.get('/listings', async (req, res) => {
  const query = parseListingQuery(req.query);
  const result = await listings.listPublicListings(query);
  res.json(result);
});

router.get('/listings/:id', optionalAuth, async (req, res) => {
  const listingId = listingIdParam(req);
  const listing = await listings.getListingDetail(req.user, listingId);
  res.json(listing);
});

router.post(
  '/listings',
  requireAuth,
  requireRole('agent', 'admin'),
  async (req, res) => {
    const data = validateCreateListing(req.body);
    const listing = await listings.createListing(req.user, data);
    res.status(201).json(listing);
  },
);

router.patch('/listings/:id', requireAuth, async (req, res) => {
  const listingId = listingIdParam(req);
  const data = validateUpdateListing(req.body);
  const listing = await listings.updateListing(req.user, listingId, data);
  res.json(listing);
});

router.delete('/listings/:id', requireAuth, async (req, res) => {
  const listingId = listingIdParam(req);
  await listings.deleteListing(req.user, listingId);
  res.status(204).end();
});

router.post('/listings/:id/publish', requireAuth, async (req, res) => {
  const listingId = listingIdParam(req);
  const listing = await listings.publishListing(req.user, listingId);
  res.json(listing);
});

router.post('/listings/:id/archive', requireAuth, async (req, res) => {
  const listingId = listingIdParam(req);
  const listing = await listings.archiveListing(req.user, listingId);
  res.json(listing);
});

router.post(
  '/listings/:id/images/upload',
  requireAuth,
  uploadBody,
  async (req, res) => {
    const listingId = listingIdParam(req);
    const data = validateImageUpload(uploadMetadata(req));
    const bytes = Buffer.isBuffer(req.body) && req.body.length > 0 ? req.body : undefined;
    const result = await listings.createImageDirectUpload(req.user, listingId, {
      ...data,
      bytes,
    });
    res.status(201).json(result);
  },
);

router.post('/listings/:id/images', requireAuth, async (req, res) => {
  const listingId = listingIdParam(req);
  const data = validateImageUpload(req.body);
  const result = await listings.createImageUpload(req.user, listingId, data);
  res.status(201).json(result);
});

router.patch('/listings/:id/images/order', requireAuth, async (req, res) => {
  const listingId = listingIdParam(req);
  const imageIds = validateReorderImages(req.body);
  const result = await listings.reorderListingImages(req.user, listingId, imageIds);
  res.json(result);
});

router.post('/listings/:id/images/:imageId/complete', requireAuth, async (req, res) => {
  const listingId = listingIdParam(req);
  const imageId = imageIdParam(req);
  const image = await listings.completeImageUpload(req.user, listingId, imageId);
  res.json(image);
});

router.delete('/listings/:id/images/:imageId', requireAuth, async (req, res) => {
  const listingId = listingIdParam(req);
  const imageId = imageIdParam(req);
  await listings.deleteListingImage(req.user, listingId, imageId);
  res.status(204).end();
});

router.get(
  '/me/listings',
  requireAuth,
  requireRole('agent', 'admin'),
  async (req, res) => {
    const query = parseMyListingsQuery(req.query);
    const result = await listings.listMyListings(req.user, query);
    res.json(result);
  },
);

module.exports = router;
