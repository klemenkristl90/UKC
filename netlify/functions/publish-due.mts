// Netlify Scheduled Function: publishes schedule versions whose planned time has come (every 5 minutes), exactly once.
// Same storage, mail and push setup as the API function.
import { runScheduledPublish } from '../../server/core';
import { makeEnv, store } from '../lib/runtime';

export default async () => {
  const done = await runScheduledPublish(await store(), makeEnv());
  if (done.length) console.log(`published ${done.length} planned version(s)`);
};

export const config = { schedule: '*/5 * * * *' };
