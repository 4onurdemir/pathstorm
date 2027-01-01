<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../ui/brand/logo-a-path-leaves-the-eye-on-dark.svg">
  <img src="../ui/brand/logo-a-path-leaves-the-eye-on-light.svg" alt="" width="96">
</picture>

# Pathstorm

**Kod yokken planı sınar. Kod yazılınca gerçek kodun planın dediğini yapıp yapmadığına bakar.**

*Deneme sürümü 0.7, [Blood](https://github.com/anomalyco/blood) ile yazıldı. [English](../README.md)*

Pathstorm, yazılımını Claude Code, Codex, Cursor, Gemini CLI ya da Qwen Code gibi bir kodlama ajanıyla geliştirenler için. Konusu sıranın önemli olduğu işler: ödeme, kredi, kuyruk, yeniden deneme, iptal, eşitleme. Bu işlerde bir şey iki kez gelebilir, yarıda kalabilir, üst üste binebilir ya da geç gelebilir.

![Aynı tasarım onarımdan önce ve sonra, iki fırtına: önce 3.481 durumun 2.752'sinde söz bozuluyor, sonra hiçbirinde](assets/storm-plan-tr.jpg)

## Ne yapar?

| Ne zaman | | Ne görürsünüz |
|---|---|---|
| Kod yokken | `plan` | Plan nerede kendi sözünü bozuyor, nerede susuyor (size soru olarak), nerede çelişiyor |
| Kod yazılınca | `follow` | Gerçek kodunuzda adım adım "planın dediği / kodun yaptığı". Süreç ortasında gerçekten öldürülüp yeniden başlatılır |
| Hata düzeltilince | `holds` | Hatayı çıkaran sıra eski ve yeni kodda, sonra aynı veriye yazan herkes, her yazmanın hemen ardından |
| Hepsinden önce | `pick` | Hangisi uygun, ya da "hiçbiri, çünkü ..." |

Bunları siz yazmazsınız. Ajanınızdan eskisi gibi istersiniz, iş gerektirince aracı o açar. `pathstorm open` sonucu tek sayfada gösterir. Bilgisayarınızdan dışarı bir şey çıkmaz.

O sayfadaki **fırtına** sizin planınızdır: her nokta planın düşebileceği gerçek bir durumdur. Dışarı doğru daha çok adım atılmıştır, yüksek ve parlak yerlerde daha çok durum vardır. Bir sözü bozan yollar yanar, onları adım adım oynatabilirsiniz. Planın önceki hâli bozuksa ikisini yan yana görürsünüz.

![Bir anı unutmuş plan: size sorulan soru, oraya götüren adımlar, bütün durumların fırtınasında o yol ve planın her cümlesi için bir kapı](assets/plan-tr.jpg)

![Kod planın dediğinden başka bir şey yaptı: iki değer yan yana ve ayrıldıkları adım](assets/follow-tr.jpg)

## Çilingir ve bekçi

140 kapılı bir bina düşünün. Ajanınız usta bir çilingirdir, gösterdiğiniz kapıyı kilitler. "Bitti" dediğinde önemli gördüğü kapılara bakmıştır. Pathstorm kapı kollarını tek tek deneyen bekçidir. Zeki değildir, kilit takamaz. Ama "bu herhalde kilitlidir" demez, denemediği kapıları da yazar.

Planı ve onu kodunuza bağlayan küçük programı ajan yazar. **Kimsenin yazmadığı kapıyı bekçi de göremez.**

## Kurulum

Kodlama ajanınıza şunu söyleyin:

> https://github.com/4onurdemir/pathstorm adresini kur ve benim için ayarla. Önce docs/for-agents.md dosyasını oku.

macOS (Apple silicon) ve Linux (x64, arm64) için birkaç megabaytlık tek dosyadır. Başka bir şey istemez, tek komutla geri alınır.

Boş bir klasörde denemek için:

```sh
pathstorm plan --init --lang tr && pathstorm plan plan.json
pathstorm follow --init node && pathstorm follow follow.json
```

Sonra `pay.mjs` içinde bir satırı ters çevirip `follow`u yeniden çalıştırın.

Yukarıdaki fırtına için:

```sh
pathstorm example file-upload --lang tr
pathstorm plan file-upload/before.json; pathstorm plan file-upload/plan.json
pathstorm open
```

## Söz vermediği şeyler

- "Kodunuz doğru" demez. Neyin denendiğini söyler, neyin denenmediğini de her zaman yazar.
- Planın verisi cümlesiyle aynı şeyi mi söylüyor, bilemez. Veriyi her cümlenin altında geri okur, karşılaştırmak size kalır.
- İki işi tam aynı anda oynatmaz. Birini durdurur, öteki sürer.
- Her seferinde çıkan hatalar, hız, görünüm ve fiyat hesabı için değildir.
- Windows'ta denenmedi.

**Şimdiye kadar ölçtüğümüz:** tek bir web uygulamasında yaptığımız küçük denemede (24 koşu, aynı ajan, araçla ve araçsız) ajanın araçla daha iyi iş çıkardığını gösteremedik. Kolay ve orta işler iki türlü de iyi gitti. İki zor onarım iki türlü de zor oldu, araçla yaklaşık dört kat uzun sürdü. Son sürüm oradaki gizli açıkların daha çoğunu kapattı, ama onu tam da bu iki işe bakarak düzeltmiştik; yani bu henüz bir şey kanıtlamaz. Denerseniz nerede işe yaradığını, nerede yalnız vakit aldığını duymak isteriz.

## Daha fazlası

- [Ajanınızın okuduğu yönerge](../app/skill/pathstorm/SKILL.md) (İngilizce)
- [Kaynaktan derleme](../app/README_TR.md)
- [Eski araç (0.4)](older-README_TR.md), ayrı haritalarıyla
- [Gizlilik](privacy.md) · [Güvenlik](../SECURITY.md) · [Değişiklikler](../CHANGELOG.md)

## Teşekkür

`plan`, [darq-twin](https://github.com/dark-builders/darq-twin) (MIT) üstüne kuruldu. Fikirler FizzBee, spock, tlz, spec-guardian, porism ve Specular'dan geldi: [NOTICE](../app/NOTICE.md).

Lisans: [MIT + NO CLAUDE (MITNC-1.0)](../LICENSE). Başkalarına ait parçalar kendi lisansında kalır.
