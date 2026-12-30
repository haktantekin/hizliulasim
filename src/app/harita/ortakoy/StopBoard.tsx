import { useEffect, useState } from 'react';
import { Radio, RotateCw, ChevronRight } from 'lucide-react';
import { buildIettLineContextHref } from '../../../lib/iett-route-variant-codes';
import type { Selection } from './service-route';
import { directionLabel, directionKey } from '../../../lib/transit/stop-directions';
import { clock } from './clock';
import { readBoard, type BoardLine } from './stop-board';
import { useStopArrivals } from './use-stop-arrivals';
import LiveMapLogin from './LiveMapLogin';
import groves from './groves.json';

type Props = {
  code: string;
  name: string;
  onRoute?: (selection: Selection) => void;
  enabled: boolean;
  loadingSession?: boolean;
  onLogin?: () => void;
  linkBase: string;
  retry: number;
};

function linePath(row: BoardLine, code: string) {
  return buildIettLineContextHref(row.lineCode, {
    direction: row.way,
    stopCode: code,
    patternId: row.pattern,
  });
}

// Mount keyed by platform. There is no polling for hidden pins or closed sheets.
export default function StopBoard({
  code,
  name,
  onRoute,
  enabled,
  loadingSession,
  onLogin,
  linkBase,
  retry,
}: Props) {
  const [lines, setLines] = useState<BoardLine[] | 'error' | null>(null);
  const [attempt, refresh] = useState(0);
  const [expanded, expand] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12_000);
    let active = true;
    fetch('/harita-data/iett/' + groves.iettVersion + '/' + (code.slice(0, -2) || '0') + '.json', {
      signal: controller.signal,
    })
      .then(async (r) => {
        if (!r.ok) throw Error('Hatlar alınamadı');
        const rows = readBoard(await r.json(), code);
        if (active) setLines(rows);
      })
      .catch(() => {
        if (active) setLines('error');
      })
      .finally(() => clearTimeout(timeout));
    return () => {
      active = false;
      clearTimeout(timeout);
      controller.abort();
    };
  }, [code, attempt]);

  const { live, feed, rows, reset } = useStopArrivals(code, enabled && !loadingSession, retry, attempt);
  function service(row: BoardLine, minutes?: number) {
    const href = linkBase + linePath(row, code);
    return (
      <a
        className="hu22-service"
        data-line={row.lineCode}
        key={row.lineCode + '|' + row.direction + '|' + minutes}
        href={href}
        onClick={(event) => {
          if (
            !onRoute ||
            event.ctrlKey ||
            event.metaKey ||
            event.shiftKey ||
            event.altKey ||
            event.button !== 0
          )
            return;
          event.preventDefault();
          onRoute({ ...row, code, name, href });
        }}
      >
        <b>{row.lineCode}</b>
        <span>{directionLabel(row.direction)} yönü</span>
        {minutes !== undefined && <strong>{minutes ? minutes + ' dk' : 'Şimdi'}</strong>}
        <ChevronRight size={15} aria-hidden />
      </a>
    );
  }
  const again = (
    <button
      type="button"
      className="hu22-retry"
      onClick={() => {
        setLines(null);
        reset();
        refresh((i) => i + 1);
      }}
    >
      <RotateCw size={14} /> Tekrar dene
    </button>
  );
  return (
    <div className="hu22-board" data-stop={code} tabIndex={0} role="region" aria-label="Durak seferleri">
      <div className="hu22-live-head">
        <Radio size={16} aria-hidden /> Yaklaşan otobüsler
        {feed && rows && (
          <time dateTime={feed.updatedAt}>İETT · {clock(Date.parse(feed.updatedAt)).slice(0, 5)}</time>
        )}
      </div>
      <div aria-live="polite" className="hu22-predictions">
        {loadingSession ? (
          <span>Oturum kontrol ediliyor…</span>
        ) : !enabled || live === 'auth' ? (
          onLogin ? (
            <LiveMapLogin onLogin={onLogin} />
          ) : (
            <span>Canlı tahmin için giriş gerekli.</span>
          )
        ) : live === null ? (
          <span>İETT tahminleri alınıyor…</span>
        ) : !rows ? (
          <div>Güncel tahmin alınamadı. {again}</div>
        ) : !rows.length ? (
          <span>Şu an yaklaşan araç tahmini yok.</span>
        ) : (
          <>
            {(expanded ? rows : rows.slice(0, 3)).map((row, i) => {
              const line =
                Array.isArray(lines) &&
                lines.find(
                  (l) =>
                    l.lineCode === row.lineCode &&
                    directionKey(l.direction) === directionKey(row.direction),
                );
              return (
                <div key={row.lineCode + row.estimatedAt + i}>
                  {line ? (
                    service(line, row.minutes)
                  ) : (
                    <div className="hu22-service">
                      <b>{row.lineCode}</b>
                      <span>{directionLabel(row.direction)}</span>
                      <strong>{row.minutes ? row.minutes + ' dk' : 'Şimdi'}</strong>
                    </div>
                  )}
                </div>
              );
            })}
            {rows.length > 3 && (
              <button className="hu22-more" aria-expanded={expanded} onClick={() => expand((v) => !v)}>
                {expanded ? 'Daha az göster' : 'Tüm tahminler (' + rows.length + ')'}
              </button>
            )}
          </>
        )}
      </div>
      <div className="hu22-passing">
        Geçen hatlar ve yönleri
        {Array.isArray(lines) && <small>{new Set(lines.map((row) => row.lineCode)).size} hat</small>}
      </div>
      {lines === null ? (
        <span>Hatlar yükleniyor…</span>
      ) : lines === 'error' ? (
        <div>Hatlar alınamadı. {again}</div>
      ) : !lines.length ? (
        <span>Bu durak için kayıtlı hat yok.</span>
      ) : (
        lines.map((row) => service(row))
      )}
    </div>
  );
}
