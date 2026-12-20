# Media pipeline setup

Status: prepared locally; not deployed or verified on AWS. Rekognition calls use its existing label and moderation APIs. There is no model training step.

## Use now: offline preparation

From the repository root:

```powershell
node scripts/prepare-media.js
```

This writes a plan, CloudFormation parameters, an API environment patch, and a required-role policy reference into Git-ignored `.build/media/`. It lists missing values and makes no AWS requests. The sample intentionally leaves resource names/ARNs blank when they are not known.

Docker Compose installs backend dependencies before migration/startup, uses `db:5432` inside its network, and exposes PostgreSQL on host port `5433` by default. It forwards the media bucket, worker name, confidence thresholds, and temporary AWS session token. AWS settings can remain empty for development that does not upload or analyze images. To check backend syntax:

```powershell
cd backend
npm run build
```

Real image analysis requires the AWS resources and permissions described below.

## Fill in later

Copy `config.example.json` to Git-ignored `config.local.json`, then fill in:

| Value | Source |
| --- | --- |
| `region` | `us-east-1`, or `us-west-2` |
| `apiFunctionName` | Existing API Lambda name; use the unqualified function name |
| `LambdaRoleArn` | Existing `LabRole`; the template creates no IAM roles or policies |
| `MediaBucketName` | New globally unique media bucket name |
| `ArtifactBucketName` | Existing artifact bucket in the selected account and region |
| `PrivateSubnetIds`, `LambdaSecurityGroupIds` | Existing VPC resources; provide two distinct private subnets |
| `DbHost`, `DbPort`, `DbName` | Existing private PostgreSQL/PostGIS endpoint |
| `DatabaseSecretArn` | Existing same-region Secrets Manager secret containing `username` and `password` |
| `WebOrigin`, `Owner` | Browser origin and team/resource owner |

The template prepares a private, encrypted, versioned media bucket; an S3 trigger limited to `listings/`; Lambda with `ingester.handler`; logs; and an SQS destination for failed asynchronous events. It reuses the supplied role and resolves database credentials from Secrets Manager at deployment into the worker environment. Changing only the secret does not refresh those environment values; update the function when credentials rotate.

VPC, private RDS, the DB secret, artifact bucket, API Lambda, and their network access are prerequisites. Apply the database migrations first. With no NAT, prepare the S3 gateway endpoint and the required interface endpoints: Rekognition and SQS for the worker, and Lambda for API reprocessing. Configure endpoint security groups/private DNS and allow Lambda-to-RDS traffic on 5432. The API's own database settings remain separately configured.

Review `.build/media/required-role-policy.json` against the existing execution role before deployment. It lists S3 object access, Rekognition, worker invocation, SQS delivery, logs, and VPC ENI permissions. It is a reference only and is never attached automatically. The deploy identity additionally needs CloudFormation, artifact upload, resource provisioning, `iam:PassRole` for LabRole, and `secretsmanager:GetSecretValue` for the DB secret (plus KMS decrypt if that secret uses a customer-managed key). Real permissions and network reachability remain unverified.

## Deploy later, only when requested

Run in Bash/WSL/Linux with Node, npm, Python 3 (`python`, or set `MEDIA_PYTHON`), unzip, AWS CLI v2, and temporary lab credentials. Packaging itself only needs Node/npm and Python; it installs dependencies and creates a local archive:

```bash
bash scripts/package-media.sh
node scripts/prepare-media.js check aws/media/config.local.json .build/media/worker.zip
```

The following explicit command contacts AWS and creates/updates resources. It has not been run:

```bash
bash scripts/deploy-media.sh deploy aws/media/config.local.json .build/media/worker.zip
```

The default `bash scripts/deploy-media.sh` command only prepares the offline plan. No workflow invokes deployment of this stack. The deploy branch uploads a content-versioned ZIP, deploys the stack, and merges media settings into the existing API environment using its revision ID. It preserves DB/JWT settings and clears `MEDIA_PUBLIC_BASE_URL` so normal media access uses signed URLs. It does not publish/update an API version alias; if API Gateway points to a published alias, publish a new API version and update the alias after reviewing the changes.

Use new bucket/worker names; existing manually created resources need a reviewed import/adaptation first. After deployment, upload a real JPEG/PNG through the API, inspect Lambda logs, confirm labels and image status in RDS, exercise manual review/reprocessing, and inspect the failure destination. A failed API environment update can leave a successfully created media stack; fix that step and rerun with the same configuration. Stack deletion retains the media bucket and its objects.

References: [S3 notifications](https://docs.aws.amazon.com/lambda/latest/dg/with-s3.html), [Lambda environment replacement](https://docs.aws.amazon.com/lambda/latest/dg/configuration-envvars.html), [Secrets Manager dynamic references](https://docs.aws.amazon.com/AWSCloudFormation/latest/UserGuide/dynamic-references-secretsmanager.html).
