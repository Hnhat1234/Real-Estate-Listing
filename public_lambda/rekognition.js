function getConfig() {
  return {
    media: { region: process.env.AWS_REGION || process.env.AWS_DEFAULT_REGION || 'us-east-1' },
    rekognition: {
      minConfidence: Number(process.env.REKOGNITION_MIN_CONFIDENCE || 75),
      moderationMinConfidence: Number(process.env.MODERATION_MIN_CONFIDENCE || 60),
      moderationBlockThreshold: Number(process.env.MODERATION_BLOCK_THRESHOLD || 80),
    },
  };
}

let sdkPromise;
function loadSdk() {
  if (!sdkPromise) {
    sdkPromise = import('@aws-sdk/client-rekognition');
  }
  return sdkPromise;
}

let client;
async function getClient() {
  if (!client) {
    const { RekognitionClient } = await loadSdk();
    const { media } = getConfig();
    client = new RekognitionClient({ region: media.region });
  }
  return client;
}

function normalizeLabel(label) {
  return {
    name: label.Name,
    confidence: Number(label.Confidence),
    parentName: label.Parents?.[0]?.Name ?? null,
    taxonomyLevel: null,
  };
}

async function detectLabels(image) {
  const { DetectLabelsCommand } = await loadSdk();
  const { rekognition } = getConfig();
  const response = await (await getClient()).send(
    new DetectLabelsCommand({
      Image: image,
      MaxLabels: 20,
      MinConfidence: rekognition.minConfidence,
    }),
  );
  return (response.Labels || [])
    .filter((label) => label.Name)
    .map(normalizeLabel);
}

async function detectModerationLabels(image) {
  const { DetectModerationLabelsCommand } = await loadSdk();
  const { rekognition } = getConfig();
  const response = await (await getClient()).send(
    new DetectModerationLabelsCommand({
      Image: image,
      MinConfidence: rekognition.moderationMinConfidence,
    }),
  );
  return (response.ModerationLabels || [])
    .filter((label) => label.Name)
    .map((label) => ({
      name: label.Name,
      confidence: Number(label.Confidence),
      parentName: label.ParentName ?? null,
    }));
}

function isModerationBlocked(labels, threshold) {
  return labels.some((label) => Number(label.confidence) >= threshold);
}

async function analyzeImage(image) {
  const [labels, moderationLabels] = await Promise.all([
    detectLabels(image),
    detectModerationLabels(image),
  ]);
  const { rekognition } = getConfig();
  return {
    labels,
    moderationLabels,
    blocked: isModerationBlocked(moderationLabels, rekognition.moderationBlockThreshold),
  };
}

module.exports = {
  detectLabels,
  detectModerationLabels,
  isModerationBlocked,
  analyzeImage,
};
