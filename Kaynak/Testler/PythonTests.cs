using System.Diagnostics;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Text.Json;
using Dize;

internal static class PythonTests
{
    // --python isteğe bağlıdır: kurulu Python'la gerçek bir işlem ve loopback portu kullanır.
    internal static async Task RunAsync(string dir, Action<bool, string> test)
    {
        using var sessions = new DevelopmentSessions();
        var store = new FileStore();
        var site = Directory.CreateDirectory(Path.Combine(dir, "Çalışma & Örnek (2)")).FullName;
        var root = store.PickDirectory(site);
        var hiddenFolder = Directory.CreateDirectory(Path.Combine(site, ".gizli")).FullName;
        var secret = Path.Combine(hiddenFolder, "özel.txt");
        var index = Path.Combine(site, "index.html");
        var script = Path.Combine(site, "özel sunucu & örnek.py");
        var marker = Path.Combine(site, "yanlış-modül.txt");
        var trap = Path.Combine(site, "http.py");
        string text = "Türkçe deneme: Çığ, İzmir";
        File.WriteAllText(index, text);
        File.WriteAllText(secret, "test");
        File.WriteAllText(Path.Combine(site, "Türkçe ad.txt"), text);
        File.WriteAllText(Path.Combine(site, "sır.py"), "pass");
        File.WriteAllText(trap, "from pathlib import Path\nPath(__file__).with_name('yanlış-modül.txt').touch()\n");
        Directory.CreateDirectory(Path.Combine(site, "dizin"));

        void Refuse(Action run, string label)
        {
            try { run(); } catch (InvalidDataException) { test(true, label); return; }
            throw new InvalidOperationException(label);
        }
        static int Port()
        {
            using var t = new TcpListener(IPAddress.Loopback, 0);
            t.Start();
            return ((IPEndPoint)t.LocalEndpoint).Port;
        }
        static async Task<bool> Closed(int port)
        {
            for (int i = 0; i < 36; i++)
            {
                using var t = new TcpClient(AddressFamily.InterNetwork);
                try { await t.ConnectAsync(IPAddress.Loopback, port).WaitAsync(TimeSpan.FromSeconds(2)); }
                catch (SocketException) { return true; }
                await Task.Delay(70);
            }
            return false;
        }
        var history = new StringBuilder();
        async Task<SessionFrame> Wait(SessionInfo server, bool untilDone = false)
        {
            var clock = Stopwatch.StartNew();
            while (clock.Elapsed < TimeSpan.FromSeconds(20))
            {
                var status = sessions.Read(server.Id);
                history.Append(status.Output);
                if (status.Finished || (!untilDone && status.Listening))
                {
                    if (!untilDone && status.Finished) throw new IOException("Python erken kapandı: " + history);
                    return status;
                }
                await Task.Delay(45);
            }
            throw new TimeoutException("Python zaman aşımı: " + history);
        }
        var python = sessions.Python;
        test(await python.FindAsync(only: []) == null, "Python yokken boş sonuç");
        test(!PythonTools.IsPython("python.exe") && !PythonTools.IsPython(Path.Combine(dir, "WindowsApps", "python.exe")) &&
            !PythonTools.IsPython(Path.Combine(site, "uygulama.exe")), "Göreli yollar, mağaza takma adı ve farklı EXE reddi");
        Console.WriteLine("Python denetleniyor…");
        var found = await python.FindAsync() ?? throw new InvalidOperationException("Python 3.8+ algılanamadı.");
        Console.WriteLine($"Python {found.Version} | {found.Source} | {found.Executable}");
        test(Version.Parse(found.Version) >= new Version(3, 8) && Path.IsPathFullyQualified(found.Executable) &&
            File.Exists(found.Executable) && found.Key != found.Executable, "Çalışır yorumlayıcı, sürüm, tam yol ve bağımsız anahtar");
        var picked = await python.ChooseAsync(found.Executable);
        test(picked.Source == "Elle seçildi" && picked.Version == found.Version && python.Require(picked.Key) == picked,
            "Elle seçilmiş yorumlayıcı denetimi");
        var fallback = await python.FindAsync(only: [new(Path.Combine(site, "eksik", "python.exe"), "yok"), new(found.Executable, "yedek")]);
        test(fallback?.Source == "yedek", "Geçersiz adaydan sonraki çalışan Python'a geçiş");
        Refuse(() => python.Require(found.Executable), "Yorumlayıcı anahtarı yerine yol reddi");
        Refuse(() => python.AllowScript(site, index), "Betik olarak yalnız .py");
        Refuse(() => python.AllowScript(site, Path.Combine(dir, "başka.py")), "Proje dışındaki betiği çalıştırmama");
        var port = Port();
        Request RequestFor(int p, string? code = null) => new()
            { Mode = "python", Port = p, Folder = root.Key, PythonKey = picked.Key, ScriptKey = code };
        Refuse(() => sessions.Start(new Request { Mode = "python", Port = port, Folder = root.Key }, store),
            "Yorumlayıcı seçmeden oturum açılmaması");
        Refuse(() => sessions.Start(new Request { Mode = "python", Port = port, Folder = root.Key,
            PythonKey = picked.Key, Command = "geçersiz" }, store), "Python yolu kabuk komutu kabul etmez");
        Refuse(() => sessions.Start(RequestFor(port, store.PickFile(trap).Key), store), "Gezgin anahtarı betik izni değildir");
        Refuse(() => sessions.Start(RequestFor(5), store), "Python için de port aralığı denetimi");
        using (var used = new TcpListener(IPAddress.Loopback, 0))
        {
            used.Start();
            Refuse(() => sessions.Start(RequestFor(((IPEndPoint)used.LocalEndpoint).Port), store), "Dolu Python portunda başlatmama");
        }
        test(!sessions.Any, "Başarısız istekler sürece dönüşmez");
        var request = RequestFor(port);
        var http = sessions.Start(request, store);
        test(http.Mode == "python" && http.Pid > 0 && http.PythonExecutable == picked.Executable && http.ScriptName == null,
            "Doğrulanan EXE ile Python HTTP işlemi");
        var status = await Wait(http);
        test(status.Listening && sessions.ServerAddress(http.Id) == $"http://127.0.0.1:{port}/" &&
            history.ToString().Contains("http.server"), "Hazır işareti ve yerel HTTP adresi");
        Refuse(() => sessions.Start(request, store), "Aynı portta iki Python sunucusu yok");
        using var client = new HttpClient(new SocketsHttpHandler { UseProxy = false }) { Timeout = TimeSpan.FromSeconds(8) };
        test(await client.GetStringAsync(http.Url + "?tema=gece") == text, "Python ile gerçek yerel index.html yanıtı");
        test(await client.GetStringAsync(http.Url + Uri.EscapeDataString("Türkçe ad.txt")) == text,
            "Python HTTP: Unicode ve boşluk içeren dosya");
        using (var check = new HttpRequestMessage(HttpMethod.Head, http.Url))
        using (var head = await client.SendAsync(check))
            test(head.IsSuccessStatusCode && head.Content.Headers.ContentLength == Encoding.UTF8.GetByteCount(text), "Python HTTP: HEAD");
        foreach (string hidden in new[] { ".gizli/özel.txt", "dizin/", "sır.py" })
        {
            using var denied = await client.GetAsync(http.Url + hidden);
            test(denied.StatusCode == HttpStatusCode.NotFound, "Python HTTP: sunulmayan yol " + hidden);
        }
        using (var other = new HttpRequestMessage(HttpMethod.Get, http.Url))
        {
            other.Headers.Host = "ornek.invalid";
            using var response = await client.SendAsync(other);
            test(response.StatusCode == HttpStatusCode.Forbidden, "Python HTTP: yabancı Host reddi");
        }
        using (var post = await client.PostAsync(http.Url, null)) test(!post.IsSuccessStatusCode, "Python HTTP: salt okunur önizleme");
        await Task.Delay(140);
        var output = sessions.Read(http.Id);
        test(output.Requests >= 7 && output.Output.Contains("GET"), "İstek sayacı ve oturum çıktısı");
        test(!File.Exists(marker) && !Directory.Exists(Path.Combine(site, "__pycache__")), "Önizlemede proje modülü içe aktarılmaz");
        sessions.Stop(http.Id);
        test(!sessions.Any && await Closed(port), "Python sunucusunu ve portu kapatma");
        Refuse(() => sessions.ServerAddress(http.Id), "Durdurulan sunucunun adresini açmama");
        await Task.Delay(260);
        var again = sessions.Start(request, store);
        test((await Wait(again)).Listening && again.Id != http.Id && again.PythonExecutable == found.Executable,
            "Aynı port ve seçilen yorumlayıcı ile yeniden başlatma");
        sessions.Stop(again.Id);
        File.Delete(trap);
        File.WriteAllText(script, """
            import json, os, sys
            from http.server import BaseHTTPRequestHandler, HTTPServer
            host, port = os.environ['HOST'], int(os.environ['PORT'])
            class Handler(BaseHTTPRequestHandler):
                def do_GET(self):
                    self.send_response(200)
                    self.end_headers()
                    self.wfile.write(json.dumps([sys.executable, os.getcwd(), host, port]).encode())
            print('Betiğin çıktısı: Şırnak, Çığ')
            with HTTPServer((host, port), Handler) as server:
                server.serve_forever()
            """);
        var choice = python.AllowScript(site, script);
        Refuse(() => python.ScriptPath(choice.Key, dir), "Betik izni klasör değişiminde kullanılamaz");
        var code = sessions.Start(RequestFor(Port(), choice.Key), store);
        await Wait(code);
        using var responseData = JsonDocument.Parse(await client.GetStringAsync(code.Url));
        var responseBody = responseData.RootElement;
        test(code.ScriptName == choice.Name && responseBody[0].GetString() == picked.Executable &&
            responseBody[1].GetString() == root.Hint && responseBody[2].GetString() == "127.0.0.1" &&
            responseBody[3].GetInt32() == code.Port, "Seçilen .py, çalışma klasörü, Python EXE, HOST ve PORT");
        test(history.ToString().Contains("Betiğin çıktısı: Şırnak, Çığ"), "Türkçe betik çıktısı");
        sessions.Stop(code.Id);
        test(await Closed(code.Port), "Betik sunucusunun durdurulması");
        File.WriteAllText(script, "import sys\nprint('HATA-DENEME', file=sys.stderr)\nsys.exit(6)\n");
        var ended = sessions.Start(RequestFor(Port(), choice.Key), store);
        var exit = await Wait(ended, true);
        test(exit.Finished && !exit.Listening && exit.ExitCode == 6 && !sessions.Any && history.ToString().Contains("HATA-DENEME"),
            "Hatalı betiğin stderr, çıkış kodu ve sonlanma bilgisi");
        File.Delete(script);
        Refuse(() => sessions.Start(RequestFor(Port(), choice.Key), store), "Silinen betiği yeniden başlatmama");
        var last = sessions.Start(RequestFor(Port()), store);
        await Wait(last);
        sessions.Dispose();
        test(await Closed(last.Port), "Pencere kapandığında Python işlemini sonlandırma");
    }
}
