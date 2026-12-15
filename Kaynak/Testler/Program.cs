using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Text.Json;
using Dize;

// Testler yalnızca bu çalışma için oluşturulan rastgele bir geçici klasöre yazar.
string dir = Directory.CreateTempSubdirectory("dize-test-").FullName;
int passed = 0;
void Test(bool ok, string title)
{
    if (!ok) throw new InvalidOperationException(title);
    Console.WriteLine($"{++passed}. Geçti: {title}");
}
void Reject<T>(Action act, string title) where T : Exception
{
    try { act(); } catch (T) { Test(true, title); return; }
    throw new InvalidOperationException(title);
}
try
{
    var store = new FileStore();
    var text = "Çiğdem — Şubat, Iğdır, Gölbaşı, ü ve İ.\r\n";
    var data = Encoding.UTF8.GetBytes(text);
    var other = Encoding.UTF8.GetBytes("Başka\nbir satır.\n");
    string path = Path.Combine(dir, "öykü.txt");
    string next = Path.Combine(dir, "yeni.txt");
    File.WriteAllBytes(path, data);
    Directory.CreateDirectory(Path.Combine(dir, "Alt klasör"));
    Directory.CreateDirectory(Path.Combine(dir, "node_modules"));
    Directory.CreateDirectory(Path.Combine(dir, ".git"));
    var root = store.PickDirectory(dir);
    var listing = store.List(root.Key);
    Test(listing.Items.Length == 2 && !listing.Limited && listing.Items.Count(e => e.Kind == "dir") == 1, "Dizin süzme");
    var file = listing.Items.Single(x => x.Kind == "file");
    var argsList = store.Select([path, path, dir]);
    Test(argsList.Root?.Key == root.Key && argsList.Files.Single().Key == file.Key, "Tekil dosya ve dizin kimliği");
    Reject<InvalidDataException>(() => store.List(file.Key), "Klasör olmayan anahtar");
    Reject<InvalidDataException>(() => store.Read(path, false), "Doğrudan yol istekleri reddedilir");
    Reject<InvalidDataException>(() => store.Read(root.Key, false), "Dosya olmayan anahtar");
    Test(store.Read(file.Key, true).Stamp == null, "Arama düzenleme izni vermez");
    Reject<InvalidDataException>(() => store.Save(new Request { Key = file.Key, Data = other }, null), "Yalnızca listelenen dosyaya yazma engeli");
    var read = store.Read(file.Key, false);
    Test(Encoding.UTF8.GetString(read.Data) == text && read.Stamp?.Length == 64, "Türkçe ve satır sonları");
    var json = JsonSerializer.Serialize(new { method = "save", id = 3, key = file.Key, data = other, stamp = read.Stamp }, Request.Json);
    var request = JsonSerializer.Deserialize<Request>(json, Request.Json)!;
    var saved = store.Save(request, null);
    Test(!saved.Conflict && saved.File?.Key == file.Key && other.SequenceEqual(File.ReadAllBytes(path)), "JSON köprüsü ve güvenli değiştirme");
    var stale = new Request { Key = file.Key, Data = other, Stamp = saved.Stamp };
    File.WriteAllBytes(path, data);
    var conflict = store.Save(stale, null);
    Test(conflict.Conflict && data.SequenceEqual(File.ReadAllBytes(path)), "Dışarıda yapılan değişikliği koruma");
    var confirmed = store.Save(new Request { Key = file.Key, Data = other, Stamp = conflict.Stamp }, null);
    Test(!confirmed.Conflict && other.SequenceEqual(File.ReadAllBytes(path)), "Sadece onaylanan sürümün üzerine yazma");
    var created = store.Save(new Request { Data = data }, next);
    Test(created.File != null && File.ReadAllBytes(next).SequenceEqual(data), "Farklı kaydet");
    Reject<InvalidDataException>(() => store.Save(new Request { Data = other, Avoid = [created.File!.Key] }, next), "Başka açık sekmenin üzerine yazmama");
    File.Delete(path);
    var deleted = store.Save(stale, null);
    Test(deleted.Conflict && !File.Exists(path), "Silinen dosyanın sessizce geri yazılmaması");
    var newFile = store.Save(new Request { Key = file.Key, Data = [], Stamp = deleted.Stamp }, null);
    Test(!newFile.Conflict && new FileInfo(path).Length == 0, "Onay sonrası boş dosya yazma");
    var big = Path.Combine(dir, "büyük.txt");
    using (var f = File.Create(big)) f.SetLength(FileStore.MaxBytes + 1);
    var bigFile = store.PickFile(big);
    Reject<InvalidDataException>(() => store.Read(bigFile.Key, false), "Boyut sınırı: okuma");
    Reject<InvalidDataException>(() => store.Save(new Request { Data = new byte[FileStore.MaxBytes + 1] }, next), "Boyut sınırı: yazma");
    Test(!Directory.GetFiles(dir, ".dize-*.tmp").Any(), "Geçici dosya bırakmama");

    // Medya: dosya yolunu değil rastgele anahtarı kullanan akışlar. Bir metin
    // dosyasının içeriği türü değiştirilerek bu kanaldan okunamamalı.
    var media = new MediaFiles();
    Reject<InvalidDataException>(() => media.Allow(store, newFile.File!.Key), "Yalnızca desteklenen medya türleri");
    Reject<InvalidDataException>(() => media.Allow(store, next), "Medya yolu yerine dosya anahtarı gerekir");
    var clipPath = Path.Combine(dir, "deneme.WEBM");
    var bytes = Enumerable.Range(0, 96).Select(x => (byte)x).ToArray();
    File.WriteAllBytes(clipPath, bytes);
    var clip = store.PickFile(clipPath);
    var handle = media.Allow(store, clip.Key);
    Test(handle.Url.StartsWith(MediaFiles.Prefix) && !handle.Url.Contains(clip.Name)
        && handle.Type == "video/webm" && handle.Size == bytes.Length, "Yol içermeyen medya URL’si ve MIME");
    var full = media.Open(handle.Url, null, false);
    using (var stream = full.Content)
        Test(full.Status == 200 && stream.Length == 96 && stream.ReadByte() == 0, "Tam akış");
    var slice = media.Open(handle.Url, "bytes=7-18", false);
    using (var s = slice.Content)
    {
        Test(slice.Status == 206 && slice.Headers.Contains("Content-Range: bytes 7-18/96") && s.Length == 12,
            "Kısmi yanıt ve gerçek boyut");
        Test(s.ReadByte() == 7 && s.Seek(-2, SeekOrigin.End) == 10 && s.ReadByte() == 17
            && s.ReadByte() == 18 && s.ReadByte() == -1, "Video konumlandırma ve sınır");
        Reject<IOException>(() => s.Seek(1, SeekOrigin.End), "Akış dışına konumlanmayı önleme");
    }
    var tail = media.Open(handle.Url, "bytes=-5", false);
    using (var s = tail.Content) Test(s.Length == 5 && s.ReadByte() == 91, "Son baytlar");
    var head = media.Open(handle.Url, "bytes=90-", true);
    using (var s = head.Content)
        Test(head.Status == 206 && head.Headers.Contains("Content-Length: 6") && s.ReadByte() == -1, "Gövdesiz HEAD");
    foreach (var range in new[] { "bytes=96-", "bytes=-0", "bytes=2-3,5-6" })
    {
        var reject = media.Open(handle.Url, range, false);
        using (var s = reject.Content)
            Test(reject.Status == 416 && reject.Headers.Contains("bytes */96"), "Aralık reddi: " + range);
    }
    media.Forget(handle.Url);
    Reject<FileNotFoundException>(() => media.Open(handle.Url, null, false), "Sekme kapatılınca URL iptali");
    var largePath = Path.Combine(dir, "büyük.mp4");
    using (var f = File.Create(largePath)) f.SetLength(FileStore.MaxBytes + 4096);
    var largeMedia = media.Allow(store, store.PickFile(largePath).Key);
    using (var s = media.Open(largeMedia.Url, $"bytes={FileStore.MaxBytes}-", false).Content)
        Test(s.Length == 4096, "8 MiB metin sınırından bağımsız medya akışı");
    media.Forget(largeMedia.Url);

    using var sessions = new DevelopmentSessions();
    Reject<InvalidDataException>(() => sessions.Start(new Request { Mode = "site", Port = 5500 }, store),
        "Seçilmiş klasör olmadan sunucu açılmaması");
    Reject<InvalidDataException>(() => sessions.Start(new Request { Mode = "site", Folder = root.Key, Port = 100 }, store),
        "Ayrılmış port reddi");
    Reject<InvalidDataException>(() => sessions.Start(new Request { Mode = "command", Folder = root.Key, Port = 5500,
        Shell = "cmd", Command = "satır1\nsatır2" }, store), "Çok satırlı başlatma komutu reddi");
    Reject<InvalidDataException>(() => sessions.Start(new Request { Mode = "terminal", Folder = root.Key,
        Shell = "geçersiz" }, store), "Tanımsız kabuk reddi");
    Test(!sessions.Any, "Başarısız isteklerde oturum bırakmama");

    // Yalnızca 127.0.0.1 üzerinde boş bir geçici port kullan; vekil sunucuya çıkma.
    int port;
    using (var probe = new TcpListener(IPAddress.Loopback, 0))
    {
        probe.Start();
        port = ((IPEndPoint)probe.LocalEndpoint).Port;
    }
    File.WriteAllBytes(Path.Combine(dir, "index.html"), data);
    File.WriteAllText(Path.Combine(dir, ".özel.json"), "{}");
    File.WriteAllText(Path.Combine(dir, "metin verisi.txt"), "Dize");
    var spec = new Request { Mode = "site", Folder = root.Key, Port = port };
    var server = sessions.Start(spec, store);
    Test(sessions.Any && sessions.ServerAddress(server.Id) == $"http://127.0.0.1:{port}/", "Yalnızca yerel sunucu");
    Reject<InvalidDataException>(() => sessions.Start(spec, store), "Aynı porta ikinci sunucu engeli");
    using (var client = new HttpClient(new SocketsHttpHandler { UseProxy = false }))
    {
        client.BaseAddress = new Uri(server.Url!);
        client.Timeout = TimeSpan.FromSeconds(7);
        Test(Enumerable.SequenceEqual(data, await client.GetByteArrayAsync("/?tema=koyu")), "Ana sayfa ve sorgu");
        Test(await client.GetStringAsync("/metin%20verisi.txt") == "Dize", "Boşluk içeren dosyalar");
        using var partRequest = new HttpRequestMessage(HttpMethod.Get, "/deneme.WEBM");
        partRequest.Headers.Range = new(14, 29);
        using var part = await client.SendAsync(partRequest);
        Test(part.StatusCode == HttpStatusCode.PartialContent && Enumerable.SequenceEqual(bytes[14..30], await part.Content.ReadAsByteArrayAsync()),
            "Sunucu üzerinden video aralığı");
        using var headRequest = new HttpRequestMessage(HttpMethod.Head, "/");
        using var headers = await client.SendAsync(headRequest);
        Test(headers.IsSuccessStatusCode && headers.Content.Headers.ContentLength == data.Length &&
            (await headers.Content.ReadAsByteArrayAsync()).Length == 0, "Sunucuda HEAD desteği");
        using var hidden = await client.GetAsync("/.%C3%B6zel.json");
        Test(hidden.StatusCode == HttpStatusCode.NotFound, "Nokta ile başlayan yol engeli");
        using var foreignHost = new HttpRequestMessage(HttpMethod.Get, "/");
        foreignHost.Headers.Host = "yanlis.invalid";
        using var refused = await client.SendAsync(foreignHost);
        Test(refused.StatusCode == HttpStatusCode.Forbidden, "Yabancı Host başlığı engeli");
        using var post = await client.PostAsync("/", null);
        Test(post.StatusCode == HttpStatusCode.MethodNotAllowed, "Statik sunucuya yazma engeli");
        var status = sessions.Read(server.Id);
        Test(status.Listening && status.Requests == 5 && !status.Finished, "Sunucu durumu ve istek sayısı");
    }
    sessions.Stop(server.Id);
    Test(!sessions.Any, "Sunucuyu durdurma");
    Reject<InvalidDataException>(() => sessions.ServerAddress(server.Id), "Kapanmış sunucuya erişimin engellenmesi");

    // Yalnızca açıkça istenirse sistem kabuklarında sabit bir aritmetik işlem çalıştırılır.
    if (args.Contains("--terminal"))
    {
        if (!OperatingSystem.IsWindowsVersionAtLeast(10, 0, 17763))
            throw new PlatformNotSupportedException("--terminal testi Windows 10 1809+ veya Windows 11 içindir.");
        foreach (var shell in new[] { "cmd", "powershell" })
        {
            var tty = sessions.Start(new Request { Mode = "terminal", Shell = shell, Folder = root.Key, Cols = 92, Rows = 20 }, store);
            try
            {
                Test(tty.Pid > 0 && tty.Directory == dir, shell + ": süreç ve dizin");
                sessions.Resize(new Request { Session = tty.Id, Cols = 96, Rows = 25 });
                var cr = shell == "cmd" ? "set /a 1458+3201\r" : "Write-Output (1458+3201)\r";
                var stdout = new StringBuilder();
                var clock = System.Diagnostics.Stopwatch.StartNew();
                bool sent = false, done = false;
                while (clock.Elapsed < TimeSpan.FromSeconds(18))
                {
                    var chunk = sessions.Read(tty.Id);
                    stdout.Append(chunk.Output);
                    if (chunk.Finished) break;
                    if (!sent && clock.ElapsedMilliseconds >= 600)
                    {
                        sessions.Input(new Request { Session = tty.Id, Text = cr });
                        sent = true;
                    }
                    if (stdout.ToString().Contains("4659")) { done = true; break; }
                    await Task.Delay(35);
                }
                Test(sent && done, shell + ": etkileşimli giriş, yeniden boyutlandırma ve çıktı");
            }
            finally { sessions.Stop(tty.Id); }
        }
        Test(!sessions.Any, "Tüm test oturumlarını kapatma");
    }
    if (args.Contains("--python")) await PythonTests.RunAsync(dir, Test);
    Console.WriteLine($"Başarılı: {passed} denetim");
}
finally { Directory.Delete(dir, recursive: true); }
