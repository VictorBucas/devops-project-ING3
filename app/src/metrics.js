import promClient from 'prom-client';

export function createMetrics({ service = 'data-processing-service', collectDefault = true } = {}) {
  const register = new promClient.Registry();
  register.setDefaultLabels({ service });

  if (collectDefault) {
    promClient.collectDefaultMetrics({ register });
  }

  const httpRequestsTotal = new promClient.Counter({
    name: 'http_requests_total',
    help: 'Total number of HTTP requests handled',
    labelNames: ['method', 'route', 'status_code'],
    registers: [register],
  });

  const httpRequestDurationSeconds = new promClient.Histogram({
    name: 'http_request_duration_seconds',
    help: 'Duration of HTTP requests in seconds',
    labelNames: ['method', 'route', 'status_code'],
    buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5],
    registers: [register],
  });

  const jobsSubmittedTotal = new promClient.Counter({
    name: 'jobs_submitted_total',
    help: 'Total number of data-processing jobs submitted to the queue',
    labelNames: ['type'],
    registers: [register],
  });

  const jobsProcessedTotal = new promClient.Counter({
    name: 'jobs_processed_total',
    help: 'Total number of data-processing jobs processed by the worker',
    labelNames: ['type', 'status'],
    registers: [register],
  });

  const jobProcessingDurationSeconds = new promClient.Histogram({
    name: 'job_processing_duration_seconds',
    help: 'Time taken by the worker to process a job in seconds',
    labelNames: ['type'],
    buckets: [0.001, 0.005, 0.01, 0.05, 0.1, 0.25, 0.5, 1, 5],
    registers: [register],
  });

  const jobsQueueDepth = new promClient.Gauge({
    name: 'jobs_queue_depth',
    help: 'Current number of jobs waiting in the Redis queue',
    registers: [register],
  });

  const workerActiveJobs = new promClient.Gauge({
    name: 'worker_active_jobs',
    help: 'Number of jobs currently being processed by the worker',
    registers: [register],
  });

  const dependencyUp = new promClient.Gauge({
    name: 'dependency_up',
    help: 'Health status of external dependencies (1 = up, 0 = down)',
    labelNames: ['dependency'],
    registers: [register],
  });

  return {
    register,
    httpRequestsTotal,
    httpRequestDurationSeconds,
    jobsSubmittedTotal,
    jobsProcessedTotal,
    jobProcessingDurationSeconds,
    jobsQueueDepth,
    workerActiveJobs,
    dependencyUp,
  };
}
