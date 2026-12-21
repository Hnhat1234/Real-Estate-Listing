const { AsyncLocalStorage } = require('node:async_hooks');
const { AppError } = require('./errors');

const requests = new AsyncLocalStorage();

async function runImageRequest(analysis, handle) {
  const request = { analysis };
  const response = await requests.run(request, handle);
  return { response, work: request.work, job: request.job };
}

function requestAnalysis(image) {
  const request = requests.getStore();
  if (!request) return null;
  const { id, s3_key: key, processing_version: processingVersion } = image;
  const analysis = request.analysis;
  if (analysis?.imageId === id && analysis.key === key && analysis.processingVersion === processingVersion) {
    return analysis.result;
  }
  request.work = { imageId: id, key, processingVersion };
  throw new AppError('IMAGE_ANALYSIS_REQUIRED', 409, 'Internal image analysis required.');
}

function deferImageJob(imageId, processingVersion) {
  const request = requests.getStore();
  if (!request) return false;
  request.job = { imageId, processingVersion };
  return true;
}

module.exports = { runImageRequest, requestAnalysis, deferImageJob };
