import { loadConfig } from './config.js';
import { createLogger } from './logger.js';
import { createMetrics } from './metrics.js';
import { RedisJobStore } from './store.js';
import { createWorker, createWorkerHealthApp } from './workerRunner.js';

const config = loadConfig();
const logger = createLogger({
  service: `${config.serviceName}-worker`,
  version: config.appVersion,
  level: config.logLevel,
});
const metrics = createMetrics({ service: `${config.serviceName}-worker` });
const store = new RedisJobStore(config, logger);

const healthApp = createWorkerHealthApp({ store, metrics, config });
const server = healthApp.listen(config.workerPort, '0.0.0.0', () => {
  logger.info(
    { port: config.workerPort, redisHost: config.redisHost, redisPort: config.redisPort },
    'Worker health/metrics server started'
  );
});

const worker = createWorker({ store, logger, metrics, config });
const loopPromise = worker.start();

async function shutdown(signal) {
  logger.info({ signal }, 'Worker graceful shutdown initiated');
  worker.stop();
  server.close();
  await Promise.race([
    loopPromise,
    new Promise((resolve) => setTimeout(resolve, 5000)),
  ]);
  await store.close();
  logger.info('Worker shut down cleanly');
  process.exit(0);
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
