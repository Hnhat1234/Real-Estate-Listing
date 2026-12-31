import http from 'k6/http';
import { sleep } from 'k6';
import { Counter } from 'k6/metrics';

const BASE_URL = (__ENV.BASE_URL || 'https://36aponhpcj.execute-api.ap-southeast-2.amazonaws.com/v1').replace(/\/+$/, '');
const ENDPOINT = __ENV.ENDPOINT || 'listings';
const VUS = Number(__ENV.VUS || 100);
const RAMP = __ENV.RAMP || (VUS >= 10000 ? '20s' : '10s');
const HOLD = __ENV.HOLD || '30s';
const DOWN = __ENV.DOWN || '5s';
const THINK = Number(__ENV.THINK_SECONDS || 0.5);
const LOGIN_PASSWORD = __ENV.LOGIN_PASSWORD || 'LoadTestPassword123!';
const LOGIN_USERS = Number(__ENV.LOGIN_USERS || 1000);

export const options = {
  scenarios: {
    load: {
      executor: 'ramping-vus',
      startVUs: 0,
      stages: [
        { duration: RAMP, target: VUS },
        { duration: HOLD, target: VUS },
        { duration: DOWN, target: 0 },
      ],
      gracefulRampDown: '10s',
      gracefulStop: '30s',
    },
  },
  summaryTrendStats: ['avg', 'min', 'med', 'max', 'p(90)', 'p(95)', 'p(99)'],
  noConnectionReuse: false,
  userAgent: 'k6-loadtest/1.0',
  systemTags: ['method', 'status', 'name'],
};

const status2xx = new Counter('status_2xx');
const status3xx = new Counter('status_3xx');
const status429 = new Counter('status_429');
const status4xx = new Counter('status_4xx_non429');
const status5xx = new Counter('status_5xx');
const statusOther = new Counter('status_other');

function record(res) {
  const status = res.status;
  if (status >= 200 && status < 300) status2xx.add(1);
  else if (status >= 300 && status < 400) status3xx.add(1);
  else if (status === 429) status429.add(1);
  else if (status >= 400 && status < 500) status4xx.add(1);
  else if (status >= 500 && status < 600) status5xx.add(1);
  else statusOther.add(1);
}

export function setup() {
  if (ENDPOINT !== 'listing-detail') return {};
  const res = http.get(`${BASE_URL}/listings?limit=100&sort=newest`, { tags: { name: 'setup' } });
  if (res.status !== 200) throw new Error(`setup failed to load listing ids: HTTP ${res.status}`);
  const data = res.json('data') || [];
  const ids = data.map((row) => row.id).filter(Boolean);
  if (ids.length === 0) throw new Error('setup found no listing ids');
  return { ids };
}

export default function (data) {
  const headers = { 'Content-Type': 'application/json' };

  if (ENDPOINT === 'listings') {
    record(http.get(`${BASE_URL}/listings?limit=20`, { tags: { endpoint: 'listings' } }));
  } else if (ENDPOINT === 'listing-detail') {
    const ids = data.ids;
    const id = ids[(__VU - 1 + __ITER) % ids.length];
    record(http.get(`${BASE_URL}/listings/${id}`, { tags: { endpoint: 'listing-detail' } }));
  } else if (ENDPOINT === 'register') {
    const suffix = `${__VU}-${__ITER}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const body = JSON.stringify({
      email: `loadtest-reg-${suffix}@loadtest.invalid`,
      password: 'LoadTest-Password-123!',
      displayName: 'Load Test User',
    });
    record(http.post(`${BASE_URL}/auth/register`, body, { headers, tags: { endpoint: 'register' } }));
  } else if (ENDPOINT === 'login') {
    const index = (__VU - 1) % LOGIN_USERS;
    const body = JSON.stringify({
      email: `loadtest-login-${index}@loadtest.invalid`,
      password: LOGIN_PASSWORD,
    });
    record(http.post(`${BASE_URL}/auth/login`, body, { headers, tags: { endpoint: 'login' } }));
  } else {
    throw new Error(`Unknown ENDPOINT: ${ENDPOINT}`);
  }

  if (THINK > 0) sleep(THINK);
}

export function handleSummary(data) {
  const metrics = data.metrics;
  const get = (name) => metrics[name]?.values?.count ?? 0;
  const duration = metrics.http_req_duration?.values || {};
  const reqs = metrics.http_reqs?.values || {};
  const failed = metrics.http_req_failed?.values || {};

  const lines = [
    `ENDPOINT=${ENDPOINT} VUS=${VUS}`,
    `http_reqs=${reqs.count ?? 0} rate=${Number(reqs.rate ?? 0).toFixed(2)}/s`,
    `http_req_failed=${(Number(failed.rate ?? 0) * 100).toFixed(2)}%`,
    `duration_ms avg=${Number(duration.avg ?? 0).toFixed(1)} med=${Number(duration.med ?? 0).toFixed(1)} p90=${Number(duration['p(90)'] ?? 0).toFixed(1)} p95=${Number(duration['p(95)'] ?? 0).toFixed(1)} p99=${Number(duration['p(99)'] ?? 0).toFixed(1)} max=${Number(duration.max ?? 0).toFixed(1)}`,
    `status 2xx=${get('status_2xx')} 3xx=${get('status_3xx')} 429=${get('status_429')} 4xx=${get('status_4xx_non429')} 5xx=${get('status_5xx')} other=${get('status_other')}`,
  ];

  const out = { stdout: `\n=== SUMMARY ===\n  ${lines.join('\n  ')}\n` };
  if (__ENV.RESULT_PATH) out[__ENV.RESULT_PATH] = JSON.stringify(data, null, 2);
  return out;
}
