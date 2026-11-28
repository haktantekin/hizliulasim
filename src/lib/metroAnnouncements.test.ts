import assert from 'node:assert/strict';
import test from 'node:test';
import { selectMetroAnnouncements } from './metroAnnouncements.ts';
import type { MetroAnnouncement } from '../types/metro.ts';

const lines = [{ Id: 1, Name: 'M2' }, { Id: 7, Name: 'M7' }, { Id: 9, Name: 'M1A' }, { Id: 10, Name: 'M1B' }];
const notice = (Id: number, Title: string, fields: Partial<MetroAnnouncement> = {}): MetroAnnouncement => ({
  Id, Title, Content: '', StartDate: '2026-11-28', ...fields,
});

test('shows an M7 repair only on M7 when its body mentions an M2 transfer', () => {
  const repair = notice(669, 'M7 Yıldız–Mahmutbey Metro Hattı’nda Onarım Çalışması', {
    Content: '<p>Aktarma için M2 hattını kullanabilirsiniz.</p>',
  });
  assert.deepEqual(selectMetroAnnouncements([repair], lines, 7), [repair]);
  assert.deepEqual(selectMetroAnnouncements([repair], lines, 1), []);
  assert.deepEqual(selectMetroAnnouncements([repair], lines, 'general'), []);
});

test('prefers official line ID and line name over references in the title', () => {
  const identified = notice(1, 'M2 bağlantısından aktarma', { LineId: 7, LineName: 'M2' });
  const named = notice(2, 'M2 bağlantısından aktarma', { LineName: 'M7 Yıldız–Mahmutbey' });
  assert.deepEqual(selectMetroAnnouncements([identified, named], lines, 7), [identified, named]);
  assert.deepEqual(selectMetroAnnouncements([identified, named], lines, 1), []);
});

test('keeps a general announcement even when it mentions a line in its body', () => {
  const general = notice(3, '<span data-line="M7">Metrolarda Kış Tarifesi</span>', { Content: 'M2 de yeni tarifeye geçiyor.' });
  assert.deepEqual(selectMetroAnnouncements([general], lines, 'general'), [general]);
  assert.deepEqual(selectMetroAnnouncements([general], lines, 1), []);
  assert.deepEqual(selectMetroAnnouncements([general], lines, 7), []);
});

test('matches complete codes and supports multiple lines explicitly named in the same title', () => {
  const multiple = notice(4, 'M1A/M1B hatlarında sefer düzenlemesi');
  const different = notice(5, 'M20 hattında çalışma');
  const encoded = notice(6, 'M&#55; hattında çalışma');
  const all = [multiple, different, encoded];
  assert.deepEqual(selectMetroAnnouncements(all, lines, 9), [multiple]);
  assert.deepEqual(selectMetroAnnouncements(all, lines, 10), [multiple]);
  assert.deepEqual(selectMetroAnnouncements(all, lines, 7), [encoded]);
  assert.deepEqual(selectMetroAnnouncements(all, lines, 1), []);
});
