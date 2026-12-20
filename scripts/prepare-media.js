const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');

const root = path.join(__dirname, '..');
const template = JSON.parse(fs.readFileSync(path.join(root, 'aws/media/template.json'), 'utf8'));
const output = path.join(root, '.build/media');

function validateConfig(config) {
  if (!config || typeof config !== 'object' || Array.isArray(config) ||
      !config.parameters || typeof config.parameters !== 'object' || Array.isArray(config.parameters)) {
    throw new Error('Media config must be an object containing parameters.');
  }
  const errors = [];
  const missing = [];
  const parameters = {};
  for (const key of Object.keys(config)) {
    if (!['region', 'stackName', 'apiFunctionName', 'parameters'].includes(key)) errors.push(`Unknown config field: ${key}`);
  }
  for (const key of Object.keys(config.parameters)) {
    if (!Object.hasOwn(template.Parameters, key)) errors.push(`Unknown parameter: ${key}`);
  }
  for (const [key, rule] of Object.entries(template.Parameters)) {
    const value = config.parameters[key] ?? rule.Default;
    if (value === undefined || value === '') { missing.push(key); continue; }
    if (!['string', 'number'].includes(typeof value)) { errors.push(`${key} must be a string or number.`); continue; }
    const text = String(value);
    parameters[key] = text;
    if (/[\r\n\0]/.test(text) || text !== text.trim()) errors.push(`${key} must not contain surrounding whitespace or line breaks.`);
    if ((rule.MinLength && text.length < rule.MinLength) || (rule.MaxLength && text.length > rule.MaxLength) ||
        (rule.AllowedPattern && !new RegExp(rule.AllowedPattern).test(text))) errors.push(`Invalid ${key}.`);
    if (rule.Type === 'Number' && (!/^\d+$/.test(text) || Number(text) < rule.MinValue || Number(text) > rule.MaxValue)) errors.push(`Invalid ${key}.`);
  }
  if (!['us-east-1', 'us-west-2'].includes(config.region)) errors.push('region must be us-east-1 or us-west-2.');
  if (!/^[a-zA-Z][a-zA-Z0-9-]{0,127}$/.test(config.stackName || '')) errors.push('Invalid stackName.');
  if (!config.apiFunctionName) missing.push('apiFunctionName');
  else if (!/^[a-zA-Z0-9_-]{1,64}$/.test(config.apiFunctionName)) errors.push('Invalid apiFunctionName.');

  for (const [key, pattern, minimum] of [
    ['PrivateSubnetIds', /^subnet-(?:[a-f0-9]{8}|[a-f0-9]{17})$/, 2],
    ['LambdaSecurityGroupIds', /^sg-(?:[a-f0-9]{8}|[a-f0-9]{17})$/, 1],
  ]) {
    if (!parameters[key]) continue;
    const values = parameters[key].split(',');
    if (values.length < minimum || new Set(values).size !== values.length || values.some((value) => !pattern.test(value))) {
      errors.push(`${key} requires distinct IDs (${minimum} minimum), separated by commas without spaces.`);
    }
  }
  if (parameters.WebOrigin) {
    try {
      const url = new URL(parameters.WebOrigin);
      if (!['http:', 'https:'].includes(url.protocol) || url.origin !== parameters.WebOrigin) throw new Error();
    } catch { errors.push('WebOrigin must be an HTTP(S) origin without a trailing slash or path.'); }
  }
  if (parameters.MediaBucketName && parameters.MediaBucketName === parameters.ArtifactBucketName) errors.push('Media and artifact buckets must be separate.');
  const account = parameters.LambdaRoleArn?.match(/^arn:aws:iam::(\d{12}):role\//)?.[1];
  if (parameters.DatabaseSecretArn && !parameters.DatabaseSecretArn.startsWith(`arn:aws:secretsmanager:${config.region}:${account}:secret:`)) {
    errors.push('DatabaseSecretArn must belong to the selected region and LabRole account.');
  }
  return { missing, errors, parameters };
}

function requiredPolicy(config, parameters) {
  const account = parameters.LambdaRoleArn?.split(':')[4] || 'ACCOUNT_ID';
  const region = config.region;
  const bucket = parameters.MediaBucketName || 'MEDIA_BUCKET';
  const functionName = parameters.ImageIngesterFunctionName || 'INGESTER_FUNCTION';
  return {
    Version: '2012-10-17',
    Statement: [
      { Effect: 'Allow', Action: ['rekognition:DetectLabels', 'rekognition:DetectModerationLabels'], Resource: '*' },
      { Effect: 'Allow', Action: ['s3:GetObject', 's3:PutObject', 's3:DeleteObject'], Resource: `arn:aws:s3:::${bucket}/listings/*` },
      { Effect: 'Allow', Action: ['lambda:InvokeFunction'], Resource: `arn:aws:lambda:${region}:${account}:function:${functionName}` },
      { Effect: 'Allow', Action: ['sqs:SendMessage'], Resource: `arn:aws:sqs:${region}:${account}:${parameters.FailureQueueName || 'FAILURE_QUEUE'}` },
      { Effect: 'Allow', Action: ['logs:CreateLogStream', 'logs:PutLogEvents'], Resource: `arn:aws:logs:${region}:${account}:log-group:/aws/lambda/${functionName}:*` },
      { Effect: 'Allow', Action: ['ec2:CreateNetworkInterface', 'ec2:DescribeNetworkInterfaces', 'ec2:DescribeSubnets',
        'ec2:DeleteNetworkInterface', 'ec2:AssignPrivateIpAddresses', 'ec2:UnassignPrivateIpAddresses'], Resource: '*' },
    ],
  };
}

function prepare(config, artifact) {
  const validation = validateConfig(config);
  if (artifact) {
    const bytes = fs.readFileSync(path.resolve(artifact));
    if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) throw new Error('The deployment artifact must be a ZIP archive.');
    const digest = createHash('sha256').update(bytes).digest('hex');
    validation.parameters.ArtifactKey = `${path.posix.dirname(validation.parameters.ArtifactKey || 'media/backend.zip')}/${digest}.zip`;
  }
  const parameters = validation.parameters;
  return {
    plan: {
      region: config.region, stackName: config.stackName, apiFunctionName: config.apiFunctionName || '',
      owner: parameters.Owner || '', account: parameters.LambdaRoleArn?.split(':')[4] || '',
      artifactBucket: parameters.ArtifactBucketName || '', artifactKey: parameters.ArtifactKey || '',
      missing: validation.missing, errors: validation.errors,
      resources: Object.fromEntries(Object.entries(template.Resources).map(([key, resource]) => [key, resource.Type])),
    },
    parameters: Object.entries(parameters).map(([ParameterKey, ParameterValue]) => ({ ParameterKey, ParameterValue })),
    apiEnvironment: {
      MEDIA_BUCKET: parameters.MediaBucketName || '', IMAGE_INGESTER_FUNCTION_NAME: parameters.ImageIngesterFunctionName || '',
      WEB_ORIGIN: parameters.WebOrigin || '',
      MEDIA_PUBLIC_BASE_URL: '', MAX_IMAGE_BYTES: '5242880', MAX_IMAGES_PER_LISTING: '30', MEDIA_UPLOAD_TTL_SECONDS: '300',
      REKOGNITION_MIN_CONFIDENCE: '75', MODERATION_MIN_CONFIDENCE: '60', MODERATION_BLOCK_THRESHOLD: '80',
    },
    requiredPolicy: requiredPolicy(config, parameters),
  };
}

function mergeApiEnvironment(current, patch) {
  if (current.Environment?.Error) throw new Error('Cannot read the existing API environment.');
  if (!current.RevisionId) throw new Error('The current API configuration requires RevisionId.');
  const Variables = { ...(current.Environment?.Variables || {}), ...patch };
  if (Object.values(Variables).some((value) => typeof value !== 'string')) throw new Error('Environment values must be strings.');
  return { Variables };
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(path.resolve(file), 'utf8'));
  } catch {
    throw new Error(`Cannot read valid JSON from ${path.basename(file)}.`);
  }
}

function writeJson(file, value) {
  fs.writeFileSync(file, JSON.stringify(value, null, 2) + '\n', { mode: 0o600 });
}

function main([mode = 'plan', configFile = path.join(root, 'aws/media/config.example.json'), artifact]) {
  fs.mkdirSync(output, { recursive: true, mode: 0o700 });
  if (mode === 'value') {
    if (!['region', 'stackName', 'apiFunctionName', 'artifactBucket', 'artifactKey', 'owner', 'account', 'RevisionId'].includes(artifact)) throw new Error('Unknown metadata key.');
    const value = readJson(configFile)[artifact];
    if (typeof value !== 'string' || !value) throw new Error(`Missing metadata: ${artifact}`);
    console.log(value);
    return;
  }
  if (mode === 'merge-api') {
    writeJson(path.join(output, 'api-environment.json'), mergeApiEnvironment(readJson(configFile), readJson(path.join(output, 'api-environment.patch.json'))));
    return;
  }
  if (!['plan', 'check'].includes(mode)) throw new Error('Usage: node scripts/prepare-media.js [plan|check] [config.json] [artifact.zip]');
  const prepared = prepare(readJson(configFile), artifact);
  if (mode === 'check' && (prepared.plan.missing.length || prepared.plan.errors.length)) {
    throw new Error(`Configuration is incomplete. Missing: ${prepared.plan.missing.join(', ') || 'none'}. ${prepared.plan.errors.join(' ')}`);
  }
  writeJson(path.join(output, 'plan.json'), prepared.plan);
  writeJson(path.join(output, 'parameters.json'), prepared.parameters);
  writeJson(path.join(output, 'api-environment.patch.json'), prepared.apiEnvironment);
  writeJson(path.join(output, 'required-role-policy.json'), prepared.requiredPolicy);
  console.log('Offline media configuration written to .build/media/. No AWS requests were made.');
  if (prepared.plan.missing.length) console.log(`Fill in later: ${prepared.plan.missing.join(', ')}`);
  if (prepared.plan.errors.length) console.log(`Configuration errors: ${prepared.plan.errors.join(' ')}`);
}

if (require.main === module) {
  try { main(process.argv.slice(2)); }
  catch (err) { console.error(err.message); process.exitCode = 1; }
}

module.exports = { prepare, validateConfig, mergeApiEnvironment };
