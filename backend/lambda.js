const serverless = require('serverless-http');
const app = require('./app');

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
  return baseHandler(stripStagePrefix(event), context);
};
