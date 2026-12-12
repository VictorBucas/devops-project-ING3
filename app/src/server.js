import { loadConfig } from './config.js';
import { createLogger } from './logger.js';
import { createMetrics } from './metrics.js';
import { RedisJobStore } from './store.js';
import { createApiApp } from './app.js';

const config = loadConfig();
const logger = createLogger({
  service: `${config.serviceName}-api`,
  version: config.appVersion,
  level: config.logLevel,
});
const metrics = createMetrics({ service: `${config.serviceName}-api` });
const store = new RedisJobStore(config, logger);
const app = createApiApp({ store, logger, metrics, config });

const server = app.listen(config.apiPort, '0.0.0.0', () => {
  logger.info(
    { port: config.apiPort, redisHost: config.redisHost, redisPort: config.redisPort },
    'API server started'
  );
});

async function shutdown(signal) {
  logger.info({ signal }, 'Graceful shutdown initiated');
  server.close(async () => {
    await store.close();
    logger.info('API server shut down cleanly');
    process.exit(0);
  });

  setTimeout(() => {
    logger.error('Forced shutdown after timeout');
    process.exit(1);
  }, 10_000).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
