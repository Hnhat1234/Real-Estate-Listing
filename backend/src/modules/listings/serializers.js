const s3 = require('../../lib/s3');
const { standardizeLabels } = require('./labels');

function toIso(value) {
  return value == null ? null : new Date(value).toISOString();
}

function toNumberOrNull(value) {
  return value == null ? null : Number(value);
}

function serializeSummaryAddress(row) {
  return {
    city: row.city,
    state: row.state ?? null,
    country: row.country,
  };
}

function serializeFullAddress(row) {
  return {
    line1: row.address_line1 ?? null,
    city: row.city,
    state: row.state ?? null,
    postalCode: row.postal_code ?? null,
    country: row.country,
  };
}

function serializeSummary(row) {
  const summary = {
    id: row.id,
    title: row.title,
    propertyType: row.property_type,
    listingType: row.listing_type,
    status: row.status,
    priceAmount: Number(row.price_amount),
    currency: row.currency,
    bedrooms: row.bedrooms ?? null,
    bathrooms: toNumberOrNull(row.bathrooms),
    areaSqm: toNumberOrNull(row.area_sqm),
    address: serializeSummaryAddress(row),
    location: { lat: Number(row.lat), lng: Number(row.lng) },
    coverImageUrl: null,
    labels: standardizeLabels(row.labels),
    publishedAt: toIso(row.published_at),
  };
  if (row.distance_m != null) {
    summary.distanceMeters = Number(row.distance_m);
  }
  return summary;
}

async function serializeSummaryWithMedia(row) {
  const summary = serializeSummary(row);
  summary.coverImageUrl = await s3.resolveMediaUrl(row.cover_s3_key);
  return summary;
}

function serializeImage(row) {
  const labels = Array.isArray(row.labels)
    ? row.labels.map((label) => ({
        name: label.name,
        confidence: Number(label.confidence),
      }))
    : [];
  return {
    id: row.id,
    url: row.url ?? null,
    status: row.status,
    width: row.width ?? null,
    height: row.height ?? null,
    labels,
    moderationReason: row.moderation_reason ?? null,
  };
}

function serializeDetail(row, images) {
  const labelNames = images.flatMap((image) =>
    image.labels.map((label) => label.name),
  );
  return {
    id: row.id,
    ownerId: row.owner_id,
    title: row.title,
    description: row.description ?? null,
    propertyType: row.property_type,
    listingType: row.listing_type,
    status: row.status,
    priceAmount: Number(row.price_amount),
    currency: row.currency,
    bedrooms: row.bedrooms ?? null,
    bathrooms: toNumberOrNull(row.bathrooms),
    areaSqm: toNumberOrNull(row.area_sqm),
    address: serializeFullAddress(row),
    location: { lat: Number(row.lat), lng: Number(row.lng) },
    labels: standardizeLabels(labelNames),
    publishedAt: toIso(row.published_at),
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
    images,
  };
}

module.exports = { serializeSummaryWithMedia, serializeImage, serializeDetail };
