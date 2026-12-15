import crypto from 'node:crypto';
import express from 'express';
import { SUPPORTED_JOB_TYPES, validateJobInput } from './processor.js';

function normalizeRoute(req) {
  if (req.route && req.route.path) {
    return `${req.baseUrl || ''}${req.route.path}`;
  }
  return req.path || 'unknown';
}

export function createApiApp({ store, logger, metrics, config }) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));

  app.use((req, res, next) => {
    const requestId = req.get('x-request-id') || crypto.randomUUID();
    const startNs = process.hrtime.bigint();
    req.requestId = requestId;
    res.setHeader('x-request-id', requestId);

    res.on('finish', () => {
      const durationSec = Number(process.hrtime.bigint() - startNs) / 1e9;
      const route = normalizeRoute(req);
      const statusCode = String(res.statusCode);

      metrics.httpRequestsTotal.inc({
        method: req.method,
        route,
        status_code: statusCode,
      });
      metrics.httpRequestDurationSeconds.observe(
        {
          method: req.method,
          route,
          status_code: statusCode,
        },
        durationSec
      );

      if (route !== '/metrics') {
        logger.info(
          {
            requestId,
            method: req.method,
            path: req.originalUrl,
            route,
            statusCode: res.statusCode,
            durationMs: Number((durationSec * 1000).toFixed(2)),
          },
          'HTTP request completed'
        );
      }
    });

    next();
  });

  app.get('/health/live', (_req, res) => {
    res.status(200).json({
      status: 'alive',
      service: 'api',
      version: config.appVersion,
      uptimeSeconds: Math.floor(process.uptime()),
    });
  });
    
  app.get('/error', (_req, res) => {
    res.status(500).json({
      status: 'error',
      service: 'api',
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
        service: 'api',
        version: config.appVersion,
        uptimeSeconds: Math.floor(process.uptime()),
        dependencies: { redis: 'down' },
      });
    }

    const queueDepth = await store.getQueueDepth();
    metrics.jobsQueueDepth.set(queueDepth);

    return res.status(200).json({
      status: 'ok',
      service: 'api',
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

  app.get('/api/v1/types', (_req, res) => {
    res.status(200).json({ supportedTypes: SUPPORTED_JOB_TYPES });
  });

  app.post('/api/v1/jobs', async (req, res, next) => {
    try {
      const { type, payload } = req.body || {};
      const validation = validateJobInput(type, payload);
      if (!validation.valid) {
        return res.status(400).json({ error: validation.error });
      }

      const now = new Date().toISOString();
      const job = {
        id: crypto.randomUUID(),
        type,
        payload,
        status: 'queued',
        createdAt: now,
        updatedAt: now,
        startedAt: null,
        completedAt: null,
        durationMs: null,
        result: null,
        error: null,
      };

      await store.enqueue(job);
      metrics.jobsSubmittedTotal.inc({ type });
      const queueDepth = await store.getQueueDepth();
      metrics.jobsQueueDepth.set(queueDepth);

      logger.info(
        { requestId: req.requestId, jobId: job.id, jobType: job.type, queueDepth },
        'Job enqueued'
      );

      return res.status(202).json({
        id: job.id,
        type: job.type,
        status: job.status,
        createdAt: job.createdAt,
      });
    } catch (err) {
      return next(err);
    }
  });

  app.get('/api/v1/jobs', async (req, res, next) => {
    try {
      const requestedLimit = Number.parseInt(req.query.limit, 10);
      const limit = Number.isInteger(requestedLimit) && requestedLimit > 0 ? requestedLimit : 20;
      const [jobs, queueDepth] = await Promise.all([store.listJobs(limit), store.getQueueDepth()]);

      return res.status(200).json({
        queueDepth,
        count: jobs.length,
        jobs,
      });
    } catch (err) {
      return next(err);
    }
  });

  app.get('/api/v1/jobs/:id', async (req, res, next) => {
    try {
      const job = await store.getJob(req.params.id);
      if (!job) {
        return res.status(404).json({ error: 'Job not found' });
      }
      return res.status(200).json({ job });
    } catch (err) {
      return next(err);
    }
  });

  app.use((_req, res) => {
    res.status(404).json({ error: 'Route not found' });
  });

  app.use((err, req, res, _next) => {
    if (err.type === 'entity.parse.failed') {
      logger.warn({ requestId: req.requestId, err: err.message }, 'Invalid JSON request body');
      return res.status(400).json({ error: 'Malformed JSON body' });
    }

    logger.error(
      { requestId: req.requestId, err: err.message, stack: err.stack },
      'Unhandled API error'
    );
    return res.status(500).json({ error: 'Internal server error' });
  });

  return app;
}
