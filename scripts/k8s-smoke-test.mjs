const baseUrl = process.env.SMOKE_URL || 'http://127.0.0.1:18080';
const expectedVersion = process.env.EXPECTED_VERSION || '';
const maxHealthAttempts = 30;
const maxJobAttempts = 25;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForHealth() {
  let lastError = 'No response';
  for (let i = 1; i <= maxHealthAttempts; i += 1) {
    try {
      const res = await fetch(`${baseUrl}/health`);
      if (res.ok) {
        const body = await res.json();
        if (body.status === 'ok' && body.dependencies?.redis === 'up') {
          return body;
        }
        lastError = `Unexpected health payload: ${JSON.stringify(body)}`;
      } else {
        lastError = `HTTP ${res.status}`;
      }
    } catch (err) {
      lastError = err.message;
    }
    await sleep(1000);
  }
  throw new Error(`Health check failed after ${maxHealthAttempts}s: ${lastError}`);
}

async function main() {
  process.stdout.write(`Running Kubernetes smoke test against ${baseUrl}\n`);

  const health = await waitForHealth();
  process.stdout.write(`Health OK: ${JSON.stringify(health)}\n`);

  if (expectedVersion && health.version !== expectedVersion) {
    throw new Error(
      `Version mismatch: expected "${expectedVersion}", got "${health.version}"`
    );
  }

  const metricsRes = await fetch(`${baseUrl}/metrics`);
  if (!metricsRes.ok) {
    throw new Error(`/metrics returned HTTP ${metricsRes.status}`);
  }
  const metricsText = await metricsRes.text();
  if (!metricsText.includes('http_requests_total') || !metricsText.includes('dependency_up')) {
    throw new Error('/metrics output is missing expected Prometheus series');
  }
  process.stdout.write('Prometheus /metrics verified\n');

  const submitRes = await fetch(`${baseUrl}/api/v1/jobs`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      type: 'number_stats',
      payload: { values: [10, 20, 30, 40] },
    }),
  });
  if (submitRes.status !== 202) {
    throw new Error(`POST /api/v1/jobs returned HTTP ${submitRes.status}`);
  }
  const submitted = await submitRes.json();
  process.stdout.write(`Submitted job ${submitted.id}\n`);

  for (let i = 1; i <= maxJobAttempts; i += 1) {
    const jobRes = await fetch(`${baseUrl}/api/v1/jobs/${submitted.id}`);
    if (!jobRes.ok) {
      throw new Error(`GET /api/v1/jobs/${submitted.id} returned HTTP ${jobRes.status}`);
    }
    const { job } = await jobRes.json();
    if (job.status === 'completed') {
      if (job.result?.mean !== 25 || job.result?.sum !== 100) {
        throw new Error(`Unexpected job result: ${JSON.stringify(job.result)}`);
      }
      process.stdout.write(
        `Job ${job.id} completed by Kubernetes worker in ${job.durationMs}ms: ${JSON.stringify(job.result)}\n`
      );
      return;
    }
    if (job.status === 'failed') {
      throw new Error(`Job ${job.id} failed: ${job.error}`);
    }
    await sleep(1000);
  }

  throw new Error(`Timed out waiting for worker to complete job ${submitted.id}`);
}

main().catch((err) => {
  process.stderr.write(`Smoke test FAILED: ${err.message}\n`);
  process.exit(1);
});
