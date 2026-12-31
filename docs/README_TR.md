<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../ui/brand/logo-a-path-leaves-the-eye-on-dark.svg">
  <img src="../ui/brand/logo-a-path-leaves-the-eye-on-light.svg" alt="" width="96">
</picture>

# Pathstorm

**Yalnız işler ters bir sırayla denk gelince çıkan hataları, kullanıcılarınızdan önce bulur.**

*Çalışma adı, erken sürüm. [English](../README.md)*

Pathstorm, yazılımını Claude Code, Codex, Cursor, Gemini CLI ya da Qwen Code gibi bir kodlama ajanıyla geliştirenler için bir araç. Ajan, kodunuzun nasıl davrandığını gösteren küçük bir harita çıkarır. Pathstorm bu haritadaki adımların olabilecek bütün sıralarını dener ve kural bozan sıraları gösterir. Ajan da bulunan her sorunu gerçek kodunuzda kontrol edip düzeltir.

Bu yöntemin adı model denetimi (model checking). Onlarca yıldır kullanılıyor ama haritayı elle yazmak zaman ve deneyim ister. Burada haritayı ajanınız yazar. Kararı, içinde yapay zekâ olmayan bir program verir.

![Olayların bütün sıraları hava radarındaki bir fırtına gibi yayılıyor, kural bozanlar pembe](assets/storm-tr.jpg)

![Bir hatanın adım adım hali: kim ne yaptı, kural nerede bozuldu](assets/bug-tr.jpg)

## Düzeltme tuttu mu?

Bu türden bir hata düzeltilince ajan `pathstorm holds` çalıştırır. Hatayı çıkaran sıra önce eski kodda oynatılır, orada bozulması gerekir; sonra yeni kodda, orada bozulmaması gerekir. Ardından komşu sıralar denenir: program bir satır sonra ölür, başka bir iş aynı kayda yazar, kilidin süresi dolar, cevap geç gelir. Üç cevaptan birini okursun: denenen sıralarda **tuttu**, bozan en kısa sırayla birlikte **tutmadı**, ya da **bilmiyorum**. Denenmeyenler her zaman yazılır. Projenin kendi test komutuyla, her dilde çalışır ve harita istemez.

## Sıradan kodda ne ters gider?

Testler adımları çoğunlukla tek bir sırayla çalıştırır: yükle, sonra bitir. Gerçekte işler birbirine karışır. Yükleme tam biterken kullanıcı İptal'e basar. Ödemenin cevabı yolda kaybolur, istek yeniden gönderilir. Sunucu iki kayıt arasında yeniden başlar. Gece çalışan görev, yavaş bir isteğin hâlâ kullandığı dosyayı siler.

Parçaların her biri tek başına doğru çalışabilir, testlerinden de geçer. Hata sıradadır ve her sıra için ayrı test yazılamayacak kadar çok sıra vardır. "Bazen oluyor" denen hataların çoğu böyledir.

## Kısa bir örnek

Aşağıdaki temizlik görevi [examples/file-upload](../examples/file-upload) klasöründen. Bir saatten uzun süredir yarım duran yüklemeleri siliyor:

```ts
const old = await db.all("SELECT id, user FROM uploads WHERE status = 'uploading' AND started < now() - ?", OLD)
for (const { id, user } of old) {
  // ...
  await t.run("UPDATE uploads SET status = 'expired' WHERE id = ?", id)
  // ... ardından dosya silinir
}
```

İlk bakışta sorun yok. Ajan yüklemenin, iptal düğmesinin ve bu görevin haritasını çıkardı. Kurallardan biri şuydu: "Kullanıcının bitti diye gördüğü yükleme kaybolursa hata sayarım." Pathstorm şu yolu buldu:

| | Kim | Ne oluyor |
|---|---|---|
| 1 | Yükleme | başlıyor |
| 2 | Yükleme | dosya diske yazılıyor |
| 3 | Yükleme | yavaş ilerliyor, bir saati geçiyor |
| 4 | Temizlik görevi | yarım kalanların listesini okuyor, bu yükleme de listede |
| 5 | Yükleme | hazır olarak işaretleniyor, kullanıcı "bitti" yazısını görüyor |
| 6 | Temizlik görevi | 4. adımda okuduğu yüklemeyi siliyor. **Biten dosya gitti** |

Görev kararını 4. adımda veriyor, 6. adımda yeniden bakmadan siliyor. Düzeltmek için `UPDATE` sorgusuna `AND status = 'uploading'` eklemek ve yalnız bir satır değiştiyse devam etmek gerekiyor. Haritaya bu değişiklik konunca kuralı bozan yol kalmıyor.

Buraya kadar bu bir *olası hata*, çünkü yalnız haritada var. Gerçek kod da aynısını yapınca *kanıtlanmış hata* olur. [examples/file-upload/story](../examples/file-upload/story) bunu küçük bir program ve gerçek bir MySQL veritabanıyla gösterir, düzeltmeyi uygular ve yeniden dener. Örnek bu repo için yazıldı, bir müşterinin kodu değildir.

## Kurulum

Kodlama ajanınıza şunu yazın:

> https://github.com/4onurdemir/pathstorm adresindeki aracı kur ve benim için ayarla. Önce docs/for-agents.md dosyasını oku.

Ajan önce haritaların ve raporların hangi dilde olacağını sorar. Sonra sisteminize bakar, ajan ayarlarına ne ekleneceğini size gösterir, kurar ve aracın kendi testini çalıştırır. Eksik bir program varsa önce sorar. Bitince yeni bir oturum açın.

Elle kurmak isterseniz ya da bir sorun çıkarsa: [docs/install.md](install.md) (İngilizce)

## Kullanırken ne görürsünüz?

İsteklerinizi eskisi gibi yazarsınız: "Kullanıcı dışa aktarmayı iptal edebilsin." Model denetiminin ne zaman işe yaradığını bilmeniz gerekmez. Ajan her işte buna değip değmeyeceğine kendisi karar verir. Küçük işlerin çoğunda gerek duymaz.

Gerek görürse size tek bir kısa mesaj yazar:

```
Haritayı çıkardım, haberin olsun.
Taraflar: Kullanıcı, Dışa aktarma işçisi, Eski dosyaları silen görev
Kurallar:
- İptal edilen dışa aktarma yine de hazır görünürse hata sayarım.
- Dışa aktarma sonsuza dek "sürüyor" durumunda kalırsa hata sayarım.
Deneyeceklerim:
- her anda iptal
- işçinin yarıda kapanması
- iki işçinin aynı işi alması
Değiştirmek istediğin bir şey varsa yaz, yoksa "tamam" de, başlayayım.
```

Siz cevap vermeden deneme başlamaz. "Tamam" dedikten sonra gerisini ajan yapar: bütün sıraları dener, haritayı kodunuzla karşılaştırır, hataları kanıtlar, düzeltir. Sonunda ne yaptığını ve neye bakmadığını yazar. Siz istemedikçe commit ve push yapmaz, canlı sisteme ve gerçek ödemeye dokunmaz.

## Sonuçlar ne anlama gelir?

| Yazan | Anlamı |
|---|---|
| **Olası hata** | Haritada kural bozan bir yol var. Harita ya da kural yanlış da çıkabilir |
| **Kanıtlanmış hata** | Gerçek kodunuzda gösterildi: istekler çakışınca bozuluyor, tek tek gelince çalışıyor. Düzeltmeden sonra aynı çakışmada da çalışması gerekir |
| **Hata yolu yok** | Bu haritadaki bütün yollar, yazan sayılar ve varsayımlarla denendi. Bu kuralları bozan çıkmadı |
| **Yarım** ya da **karar yok** | Deneme bitmedi ya da bir şey gerçekten sınanmadı. Hiçbir zaman temiz diye gösterilmez |

Her sonuçta haritanın gerçek kodla karşılaştırılıp karşılaştırılmadığı da yazar. "Her şey yolunda" diyen tek bir yeşil işaret yoktur.

## Neye söz vermiyor?

- Kodunuzun doğru olduğunu göstermez. Söylediği her şey haritayla, kurallarla ve denenen sayılarla sınırlıdır.
- Haritada olmayan davranışı göremez. Kimsenin yazmadığı bir kuralı da her zaman fark edemez.
- Hız, yük, görünüş, fiyat hesabı ve dosya ayrıştırma hataları için uygun değildir.
- Ajanınız kodu yanlış okuyabilir. Araç bu yanlışların bir kısmını yakalar, hepsini değil.

Tam liste: [Neyi yakalayamaz](what-it-cannot-catch.md) (İngilizce)

<!-- SONUÇLAR: sınavlar bitince ölçülen sonuçlar buraya gelecek. O zamana kadar kaç hata bulduğuna dair bir şey yazılmayacak. -->
Henüz yayımladığımız bir ölçüm yok. Yayımladığımızda kaçırdığı hataları ve boş alarmları da yazacağız.

## Hangi sistemlerde çalışır?

| Sistem | Durum |
|---|---|
| Apple Silicon işlemcili Mac, macOS 15 ve üstü | Çalışıyor, geliştirme burada yapılıyor |
| Linux x64, glibc 2.27 ve üstü | Ubuntu 24.04 üzerinde otomatik deneniyor |
| Linux arm64, glibc 2.27 ve üstü | Motoru var ama denemedik |
| Windows, x64 | Deneysel. Haritalar Windows Server 2025 üzerinde otomatik deneniyor. Çalışan kodla karşılaştırma orada denenmedi, motoru yapanlar da Windows sürümüne deneysel diyor |
| Intel işlemcili Mac, Alpine Linux | Desteklenmiyor |

Node.js 22.18 ya da üstü ve clang gerekir. Harita her dildeki kodu anlatabilir. Çalışan kodla karşılaştırma PHP, Python ve TypeScript için hazır. Çakışan istekler yalnız MySQL 8.4 ile denendi, PostgreSQL henüz desteklenmiyor. [Ayrıntı](../skills/pathstorm/docs/binding.md) (İngilizce)

## Gizlilik

Pathstorm hesap istemez, kullanım verisi toplamaz ve çalışırken ağa bağlanmaz. Yalnız kurulumda motoru bir kez indirir. Kodlama ajanınız ayrı bir programdır, okuduklarını her zamanki gibi kendi sağlayıcısına gönderir. [Ayrıntı](privacy.md) (İngilizce)

## Devamı

[Nasıl çalışır](how-it-works.md) · [Kurulum](install.md) · [Neyi yakalayamaz](what-it-cannot-catch.md) · [Gerçek kodla karşılaştırma](../skills/pathstorm/docs/binding.md) · [Ajanlar için](for-agents.md) · [Ajanın talimatı](../skills/pathstorm/SKILL.md)

Bu sayfalar İngilizce. Yolları deneyen motor [Blood](https://github.com/anomalyco/blood)'un `verify` bölümüdür ve tek bir sürüme sabitlenmiştir.

## Lisans

Kaynak kod [MITNC-1.0](../LICENSE) ile herkese açık. MIT gibi serbest koşulları var, ama bir bölümü Anthropic'e, bağlı şirketlerine ve onlar adına hareket edenlere hiçbir hak vermiyor. Onların dışında herkes aynı lisansla, istediği kodlama ajanıyla kullanabilir, değiştirebilir ve paylaşabilir. OSI onaylı bir açık kaynak lisansı değildir. Geçerli olan metin LICENSE dosyasındaki metindir.
