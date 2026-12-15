using System.Net;
using System.Net.Sockets;
using System.Text;

namespace Dize;

// Yalnızca açıkça seçilen proje için; dizin listesi, yazma, komut veya uzak erişim yok.
internal sealed class LocalSite : IDisposable
{
    private readonly string root;
    private readonly TcpListener listener;
    private readonly CancellationTokenSource shutdown = new();
    private readonly SemaphoreSlim slots = new(24);
    private readonly Task serving;
    private int disposed, hits;
    internal int Port { get; }
    internal int Hits => Volatile.Read(ref hits);
    internal bool Running => !serving.IsCompleted && Volatile.Read(ref disposed) == 0;

    internal LocalSite(string directory, int port)
    {
        var dir = new DirectoryInfo(directory);
        if (!dir.Exists) throw new DirectoryNotFoundException();
        if (dir.Parent == null || dir.LinkTarget != null)
            throw new InvalidDataException("Sürücü kökü veya bağlantı yerine bir proje klasörü seçin.");
        root = Path.TrimEndingDirectorySeparator(dir.FullName);
        listener = new TcpListener(IPAddress.Loopback, port) { ExclusiveAddressUse = true };
        try { listener.Start(40); }
        catch { listener.Stop(); throw; }
        Port = ((IPEndPoint)listener.LocalEndpoint).Port;
        serving = Task.Run(() => ServeAsync(shutdown.Token));
    }

    private async Task ServeAsync(CancellationToken token)
    {
        try
        {
            while (!token.IsCancellationRequested)
            {
                TcpClient client = await listener.AcceptTcpClientAsync(token).ConfigureAwait(false);
                if (slots.Wait(0)) _ = AnswerAsync(client, token);
                else client.Dispose();
            }
        }
        catch (Exception ex) when (ex is OperationCanceledException or SocketException or ObjectDisposedException) { }
    }

    private async Task AnswerAsync(TcpClient client, CancellationToken token)
    {
        using (client)
        using (var stop = CancellationTokenSource.CreateLinkedTokenSource(token))
        try
        {
            var stream = client.GetStream();
            stop.CancelAfter(TimeSpan.FromSeconds(8));
            var header = new byte[16384];
            int length = 0, end = -1;
            while (length < header.Length)
            {
                int n = await stream.ReadAsync(header.AsMemory(length), stop.Token).ConfigureAwait(false);
                if (n == 0) return;
                length += n;
                end = header.AsSpan(0, length).IndexOf("\r\n\r\n"u8);
                if (end >= 0) break;
            }
            if (end < 0) { await Fail(431, "Request Header Fields Too Large"); return; }
            var lines = Encoding.ASCII.GetString(header, 0, end).Split("\r\n");
            var first = lines[0].Split(' ');
            if (first.Length != 3 || first[0] is not ("GET" or "HEAD")) { await Fail(405,"Method Not Allowed"); return; }
            string? host = null, range = null;
            foreach (var row in lines.Skip(1))
            {
                var pair = row.Split(':', 2);
                if (pair.Length != 2) continue;
                if (pair[0].Equals("Host", StringComparison.OrdinalIgnoreCase))
                {
                    if (host != null) { await Fail(400, "Bad Request"); return; }
                    host = pair[1].Trim().ToLowerInvariant();
                }
                else if (pair[0].Equals("Range", StringComparison.OrdinalIgnoreCase)) range = pair[1].Trim();
            }
            if (host != $"127.0.0.1:{Port}" && host != $"localhost:{Port}") { await Fail(403, "Forbidden"); return; }
            Interlocked.Increment(ref hits);
            FileSlice response;
            try
            {
                var path = Resolve(first[1]);
                if (path == null || TypeOf(path) is not string mime) { await Fail(404, "Not Found"); return; }
                response = FileSlice.Open(path, mime, range, first[0] == "HEAD");
            }
            catch (Exception ex) when (ex is UnauthorizedAccessException or IOException or ArgumentException or UriFormatException or NotSupportedException)
            { await Fail(404, "Not Found"); return; }
            await using (var content = response.Content)
            {
                stop.CancelAfter(TimeSpan.FromMinutes(15));
                await WriteHeaders(response.Status, response.Reason, response.Headers);
                await content.CopyToAsync(stream, 65536, stop.Token).ConfigureAwait(false);
            }
            ValueTask WriteHeaders(int status, string reason, string extra) => stream.WriteAsync(Encoding.ASCII.GetBytes(
                $"HTTP/1.1 {status} {reason}\r\nConnection: close\r\n{extra}\r\n"), stop.Token);
            ValueTask Fail(int code, string reason) => WriteHeaders(code, reason, "Content-Length: 0\r\n");
        }
        catch (Exception ex) when (ex is IOException or OperationCanceledException or SocketException or ObjectDisposedException) { }
        finally { slots.Release(); }
    }

    private string? Resolve(string url)
    {
        string path = Uri.UnescapeDataString(url.Split('?', 2)[0]);
        if (path.Length == 0 || path[0] != '/' || path.Contains('\\') || path.Contains(':') || path.Contains('\0')) return null;
        if (path.EndsWith('/')) path += "index.html";
        string current = root;
        if (new DirectoryInfo(current).LinkTarget != null) return null;
        foreach (string part in path[1..].Split('/'))
        {
            if (part.Length == 0 || part[0] == '.' || part.EndsWith('.') || part.Trim() != part ||
                part.IndexOfAny(Path.GetInvalidFileNameChars()) >= 0) return null;
            current = Path.Combine(current, part);
            var attributes = File.GetAttributes(current);
            if ((attributes & (FileAttributes.Hidden | FileAttributes.System | FileAttributes.ReparsePoint)) != 0) return null;
        }
        if (!Path.GetFullPath(current).StartsWith(root + Path.DirectorySeparatorChar,
            OperatingSystem.IsWindows() ? StringComparison.OrdinalIgnoreCase : StringComparison.Ordinal)) return null;
        return File.Exists(current) ? current : null;
    }

    private static string? TypeOf(string file) => MediaFiles.Mime(file) ?? Path.GetExtension(file).ToLowerInvariant() switch
    {
        ".html" or ".htm" => "text/html; charset=utf-8", ".css" => "text/css; charset=utf-8",
        ".js" or ".mjs" => "text/javascript; charset=utf-8", ".json" or ".map" => "application/json; charset=utf-8",
        ".txt" or ".md" or ".csv" => "text/plain; charset=utf-8", ".xml" => "application/xml",
        ".webmanifest" => "application/manifest+json", ".woff2" => "font/woff2", ".woff" => "font/woff",
        ".ttf" => "font/ttf", ".otf" => "font/otf", ".wasm" => "application/wasm", ".mp3" => "audio/mpeg",
        ".ogg" => "audio/ogg", ".wav" => "audio/wav", ".vtt" => "text/vtt", ".pdf" => "application/pdf",
        _ => null
    };

    public void Dispose()
    {
        if (Interlocked.Exchange(ref disposed, 1) != 0) return;
        shutdown.Cancel();
        listener.Stop();
    }
}
