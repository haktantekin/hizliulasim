// Start the İstanbul network refresh without blocking Next.js readiness checks.
export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs' && process.env.NODE_ENV === 'development' &&
      !process.env.CI && process.env.HU_WALK_REVIEW !== 'off') {
    const { startLocalReviews } = await import('./lib/transit/mobility-review-service');
    startLocalReviews();
  }
  if (process.env.NEXT_RUNTIME === 'nodejs' && process.env.NODE_ENV === 'production'
    && process.env.NEXT_PHASE !== 'phase-production-build' && process.env.IETT_STATIC_BASE_URL
    && process.env.IETT_NETWORK_SYNC !== 'off') {
    const { startIettNetwork } = await import('./lib/iett-static/network-service');
    startIettNetwork();
  }
}
