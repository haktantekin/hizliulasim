import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = {
  title: 'Çerez Politikası',
  description: 'Hızlı Ulaşım’ın kullandığı çerezler, tarayıcı depolaması ve Yol Tarifi haritası için çerez tercihlerinizi yönetme seçenekleri.',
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
          çerez tercihlerinizi, seçtiğiniz ilçeyi, asistan simgesini ekranda bıraktığınız yeri ve cihazda sakladığınız rota bilgilerini hatırlayabilir.
          Üyelik ve diğer kişisel veri işlemleri hakkında <Link href="/gizlilik-politikasi">Gizlilik Politikası</Link> geçerlidir.
        </p>

        <h2>Yol Tarifi haritası</h2>
        <p>
          <Link href="/yol-tarifi" prefetch={false}>Yol Tarifi</Link> sayfasındaki etkileşimli harita yalnızca
          “Yol Tarifi haritası” seçeneğini açtığınızda yüklenir. Haritayı görüntülemek için tarayıcınız Google Maps, Mapbox veya OpenStreetMap
          sunucularına bağlanır. Haritayı kullanmak için hareket ölçümünü kabul etmeniz gerekmez.
          Başlangıç ve varış noktalarını yazarak rota arayabilir, yolculuk adımlarını okuyabilirsiniz.
        </p>

        <h2>Site kullanım istatistikleri</h2>
        <p>
          Hızlı Ulaşım, canlı ve günlük oturum sayılarını kendi sunucusunda hesaplar. Bu ölçüm çerez kullanmaz.
          Desteklenen tarayıcılarda bu sitenin açık sekmeleri bellekteki aynı geçici rastgele oturum kodunu paylaşır.
          Sekmeler arasında paylaşım kullanılamadığında her sekmenin kendi geçici kodu olur. Sunucuda kodun özeti tutulur.
          Ulaşım asistanında soru gönderdiğinizde gün ve aynı oturum kodunun özetiyle asistan kullanımı sayılır.
          Bu sayaca mesajınız veya konumunuz gönderilmez. Sohbet, sayfa yenilenene kadar bellekte kalır.
          Sayfa ve ekran görüntülemeleri masaüstü web, mobil web, Android ve iOS uygulaması olarak ayrılır.
          Bu ayrım için yalnızca platform kategorisi kaydedilir. iOS uygulaması da bellekte geçici bir oturum kodu kullanır.
          Canlı raporda oturumun son herkese açık sayfa yolu ve son etkinlik zamanı kullanılır.
          Günlük rapor son 30 günü gösterir. Bir ayın tamamı bu aralığın dışında kaldığında
          istatistikler toplu olarak arşivlenir ve o aya ait oturum ayrıntıları silinir.
          Bu sayaçta IP adresi, hesap bilgisi, çerez tercihi, URL parametreleri ve özel yolculuk bağlantıları saklanmaz.
        </p>
        <p>
          Geliş kaynağı Google, OpenAI/ChatGPT, Claude, Gemini, Perplexity, Bing, Diğer siteler veya Doğrudan/belirlenemedi kategorilerinden biri olarak tutulur.
          Bot istekleri, bildirilen bot adı ve herkese açık sayfa yoluna göre oturumlardan ayrı sayılır.
          Yönlendiren sitenin adresi ve kampanya parametrelerinin değerleri saklanmaz.
        </p>
        <p>
          Otomatik trafiği ayırt etmek için herkese açık sayfalarda Vercel BotID Basic kullanılır.
          Vercel, tarayıcının doğrulama yanıtını ve istek bilgilerini değerlendirir.
          Kısa sürede açılan farklı sayfaları ve aynı veri merkezinden gelen tekrarlı taramaları da kontrol ederiz.
          IP adresi sunucuda veri merkezi ağ listesiyle karşılaştırılır. Eşleşirse saat başı değişen bir ağ kodu üretilir.
          IP adresi kaydedilmez. Ağ kodu ve geçici tarama kayıtları en fazla on dakikalık karşılaştırmalarda kullanılır
          ve süresi dolan kayıtlar saatlik temizlikte silinir.
          Şüpheli oturumlar ve doğrulanmış botlar ayrı raporlanır ve ziyaretçi sayılarına katılmaz.
          Ülke ve veri merkezi bağlantısı tek başına bot göstergesi sayılmaz. Bu değerlendirme siteye erişimi etkilemez.
          Kontrol sonucunu, tarihi ve geçici oturum kodunun özetini 30 gün saklarız.
          Sayıma katılmayan oturumların işaretini ilgili ayın arşivlemesi tamamlanana kadar koruruz.
        </p>
        <p>
          Ziyaret istatistiklerinde bağlantıya göre tahmin edilen ülkenin iki harfli kodu ve Türkiye
          bağlantılarında varsa iki haneli il kodu kullanılır. İl tahmini cihazın konumunu kullanmaz
          ve özellikle mobil ağlarda veya VPN kullanımında farklı bir ili gösterebilir.
          Hong Kong, Singapur ve ABD bağlantıları yalnızca ayrı ülke kaydında sayılır. Tekrarları ayırmak için tarih, ülke kodu ve
          geçici oturum kodunun özeti tutulur. Bu ziyaretler canlı, günlük ve aylık ziyaretçi toplamlarına katılmaz.
          Bu ölçümde IP adresi saklanmaz. Ülke, il ve trafik kaynağı günlük ve aylık oturum toplamları
          olarak gösterilir. Arşivde yalnızca toplu sayılar tutulur.
        </p>

        <h2>Anonim toplu etkileşimler</h2>
        <p>
          “Kullanım hareketleri” izni kapalıyken herkese açık sayfalar için çerezsiz kullanım özetleri oluştururuz.
          Sayfa değiştiğinde veya gizlendiğinde tarayıcı bir özet gönderir. Sayfaya döndüğünüzde yeni bir görünür dönem başlar.
          Özetler sayfa türünü, ekran genişliği grubunu (768 piksel altı mobil, diğerleri masaüstü), ilk görüntüleme
          veya dönüş bilgisini, yaklaşık etkin ve bekleme sürelerini, kaydırma düzeyini ve etkileşimleri içerir.
        </p>
        <p>
          Bağlantı tıklamaları, rota aramaları, sonuç görüntüleme, tarife ve rehber kısayollarının kullanımı ile
          durak verisinin yüklenme durumu ve yaklaşık bekleme süresi bu kapsamda sayılır.
          Sayfa adresi, bağlantı hedefi, arama metni, konum, rota ayrıntısı, sekme kodu veya hesap bilgisi gönderilmez.
          Özetler tek tek saklanmaz ve oturum sayacıyla eşleştirilmez. Günlük toplamlar 30 gün tutulur.
          Her grupta en az beş özet birikince günlük rapor gösterilir.
        </p>

        <p>
          Ulaşım rehberlerindeki Google Maps ve Yandex Maps bağlantılarının tıklamaları, çerez tercihinden
          bağımsız olarak yalnızca gün ve harita sağlayıcısına göre sayılır. Bu sayaç bağlantı adresi,
          koordinat veya sekme kodu almaz. Toplamlar 30 gün tutulur.
        </p>

        <p>
          Asistana gönderilen sorular, tarayıcıda önceden tanımlanmış konu başlıklarına ayrılır. Soru başlığı,
          varsa herkese açık hat kodu ve şehri, gün türü ve yanıt durumu oturumdan bağımsız olarak sayılır.
          Bu rapora mesaj metni, konum, durak kodu veya kimlik bilgisi gönderilmez. Günlük toplamlar 30 gün tutulur.
        </p>

        <h2>İsteğe bağlı sekme bazlı hareket ölçümü</h2>
        <p>
          “Kullanım hareketleri” seçeneğini açarsanız siteyi geliştirmek için herkese açık sayfalardaki geçişleri,
          bağlantı tıklamalarını, kaydırma derinliğini, etkin süreyi ve beklemeyi ölçeriz. Rota arama, sonuç görüntüleme,
          harita açma, durak, hat, sefer ve favori işlemlerinin türünü kaydederiz. Sekme görünürken 30 saniye
          etkileşim olmazsa bekleme süresi başlar. Arka plandaki süre sayılmaz.
        </p>
        <p>
          Hareket raporu, ayrı bir geçici sekme kodunun özetiyle son 30 dakikayı gösterir. Süresi geçen kayıtlar
          düzenli olarak temizlenir. İzni kapattığınızda sekme bazlı ölçüm durur ve tarayıcınız bu sekmenin hareketlerini silme
          isteği gönderir. Konum, rota parametreleri, yazılan metinler, hesap ve IP adresi hareket raporuna kaydedilmez.
          Harici bağlantılarda hedef adresi saklamayız.
        </p>
        <p>
          Tercihleriniz tarayıcınızda hatırlanır. Kabul ve ret bildirimleri bir sekmeye bağlanmadan günlük
          toplamlar olarak 30 gün saklanır. Bu tercihler temel çerezsiz sayacı etkilemez.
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
          {' '}düğmesinden çerez tercihinizi değiştirebilirsiniz.
          Haritayı ve hareket ölçümünü birbirinden bağımsız açıp kapatabilirsiniz.
        </p>
        <h2>Tarayıcı çerezlerini yönetme</h2>
        <p>
          Tarayıcı ayarlarınızdan çerezleri yönetebilirsiniz. Site verilerini silmek oturumunuzu kapatabilir ve bu cihazda kayıtlı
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
