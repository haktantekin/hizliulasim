import assert from 'node:assert/strict';
import test from 'node:test';
import { minibusLineHeading } from './minibusDetailHeadings.ts';

test('builds every detail section heading from the selected minibus line name', async () => {
  const headingsModule: Partial<typeof import('./minibusDetailHeadings.ts')> = await import('./minibusDetailHeadings.ts').catch(() => ({}));
  const buildHeadings = headingsModule.buildMinibusDetailHeadings;

  assert.equal(typeof buildHeadings, 'function');
  assert.ok(buildHeadings);
  assert.deepEqual(
    buildHeadings('Bakırköy-Hastane-Esenler-Atışalanı'),
    {
      route: 'Bakırköy-Hastane-Esenler-Atışalanı Minibüs Güzergahı',
      schedule: 'Bakırköy-Hastane-Esenler-Atışalanı Minibüs Saatleri',
      stops: 'Bakırköy-Hastane-Esenler-Atışalanı Minibüs Durakları',
      fare: 'Bakırköy-Hastane-Esenler-Atışalanı Minibüs Ne Kadar',
    },
  );
});

test('includes the route code even when two minibus or shared taxi services have the same name', () => {
  const name = 'Sefaköy-Küçükçekmece Adliye';
  const heading = (code: string) => minibusLineHeading({ code, name, vehicleType: 'minibus' });
  assert.equal(heading('A08'), 'A08 Sefaköy-Küçükçekmece Adliye Minibüs Saatleri');
  assert.notEqual(heading('A08'), heading('A213'));
  assert.equal(minibusLineHeading({ code: 'BŞK2', name: 'BEŞİKTAŞ - HARBİYE', vehicleType: 'taksi-dolmus' }),
    'BŞK2 BEŞİKTAŞ - HARBİYE');
});
