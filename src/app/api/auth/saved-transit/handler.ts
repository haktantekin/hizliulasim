import {
  parseSavedTransitLocation,
  parseSavedTransitStop,
  readSavedTransit,
  type AccountSavedTransitChange,
  type SavedTransit,
} from '../../../../lib/transit/saved-transit.ts';

type SavedTransitMutation = { userId: number } & AccountSavedTransitChange;

interface SavedTransitDependencies {
  wpApi?: string;
  siteUrl?: string;
  fetchImpl?: typeof fetch;
}

const MAX_MUTATION_LENGTH = 4096;
const accountChangedMessage = 'Aktif hesap değişti. Lütfen sayfayı yenileyip tekrar deneyin.';
const unavailableMessage = 'Hesap kayıtlarına şu anda ulaşılamadı. Lütfen tekrar deneyin.';

function json(body: unknown, status = 200) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isUserId(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

function parseMutation(value: unknown): SavedTransitMutation | null {
  if (!isRecord(value) || !isUserId(value.userId)) return null;
  const { userId, action } = value;
  if (action === 'set-place' && (value.shortcut === 'home' || value.shortcut === 'work')) {
    const location = parseSavedTransitLocation(value.location);
    if (location || value.location === null) return { userId, action, shortcut: value.shortcut, location };
  }
  if (action === 'save-stop') {
    const stop = parseSavedTransitStop(value.stop);
    if (stop) return { userId, action, stop };
  }
  if (action === 'remove-stop' && typeof value.id === 'string' && value.id.trim()) {
    return { userId, action, id: value.id.trim() };
  }
  return null;
}

function parseUpstreamState(raw: string): (SavedTransit & { userId: number }) | null {
  const data: unknown = JSON.parse(raw);
  if (!isRecord(data) || !isUserId(data.userId) || !isRecord(data.places) || !Array.isArray(data.stops)) return null;

  const saved = readSavedTransit(data);
  if (saved.stops.length !== data.stops.length
    || (data.places.home !== undefined && !saved.places.home)
    || (data.places.work !== undefined && !saved.places.work)) return null;

  return { userId: data.userId, ...saved };
}

function upstreamError(status: number) {
  if (status === 401) return json({ message: 'Oturumunuz sona erdi. Lütfen yeniden giriş yapın.' }, status);
  if (status === 403) return json({ message: 'Bu işlem için gerekli hesap izni bulunamadı.' }, status);
  if (status === 409) return json({ message: 'Kayıt güncellenemedi. Lütfen tekrar deneyin.' }, status);
  if (status === 400 || status === 422) return json({ message: 'Gönderilen ulaşım kaydı geçersiz.' }, status);
  if (status === 429) return json({ message: 'Çok fazla istek gönderildi. Lütfen biraz sonra tekrar deneyin.' }, status);
  return json({ message: unavailableMessage }, 502);
}

export function createSavedTransitHandlers({
  wpApi = process.env.NEXT_PUBLIC_WP_API_URL || 'https://cms.hizliulasim.com/wp-json',
  siteUrl = process.env.NEXT_PUBLIC_SITE_URL || 'https://hizliulasim.com',
  fetchImpl = fetch,
}: SavedTransitDependencies = {}) {
  const upstreamUrl = `${wpApi.replace(/\/wp\/v2\/?$/u, '').replace(/\/$/u, '')}/hizliulasim/v1/user/saved-transit`;
  const siteOrigin = URL.canParse(siteUrl) ? new URL(siteUrl).origin : undefined;
  const upstreamProtocol = URL.canParse(upstreamUrl) ? new URL(upstreamUrl).protocol : undefined;

  async function proxy(request: Request, token: string, mutation?: SavedTransitMutation) {
    if (upstreamProtocol !== 'https:' && (process.env.NODE_ENV === 'production' || upstreamProtocol !== 'http:')) {
      return json({ message: unavailableMessage }, 502);
    }

    try {
      const upstream = await fetchImpl(upstreamUrl, {
        method: mutation ? 'POST' : 'GET',
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${token}`,
          ...(mutation ? { 'Content-Type': 'application/json' } : {}),
        },
        body: mutation ? JSON.stringify(mutation) : undefined,
        cache: 'no-store',
        redirect: 'error',
        signal: AbortSignal.any([request.signal, AbortSignal.timeout(10_000)]),
      });
      if (upstream.status === 403) {
        const error: unknown = await upstream.json().catch(() => null);
        if (isRecord(error) && error.code === 'account_changed') return json({ message: accountChangedMessage }, 403);
      }
      if (!upstream.ok) return upstreamError(upstream.status);

      const state = parseUpstreamState(await upstream.text());
      if (!state) return json({ message: unavailableMessage }, 502);
      if (mutation && state.userId !== mutation.userId) return json({ message: accountChangedMessage }, 409);
      return json(state);
    } catch {
      return json({ message: unavailableMessage }, 502);
    }
  }

  return {
    get(request: Request, token?: string) {
      if (!token) return json({ message: 'Hesap kayıtlarınızı görmek için giriş yapın.' }, 401);
      return proxy(request, token);
    },

    async post(request: Request, token?: string) {
      if (!token) return json({ message: 'Hesabınıza kaydetmek için giriş yapın.' }, 401);

      const origin = request.headers.get('origin');
      const fetchSite = request.headers.get('sec-fetch-site');
      if (!origin || (origin !== new URL(request.url).origin && origin !== siteOrigin)
        || (fetchSite && fetchSite !== 'same-origin')) {
        return json({ message: 'Ulaşım kaydı isteği doğrulanamadı.' }, 403);
      }

      const contentType = request.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase();
      const invalidMutation = () => json({ message: 'Gönderilen ulaşım kaydı geçersiz.' }, 400);
      if (contentType !== 'application/json' || Number(request.headers.get('content-length')) > MAX_MUTATION_LENGTH) {
        return invalidMutation();
      }

      let mutation: SavedTransitMutation | null;
      try {
        const raw = await request.text();
        mutation = raw.length > MAX_MUTATION_LENGTH ? null : parseMutation(JSON.parse(raw));
      } catch {
        return invalidMutation();
      }
      return mutation ? proxy(request, token, mutation) : invalidMutation();
    },
  };
}
