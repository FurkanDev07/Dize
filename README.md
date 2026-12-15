<img src="docs/simge.png" align="right" width="68" height="68" alt="">

# Dize 1.2.1

**Windows 10/11 x64 · Türkçe · metin ve kod düzenleyici**

Metin ve kod dosyalarını düzenleyin, dosyalar arasında arayın ve yerel projeleri terminalden çalıştırın. Monaco düzenleyicisi, xterm.js terminali, medya önizlemeleri ve Palet Studio örneği pakete dahildir.

**[Windows paketini indir](releases/v1.2.1/Dize-v1.2.1-Windows-x64.zip)** · [SHA-256](releases/v1.2.1/SHA256SUMS.txt) · [Kullanım ve kısayollar](BENI%20OKU.txt) · [Derleme](Kaynak/DERLEME.txt)

![Dize arayüzü](docs/gorunum.webp)

## Başlatma

1. `releases/v1.2.1/Dize-v1.2.1-Windows-x64.zip` dosyasını kalıcı bir klasöre **tümüyle ayıklayın**.
2. **.NET 10 dahildir.** Ayrıca .NET veya bir geliştirme ortamı kurmanız gerekmez.
3. Ayrıca güncel [Microsoft Edge WebView2 Evergreen Runtime](https://developer.microsoft.com/microsoft-edge/webview2/#download-section) gerekir. Genellikle Windows’ta hazırdır.
4. `Dize.exe` dosyasını çalıştırın. Kod imzası yoktur.

## Python ile yerel sunucu

1. **Dosya → Klasör aç** ile diskteki projenizi seçin. Hazır deneme için [Palet Studio](Kaynak/Ornek/palet-studio/) klasörünü kullanabilirsiniz.
2. **Sunucular** (`Ctrl+Shift+J`) → **Sunucu başlat → Python**. Dize çalışan bir Python 3.8+ ve `http.server` bulursa **sürümünü ve dosya yolunu** gösterir.
3. Başlatma türünü seçin, boş bir port girin ve **Başlat**’a basın. **Çalışıyor** yazınca adresi açın. Aşağıdaki örnekler için ek paket gerekmez.

| Başlatma türü | Sonuç |
|---|---|
| **HTTP önizlemesi** | Seçilen klasörün `index.html` sayfasını ve web dosyalarını yalnızca `127.0.0.1` üzerinde sunar. İlk port `8000`. Dizinler listelenmez ve `.py` dosyaları çalıştırılmaz. |
| **Python dosyası (.py)** | Açıkça seçtiğiniz sunucu betiği, proje klasöründe doğrulanmış yorumlayıcıyla başlar. [sunucu.py](Kaynak/Ornek/palet-studio/sunucu.py) örneği Python sürümünü ve kullandığı portu JSON olarak gösterir. |

![Python yorumlayıcısı ve HTTP önizlemesi](docs/python.png)

Başka bir Python seçmek için **Değiştir**’e basıp güvendiğiniz `python.exe` dosyasını seçin. Projenin sanal ortamı için `.venv\Scripts\python.exe` kullanılabilir. Bu seçim geçerli penceredeki yeni sunuculara uygulanır. Açık oturumlar ve yeniden başlatılan sunucular kendi yorumlayıcılarını korur.

**Python bulunamazsa** `Python seç` ile yolu belirtin veya [Python’u Windows’a kurduktan](https://www.python.org/downloads/windows/) sonra yenile simgesine basın. Dize otomatik kurulum yapmaz. Python zorunlu değildir: **Statik site** ek kurulum olmadan, **Özel komut** ise seçtiğiniz kabuk ve proje araçlarıyla çalışır.

**Port bekleniyor** uyarısı sürerse sunucu satırındaki terminal simgesine tıklayın. Python çıktısı salt okunurdur. Proje betiğiniz `HOST=127.0.0.1` ve `PORT` ortam değişkenlerini okumalı ya da kendisi aynı adrese ve porta bağlanmalıdır. Gerçek bağlanma adresini betik belirler; yalnızca güvendiğiniz betikleri çalıştırın. Terminal panelini kapatmak işlemi durdurmaz. **Sunucular → Durdur**’u kullanın.

<details>
<summary>Sanal ortam ve .py seçimi</summary>

![Python dosyası seçimi](docs/python-dosyasi.png)

</details>

## Varsayılan uygulama

1. Sol alttaki dişliye tıklayın. Kısayol: `Ctrl+,`.
2. **Varsayılan uygulama → Windows’ta ayarla** düğmesine basın. Dize, yalnızca bu kullanıcının listesine eklenir.
3. Açılan Windows ekranında istediğiniz dosya türünü ve **Dize** uygulamasını seçip onaylayın. Uygulama **49 metin ve kod uzantısı (.txt, .md, .json, .cs, .py vb.)** için aday olabilir.

Windows genel sayfayı açarsa **Ayarlar → Uygulamalar → Varsayılan uygulamalar** bölümünde uygulama adını veya bir uzantıyı arayın. Eski Windows 10 sürümlerinde dosya türüne göre seçin. Yenile düğmesi bu EXE ile açılan türleri denetler. EXE’yi taşıdıysanız yeni konumdan kaydı yenileyin. Önceki uygulamaya dönmek için Windows’tan onu seçin.

<details>
<summary>Ayarlar ekranını göster</summary>

![Dize ayarları](docs/ayarlar.png)

</details>

### Düzenleyici

**Gece** ve **Gündüz** temaları yeni paleti kullanır. Tercihler, Windows’taki varsayılan program seçiminden ayrıdır. Görünüm ve düzenleyici tercihleri `%LOCALAPPDATA%\Dize\WebView2` profilinde saklanır. `Ctrl+N` belge oluşturur; `Ctrl+O` dosya, `Ctrl+K` ardından `O` proje klasörü açar. Terminal ve özel sunucu komutları için Windows 10 1809 veya üstü gerekir. Yalnızca güvendiğiniz komutları çalıştırın.

[Bağımsız HTML](Kaynak/Dize/Assets/Dize.html) içinde metin düzenleme ve medya önizleme kullanılabilir. Terminal, yerel sunucular ve Windows’un varsayılan uygulama ayarı EXE’ye özgüdür.

## Geliştirme

[Çözüm](Kaynak/Dize.sln) ve [derleme notları](Kaynak/DERLEME.txt) `Kaynak/` altındadır. Tek EXE için .NET SDK 10.0.405 yeterlidir. ZIP hazırlama betiği Python 3.10+ standart kitaplığını kullanır. Proje kökünde:

```powershell
python tools/release.py --verify  # Ekli yayın ZIP’ini ve dosyalarını doğrula
python tools/release.py           # .NET dahil; Yayin/tam
python tools/release.py --shared  # Ortak .NET; Yayin/ortak
```

Arayüz kaynakları değiştiyse Node.js ve npm ile `python tools/release.py --ui` kullanın. Bu komut kilitli bağımlılıkları indirir, HTML’yi üretir ve Windows sürümünü derler. Aşağıdaki ikinci komut, kurulu Python ile 49 temel denetime 37 sunucu denetimi ekler:

```powershell
dotnet run --project Kaynak/Testler/DosyaTestleri.csproj -c Release
dotnet run --project Kaynak/Testler/DosyaTestleri.csproj -c Release -- --python
```

Bu klasör bir depo kökü olarak kullanıldığında [Windows iş akışı](.github/workflows/windows.yml) elle tetiklenebilir. İş akışı derlenmiş paketi iş çıktısı olarak verir; otomatik sürüm yayımlamaz.

## Lisanslar

Dağıtırken [Lisanslar](Lisanslar/) klasörünü ve bildirimlerini koruyun. Bileşenlerin kendi lisansları geçerlidir. Bu güncelleme ana projeye yeni bir lisans atamaz.
