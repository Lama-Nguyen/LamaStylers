function isQuotaAllowed(used: any, limit: any) {
  return limit == null || used < limit
}

function isQuotaExceeded(used: any, limit: any) {
  return limit != null && used >= limit
}

function quotaRemaining(used: any, limit: any) {
  return limit == null ? null : Math.max(0, limit - used)
}

export { isQuotaAllowed, isQuotaExceeded, quotaRemaining };
