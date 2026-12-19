const { getConfig } = require('./config');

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

async function detectLabels(bytes) {
  const { DetectLabelsCommand } = await loadSdk();
  const { rekognition } = getConfig();
  const response = await (await getClient()).send(
    new DetectLabelsCommand({
      Image: { Bytes: bytes },
      MaxLabels: 20,
      MinConfidence: rekognition.minConfidence,
    }),
  );
  return (response.Labels || [])
    .filter((label) => label.Name)
    .map(normalizeLabel);
}

async function detectModerationLabels(bytes) {
  const { DetectModerationLabelsCommand } = await loadSdk();
  const { rekognition } = getConfig();
  const response = await (await getClient()).send(
    new DetectModerationLabelsCommand({
      Image: { Bytes: bytes },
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

async function analyzeImage(bytes) {
  const [labels, moderationLabels] = await Promise.all([
    detectLabels(bytes),
    detectModerationLabels(bytes),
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
