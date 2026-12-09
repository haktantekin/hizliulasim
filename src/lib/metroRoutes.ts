export function metroLinePath(code: string): string {
  return `/rayli-sistemler/${code.toUpperCase()}`;
}

export function buildMetroDetailHeadings(code: string) {
  const lineCode = code.toUpperCase();
  if (!/^M\d+[A-Z]*$/.test(lineCode)) return null;

  const metro = `İstanbul ${lineCode} Metro`;
  const line = `${metro} Hattı`;

  return {
    line,
    schedule: `${metro} Saatleri`,
    route: `${metro} Güzergahı`,
    title: `${line} – Saatleri ve Güzergahı`,
  };
}
