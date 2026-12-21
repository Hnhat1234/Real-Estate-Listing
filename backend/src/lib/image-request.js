const { AsyncLocalStorage } = require('node:async_hooks');
const { AppError } = require('./errors');

const requests = new AsyncLocalStorage();

function canonicalJson(value) {
  if (Array.isArray(value)) {
    return `[${value.map(canonicalJson).join(',')}]`;
  }
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort()
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value);
}

function operationSignature(name, input) {
  return `${name}:${canonicalJson(input)}`;
}

async function runImageRequest(context = {}, handle) {
  const request = {
    analysis: context.analysis,
    operations: Array.isArray(context.operations) ? context.operations : [],
    sticky: context.sticky && typeof context.sticky === 'object' && !Array.isArray(context.sticky)
      ? { ...context.sticky }
      : {},
    work: null,
    job: null,
    operation: null,
  };
  const response = await requests.run(request, handle);
  return {
    response,
    work: request.work,
    job: request.job,
    operation: request.operation,
    sticky: request.sticky,
  };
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

function requestOperation(name, input) {
  const request = requests.getStore();
  if (!request) return null;
  const signature = operationSignature(name, input);
  const provided = request.operations.find(
    (operation) => operation && operationSignature(operation.name, operation.input) === signature,
  );
  if (provided) {
    if (provided.error) {
      const err = new Error(provided.error.message || 'Deferred S3 operation failed.');
      err.name = provided.error.name || 'Error';
      if (provided.error.statusCode) err.$metadata = { httpStatusCode: provided.error.statusCode };
      throw err;
    }
    return { value: provided.value ?? null };
  }
  request.operation = { name, input };
  throw new AppError('IMAGE_OPERATION_REQUIRED', 409, 'Internal image storage operation required.');
}

function stickyValue(name, generate) {
  const request = requests.getStore();
  if (!request) return generate();
  if (!Object.prototype.hasOwnProperty.call(request.sticky, name)) {
    request.sticky[name] = generate();
  }
  return request.sticky[name];
}

function deferImageJob(imageId, processingVersion) {
  const request = requests.getStore();
  if (!request) return false;
  request.job = { imageId, processingVersion };
  return true;
}

module.exports = {
  canonicalJson,
  operationSignature,
  runImageRequest,
  requestAnalysis,
  requestOperation,
  stickyValue,
  deferImageJob,
};
