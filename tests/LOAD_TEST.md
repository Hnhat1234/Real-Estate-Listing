# LOAD TEST

Integration-only k6 load tests against the deployed dev API Gateway:

```
https://{BASE_URL}/v1
```

The load test measures how well frequently used endpoints handle requests under a number of VUs.

## Method

- **Generator:** k6 v2.4.0 on a temporary `c7i.4xlarge` (16 vCPU / 32 GiB) EC2 instance in `ap-southeast-2`.
- **Endpoints:**
  - `GET /listings?limit=20`
  - `GET /listings/{id}` (IDs fetched once in `setup()`, spread across VUs)
  - `POST /auth/register` (unique email per iteration)
  - `POST /auth/login` (round-robin across the 1000 verified test accounts)
- **Workload:** each endpoint was run separately at 1000, 5000, and 10000 VUs. Per run: ramp up (10 s; 20 s for 10000 VUs) → hold 30 s → ramp down 5 s, with 0.5 s think time.
- **Metrics:** k6 counters for 2xx/429/5xx and request rate; CloudWatch Lambda (`Invocations`, `Errors`, `Throttles`, `Duration`, `ConcurrentExecutions`), API Gateway (`Count`, `4xx`, `5xx`, `Latency`, `IntegrationLatency`), and RDS (`CPUUtilization`, `DatabaseConnections`).
- **Artifacts:** summaries, logs, and k6 scripts archived at `s3://real-estate-listing-dev-loadtest-065158220553`.

## Results

Load test results:

| Endpoint | VUs | Requests | Attempted rate | 2xx | 429 | 503 | Failure |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `GET /listings` | 1000 | 74,187 | 1,631/s | 4,473 | 0 | 69,714 | 93.97% |
| `GET /listings` | 5000 | 371,550 | 8,174/s | 2,322 | 0 | 369,228 | 99.38% |
| `GET /listings` | 10000 | 808,559 | 14,565/s | 2,179 | 309,673 | 496,707 | 99.73% |
| `GET /listings/{id}` | 1000 | 74,234 | 1,632/s | 4,498 | 0 | 69,735 | 93.94% |
| `GET /listings/{id}` | 5000 | 371,541 | 8,168/s | 2,291 | 0 | 369,249 | 99.38% |
| `GET /listings/{id}` | 10000 | 810,779 | 14,592/s | 1,823 | 451,953 | 357,002 | 99.78% |
| `POST /auth/register` | 1000 | 73,626 | 1,614/s | 1,893 | 0 | 71,733 | 97.43% |
| `POST /auth/register` | 5000 | 370,798 | 8,133/s | 1,033 | 2 | 369,763 | 99.72% |
| `POST /auth/register` | 10000 | 786,300 | 14,124/s | 1,079 | 313,760 | 471,461 | 99.86% |
| `POST /auth/login` | 1000 | 73,962 | 1,619/s | 1,864 | 30,561 | 41,537 | 97.48% |
| `POST /auth/login` | 5000 | 370,935 | 8,131/s | 975 | 0 | 369,960 | 99.74% |
| `POST /auth/login` | 10000 | 785,670 | 14,118/s | 906 | 320,309 | 464,455 | 99.88% |

Successful-request latency:

| Endpoint | avg | med | p95 | p99 |
| --- | --- | --- | --- | --- |
| `GET /listings` | 20.3 ms | 18.1 ms | 26.3 ms | 88.9 ms |
| `GET /listings/{id}` | 17.5 ms | 16.8 ms | 20.6 ms | 30.4 ms |
| `POST /auth/register` | 201.6 ms | 197.8 ms | 223.3 ms | 366.8 ms |
| `POST /auth/login` | 201.6 ms | 201.0 ms | 215.6 ms | 249.1 ms |

Rejected requests return in ~7.5 ms, so the failure latency in the k6 summaries does not represent server work.

## Conclusion

The failure rate comes from the Lambda concurrency limit being only ```10```. Most of the requests are throttled because of it, not because of application errors. The API Gateway will be set up with the suite rate limit: ```Burst limit = 10```, ```Rate limit = 1000```.