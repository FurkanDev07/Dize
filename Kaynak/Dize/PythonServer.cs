using System.Collections.Concurrent;
using System.ComponentModel;
using System.Diagnostics;
using System.Globalization;
using System.Text;
using Microsoft.Win32.SafeHandles;

namespace Dize;

// Doğrulanmış yorumlayıcı doğrudan başlar; cmd.exe, PowerShell, PATH çözümlemesi
// ve kullanıcı metninden kurulmuş bir komut satırı bu yolda kullanılmaz.
internal sealed class PythonServer : IDisposable
{
    private readonly Process process = new();
    private readonly SafeFileHandle? job;
    private readonly ConcurrentQueue<string> output = new();
    private readonly Task readers;
    private long exitedAt;
    private int disposed, hits, listening;
    internal int Port { get; }
    internal int Pid { get; }
    internal int? ExitCode { get; private set; }
    internal int Hits => Volatile.Read(ref hits);
    internal bool Listening => Volatile.Read(ref listening) != 0;
    internal bool Running => Volatile.Read(ref disposed) == 0 && !process.HasExited;
    internal bool IsHttp { get; }

    private static string HttpSource()
    {
        using var source = typeof(PythonServer).Assembly.GetManifestResourceStream("Dize.PythonSite.py")
            ?? throw new InvalidDataException("Python önizleme kaynağı eksik. Dize’yi yeniden indirin.");
        using var text = new StreamReader(source, Encoding.UTF8);
        return text.ReadToEnd().Replace("\r\n", "\n");
    }

    internal PythonServer(PythonInfo python, string root, int port, string? script)
    {
        Port = port;
        IsHttp = script == null;
        var start = PythonTools.CreateStart(python.Executable, IsHttp ? PythonTools.SafeDirectory : root);
        var args = start.ArgumentList;
        if (IsHttp) { args.Add("-I"); args.Add("-S"); }
        args.Add("-B"); args.Add("-u"); args.Add("-X"); args.Add("utf8");
        if (script == null)
        {
            args.Add("-c"); args.Add(HttpSource()); args.Add(root); args.Add(port.ToString(CultureInfo.InvariantCulture));
        }
        else
        {
            // Yalnızca kullanıcının ayrıca seçtiği .py betiği. Bağımlılıkları
            // seçilen ortamdan alır; bu değişkenler sadece alt süreç içindir.
            args.Add(script);
            start.Environment["HOST"] = "127.0.0.1";
            start.Environment["PORT"] = port.ToString(CultureInfo.InvariantCulture);
            start.Environment["PYTHONIOENCODING"] = "utf-8";
        }
        process.StartInfo = start;
        try
        {
            if (!process.Start()) throw new InvalidDataException("Python başlatılamadı.");
            Pid = process.Id;
            if (OperatingSystem.IsWindows()) job = TerminalProcess.BindToJob(process.Handle);
            process.StandardInput.Close();
            Log($"Python {python.Version}  ·  {python.Executable}\n");
            Log((script == null ? "http.server" : Path.GetRelativePath(root, script)) + $"  ·  http://127.0.0.1:{port}/\n");
            Log("Salt okunur çıktı  ·  Sonlandırmak için Sunucular → Durdur\n\n");
            var stdout = process.StandardOutput;
            var stderr = process.StandardError;
            readers = Task.WhenAll(Task.Run(() => ReadAsync(stdout, IsHttp)), Task.Run(() => ReadAsync(stderr, false)));
        }
        catch (Exception ex)
        {
            Dispose();
            throw new InvalidDataException("Python sunucusu başlatılamadı. Yorumlayıcıyı ve erişim izinlerini kontrol edin. " + ex.Message, ex);
        }
    }

    private void Log(string text)
    {
        output.Enqueue(text);
        while (output.Count > 192 && output.TryDequeue(out _)) { }
    }

    private async Task ReadAsync(StreamReader input, bool http)
    {
        try
        {
            if (http)
            {
                // Yalnız gömülü betik bu işareti bağlanıp dinlemeye geçtikten sonra yazar.
                while (await input.ReadLineAsync().ConfigureAwait(false) is string line)
                {
                    if (line == $"DIZE_HTTP_READY {Port}")
                    {
                        Volatile.Write(ref listening, 1);
                        Log("Hazır. Yerel HTTP istekleri burada görünecek.\n");
                    }
                    else
                    {
                        Interlocked.Increment(ref hits);
                        Log(line + "\n");
                    }
                }
                return;
            }
            // Proje betiklerinin satır sonu göndermesi gerekmiyor. Okumayı ve
            // belleği sınırla; arayüz gizliyken de iki boruyu boşaltmaya devam et.
            var buffer = new char[4096];
            int count;
            while ((count = await input.ReadAsync(buffer.AsMemory()).ConfigureAwait(false)) > 0)
                Log(new string(buffer, 0, count));
        }
        catch (Exception ex) when (ex is IOException or ObjectDisposedException or InvalidOperationException) { }
    }

    internal string Drain(out bool ended)
    {
        var result = new StringBuilder();
        while (result.Length < 32768 && output.TryDequeue(out var chunk)) result.Append(chunk);
        if (exitedAt == 0 && process.HasExited)
        {
            exitedAt = Environment.TickCount64;
            ExitCode = process.ExitCode;
        }
        ended = exitedAt != 0 && output.IsEmpty && (readers.IsCompleted || Environment.TickCount64 - exitedAt > 300);
        return result.ToString();
    }

    public void Dispose()
    {
        if (Interlocked.Exchange(ref disposed, 1) != 0) return;
        job?.Dispose(); // Windows iş nesnesi ana ve alt süreçleri birlikte kapatır.
        try { if (!process.HasExited) process.Kill(entireProcessTree: true); }
        catch (Exception ex) when (ex is InvalidOperationException or Win32Exception or NotSupportedException) { }
        process.Dispose();
    }
}
