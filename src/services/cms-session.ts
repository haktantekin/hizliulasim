// The host can return its browser-check HTML with HTTP 200. Only WordPress
// profile JSON can establish a session. A gateway failure must not sign out a user.
export async function readCmsProfile(api: string, token: string, send = fetch) {
  try {
    const response = await send(api + '/hizliulasim/v1/auth/me', {
      headers: { Authorization: 'Bearer ' + token, Accept: 'application/json' },
      cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(5000),
    });
    if (!/^application\/json\b/i.test(response.headers.get('content-type') ?? '')) {
      await response.body?.cancel();
      return { status: 503 } as const;
    }
    const data = await response.json();
    if (response.status === 401 || response.status === 403) return { status: response.status } as const;
    if (response.status === 200 && Number.isSafeInteger(data?.user?.id) && data.user.id > 0) {
      return { status: 200, data } as const;
    }
  } catch {
    // An interrupted response does not establish whether the token expired.
  }
  return { status: 503 } as const;
}

export async function readRefreshResponse(response: Response) {
  if (!/^application\/json\b/i.test(response.headers.get('content-type') ?? '')) return null;
  const data = await response.json().catch(() => null);
  if (!data) return null;
  if (response.status === 401 || response.status === 403) return { expired: true } as const;
  const tokens = data.tokens;
  if (response.status !== 200 || !tokens || typeof tokens.access_token !== 'string' || !tokens.access_token
    || typeof tokens.refresh_token !== 'string' || !tokens.refresh_token
    || !Number.isSafeInteger(tokens.expires_in) || tokens.expires_in <= 0) return null;
  return { expired: false, tokens } as const;
}
