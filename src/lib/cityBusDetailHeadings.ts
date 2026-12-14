export function buildCityBusDetailHeadings(city: 'Adana' | 'Ankara' | 'Eskişehir' | 'İstanbul' | 'İzmir' | 'Konya', lineCode: string) {
  const bus = `${city} ${lineCode} Otobüs`;
  const line = `${bus} Hattı`;

  return {
    line,
    route: `${bus} Güzergahı`,
    schedule: `${bus} Saatleri`,
    title: `${line} – Saatleri ve Güzergahı`,
  };
}
