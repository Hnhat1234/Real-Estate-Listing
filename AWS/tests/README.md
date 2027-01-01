# AWS dev test evidence

The API tests ran on 2027-01-01 UTC against the dev API Gateway `v1` stage in `ap-southeast-2`. Both scripts came from `main` at commit `2a402a0`. Each screenshot was captured from the XTerm window that ran the command, immediately after it finished.

| Test | UTC time | Result | Screenshot |
| --- | --- | --- | --- |
| API integration | 04:59:39–05:01:00 | 32 passed, 13 failed with HTTP 500 | [XTerm screenshot](api-integration-dev.png) |
| k6 `GET /listings?limit=20` | 05:01:01–05:01:49 | 34 HTTP 5xx responses out of 34 requests | [XTerm screenshot](k6-listings-dev.png) |

The integration suite used Node.js 22.24.0. `GET /health` returned HTTP 200. The failing cases included listing reads, location suggestions, and account and email requests. The authenticated user and admin suites were skipped because dev test credentials were unavailable. The runner prints these two suite skips before the per-case totals.

The integration script ran from a temporary copy with `proccess.env.BASE_URL` corrected to `process.env.BASE_URL`.

The k6 v2.4.0 run used up to 5 virtual users with a 10-second ramp-up, a 30-second hold, and a 5-second ramp-down. The HTTP failure rate was 100%, and the p95 response time across failed requests was 5,655.8 ms. The k6 process completed with exit code 0, with HTTP failures recorded in the summary.

## CloudFront dev smoke test

On 2027-01-02 at 00:17 Vietnam time (UTC+07:00), Chrome rendered the dev homepage at `https://d2gl3wdx66uvp5.cloudfront.net/` with its navigation, styles, logo, and hero image visible. The [Chrome window screenshot](cloudfront-home-dev.png) shows the URL and the rendered page.

| Request | HTTP status | Content type |
| --- | --- | --- |
| `/` | 200 | `text/html` |
| `/_next/static/chunks/1s2jqm4bzm_-k.css` | 200 | `text/css` |
| `/_next/static/chunks/0umeznvse3pjv.js` | 200 | `text/javascript` |
| `/nookwell/hero.webp` | 200 | `image/webp` |
| `/nookwell/nookwell-mark.svg` | 200 | `image/svg+xml` |

The homepage response had a `Via` header from CloudFront. The dev API returned HTTP 500 for `GET /listings?limit=1` during the same check.
