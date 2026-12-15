# Palet Studio

Beş rengin HEX kodlarını tek tıklamayla panoya kopyalayan küçük bir web projesi.

## Dize’de deneyin

- `src/main.js` içindeki bir renk kutusuna tıklayıp rengi değiştirin.
- `assets/daglar.webp` dosyasını açın. Fare tekerleğiyle yakınlaştırın,
  sürükleyerek gezinin. `1` gerçek boyutu gösterir, `0` görseli pencereye sığdırır.
- `assets/gun-batimi.webm` videosunu boşluk tuşuyla oynatın veya duraklatın.
- `assets/palet.svg` dosyasında **Kod** ve **Önizle** arasında geçiş yapın.
- `Ctrl+P` dosyaya, `Ctrl+Shift+P` komut paletine götürür.

## Projeyi çalıştırın

Dize’ye gömülü örnek bir bellek kopyasıdır. Kaydettiğiniz değişiklikleri sitede
izlemek için Windows’ta ZIP’i ayıklayıp **Dosya → Klasör aç** ile
`Kaynak/Ornek/palet-studio` klasörünü seçin.

1. **Terminal → Sunucu başlat** menüsünde **Python → HTTP önizlemesi** seçin. Python kurulu değilse **Statik site** aynı projeyi ek kurulum olmadan sunar.
2. **Başlat**’a basın. **Sunucular** panelinde görünen adrese tıklayın.
3. Dize’de bir dosyayı kaydettikten sonra tarayıcıdaki sayfayı yenileyin.
4. İşiniz bittiğinde **Durdur**’a basın.

## Python bağlantısını deneyin

Diskteki bu klasörü açıp **Python → Başlatma türü → Python dosyası (.py)** seçin. `sunucu.py` dosyasını gösterin ve **Başlat**’a tıklayın. Açılan yerel adreste Python sürümü, adres ve portu içeren küçük bir JSON yanıtı görürsünüz. Bu örnek yalnızca kurulu Python 3.8+ ve standart kitaplığını kullanır. İki sunucuyu aynı anda denemek için farklı portlar seçin.
