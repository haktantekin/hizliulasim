import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = {
  title: 'Çerez Politikası',
  description: 'Hızlı Ulaşım’ın kullandığı çerezler, tarayıcı depolaması ve analiz tercihlerini yönetme seçenekleri.',
  alternates: { canonical: '/cerez-politikasi' },
};

export default function Page() {
  return (
    <main className="container mx-auto max-w-3xl px-4 pb-4 pt-6">
      <h1 className="mb-4 text-2xl font-bold">Çerez Politikası</h1>
      <div className="prose max-w-none prose-p:leading-relaxed">
        <p>
          Çerezler, ziyaret ettiğiniz sitelerin tarayıcınıza kaydettiği küçük veri parçalarıdır. Hızlı Ulaşım,
          web sitesinde ve uygulama içinde açılan site sayfalarında oturumunuzu ve tercihlerinizi hatırlamak
          için çerezler ve tarayıcı depolaması kullanır.
        </p>

        <h2>Oturum ve site işlevleri</h2>
        <p>
          Üye girişi yaptığınızda oturumunuzun sürdürülmesi için çerez kullanılabilir. Tarayıcı depolaması
          çerez tercihlerinizi, seçtiğiniz ilçeyi ve cihazda sakladığınız rota bilgilerini hatırlayabilir.
          Üyelik ve diğer kişisel veri işlemleri hakkında <Link href="/gizlilik-politikasi">Gizlilik Politikası</Link> geçerlidir.
        </p>

        <h2>Analiz çerezleri</h2>
        <p>
          Tercihinizi belirleyene kadar Google Analytics’e çerezsiz ölçüm sinyalleri göndeririz.
          Google bu ölçüm sırasında ziyaret bilgileri, IP adresi ve tarayıcı bilgileri gibi teknik verileri işleyebilir.
          Kabul ederseniz Google Analytics çerezleri de kullanılabilir. Reddettiğinizde Google Analytics ölçümü durur.
        </p>

        <h2>Toplam sayfa görüntülemeleri</h2>
        <p>
          Analiz çerezi tercihinizden bağımsız olarak tarayıcınız, sayfa açıldığında Hızlı Ulaşım sunucusuna
          bir görüntüleme bildirimi gönderir. Günlük sayaç yalnızca tarihi ve toplam görüntüleme sayısını tutar.
          Bu sayımda çerez veya cihaz kimliği kullanılmaz. IP adresi, sayfa adresi ve çerez tercihi sayaçta saklanmaz.
        </p>

        <h2>Reklam tercihleri</h2>
        <p>
          Google AdSense üzerinden reklam sunulduğunda Google ve diğer reklam sağlayıcıları reklamları sunmak
          ve ölçmek için çerezleri okuyabilir veya yerleştirebilir, IP adresinden ya da web işaretçilerinden
          yararlanabilir. Kişiselleştirmeye izin verdiğinizde önceki site ziyaretleriniz reklam seçiminde kullanılabilir.
          Google reklam izni seçeneği sunulduğunda reklam tercihleri Google’ın izin ekranından yönetilir.
        </p>
        <p>
          <a href="https://policies.google.com/technologies/partner-sites?hl=tr">Google’ın iş ortağı sitelerindeki veri kullanımı</a>
          {' ve '}
          <a href="https://myadcenter.google.com/">Google Reklam Merkezim</a>
          {' üzerinden Google reklam tercihleri hakkında bilgi alabilirsiniz.'}
        </p>

        <h2>Çerez tercihlerini değiştirme</h2>
        <p>
          Menüdeki <strong>Çerez Tercihleri</strong> veya sayfanın altındaki <strong>Gizlilik seçenekleri</strong>
          {' '}düğmesinden Google Analytics izninizi değiştirebilirsiniz.
          Analiz iznini reddettiğinizde siteye ait analiz çerezleri kaldırılır. Tarayıcı ayarlarınızdan diğer
          çerezleri de yönetebilirsiniz. Site verilerini silmek oturumunuzu kapatabilir ve bu cihazda kayıtlı
          tercihleri veya çevrimdışı rotaları kaldırabilir.
        </p>
        <ul>
          <li><a href="https://support.google.com/chrome/answer/95647?hl=tr">Google Chrome çerez ayarları</a></li>
          <li><a href="https://support.mozilla.org/tr/kb/cerezleri-silme-web-sitelerinin-bilgilerini-kaldirma">Mozilla Firefox çerez ayarları</a></li>
          <li><a href="https://support.microsoft.com/tr-tr/edge/manage-cookies-in-microsoft-edge-view-allow-block-delete-and-use">Microsoft Edge çerez ayarları</a></li>
        </ul>
      </div>
    </main>
  );
}
