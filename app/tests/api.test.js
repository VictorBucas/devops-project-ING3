import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { Writable } from 'node:stream';
import { loadConfig } from '../src/config.js';
import { createLogger } from '../src/logger.js';
import { createMetrics } from '../src/metrics.js';
import { InMemoryJobStore } from '../src/store.js';
import { createApiApp } from '../src/app.js';
import { createWorker } from '../src/workerRunner.js';

describe('Data-Processing REST API', () => {
  let store;
  let metrics;
  let config;
  let logLines;
  let server;
  let baseUrl;
  let logger;

  beforeEach(async () => {
    logLines = [];
    const destination = new Writable({
      write(chunk, _encoding, callback) {
        for (const line of chunk.toString('utf8').split('\n')) {
          if (line.trim()) {
            logLines.push(line);
          }
        }
        callback();
      },
    });

    config = loadConfig({ APP_VERSION: 'sha-test123' });
    logger = createLogger({
      service: 'data-processing-api-test',
      version: config.appVersion,
      level: 'info',
      destination,
    });
    store = new InMemoryJobStore();
    metrics = createMetrics({ service: 'data-processing-api-test', collectDefault: false });
    const app = createApiApp({ store, logger, metrics, config });

    server = await new Promise((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  afterEach(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  it('serves /health/live and /health with Redis dependency state', async () => {
    const liveRes = await fetch(`${baseUrl}/health/live`);
    assert.equal(liveRes.status, 200);
    assert.equal(liveRes.headers.get('x-powered-by'), null);
    assert.ok(liveRes.headers.get('x-request-id'));

    const healthRes = await fetch(`${baseUrl}/health`);
    assert.equal(healthRes.status, 200);
    const body = await healthRes.json();
    assert.equal(body.status, 'ok');
    assert.equal(body.version, 'sha-test123');
    assert.equal(body.dependencies.redis, 'up');

    store.healthy = false;
    const downRes = await fetch(`${baseUrl}/health`);
    assert.equal(downRes.status, 503);
    assert.equal((await downRes.json()).dependencies.redis, 'down');
  });

  it('enqueues a job via API, processes it via worker, and retrieves completed result', async () => {
    const submitRes = await fetch(`${baseUrl}/api/v1/jobs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'number_stats',
        payload: { values: [5, 10, 15, 20] },
      }),
    });

    assert.equal(submitRes.status, 202);
    const submitted = await submitRes.json();
    assert.equal(submitted.status, 'queued');
    assert.equal(submitted.type, 'number_stats');
    assert.ok(submitted.id);

    const listRes = await fetch(`${baseUrl}/api/v1/jobs`);
    assert.equal(listRes.status, 200);
    const listBody = await listRes.json();
    assert.equal(listBody.queueDepth, 1);
    assert.equal(listBody.count, 1);

    const worker = createWorker({ store, logger, metrics, config });
    await worker.pollOnce();

    const getRes = await fetch(`${baseUrl}/api/v1/jobs/${submitted.id}`);
    assert.equal(getRes.status, 200);
    const { job } = await getRes.json();
    assert.equal(job.status, 'completed');
    assert.deepEqual(job.result, {
      count: 4,
      sum: 50,
      min: 5,
      max: 20,
      mean: 12.5,
      median: 12.5,
    });
  });

  it('returns 400 on invalid payloads or malformed JSON, and 404 on unknown IDs/routes', async () => {
    const invalidTypeRes = await fetch(`${baseUrl}/api/v1/jobs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'invalid', payload: {} }),
    });
    assert.equal(invalidTypeRes.status, 400);

    const malformedRes = await fetch(`${baseUrl}/api/v1/jobs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{"broken":',
    });
    assert.equal(malformedRes.status, 400);
    assert.equal((await malformedRes.json()).error, 'Malformed JSON body');

    const notFoundJob = await fetch(`${baseUrl}/api/v1/jobs/does-not-exist`);
    assert.equal(notFoundJob.status, 404);

    const notFoundRoute = await fetch(`${baseUrl}/api/v1/unknown`);
    assert.equal(notFoundRoute.status, 404);
  });

  it('exposes Prometheus metrics and writes structured JSON logs', async () => {
    await fetch(`${baseUrl}/api/v1/types`);
    await fetch(`${baseUrl}/api/v1/jobs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'text_stats',
        payload: { text: 'Prometheus metrics and Loki JSON logs' },
      }),
    });

    const metricsRes = await fetch(`${baseUrl}/metrics`);
    assert.equal(metricsRes.status, 200);
    const metricsBody = await metricsRes.text();
    assert.match(metricsBody, /http_requests_total/);
    assert.match(metricsBody, /http_request_duration_seconds/);
    assert.match(metricsBody, /jobs_submitted_total\{type="text_stats"/);
    assert.match(metricsBody, /jobs_queue_depth\{service="data-processing-api-test"\} 1/);

    assert.ok(logLines.length >= 2, 'Expected structured JSON log entries');
    for (const line of logLines) {
      const parsed = JSON.parse(line);
      assert.equal(parsed.service, 'data-processing-api-test');
      assert.ok(parsed.level);
      assert.ok(parsed.time);
      assert.ok(parsed.msg);
    }
  });
});
