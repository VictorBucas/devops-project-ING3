import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { SUPPORTED_JOB_TYPES, processJob, validateJobInput } from '../src/processor.js';

describe('validateJobInput', () => {
  it('exposes the expected supported job types', () => {
    assert.deepEqual(SUPPORTED_JOB_TYPES, ['text_stats', 'number_stats', 'normalize_records']);
  });

  it('rejects unsupported job types and non-object payloads', () => {
    assert.equal(validateJobInput('unknown_type', {}).valid, false);
    assert.equal(validateJobInput('text_stats', null).valid, false);
    assert.equal(validateJobInput('text_stats', ['not-an-object']).valid, false);
  });

  it('validates text_stats payloads', () => {
    assert.equal(validateJobInput('text_stats', { text: 'hello world' }).valid, true);
    assert.equal(validateJobInput('text_stats', { text: '   ' }).valid, false);
    assert.equal(validateJobInput('text_stats', { text: 123 }).valid, false);
  });

  it('validates number_stats payloads', () => {
    assert.equal(validateJobInput('number_stats', { values: [1, 2.5, -3] }).valid, true);
    assert.equal(validateJobInput('number_stats', { values: [] }).valid, false);
    assert.equal(validateJobInput('number_stats', { values: [1, '2'] }).valid, false);
    assert.equal(validateJobInput('number_stats', { values: [1, Number.NaN] }).valid, false);
  });

  it('validates normalize_records payloads', () => {
    assert.equal(validateJobInput('normalize_records', { records: [{ Name: 'Alice' }] }).valid, true);
    assert.equal(validateJobInput('normalize_records', { records: [] }).valid, false);
    assert.equal(validateJobInput('normalize_records', { records: ['bad'] }).valid, false);
  });
});

describe('processJob', () => {
  it('computes deterministic text_stats results', () => {
    const result = processJob({
      type: 'text_stats',
      payload: {
        text: 'DevOps pipelines automate builds.\nDevOps monitoring tracks SLOs!',
      },
    });

    assert.equal(result.lineCount, 2);
    assert.equal(result.wordCount, 8);
    assert.equal(result.uniqueWordCount, 7);
    assert.deepEqual(result.topWords[0], { word: 'devops', count: 2 });
    assert.match(result.sha256, /^[a-f0-9]{64}$/);
  });

  it('computes number_stats accurately for odd and even counts', () => {
    const oddResult = processJob({
      type: 'number_stats',
      payload: { values: [10, 2, 8, 4, 6] },
    });
    assert.deepEqual(oddResult, {
      count: 5,
      sum: 30,
      min: 2,
      max: 10,
      mean: 6,
      median: 6,
    });

    const evenResult = processJob({
      type: 'number_stats',
      payload: { values: [1, 2, 3, 4] },
    });
    assert.equal(evenResult.median, 2.5);
    assert.equal(evenResult.mean, 2.5);
  });

  it('normalizes keys, trims strings, and deduplicates normalize_records', () => {
    const result = processJob({
      type: 'normalize_records',
      payload: {
        records: [
          { ' First Name ': '  Alice  ', Role: 'SRE ' },
          { 'first name': 'Alice', role: 'SRE' },
          { 'First Name': 'Bob', Role: 'DevOps' },
        ],
      },
    });

    assert.equal(result.inputCount, 3);
    assert.equal(result.outputCount, 2);
    assert.equal(result.duplicatesRemoved, 1);
    assert.deepEqual(result.records, [
      { first_name: 'Alice', role: 'SRE' },
      { first_name: 'Bob', role: 'DevOps' },
    ]);
  });

  it('throws on invalid jobs', () => {
    assert.throws(() => processJob(null), /Job must be an object/);
    assert.throws(
      () => processJob({ type: 'number_stats', payload: { values: [] } }),
      /non-empty array/
    );
  });
});
