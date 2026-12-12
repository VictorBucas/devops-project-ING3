import crypto from 'node:crypto';

export const SUPPORTED_JOB_TYPES = Object.freeze([
  'text_stats',
  'number_stats',
  'normalize_records',
]);

const MAX_TEXT_LENGTH = 100_000;
const MAX_ARRAY_LENGTH = 10_000;

export function validateJobInput(type, payload) {
  if (typeof type !== 'string' || !SUPPORTED_JOB_TYPES.includes(type)) {
    return {
      valid: false,
      error: `Unsupported job type. Supported types: ${SUPPORTED_JOB_TYPES.join(', ')}`,
    };
  }

  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return {
      valid: false,
      error: 'Payload must be a JSON object',
    };
  }

  if (type === 'text_stats') {
    if (typeof payload.text !== 'string' || payload.text.trim().length === 0) {
      return {
        valid: false,
        error: 'text_stats requires payload.text to be a non-empty string',
      };
    }
    if (payload.text.length > MAX_TEXT_LENGTH) {
      return {
        valid: false,
        error: `payload.text exceeds maximum length of ${MAX_TEXT_LENGTH} characters`,
      };
    }
  }

  if (type === 'number_stats') {
    if (!Array.isArray(payload.values) || payload.values.length === 0) {
      return {
        valid: false,
        error: 'number_stats requires payload.values to be a non-empty array of numbers',
      };
    }
    if (payload.values.length > MAX_ARRAY_LENGTH) {
      return {
        valid: false,
        error: `payload.values exceeds maximum length of ${MAX_ARRAY_LENGTH}`,
      };
    }
    if (!payload.values.every((v) => typeof v === 'number' && Number.isFinite(v))) {
      return {
        valid: false,
        error: 'All items in payload.values must be finite numbers',
      };
    }
  }

  if (type === 'normalize_records') {
    if (!Array.isArray(payload.records) || payload.records.length === 0) {
      return {
        valid: false,
        error: 'normalize_records requires payload.records to be a non-empty array of objects',
      };
    }
    if (payload.records.length > MAX_ARRAY_LENGTH) {
      return {
        valid: false,
        error: `payload.records exceeds maximum length of ${MAX_ARRAY_LENGTH}`,
      };
    }
    if (
      !payload.records.every(
        (record) => record !== null && typeof record === 'object' && !Array.isArray(record)
      )
    ) {
      return {
        valid: false,
        error: 'All items in payload.records must be plain JSON objects',
      };
    }
  }

  return { valid: true };
}

function processTextStats(text) {
  const words = text
    .toLowerCase()
    .match(/[a-z0-9\u00c0-\u024f]+/gi) || [];

  const frequencies = new Map();
  for (const rawWord of words) {
    const word = rawWord.toLowerCase();
    frequencies.set(word, (frequencies.get(word) || 0) + 1);
  }

  const topWords = [...frequencies.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 5)
    .map(([word, count]) => ({ word, count }));

  const sha256 = crypto.createHash('sha256').update(text, 'utf8').digest('hex');

  return {
    charCount: text.length,
    wordCount: words.length,
    lineCount: text.split(/\r?\n/).length,
    uniqueWordCount: frequencies.size,
    topWords,
    sha256,
  };
}

function processNumberStats(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const count = sorted.length;
  const sum = sorted.reduce((acc, n) => acc + n, 0);
  const mean = Number((sum / count).toFixed(6));
  const mid = Math.floor(count / 2);
  const median =
    count % 2 === 0
      ? Number(((sorted[mid - 1] + sorted[mid]) / 2).toFixed(6))
      : sorted[mid];

  return {
    count,
    sum: Number(sum.toFixed(6)),
    min: sorted[0],
    max: sorted[count - 1],
    mean,
    median,
  };
}

function processNormalizeRecords(records) {
  const seen = new Set();
  const normalized = [];

  for (const record of records) {
    const clean = {};
    const sortedKeys = Object.keys(record).sort();
    for (const key of sortedKeys) {
      const normalizedKey = key.trim().toLowerCase().replace(/\s+/g, '_');
      const value = record[key];
      clean[normalizedKey] = typeof value === 'string' ? value.trim() : value;
    }

    const signature = JSON.stringify(clean);
    if (!seen.has(signature)) {
      seen.add(signature);
      normalized.push(clean);
    }
  }

  return {
    inputCount: records.length,
    outputCount: normalized.length,
    duplicatesRemoved: records.length - normalized.length,
    records: normalized,
  };
}

export function processJob(job) {
  if (!job || typeof job !== 'object') {
    throw new Error('Job must be an object');
  }

  const validation = validateJobInput(job.type, job.payload);
  if (!validation.valid) {
    throw new Error(validation.error);
  }

  switch (job.type) {
    case 'text_stats':
      return processTextStats(job.payload.text);
    case 'number_stats':
      return processNumberStats(job.payload.values);
    case 'normalize_records':
      return processNormalizeRecords(job.payload.records);
    default:
      throw new Error(`Unsupported job type: ${job.type}`);
  }
}
