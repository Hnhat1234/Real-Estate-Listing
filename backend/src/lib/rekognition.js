// Standalone Express development uses the same analyzer. The deployed backend
// delegates analysis to public_lambda through the image request handoff.
function analyzeImage(bytes) {
  if (process.env.AWS_LAMBDA_FUNCTION_NAME) {
    throw new Error('Image analysis must run in the public Lambda.');
  }
  return require('../../../public_lambda/rekognition').analyzeImage({ Bytes: bytes });
}

function isModerationBlocked(labels, threshold) {
  return require('../../../public_lambda/rekognition').isModerationBlocked(labels, threshold);
}

module.exports = { analyzeImage, isModerationBlocked };
