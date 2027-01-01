# Eski araç: Pathstorm 0.4 (TypeScript, npm)

[Ana sayfaya dön](README_TR.md). Bu sayfa 0.5 öncesi sürümü anlatır. Yeni programda henüz olmayan iki şey için duruyor: **haritalar** (`explore`) ve haritaların yerel sayfası.

**"Düzelttim" denmeden önce, düzeltmenin gerçekten tutup tutmadığını dener.**

*Deneme sürümü. [English](older-tool.md)*

Pathstorm, yazılımını Claude Code, Codex, Cursor, Gemini CLI ya da Qwen Code gibi bir kodlama ajanıyla geliştirenler için. Konusu "bazen oluyor" denen hatalar: iki kez alınan ücret, kaybolan kayıt, takılıp kalan iş.

Böyle bir hata düzeltilince ajan `pathstorm holds` çalıştırır. Araç, hatayı çıkaran olay sırasını önce eski kodunuzda oynatır, orada bozulması gerekir. Sonra yeni kodunuzda oynatır, orada bozulmaması gerekir. Ardından komşu sıraları dener. Neyin denendiğini, neyin denenmediğini görürsünüz.

![Tutmayan bir düzeltmenin sayfası: hüküm, yan yana eski ve yeni kod, her sıra için bir kapı](assets/held-tr.jpg)

## Çilingir ve bekçi

140 kapılı bir bina düşünün. Ajanınız usta bir çilingirdir, gösterdiğiniz kapıyı kilitler. "Bitti" dediğinde önemli gördüğü kapılara bakmıştır. Pathstorm kapı kollarını tek tek deneyen bekçidir. Zeki değildir, kilit takamaz. Ama "bu herhalde kilitlidir" demez, denemediği kapıları da yazar.

**Kapı listesini ajan çıkarır.** Listede olmayan kapıyı bekçi de göremez.

## Siz ne yaparsınız?

Eskisi gibi istersiniz: "Çift ücret hatasını düzelt, düzeltmenin tuttuğunu göster." Ajan düzeltmeyi ve tek bir test yazar. Araç testi koşar ve üç cevaptan birini verir:

| Yazan | Anlamı |
|---|---|
| **Tuttu**, denenen sıralarda | Eski kod bildirilen sırada bozuldu, yeni kod bozulmadı. Önemli komşu sıralar da denendi ve tuttu |
| **Tutmadı** | Yeni kodu bozan bir sıra var. Adım adım görürsünüz. Eskiden beri mi böyleydi, düzeltmeyle mi geldi, o da yazar |
| **Bilmiyorum** | Eski kodun bozulduğu gösterilemedi, kod koşturulamadı ya da çok şey denenmeden kaldı |

Komşu sıralar hep aynı yedi sorudur: yarıda ölüp yeniden başlarsa, aynı iş iki kez gelirse, araya başka bir yol girip yazarsa, kilidin süresi dolarsa, denemeler tükenirse, cevap geç gelirse, eski sürümden kalan bir kayıt varsa ne olur?

`pathstorm open <koşu>` sonucu bilgisayarınızdaki bir sayfada gösterir. Hiçbir şey dışarı gönderilmez.

## Kurulum

Kodlama ajanınıza şunu yazın:

> https://github.com/4onurdemir/pathstorm adresindeki aracı kur ve benim için ayarla. Önce docs/older-for-agents.md dosyasını oku.

Ajan önce sonuçların hangi dilde olacağını sorar. Sonra sisteminize bakar, ajan ayarlarına ne ekleneceğini size gösterir, kurar ve aracın kendi testini çalıştırır. Eksik bir program varsa önce sorar. Bitince yeni bir oturum açın.

Elle kurmak isterseniz ya da bir sorun çıkarsa: [docs/install.md](install.md) (İngilizce)

## Neye söz vermiyor?

- Kodunuzun doğru olduğunu hiçbir zaman söylemez. Yalnız denenen sıralardan söz eder.
- Doğru soru sorulan iyi bir ajandan daha çok hata bulduğunu iddia etmez. Sorunun sorulmasını sağlar, cevabı gerçek eski ve yeni kodda koşar, atlananı gösterir.
- Koşu sırasında ne olduğunu testin kendisi bildirir. Özensiz bir test aracı yanıltabilir, bu yüzden testi de gözden geçirin.
- Ajanın "olamaz" dedikleri öyle gösterilir. Araç bunları doğrulamaz.
- Her seferinde çıkan hatalar, hız, görünüş ve fiyat hesabı için uygun değildir.

Devamı: [Neyi yakalayamaz](what-it-cannot-catch.md) (İngilizce)

<!-- SONUÇLAR: ölçümler yayımlanınca buraya gelecek. O zamana kadar kaç hata bulduğuna dair bir şey yazılmayacak. -->
Henüz yayımladığımız bir ölçüm yok.

## İkinci kullanım: kodu olmayan tasarım

Geri dönüşü pahalı bir tasarımda ajan küçük bir harita çıkarabilir, araç da haritadaki adımların bütün sıralarını dener. Bunun adı model denetimi. Haritayı önce tek bir kısa mesajda görürsünüz, siz "tamam" demeden deneme başlamaz. [Nasıl çalışır](how-it-works.md) (İngilizce)

![Olayların bütün sıraları hava radarındaki bir fırtına gibi yayılıyor, kural bozanlar pembe](assets/storm-tr.jpg)

## Hangi sistemlerde çalışır?

| Sistem | Durum |
|---|---|
| Apple Silicon işlemcili Mac, macOS 15 ve üstü | Çalışıyor, geliştirme burada yapılıyor |
| Linux x64, glibc 2.27 ve üstü | Ubuntu 24.04 üzerinde otomatik deneniyor |
| Linux arm64, glibc 2.27 ve üstü | Motoru var ama denemedik |
| Windows, x64 | Deneysel. Haritalar Windows Server 2025 üzerinde otomatik deneniyor. Çalışan kodla karşılaştırma orada denenmedi, motoru yapanlar da Windows sürümüne deneysel diyor |
| Intel işlemcili Mac, Alpine Linux | Desteklenmiyor |

Node.js 22.18 ya da üstü gerekir. `holds` projenin kendi test komutunu koşar, bu yüzden her dil ve veritabanıyla çalışır; `pathstorm holds --init` PHP, TypeScript ve Python için başlangıç testi yazar. macOS'ta koşuldu, Windows'ta henüz denenmedi. clang ve motor yalnız haritalar için gerekir. İsteği bir veritabanı komutunda aracın kendisinin tutması yalnız MySQL 8.4 ile çalışır.

## Gizlilik

Pathstorm hesap istemez, kullanım verisi toplamaz ve çalışırken ağa bağlanmaz. Yalnız kurulumda motoru bir kez indirir. Kodlama ajanınız ayrı bir programdır, okuduklarını her zamanki gibi kendi sağlayıcısına gönderir. [Ayrıntı](privacy.md) (İngilizce)

## Devamı

[Nasıl çalışır](how-it-works.md) · [Kurulum](install.md) · [Neyi yakalayamaz](what-it-cannot-catch.md) · [Gerçek kodla karşılaştırma](../skills/pathstorm/docs/binding.md) · [Ajanlar için](older-for-agents.md) · [Ajanın talimatı](../skills/pathstorm/SKILL.md)

Bu sayfalar İngilizce. Yolları deneyen motor [Blood](https://github.com/anomalyco/blood)'un `verify` bölümüdür ve tek bir sürüme sabitlenmiştir.

## Lisans

Kaynak kod [MITNC-1.0](../LICENSE) ile herkese açık. MIT gibi serbest koşulları var, ama bir bölümü Anthropic'e, bağlı şirketlerine ve onlar adına hareket edenlere hiçbir hak vermiyor. Onların dışında herkes aynı lisansla, istediği kodlama ajanıyla kullanabilir, değiştirebilir ve paylaşabilir. OSI onaylı bir açık kaynak lisansı değildir. Geçerli olan metin LICENSE dosyasındaki metindir.
