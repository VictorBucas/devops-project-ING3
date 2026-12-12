import express from 'express';
import { processJob } from './processor.js';

export function createWorkerHealthApp({ store, metrics, config }) {
  const app = express();
  app.disable('x-powered-by');

  app.get('/health/live', (_req, res) => {
    res.status(200).json({
      status: 'alive',
      service: 'worker',
      version: config.appVersion,
      uptimeSeconds: Math.floor(process.uptime()),
    });
  });

  app.get('/health', async (_req, res) => {
    const redisUp = await store.ping();
    metrics.dependencyUp.set({ dependency: 'redis' }, redisUp ? 1 : 0);

    if (!redisUp) {
      return res.status(503).json({
        status: 'degraded',
        service: 'worker',
        version: config.appVersion,
        uptimeSeconds: Math.floor(process.uptime()),
        dependencies: { redis: 'down' },
      });
    }

    const queueDepth = await store.getQueueDepth();
    metrics.jobsQueueDepth.set(queueDepth);

    return res.status(200).json({
      status: 'ok',
      service: 'worker',
      version: config.appVersion,
      uptimeSeconds: Math.floor(process.uptime()),
      dependencies: { redis: 'up' },
      queueDepth,
    });
  });

  app.get('/metrics', async (_req, res, next) => {
    try {
      const redisUp = await store.ping();
      metrics.dependencyUp.set({ dependency: 'redis' }, redisUp ? 1 : 0);
      if (redisUp) {
        const depth = await store.getQueueDepth();
        metrics.jobsQueueDepth.set(depth);
      }

      res.set('Content-Type', metrics.register.contentType);
      res.status(200).send(await metrics.register.metrics());
    } catch (err) {
      next(err);
    }
  });

  return app;
}

export function createWorker({ store, logger, metrics, config }) {
  let running = false;

  async function processOneJob(jobId) {
    const job = await store.getJob(jobId);
    if (!job) {
      logger.warn({ jobId }, 'Job ID popped from queue was not found in store');
      return null;
    }

    const startNs = process.hrtime.bigint();
    metrics.workerActiveJobs.inc();

    const processingJob = {
      ...job,
      status: 'processing',
      startedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    await store.updateJob(processingJob);

    logger.info({ jobId: job.id, jobType: job.type }, 'Processing job started');

    try {
      const result = processJob(processingJob);
      const durationSec = Number(process.hrtime.bigint() - startNs) / 1e9;
      const durationMs = Number((durationSec * 1000).toFixed(2));
      const completedAt = new Date().toISOString();

      const completedJob = {
        ...processingJob,
        status: 'completed',
        result,
        error: null,
        completedAt,
        updatedAt: completedAt,
        durationMs,
      };
      await store.updateJob(completedJob);

      metrics.jobsProcessedTotal.inc({ type: job.type, status: 'completed' });
      metrics.jobProcessingDurationSeconds.observe({ type: job.type }, durationSec);

      logger.info(
        { jobId: job.id, jobType: job.type, status: 'completed', durationMs },
        'Processing job completed'
      );
      return completedJob;
    } catch (err) {
      const durationSec = Number(process.hrtime.bigint() - startNs) / 1e9;
      const durationMs = Number((durationSec * 1000).toFixed(2));
      const completedAt = new Date().toISOString();

      const failedJob = {
        ...processingJob,
        status: 'failed',
        result: null,
        error: err.message,
        completedAt,
        updatedAt: completedAt,
        durationMs,
      };
      await store.updateJob(failedJob);

      metrics.jobsProcessedTotal.inc({ type: job.type || 'unknown', status: 'failed' });
      metrics.jobProcessingDurationSeconds.observe({ type: job.type || 'unknown' }, durationSec);

      logger.error(
        { jobId: job.id, jobType: job.type, status: 'failed', durationMs, err: err.message },
        'Processing job failed'
      );
      return failedJob;
    } finally {
      metrics.workerActiveJobs.dec();
      try {
        const depth = await store.getQueueDepth();
        metrics.jobsQueueDepth.set(depth);
      } catch {
        // Best-effort gauge update
      }
    }
  }

  async function pollOnce() {
    const jobId = await store.popNextJobId(config.workerPollTimeoutSeconds);
    if (!jobId) {
      return null;
    }
    return processOneJob(jobId);
  }

  async function start() {
    running = true;
    logger.info({ queueKey: config.queueKey }, 'Queue consumer loop started');

    while (running) {
      try {
        const redisUp = await store.ping();
        metrics.dependencyUp.set({ dependency: 'redis' }, redisUp ? 1 : 0);
        if (!redisUp) {
          await new Promise((resolve) => setTimeout(resolve, 1000));
          continue;
        }
        await pollOnce();
      } catch (err) {
        if (running) {
          logger.error({ err: err.message }, 'Error in worker polling loop');
          await new Promise((resolve) => setTimeout(resolve, 1000));
        }
      }
    }

    logger.info('Queue consumer loop stopped');
  }

  function stop() {
    running = false;
  }

  return {
    processOneJob,
    pollOnce,
    start,
    stop,
  };
}
