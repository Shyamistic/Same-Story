// Per installation and UTC day. Claim a slot atomically *before* each call,
// including correction and retry attempts. Fail closed on storage errors.
export const DEFAULT_LIMIT = 6;
// A customer admin may reduce the developer-funded allowance, never raise it.
export const MAX_LIMIT = 6;
const configKey = 'model-call-limit';
const dayKey = now => 'model-usage:' + now.toISOString().slice(0,10) + ':';

export async function setLimit(store, limit) {
  if (!Number.isSafeInteger(limit) || limit<0 || limit>MAX_LIMIT) throw Error('Choose a cap from 0 to 6 calls.');
  await store.set(configKey,limit);
}

async function usage(store, now) {
  const saved = (await store.get(configKey)) ?? DEFAULT_LIMIT;
  if (!Number.isSafeInteger(saved) || saved<0 || saved>30) throw Error('Invalid model cap. Contact your Jira admin.');
  const limit = Math.min(MAX_LIMIT,saved);
  const key = dayKey(now);
  // Successfully claimed keys are contiguous and never deleted during the UTC day.
  let lo=0, hi=MAX_LIMIT;
  while(lo<hi) {
    const mid=Math.ceil((lo+hi)/2);
    if (await store.get(key+mid)) lo=mid;
    else hi=mid-1;
  }
  return {key,limit,used:lo,remaining:Math.max(0,limit-lo)};
}

export async function getBudget(store, now=new Date()) {
  const {limit,used,remaining}=await usage(store,now);
  return {limit,used,remaining};
}

export async function metered(store, fn, now=new Date()) {
  const {key,used,limit}=await usage(store,now);
  for (let slot=used+1; slot<=limit; slot++) {
    try {
      await store.set(key+slot,true,{keyPolicy:'FAIL_IF_EXISTS',ttl:{unit:'SECONDS',value:172800}});
    } catch(error) {
      if (await store.get(key+slot)) continue;
      throw error;
    }
    const latest=(await store.get(configKey)) ?? DEFAULT_LIMIT;
    if (slot>latest) break;
    return fn();
  }
  throw Error('Daily Forge AI call limit reached. Use practice or ask your Jira admin to review the cap.');
}
