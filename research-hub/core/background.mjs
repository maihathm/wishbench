// Process-local observations. Reading a row never starts its workload.
export function activityMonitor() {
  const jobs = new Map();
  function status(id) {
    const job = jobs.get(id);
    return { state: job?.active ? 'running' : job?.state || 'idle', last: job?.last || null, error: job?.error || null };
  }
  async function run(id, fn) {
    const job = jobs.get(id) || { active: 0 };
    jobs.set(id, job);
    job.active++;
    try {
      const value = await fn();
      if (value?.ok === false || value?.status >= 400) {
        job.state = 'failed';
        job.error = String(value.error || value.status).slice(0, 300);
      } else job.state = 'ok';
      return value;
    } catch (e) {
      job.state = 'failed';
      job.error = String(e.message || e).slice(0, 300);
      throw e;
    } finally {
      job.active--;
      job.last = new Date().toISOString();
    }
  }
  return { status, run };
}
