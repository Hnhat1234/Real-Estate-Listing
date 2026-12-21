const { getConfig } = require('./config');
const { AppError } = require('./errors');
const { deferImageJob } = require('./image-request');

let client;

async function enqueueImage(imageId, processingVersion) {
  if (deferImageJob(imageId, processingVersion)) return;
  if (process.env.AWS_LAMBDA_FUNCTION_NAME) {
    throw new AppError('IMAGE_PROCESSOR_UNAVAILABLE', 503, 'Route this request through the public image Lambda.');
  }
  const functionName = process.env.IMAGE_INGESTER_FUNCTION_NAME;
  if (!functionName) throw new AppError('IMAGE_PROCESSOR_UNAVAILABLE', 503, 'Image processor is not configured.');
  const { LambdaClient, InvokeCommand } = await import('@aws-sdk/client-lambda');
  if (!client) client = new LambdaClient({ region: getConfig().media.region });
  try {
    const result = await client.send(new InvokeCommand({
      FunctionName: functionName,
      InvocationType: 'Event',
      Payload: Buffer.from(JSON.stringify({ imageId, processingVersion })),
    }));
    if (result.StatusCode !== 202) throw new Error('Invocation was not accepted');
  } catch {
    throw new AppError('IMAGE_PROCESSOR_UNAVAILABLE', 503, 'Image processing could not be queued. Retry the request.');
  }
}

module.exports = { enqueueImage };
