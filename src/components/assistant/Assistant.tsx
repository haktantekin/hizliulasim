'use client';

import { useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { ArrowUp, MessageCircleMore, Move, RotateCcw, Route, X, ChevronRight, LoaderCircle } from 'lucide-react';
import type { Answer, Context } from '@/lib/assistant/types';
import { nextAnalyticsPageIdentity } from '../analytics/browserVisitorSession';
import { reportAnonymousStatistic } from '../analytics/trafficCheck';
import styles from './Assistant.module.css';
import { enableMobileDrag } from './mobilePosition';

type Message = Answer & { user?: boolean };
const intro: Message = {
  text: 'Merhaba! Bir hat kodu yazabilir, yol tarifi sorabilir veya yakınındaki yerleri bulabilirsin.',
  choices: [
    'Otobüs saatleri',
    'En yakın durak',
    'Minibüs güzergâhı',
    'Yol tarifi',
    'Yakınımdaki tuvalet',
    'En yakın otopark',
    'Yakındaki İSPARK',
    'En yakın benzinlik',
    'Nöbetçi eczane',
  ],
};

let counted = '',
  pending = false;
async function recordTrial() {
  const date = new Date(Date.now() + 10800000).toISOString().slice(0, 10);
  if (pending || counted === date) return;
  pending = true;
  try {
    const visitor = await nextAnalyticsPageIdentity();
    if (!visitor?.id) return;
    const result = await fetch('/api/analytics/assistant', {
      method: 'POST',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      keepalive: true,
      headers: { 'X-Hizliulasim-Analytics-Tab': visitor.id },
    });
    if (result.status === 204) counted = date;
  } finally {
    pending = false;
  }
}
export default function Assistant({ analytics }: { analytics: boolean }) {
  const path = usePathname();
  const launcher = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const history = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLInputElement>(null);
  const running = useRef<AbortController | null>(null);
  const context = useRef<Context>({ city: 'istanbul' });
  const [messages, setMessages] = useState<Message[]>([intro]);
  const [busy, setBusy] = useState(false);
  const [opened, setOpened] = useState(false);
  useEffect(() => {
    if (launcher.current) return enableMobileDrag(launcher.current);
  }, []);
  function stop() {
    running.current?.abort();
    running.current = null;
    setBusy(false);
  }
  function reset() {
    stop();
    context.current = { city: 'istanbul' };
    setMessages([intro]);
    if (box.current) box.current.value = '';
  }
  useEffect(() => {
    const d = dialog.current;
    return () => {
      running.current?.abort();
      d?.close();
    };
  }, [path]);
  useEffect(() => {
    if (!opened) return;
    const before = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const close = () => dialog.current?.close();
    window.addEventListener('popstate', close);
    return () => {
      window.removeEventListener('popstate', close);
      document.body.style.overflow = before;
    };
  }, [opened]);
  useEffect(() => {
    if (!opened || !history.current) return;
    const last = history.current.lastElementChild as HTMLElement | null;
    if (last) history.current.scrollTop = last.offsetTop - 12;
  }, [messages, busy, opened]);

  async function send(value: string) {
    const text = value.trim().slice(0, 180);
    if (!text || running.current) return;
    if (analytics) void recordTrial().catch(() => {});
    if (box.current) box.current.value = '';
    setMessages((m) => [...m.slice(-38), { text, user: true }]);
    const task = new AbortController();
    running.current = task;
    setBusy(true);
    const timer = window.setTimeout(() => task.abort(), 32000);
    let resolved: Context = { city: 'istanbul' };
    let reply: Answer = {
      outcome: 'error',
      text: 'Şu an yanıt alamadım. Biraz sonra tekrar deneyebilirsin.',
      choices: [text],
    };
    try {
      if (text === 'Yol tarifi') {
        reply = {
          topic: 'directions',
          outcome: 'clarify',
          text: 'Nereden nereye gitmek istiyorsun? İstanbul’da iki durak, semt veya iskele adı yazabilirsin.',
          choices: ['Üsküdar’dan Yenikapı’ya', 'Kadıköy Beşiktaş vapur'],
          links: [{ label: 'Haritada rota oluştur', href: '/yol-tarifi' }],
        };
      } else if (text === 'Otobüs saatleri' || text === 'Minibüs güzergâhı') {
        const mini = text.includes('Minibüs');
        context.current = { city: 'istanbul' };
        reply = {
          topic: mini ? 'mini' : 'schedule',
          outcome: 'clarify',
          text: mini
            ? 'Şehir ve hat kodunu veya iki semti yaz.'
            : 'Şehir ve hat kodunu yaz. Şehir belirtmezsen İstanbul’da ararım.',
          choices: mini
            ? ['C70 minibüs', 'Kadıköy Taksim dolmuş']
            : ['500T son sefer', '14M durakları', 'Ankara 442 saatleri'],
        };
      } else {
        const result = await (
          await import('@/lib/assistant/answer')
        ).answer(text, context.current, task.signal, path);
        if (!task.signal.aborted) {
          resolved = result.context;
          context.current = result.context;
          reply = result.reply;
        }
      }
    } catch {
      /* Leave the retry action in place. */
    } finally {
      window.clearTimeout(timer);
      if (running.current === task) {
        running.current = null;
        if (analytics) {
          const response = task.signal.aborted ? { ...reply, outcome: 'timeout' as const } : reply;
          void import('@/lib/assistant/report')
            .then(({ questionSample }) =>
              reportAnonymousStatistic(
                '/api/analytics/assistant-question',
                questionSample(text, resolved, response),
              ),
            )
            .catch(() => {});
        }
        setMessages((m) => [...m, reply]);
        setBusy(false);
      }
    }
  }

  return (
    <>
      <button
        type="button"
        ref={launcher}
        className={styles.launch}
        aria-label="Ulaşım asistanını aç"
        aria-haspopup="dialog"
        aria-expanded={opened}
        onClick={() => {
          dialog.current?.showModal();
          setOpened(true);
        }}
      >
        <MessageCircleMore size={26} aria-hidden />
        <span>Asistan</span>
        <span id="assistant-drag-tip" className={styles.dragHint} role="tooltip">
          <Move size={17} aria-hidden />
          Sürükleyerek taşıyabilirsin
        </span>
      </button>
      <dialog
        className={styles.panel}
        ref={dialog}
        aria-label="Ulaşım asistanı"
        onClose={() => {
          stop();
          setOpened(false);
        }}
        onClick={(e) => {
          if (e.target === e.currentTarget) dialog.current?.close();
        }}
      >
        <div className={styles.frame}>
          <header className={styles.top}>
            <Route size={25} aria-hidden />
            <div>
              <strong>Ulaşım asistanı</strong>
              <small>Hızlı Ulaşım</small>
            </div>
            <button type="button" aria-label="Yeni sohbet" title="Yeni sohbet" onClick={reset}>
              <RotateCcw size={18} />
            </button>
            <button type="button" aria-label="Sohbeti kapat" onClick={() => dialog.current?.close()}>
              <X size={22} />
            </button>
          </header>
          <div ref={history} className={styles.log} role="log" aria-label="Sohbet" aria-live="polite">
            {messages.map((m, i) => (
              <div key={i} className={m.user ? styles.user : styles.bot}>
                <p>{m.text}</p>
                {m.more && (
                  <details>
                    <summary>Tümünü göster</summary>
                    {m.more}
                  </details>
                )}
                {m.links?.map((l, j) => (
                  <a key={j} href={l.href} onClick={() => dialog.current?.close()}>
                    {l.label}
                    <ChevronRight size={15} />
                  </a>
                ))}
                {m.choices && (
                  <div className={styles.choices}>
                    {m === intro && /^\/(otobus|minibus)-hatlari\/(?:[a-z]+\/[^/]+|[^/]*\d[^/]*)$/.test(path) && (
                      <button type="button" disabled={busy} onClick={() => void send('Bu hattın saatleri')}>
                        Bu hattın saatleri
                      </button>
                    )}
                    {m.choices.map((c, j) => (
                      <button type="button" key={j} disabled={busy} onClick={() => void send(c)}>
                        {c}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ))}
            {busy && (
              <div className={styles.loading} role="status">
                <LoaderCircle className="animate-spin" size={16} /> Bilgileri kontrol ediyorum…{' '}
                <button type="button" onClick={stop}>
                  Durdur
                </button>
              </div>
            )}
          </div>
          <form
            className={styles.form}
            onSubmit={(e) => {
              e.preventDefault();
              void send(box.current?.value || '');
            }}
          >
            <input
              ref={box}
              placeholder="Hat, durak veya yer sor…"
              aria-label="Sorunu yaz"
              maxLength={180}
              autoComplete="off"
              required
            />
            <button type="submit" aria-label="Gönder" disabled={busy}>
              <ArrowUp size={22} />
            </button>
          </form>
        </div>
      </dialog>
    </>
  );
}
