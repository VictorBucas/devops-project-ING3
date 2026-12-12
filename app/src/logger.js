import pino from 'pino';

export function createLogger({
  service = 'data-processing-service',
  version = '1.0.0',
  level = 'info',
  destination = process.stdout,
} = {}) {
  return pino(
    {
      level,
      timestamp: pino.stdTimeFunctions.isoTime,
      base: {
        service,
        version,
      },
      formatters: {
        level(label) {
          return { level: label };
        },
      },
      redact: {
        paths: [
          'req.headers.authorization',
          'req.headers.cookie',
          'password',
          'redisPassword',
          'token',
        ],
        censor: '[REDACTED]',
      },
    },
    destination
  );
}
