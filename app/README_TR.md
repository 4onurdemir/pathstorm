# Pathstorm 0.7 (deneme sürümü, Blood ile yazıldı)

Kod yokken planı sınar, kod yazılınca gerçek kodun planın dediğini yapıp yapmadığına bakar, bir düzeltmenin gerçekten tutup tutmadığını sınar.

| Ne zaman | Komut | Ne görürsün |
|---|---|---|
| İşe başlarken | `pathstorm pick` | Bu araçlardan hangisi uygun, ya da hiçbiri; nedeniyle |
| Kod yokken | `pathstorm plan plan.json` | Plan nerede kendi sözünü bozuyor, nerede susuyor, nerede çelişiyor |
| Kod yazılınca | `pathstorm follow follow.json` | Gerçek kodda adım adım "planın dediği / kodun yaptığı"; süreç gerçekten öldürülür |
| Hata düzeltilince | `pathstorm holds holds.json` | Hatayı çıkaran sıra eski ve yeni kodda, sonra benzer sıralar |
| Bakmak için | `pathstorm open` | Hüküm, Oynat düğmesiyle her adım ve denenen her şey için bir kapı. Tek dosya; bilgisayardan dışarı bir şey gitmez. `--plain`: yalnız yazı |

Bunları sen yazmazsın, kodlama ajanın yazar. Yönergesi: [skill/pathstorm](skill/pathstorm/SKILL.md).

## Bir dakikada dene

```sh
pathstorm plan --init --lang tr && pathstorm plan plan.json
pathstorm follow --init node && pathstorm follow follow.json
```

Sonra `pay.mjs` içinde bir satırı ters çevir, `follow`u yeniden koş.

## Derleme ve kurulum

Derlemek için Blood 0.0.28 gerekir; çıkan program tek dosyadır ve hiçbir şey istemez.

```sh
blood test && blood build --release -o pathstorm
tools/install.sh ./pathstorm        # ne yapacağını gösterir, önce sorar
```

Program `~/.local/bin/pathstorm` yerine, yönerge `~/.claude/skills/pathstorm` klasörüne konur. Orada önceden ne varsa saklanır; `tools/install.sh --undo`, yarıda kalmış bir kurulumdan sonra da onu geri getirir. Ajanının ayarlarına dokunmaz: yazdığı son satır, programı Claude Code'a araç olarak ekleyen tek komuttur.

## Söz vermediği şeyler

- "Kod doğru" demez. Yalnız oynatılan hareketler için konuşur.
- Verinin plandaki cümleyle aynı şeyi söyleyip söylemediğini bilemez. Veriyi her cümlenin altında geri okur, karşılaştırmak insana düşer.
- `follow` iki işi tam aynı anda oynatmaz; birini durdurup ötekini sürdürür.
- Her seferinde çıkan hatalar, hız, görünüm ve fiyat hesabı için değildir.
- Şimdilik macOS'ta ve Linux'ta (Debian, arm64) denendi.

Fikirlerin kaynağı: [NOTICE.md](NOTICE.md).
