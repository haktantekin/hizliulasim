"""One email per incident, only after a full day of failed or missed checks."""
import json
import os
import smtplib
import ssl
import sys
from datetime import datetime, timezone, timedelta
from email.message import EmailMessage
from email.policy import SMTP
from email.utils import format_datetime, make_msgid
from pathlib import Path
from time import time

from refresh import DAY, KIND, SLOTS, STATE, atomic_json, sources


def incidents(now, state, expected, missing):
    for kind, names in expected.items():
        for name in names:
            status = state.get(kind, {}).get(name, {})
            since = status.get('failed_since')
            if since is None and status.get('success'):
                # A stopped timer must also be visible. Allow one day from the
                # first missed daily slot, even for a successful late retry.
                since = (status['slot'] + 1) * DAY + SLOTS[kind] * 60
            key = kind + '/' + name
            if since is None:
                since = missing.setdefault(key, now)
            else:
                missing.pop(key, None)
            if now - since >= DAY:
                yield key, since, status.get('reason', 'MissingCheck')


def deliver(text, *, test=False):
    cfg = json.loads((Path(os.environ['CREDENTIALS_DIRECTORY']) / 'smtp').read_bytes())
    if cfg['SMTP_USER'] != 'iletisim@hizliulasim.com' or cfg['SMTP_PORT'] != '465':
        raise ValueError('unexpected SMTP identity')
    msg = EmailMessage(policy=SMTP)
    msg['Date'] = format_datetime(datetime.now(timezone(timedelta(hours=3))))
    msg['Message-ID'] = make_msgid(domain='hizliulasim.com')
    msg['Subject'] = ('Hızlı Ulaşım | Veri uyarısı gönderim testi' if test else
                      'Hızlı Ulaşım | 24 saattir güncellenemeyen ulaşım verileri')
    msg['From'] = 'Hızlı Ulaşım <' + cfg['SMTP_USER'] + '>'
    msg['To'] = cfg['CONTACT_TO']
    msg.set_content(text, charset='utf-8', cte='quoted-printable')
    with smtplib.SMTP_SSL(cfg['SMTP_HOST'], 465, local_hostname='hizliulasim.com',
                          timeout=20, context=ssl.create_default_context()) as client:
        client.login(cfg['SMTP_USER'], cfg['SMTP_PASS'])
        client.send_message(msg)


def check(now, expected, send=deliver):
    path = STATE / 'alerts.json'
    sent = json.loads(path.read_bytes()) if path.exists() else {}
    state = {}
    for kind in expected:
        data = STATE / (kind + '.json')
        if data.exists():
            state[kind] = json.loads(data.read_bytes())
    missing_path = STATE / 'missing.json'
    old = json.loads(missing_path.read_bytes()) if missing_path.exists() else {}
    missing = dict(old)
    pending, active = [], {}
    for key, since, reason in incidents(now, state, expected, missing):
        active[key] = since
        if sent.get(key) != since:
            kind, name = key.split('/', 1)
            date = datetime.fromtimestamp(since, timezone(timedelta(hours=3))).strftime('%d.%m.%Y %H:%M')
            pending.append(f'{KIND[kind]} · {name} — {date} TSİ ({reason})')
    if missing != old:
        atomic_json(missing_path, missing)
    if pending:
        send('Aşağıdaki kaynaklar en az 24 saattir doğrulanamadı.\n\n' +
             '\n'.join(pending) + '\n\nSon doğrulanmış veriler korunuyor. ' +
             'Görevler saatlik olarak yeniden denenir. Aynı kesinti için tekrar e-posta gönderilmez.')
    # Do not mark the incident as sent when the SMTP server was unavailable.
    if sent != active:
        atomic_json(path, active)
    print('incidents:', len(active), 'new:', len(pending))


if __name__ == '__main__':
    try:
        check(int(time()), {kind: sources(kind) for kind in SLOTS})
    except (smtplib.SMTPException, OSError) as exc:
        # Avoid writing a crash file or exposing addresses and SMTP replies.
        print('Alert check failed:', type(exc).__name__, getattr(exc, 'smtp_code', ''),
              file=sys.stderr)
        sys.exit(1)
