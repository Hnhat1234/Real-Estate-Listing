# AWS dev test evidence

The tests ran on 2026-12-31 UTC against the dev API Gateway `v1` stage in `ap-southeast-2`. Both scripts came from `main` at commit `2a402a0`.

| Test | UTC time | Result | Screenshot |
| --- | --- | --- | --- |
| API integration | 19:20:40–19:20:52 | 45 passed, 0 failed | [Terminal output](api-integration-dev.png) |
| k6 `GET /listings?limit=20` | 19:21:21–19:22:06 | 284 HTTP 2xx responses, 0 HTTP failures, p95 161.4 ms | [Terminal output](k6-listings-dev.png) |

The integration suite used Node.js 22.24.0 and covered public reads, public auth validation, and unauthenticated requests to protected routes. The authenticated user and admin suites were skipped because dev test credentials were unavailable. The runner prints these two suite skips before the per-case totals.

The integration script ran from a temporary copy with `proccess.env.BASE_URL` corrected to `process.env.BASE_URL`.

The k6 v2.4.0 run ramped up to 5 virtual users over 10 seconds, held for 30 seconds, and ramped down over 5 seconds. The run received zero HTTP 429 and 5xx responses.
