# Dosya yükleme

## Kullanım
- **U1** Bir kullanıcı aynı anda birkaç dosya yükler.
- **U2** Kullanıcı bir yüklemeyi iptal edebilir.
- **U3** Bir yükleme o kadar yavaş olabilir ki bir saat sonra hâlâ sürer.
- **U4** Dosyayı taşıyan istek, yüklemesi sürerken ölebilir.
- **U5** Temizlik işi iki yükleme arasında ölebilir. Listesinin kalanı o zaman unutulur.

## Ölçütler
- **AC1** Yükleme başlayınca kotadan bir yer alır ve isteği dosyayı göndermeye başlar. Süren ya da bitmiş bir yükleme yeniden başlamaz; isteği hâlâ duran ya da temizlik işinin listesinde olan da başlamaz.
- **AC2** İstek dosyayı diske yazar.
- **AC3** Dosya yazıldığında yükleme hâlâ sürüyorsa yükleme biter ve kullanıcı bunu okur. Bu arada iptal edildiyse ya da süresi dolduysa istek dosyayı siler.
- **AC4** Kullanıcı süren bir yüklemeyi iptal edince dosyası gider, yeri geri verilir. Başka hiçbir şey iptal edilemez.
- **AC5** Bir saatten uzun süren yükleme terk edilmiş görünür.
- **AC6** Temizlik işi, terk edilmiş görünen bütün yüklemelerin listesini okur. Elinde liste varken yenisini okumaz.
- **AC7** Listesindeki yüklemeleri sırayla alır ve her birine yeniden bakar. Yalnız hâlâ sürüyorsa süresini doldu sayar, dosyasını siler ve yerini geri verir.

## Sözler
- **P1** Kullanıcının bitti diye gördüğü bir yükleme hiçbir zaman elinden alınmaz.
- **P2** Yükleme, sürerken ve bittikten sonra kotadan bir yer tutar; sonrasında onu tam bir kez geri verir.
- **P3** Diskte hiçbir yüklemeye ait olmayan dosya kalmaz.
