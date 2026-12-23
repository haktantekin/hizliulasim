export const tours = {
  home: {
    label: 'Ana sayfa',
    steps: [
      {
        target: 'search',
        title: 'Rehber ve saat arayın',
        text: 'Bir yer veya tren hattı arayın. Örneğin “Marmaray” yazarak ilgili rehberleri bulun.',
      },
      {
        target: 'destination',
        title: 'Gideceğiniz yeri seçin',
        text: 'Durak, adres veya yer adını yazın. Önerilerden birini seçtiğinizde Yol Tarifi hedefinizle açılır.',
      },
      {
        target: 'nearby',
        title: 'Yaklaşan otobüsleri görün',
        text: 'Durak adını veya kodunu yazın. Yakındaki durakları bulmak için konumunuzu da kullanabilirsiniz.',
      },
      {
        target: 'tabs',
        title: 'Yol Tarifi bir dokunuş uzakta',
        text: 'Ortadaki ok Yol Tarifi’ni açar. İki yanındaki simgelerden otobüs ve minibüs hatlarına ulaşın.',
      },
    ],
  },
  planner: {
    label: 'Yol Tarifi',
    steps: [
      {
        target: 'locations',
        title: 'Nereden, nereye?',
        text: 'Başlangıç ve hedefi önerilerden seçin. Bulunduğunuz yerden yola çıkmak için konum simgesine dokunun.',
      },
      {
        target: 'options',
        title: 'Nasıl gitmek istersiniz?',
        text: 'Ulaşım türünü ve sizin için en uygun rota tercihini seçin.',
      },
      {
        target: 'filters',
        title: 'Haritada neler görünsün?',
        text: 'Sağ üstteki menüden eczane, otopark ve diğer noktaları açıp kapatın.',
      },
      {
        target: 'submit',
        title: 'Rotanızı bulun',
        text: 'İki noktayı seçince Yol Tarifi düğmesine dokunun. Süreleri ve aktarmaları karşılaştırın.',
      },
    ],
  },
} as const;

export type TipScreen = keyof typeof tours;
export type TipTarget = (typeof tours)[TipScreen]['steps'][number]['target'];

type TipName = TipScreen | 'assistant_drag';
const shown = new Set<TipName>();

export function seenKey(screen: TipName) {
  return `hu_tips_${screen}_v1`;
}

export function hasSeen(screen: TipName) {
  if (shown.has(screen)) return true;
  try {
    if (localStorage.getItem(seenKey(screen)) === '1') return true;
  } catch { /* Try tab storage. */ }
  try { return sessionStorage.getItem(seenKey(screen)) === '1'; } catch { return false; }
}

export function remember(screen: TipName) {
  shown.add(screen);
  try { localStorage.setItem(seenKey(screen), '1'); } catch {
    try { sessionStorage.setItem(seenKey(screen), '1'); } catch { /* In-memory only. */ }
  }
}

export function tipSteps(screen: TipScreen, automatic: boolean) {
  // A scroll-triggered tour must not send the visitor back to the search bar.
  return screen === 'home' && automatic
    ? tours.home.steps.filter(step => step.target !== 'search')
    : tours[screen].steps;
}

export function homeTipBounds(height: number, bannerHeight: number) {
  return { top: bannerHeight + 14, bottom: height - 88 };
}

export function homeDestinationVisible() {
  const rect = document.querySelector('[data-tip="destination"]')?.getBoundingClientRect();
  if (!rect?.height || window.scrollY <= 0) return false;
  const bounds = homeTipBounds(window.innerHeight, document.querySelector('[data-mobile-download-banner]')?.clientHeight ?? 0);
  return rect.top >= bounds.top && rect.bottom <= bounds.bottom;
}

// Keep the card next to the control. On short screens, leave room to scroll the card.
export function placeTip(top: number, bottom: number, height: number, cardHeight: number) {
  const margin = 12;
  const gap = 18;
  const above = top - margin - gap;
  const below = height - bottom - margin - gap;
  if (top < 0 || bottom > height || Math.max(above, below) < Math.min(156, cardHeight)) {
    return { top: Math.max(margin, (height - cardHeight) / 2), maxHeight: height - margin * 2, side: 'center' } as const;
  }
  if (below >= cardHeight || below >= above) {
    return { top: bottom + gap, maxHeight: below, side: 'below' } as const;
  }
  return { top: Math.max(margin, top - gap - cardHeight), maxHeight: above, side: 'above' } as const;
}
