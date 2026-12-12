import Redis from 'ioredis';

const JOB_KEY_PREFIX = 'job:';
const MAX_RECENT_JOBS = 100;

export class RedisJobStore {
  constructor(config, logger) {
    this.config = config;
    this.logger = logger;
    this.client = new Redis({
      host: config.redisHost,
      port: config.redisPort,
      password: config.redisPassword,
      lazyConnect: true,
      maxRetriesPerRequest: 2,
      connectTimeout: 3000,
      retryStrategy(times) {
        return Math.min(times * 200, 2000);
      },
    });

    this.client.on('error', (err) => {
      if (this.logger) {
        this.logger.warn({ err: err.message }, 'Redis client error');
      }
    });
  }

  async connect() {
    if (this.client.status === 'wait') {
      await this.client.connect();
    }
  }

  async ping() {
    try {
      await this.connect();
      const response = await this.client.ping();
      return response === 'PONG';
    } catch {
      return false;
    }
  }

  async enqueue(job) {
    await this.connect();
    const key = `${JOB_KEY_PREFIX}${job.id}`;
    const serialized = JSON.stringify(job);

    await this.client
      .multi()
      .set(key, serialized, 'EX', this.config.jobTtlSeconds)
      .lpush(this.config.recentJobsKey, job.id)
      .ltrim(this.config.recentJobsKey, 0, MAX_RECENT_JOBS - 1)
      .lpush(this.config.queueKey, job.id)
      .exec();

    return job;
  }

  async getJob(id) {
    await this.connect();
    const raw = await this.client.get(`${JOB_KEY_PREFIX}${id}`);
    return raw ? JSON.parse(raw) : null;
  }

  async updateJob(job) {
    await this.connect();
    const key = `${JOB_KEY_PREFIX}${job.id}`;
    await this.client.set(key, JSON.stringify(job), 'EX', this.config.jobTtlSeconds);
    return job;
  }

  async listJobs(limit = 20) {
    await this.connect();
    const clamped = Math.max(1, Math.min(limit, MAX_RECENT_JOBS));
    const ids = await this.client.lrange(this.config.recentJobsKey, 0, clamped - 1);
    if (ids.length === 0) {
      return [];
    }

    const keys = ids.map((id) => `${JOB_KEY_PREFIX}${id}`);
    const values = await this.client.mget(keys);
    return values.filter(Boolean).map((raw) => JSON.parse(raw));
  }

  async getQueueDepth() {
    await this.connect();
    return this.client.llen(this.config.queueKey);
  }

  async popNextJobId(timeoutSeconds = 2) {
    await this.connect();
    const result = await this.client.brpop(this.config.queueKey, timeoutSeconds);
    return result ? result[1] : null;
  }

  async close() {
    try {
      await this.client.quit();
    } catch {
      this.client.disconnect();
    }
  }
}

export class InMemoryJobStore {
  constructor({ healthy = true } = {}) {
    this.healthy = healthy;
    this.jobs = new Map();
    this.queue = [];
    this.recentIds = [];
  }

  async ping() {
    return this.healthy;
  }

  async enqueue(job) {
    if (!this.healthy) {
      throw new Error('Store unavailable');
    }
    const copy = structuredClone(job);
    this.jobs.set(copy.id, copy);
    this.recentIds.unshift(copy.id);
    if (this.recentIds.length > MAX_RECENT_JOBS) {
      this.recentIds.pop();
    }
    this.queue.unshift(copy.id);
    return structuredClone(copy);
  }

  async getJob(id) {
    if (!this.healthy) {
      throw new Error('Store unavailable');
    }
    const job = this.jobs.get(id);
    return job ? structuredClone(job) : null;
  }

  async updateJob(job) {
    if (!this.healthy) {
      throw new Error('Store unavailable');
    }
    const copy = structuredClone(job);
    this.jobs.set(copy.id, copy);
    return structuredClone(copy);
  }

  async listJobs(limit = 20) {
    if (!this.healthy) {
      throw new Error('Store unavailable');
    }
    const clamped = Math.max(1, Math.min(limit, MAX_RECENT_JOBS));
    return this.recentIds
      .slice(0, clamped)
      .map((id) => this.jobs.get(id))
      .filter(Boolean)
      .map((job) => structuredClone(job));
  }

  async getQueueDepth() {
    if (!this.healthy) {
      throw new Error('Store unavailable');
    }
    return this.queue.length;
  }

  async popNextJobId() {
    if (!this.healthy) {
      throw new Error('Store unavailable');
    }
    return this.queue.pop() || null;
  }

  async close() {}
}
