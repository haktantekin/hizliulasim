import type { BlogPost } from '@/types/WordPress';

interface StartOption {
  from: string;
  route: string;
  id: string;
  evidence: string[];
}

// These short descriptions belong to a specific published revision. Recheck
// the source sections before enabling them again after a WordPress edit.
const optionsByGuide: Record<string, { modifiedAt: string; options: StartOption[]; lastStep?: string }> = {
  'emaar-avm-nasil-gidilir': {
    modifiedAt: '2026-12-09T18:16:20Z',
    options: [
      {
        from: 'Kadıköy',
        route: 'M4 ile Göztepe’ye gidin. Köprüde Libadiye yönüne giden otobüse geçip Mobilyacılar Çarşısı’nda inin.',
        id: 'kadikoyden-emaar-avmye-nasil-gidilir',
        evidence: ['M4', 'Göztepe Köprüsü', 'Libadiye yönü', 'Mobilyacılar Çarşısı'],
      },
      {
        from: 'Uzunçayır Metrobüs',
        route: '14DK’ya İnkılap Mahallesi yönünde binin. Mobilyacılar Sitesi’nde inin.',
        id: 'metrobus-ile-emaar-avmye-nasil-gidilir',
        evidence: ['Uzunçayır', '14DK', 'İnkılap Mahallesi yönündeki', 'Mobilyacılar Sitesi'],
      },
      {
        from: 'M5 metrosu',
        route: 'Bulgurlu’da Libadiye yönüne giden minibüse geçin. Mobilyacılar Çarşısı’nda inebilirsiniz.',
        id: 'm5-metro-ile-emaar-avmye-nasil-gidilir',
        evidence: ['Bulgurlu', 'Libadiye yönünde çalışan minibüsler', 'Mobilyacılar Çarşısı'],
      },
    ],
  },
  'cam-ve-sakura-devlet-hastanesi': {
    modifiedAt: '2026-12-12T19:41:03Z',
    lastStep: 'M3’te Kayaşehir Merkez yönüne binin ve Şehir Hastanesi’nde inin.',
    options: [
      {
        from: 'Marmaray',
        route: 'Bakırköy’de inip Özgürlük Meydanı’ndan M3’e geçin.',
        id: 'marmaray-ile-cam-ve-sakura-sehir-hastanesine-nasil-gidilir',
        evidence: ['Bakırköy', 'M3 Özgürlük Meydanı', 'Kayaşehir Merkez', 'Şehir Hastanesi'],
      },
      {
        from: 'Metrobüs',
        route: 'İncirli’de M3’e aktarma yapın.',
        id: 'metrobus-ile-cam-ve-sakura-sehir-hastanesine-nasil-gidilir',
        evidence: ['M3 İncirli', 'Kayaşehir Merkez', 'Şehir Hastanesi'],
      },
      {
        from: 'M1B metrosu',
        route: 'Kirazlı–Bağcılar’da M3’e geçin.',
        id: 'm1b-metrosu-ile-cam-ve-sakura-sehir-hastanesine-nasil-gidilir',
        evidence: ['Kirazlı–Bağcılar', 'M3', 'Kayaşehir Merkez', 'Şehir Hastanesi'],
      },
    ],
  },
  'kadikoyden-uskudara': {
    modifiedAt: '2026-11-28T12:10:32Z',
    options: [
      {
        from: 'Kadıköy Rıhtım',
        route: 'M4 ile Ayrılık Çeşmesi’ne gidin. Marmaray’a Avrupa yönünde aktarma yapıp Üsküdar’da inin ve meydana yürüyün.',
        id: 'kadikoy-rihtimdan-adim-adim-m4marmaray-rotasi',
        evidence: ['M4', 'Ayrılık Çeşmesi', 'Marmaray', 'Avrupa yönü', 'Üsküdar Meydanı'],
      },
      {
        from: 'Söğütlüçeşme',
        route: 'Marmaray’la aktarmasız gidin. Ayrılık Çeşmesi’nden sonra Üsküdar’da inin.',
        id: 'sogutlucesmeden-uskudara',
        evidence: ['Marmaray', 'Ayrılık Çeşmesi üzerinden Üsküdar'],
      },
      {
        from: 'Göztepe',
        route: 'Marmaray istasyonundan doğrudan Üsküdar’a gidin. M4 tarafındaysanız Ayrılık Çeşmesi’nde Marmaray’a geçin.',
        id: 'goztepeden-uskudara-nasil-gidilir',
        evidence: ['Göztepe M4', 'Ayrılık Çeşmesi', 'doğrudan Marmaray', 'Üsküdar'],
      },
    ],
  },
  'itu-ayazaga-kampusu': {
    modifiedAt: '2026-12-12T22:41:21Z',
    options: [
      {
        from: 'Taksim',
        route: 'M2’ye Hacıosman yönünde binin. İTÜ–Ayazağa’da inip kampüs tabelalarını izleyin.',
        id: 'taksimden-itu-ayazaga-kampusune-nasil-gidilir',
        evidence: ['M2', 'Hacıosman yönü', 'İTÜ-Ayazağa', 'kampüs yönlendirmesini'],
      },
      {
        from: 'Üsküdar',
        route: 'Marmaray’la Yenikapı’ya gidin. M2’ye Hacıosman yönünde aktarma yapıp İTÜ–Ayazağa’da inin.',
        id: 'uskudardan-itu-ayazaga-kampusune-nasil-gidilir',
        evidence: ['Marmaray', 'Yenikapı', 'M2', 'Hacıosman yönü', 'İTÜ-Ayazağa'],
      },
      {
        from: 'İstanbul Havalimanı',
        route: 'M11 ile Gayrettepe’ye gidin. Hacıosman yönündeki M2’ye geçip İTÜ–Ayazağa’da inin.',
        id: 'istanbul-havalimanindan-itu-ayazagaya-nasil-gidilir',
        evidence: ['M11', 'Gayrettepe', 'M2 Hacıosman', 'İTÜ-Ayazağa'],
      },
    ],
  },
};

interface Props {
  post: Pick<BlogPost, 'slug' | 'modifiedAt'>;
  content: string;
}

export default function GuideStartOptions({ post, content }: Props) {
  const guide = optionsByGuide[post.slug];
  if (!post.modifiedAt || guide?.modifiedAt !== post.modifiedAt) return null;

  const options = guide.options.filter(({ id, evidence }) => {
    const heading = new RegExp(`<h[2-6]\\b[^>]*\\sid="${id}"[^>]*>[\\s\\S]*?</h[2-6]>`, 'i').exec(content);
    if (!heading) return false;
    const section = content.slice(heading.index + heading[0].length).split(/<h[2-6]\b/i, 1)[0]
      .replace(/<[^>]*>/g, '').replace(/&nbsp;|\s+/gi, ' ');
    return evidence.every((term) => section.includes(term));
  });
  if (options.length < 2) return null;

  return (
    <details className="mb-3 rounded-xl border border-gray-200 bg-white text-sm">
      <summary className="min-h-12 cursor-pointer px-4 py-3 font-semibold leading-6 text-brand-dark-blue">
        Nereden geliyorsunuz?
      </summary>
      <ul className="divide-y divide-gray-100 border-t border-gray-100">
        {options.map(({ from, route, id }) => (
          <li key={id}>
            <a data-analytics-action="guide_section" href={`#${id}`} className="block px-4 py-3 leading-5 hover:bg-gray-50">
              <span className="font-semibold text-brand-soft-blue underline underline-offset-2">{from}</span>
              <span className="mt-1 block text-gray-700">{route}</span>
            </a>
          </li>
        ))}
      </ul>
      {guide.lastStep && <p className="border-t border-gray-100 px-4 py-3 font-medium text-brand-dark-blue">{guide.lastStep}</p>}
    </details>
  );
}
