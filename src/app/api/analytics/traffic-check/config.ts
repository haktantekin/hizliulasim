export function trafficCheckEnabled(): boolean {
  return process.env.VERCEL === '1' && process.env.VERCEL_ENV === 'production'
    && process.env.NODE_ENV === 'production';
}
