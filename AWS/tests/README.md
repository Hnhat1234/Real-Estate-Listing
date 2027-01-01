# AWS dev test evidence

The tests ran on 2027-01-01 UTC against the dev API Gateway `v1` stage in `ap-southeast-2`. Both scripts came from `main` at commit `2a402a0`. Each screenshot was captured from the XTerm window that ran the command, immediately after it finished.

| Test | UTC time | Result | Screenshot |
| --- | --- | --- | --- |
| API integration | 04:59:39–05:01:00 | 32 passed, 13 failed with HTTP 500 | [XTerm screenshot](api-integration-dev.png) |
| k6 `GET /listings?limit=20` | 05:01:01–05:01:49 | 34 HTTP 5xx responses out of 34 requests | [XTerm screenshot](k6-listings-dev.png) |

The integration suite used Node.js 22.24.0. `GET /health` returned HTTP 200. The failing cases included listing reads, location suggestions, and account and email requests. The authenticated user and admin suites were skipped because dev test credentials were unavailable. The runner prints these two suite skips before the per-case totals.

The integration script ran from a temporary copy with `proccess.env.BASE_URL` corrected to `process.env.BASE_URL`.

The k6 v2.4.0 run used up to 5 virtual users with a 10-second ramp-up, a 30-second hold, and a 5-second ramp-down. The HTTP failure rate was 100%, and the p95 response time across failed requests was 5,655.8 ms. The k6 process completed with exit code 0, with HTTP failures recorded in the summary.
