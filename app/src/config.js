function parsePositiveInt(value, fallback) {
  const parsed = Number.parseInt(value, 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

export function loadConfig(env = process.env) {
  return {
    serviceName: env.SERVICE_NAME || 'data-processing-service',
    appVersion: env.APP_VERSION || '1.0.0',
    nodeEnv: env.NODE_ENV || 'development',
    logLevel: env.LOG_LEVEL || 'info',
    apiPort: parsePositiveInt(env.PORT, 3000),
    workerPort: parsePositiveInt(env.WORKER_PORT, 3001),
    redisHost: env.REDIS_HOST || '127.0.0.1',
    redisPort: parsePositiveInt(env.REDIS_PORT, 6379),
    redisPassword: env.REDIS_PASSWORD || undefined,
    queueKey: env.QUEUE_KEY || 'jobs:queue',
    recentJobsKey: env.RECENT_JOBS_KEY || 'jobs:recent',
    jobTtlSeconds: parsePositiveInt(env.JOB_TTL_SECONDS, 86400),
    workerPollTimeoutSeconds: parsePositiveInt(env.WORKER_POLL_TIMEOUT_SECONDS, 2),
  };
}
