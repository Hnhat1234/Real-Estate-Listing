const serverless = require('serverless-http');
const app = require('./app');
const { runImageRequest } = require('./src/lib/image-request');
const { prepareAnalysis, applyAnalysis } = require('./src/lib/image-processing');
const { completeEmailJob, prepareEmail } = require('./src/lib/email-jobs');

const baseHandler = serverless(app);

function stripStagePrefix(event) {
  const stage = event && event.requestContext && event.requestContext.stage;
  if (!stage || stage === '$default') return event;

  const prefix = `/${stage}`;
  if (event.version === '2.0' && typeof event.rawPath === 'string') {
    if (event.rawPath === prefix || event.rawPath.startsWith(`${prefix}/`)) {
      return { ...event, rawPath: event.rawPath.slice(prefix.length) || '/' };
    }
  } else if (typeof event.path === 'string') {
    if (event.path === prefix || event.path.startsWith(`${prefix}/`)) {
      return { ...event, path: event.path.slice(prefix.length) || '/' };
    }
  }

  return event;
}

module.exports.handler = async (event, context) => {
  // These envelopes come from an IAM Lambda invocation, outside the HTTP body.
  if (!event?.version && !event?.httpMethod && event?.operation === 'image.http') {
    return runImageRequest({
      analysis: event.analysis,
      operations: event.operations,
      sticky: event.sticky,
    }, () => baseHandler(stripStagePrefix(event.http), context));
  }
  if (!event?.version && !event?.httpMethod) {
    if (event?.operation === 'image.prepare') return prepareAnalysis(event);
    if (event?.operation === 'image.apply') return applyAnalysis(event);
    if (event?.operation === 'email.prepare') return prepareEmail(event);
    if (event?.operation === 'email.complete') return completeEmailJob(event);
  }
  return baseHandler(stripStagePrefix(event), context);
};
