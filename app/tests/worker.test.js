import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Writable } from 'node:stream';
import { loadConfig } from '../src/config.js';
import { createLogger } from '../src/logger.js';
import { createMetrics } from '../src/metrics.js';
import { InMemoryJobStore } from '../src/store.js';
import { createWorker, createWorkerHealthApp } from '../src/workerRunner.js';

function createSilentLogger() {
  const destination = new Writable({
    write(_chunk, _enc, cb) {
      cb();
    },
  });
  return createLogger({ service: 'test-worker', level: 'silent', destination });
}

describe('Queue Consumer Worker', () => {
  it('pops and processes a valid queued job to completion', async () => {
    const config = loadConfig({});
    const store = new InMemoryJobStore();
    const metrics = createMetrics({ service: 'test-worker', collectDefault: false });
    const worker = createWorker({ store, logger: createSilentLogger(), metrics, config });

    await store.enqueue({
      id: 'job-ok-1',
      type: 'text_stats',
      payload: { text: 'hello devops world' },
      status: 'queued',
      createdAt: new Date().toISOString(),
    });

    const processed = await worker.pollOnce();
    assert.equal(processed.status, 'completed');
    assert.equal(processed.result.wordCount, 3);
    assert.equal(processed.error, null);
    assert.equal(typeof processed.durationMs, 'number');

    const stored = await store.getJob('job-ok-1');
    assert.equal(stored.status, 'completed');
    assert.equal(await store.getQueueDepth(), 0);

    const metricsOutput = await metrics.register.metrics();
    assert.match(metricsOutput, /jobs_processed_total\{type="text_stats",status="completed",service="test-worker"\} 1/);
  });

  it('marks invalid jobs as failed and records failed metrics without crashing', async () => {
    const config = loadConfig({});
    const store = new InMemoryJobStore();
    const metrics = createMetrics({ service: 'test-worker', collectDefault: false });
    const worker = createWorker({ store, logger: createSilentLogger(), metrics, config });

    await store.enqueue({
      id: 'job-bad-1',
      type: 'number_stats',
      payload: { values: [] },
      status: 'queued',
    });

    const processed = await worker.pollOnce();
    assert.equal(processed.status, 'failed');
    assert.match(processed.error, /non-empty array/);

    const metricsOutput = await metrics.register.metrics();
    assert.match(metricsOutput, /jobs_processed_total\{type="number_stats",status="failed",service="test-worker"\} 1/);
  });

  it('returns null when the queue is empty or job record is missing', async () => {
    const config = loadConfig({});
    const store = new InMemoryJobStore();
    const metrics = createMetrics({ service: 'test-worker', collectDefault: false });
    const worker = createWorker({ store, logger: createSilentLogger(), metrics, config });

    assert.equal(await worker.pollOnce(), null);
    assert.equal(await worker.processOneJob('missing-id'), null);
  });

  it('exposes /health, /health/live, and /metrics endpoints on worker health server', async () => {
    const config = loadConfig({ APP_VERSION: 'test-sha' });
    const store = new InMemoryJobStore();
    const metrics = createMetrics({ service: 'test-worker', collectDefault: false });
    const app = createWorkerHealthApp({ store, metrics, config });

    const server = await new Promise((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const baseUrl = `http://127.0.0.1:${server.address().port}`;

    try {
      const liveRes = await fetch(`${baseUrl}/health/live`);
      assert.equal(liveRes.status, 200);
      assert.equal((await liveRes.json()).service, 'worker');

      const healthRes = await fetch(`${baseUrl}/health`);
      assert.equal(healthRes.status, 200);
      assert.equal((await healthRes.json()).dependencies.redis, 'up');

      store.healthy = false;
      const degradedRes = await fetch(`${baseUrl}/health`);
      assert.equal(degradedRes.status, 503);
      assert.equal((await degradedRes.json()).status, 'degraded');

      const metricsRes = await fetch(`${baseUrl}/metrics`);
      assert.equal(metricsRes.status, 200);
      const metricsText = await metricsRes.text();
      assert.match(metricsText, /dependency_up\{dependency="redis",service="test-worker"\} 0/);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
});
