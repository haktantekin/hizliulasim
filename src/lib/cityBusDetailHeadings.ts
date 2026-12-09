export function buildCityBusDetailHeadings(city: 'Ankara' | 'İstanbul' | 'İzmir', lineCode: string) {
  const bus = `${city} ${lineCode} Otobüs`;
  const line = `${bus} Hattı`;

  return {
    line,
    route: `${bus} Güzergahı`,
    schedule: `${bus} Saatleri`,
    title: `${line} – Saatleri ve Güzergahı`,
  };
}
