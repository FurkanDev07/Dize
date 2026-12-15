using System.Collections.Concurrent;
using System.Net.Http.Headers;
using System.Text;

namespace Dize;

internal sealed record MediaInfo(string Url, string Type, long Size);

// Resim ve videolar metin/JSON köprüsünden geçirilmez. Kaynağı belirleyen tek
// şey kullanıcının açtığı dosya için verilen rastgele anahtardır. URL dosya yolu içermez.
internal sealed class MediaFiles
{
    internal const string Prefix = "https://dize.invalid/media/";
    private readonly ConcurrentDictionary<string, string> allowed = new(StringComparer.Ordinal);

    internal static string? Mime(string path) => Path.GetExtension(path).ToLowerInvariant() switch
    {
        ".jpg" or ".jpeg" or ".jfif" or ".pjpeg" => "image/jpeg",
        ".png" or ".apng" => "image/png", ".gif" => "image/gif", ".bmp" => "image/bmp",
        ".webp" => "image/webp", ".avif" => "image/avif", ".ico" => "image/x-icon",
        ".svg" => "image/svg+xml",
        ".mp4" or ".m4v" => "video/mp4", ".webm" => "video/webm", ".ogv" => "video/ogg",
        ".mov" => "video/quicktime", ".mkv" => "video/x-matroska", ".avi" => "video/x-msvideo",
        _ => null
    };

    internal MediaInfo Allow(FileStore store, string? key)
    {
        string path = store.MediaPath(key);
        string mime = Mime(path) ?? throw new InvalidDataException("Medya biçimi tanınmıyor.");
        var size = new FileInfo(path).Length;
        string token = Guid.NewGuid().ToString("N");
        allowed[token] = path;
        return new MediaInfo(Prefix + token, mime, size);
    }

    internal void Forget(string? url)
    {
        if (url != null && url.StartsWith(Prefix, StringComparison.Ordinal))
            allowed.TryRemove(url[Prefix.Length..], out _);
    }

    internal FileSlice Open(string url, string? range, bool head)
    {
        if (!url.StartsWith(Prefix, StringComparison.Ordinal) ||
            !allowed.TryGetValue(url[Prefix.Length..], out string? path)) throw new FileNotFoundException();
        return FileSlice.Open(path, Mime(path)!, range, head);
    }
}

// Hem medya önizlemesi hem yerel statik sunucu aynı bayt aralığı okuyucusunu kullanır.
internal sealed record FileSlice(Stream Content, int Status, string Reason, string Headers)
{
    internal static FileSlice Open(string path, string mime, string? range, bool head)
    {
        FileStore.CheckPath(path);
        var source = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete,
            64 * 1024, FileOptions.Asynchronous | FileOptions.SequentialScan);
        try
        {
            long size = source.Length, first = 0, last = size - 1;
            bool partial = !string.IsNullOrWhiteSpace(range);
            if (partial)
            {
                if (!RangeHeaderValue.TryParse(range, out var info) || info.Ranges.Count != 1 ||
                    !info.Unit.Equals("bytes", StringComparison.OrdinalIgnoreCase) || size == 0) return Reject();
                var r = info.Ranges.Single();
                if (r.From.HasValue)
                {
                    first = r.From.Value;
                    last = Math.Min(last, r.To ?? last);
                }
                else first = size - Math.Min(size, r.To ?? 0);
                if (first > last || first < 0 || first >= size) return Reject();
            }
            long length = last - first + 1;
            string headers = $"Content-Type: {mime}\r\nAccept-Ranges: bytes\r\nContent-Length: {length}\r\n" +
                "X-Content-Type-Options: nosniff\r\nCache-Control: no-store\r\n" +
                (partial ? $"Content-Range: bytes {first}-{last}/{size}\r\n" : "");
            Stream result;
            if (head) { source.Dispose(); result = Stream.Null; }
            else result = partial ? new SegmentStream(source, first, length) : source;
            return new FileSlice(result, partial ? 206 : 200, partial ? "Partial Content" : "OK", headers);

            FileSlice Reject()
            {
                source.Dispose();
                return new FileSlice(Stream.Null, 416, "Range Not Satisfiable",
                    $"Content-Range: bytes */{size}\r\nContent-Length: 0\r\nAccept-Ranges: bytes\r\n");
            }
        }
        catch { source.Dispose(); throw; }
    }
}

internal sealed class SegmentStream : Stream
{
    private readonly FileStream source;
    private readonly long start, length;
    internal SegmentStream(FileStream stream, long offset, long count)
    {
        source = stream;
        start = offset;
        length = count;
        source.Position = start;
    }
    public override long Length => length;
    public override bool CanRead => true;
    public override bool CanSeek => true;
    public override bool CanWrite => false;
    public override long Position
    {
        get => source.Position - start;
        set
        {
            if (value < 0 || value > length) throw new IOException("Geçersiz medya konumu.");
            source.Position = checked(start + value);
        }
    }
    public override long Seek(long offset, SeekOrigin origin)
    {
        long initial = origin switch { SeekOrigin.Begin => 0L, SeekOrigin.Current => Position,
            SeekOrigin.End => length, _ => throw new ArgumentOutOfRangeException(nameof(origin)) };
        return Position = checked(initial + offset);
    }
    public override int Read(byte[] buffer, int offset, int count) =>
        source.Read(buffer, offset, (int)Math.Min(count, length - Position));
    public override int Read(Span<byte> buffer) => source.Read(buffer[..(int)Math.Min(buffer.Length, length - Position)]);
    public override ValueTask<int> ReadAsync(Memory<byte> buffer, CancellationToken cancellationToken = default) =>
        source.ReadAsync(buffer[..(int)Math.Min(buffer.Length, length - Position)], cancellationToken);
    public override void Flush() { }
    protected override void Dispose(bool disposing) { if (disposing) source.Dispose(); base.Dispose(disposing); }
    public override void SetLength(long value) => throw new NotSupportedException();
    public override void Write(byte[] buffer, int offset, int count) => throw new NotSupportedException();
}
