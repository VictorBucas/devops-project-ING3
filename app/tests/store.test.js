import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { InMemoryJobStore } from '../src/store.js';

describe('InMemoryJobStore', () => {
  it('enqueues and pops jobs in FIFO order', async () => {
    const store = new InMemoryJobStore();

    await store.enqueue({ id: 'job-1', type: 'text_stats', status: 'queued' });
    await store.enqueue({ id: 'job-2', type: 'number_stats', status: 'queued' });

    assert.equal(await store.getQueueDepth(), 2);
    assert.equal(await store.popNextJobId(), 'job-1');
    assert.equal(await store.popNextJobId(), 'job-2');
    assert.equal(await store.popNextJobId(), null);
    assert.equal(await store.getQueueDepth(), 0);
  });

  it('stores, updates, and lists recent jobs newest first', async () => {
    const store = new InMemoryJobStore();

    await store.enqueue({ id: 'job-1', status: 'queued' });
    await store.enqueue({ id: 'job-2', status: 'queued' });
    await store.updateJob({ id: 'job-1', status: 'completed', result: { ok: true } });

    const job1 = await store.getJob('job-1');
    assert.equal(job1.status, 'completed');
    assert.deepEqual(job1.result, { ok: true });

    const recent = await store.listJobs(1);
    assert.equal(recent.length, 1);
    assert.equal(recent[0].id, 'job-2');
  });

  it('reports unhealthy status and fails operations when store is down', async () => {
    const store = new InMemoryJobStore({ healthy: false });

    assert.equal(await store.ping(), false);
    await assert.rejects(() => store.enqueue({ id: 'job-1' }), /Store unavailable/);
    await assert.rejects(() => store.getJob('job-1'), /Store unavailable/);
  });
});
