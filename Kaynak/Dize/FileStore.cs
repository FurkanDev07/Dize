using System.Security.Cryptography;
using System.Text.Json;

namespace Dize;

internal sealed record Entry(string Key, string Name, string Kind, string Hint, long? Size = null);
internal sealed record FolderListing(Entry[] Items, bool Limited);
internal sealed record OpenSelection(Entry? Root, Entry[] Files, string? Warning = null);
internal sealed record ReadResult(byte[] Data, string? Stamp);
internal sealed record SaveResult(bool Conflict, Entry? File, string Stamp);

internal sealed class Request
{
    internal static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);
    public int Id { get; init; }
    public string Method { get; init; } = "";
    public string? Key { get; init; }
    public string? Name { get; init; }
    public string? Folder { get; init; }
    public byte[]? Data { get; init; }
    public string? Stamp { get; init; }
    public string[]? Avoid { get; init; }
    public string? Text { get; init; }
    public bool Scan { get; init; }
    public bool Dirty { get; init; }
    public bool Light { get; init; }
    public string? Session { get; init; }
    public string? Mode { get; init; }
    public string? Shell { get; init; }
    public string? Command { get; init; }
    public string? PythonKey { get; init; }
    public string? ScriptKey { get; init; }
    public int Port { get; init; }
    public int Cols { get; init; }
    public int Rows { get; init; }
}

// WebView bir dosya yolu vererek doğrudan okuma/yazma başlatamaz. Her anahtar
// sistem iletişim kutusu, komut satırı, sürükle-bırak veya seçilen dizinden gelir.
// Bu sınıfın çağrıları, EditorForm tarafından sıraya alınır.
internal sealed class FileStore
{
    internal const int MaxBytes = 8 * 1024 * 1024;
    private const int MaxScanBytes = 1024 * 1024;
    private const int MaxItems = 5000;
    private const string Missing = "missing";
    private static readonly StringComparer PathComparer = OperatingSystem.IsWindows()
        ? StringComparer.OrdinalIgnoreCase : StringComparer.Ordinal;
    private static readonly HashSet<string> Omitted = new(StringComparer.OrdinalIgnoreCase)
        { ".git", ".hg", ".svn", "node_modules" };
    private readonly Dictionary<string, Entry> byKey = new(StringComparer.Ordinal);
    private readonly Dictionary<string, Entry> byPath = new(PathComparer);
    private readonly HashSet<string> opened = new(StringComparer.Ordinal);

    private Entry Grant(string path, bool folder, long? size = null)
    {
        path = Path.TrimEndingDirectorySeparator(Path.GetFullPath(path));
        var kind = folder ? "dir" : "file";
        var label = Path.GetFileName(path);
        if (label.Length == 0) label = path;
        var exists = byPath.TryGetValue(path, out var old);
        string key = exists && old!.Kind == kind ? old.Key : Guid.NewGuid().ToString("N");
        var entry = new Entry(key, label, kind, path, size);
        byPath[path] = byKey[key] = entry;
        return entry;
    }

    private Entry Find(string? key, bool directory)
    {
        if (string.IsNullOrEmpty(key) || !byKey.TryGetValue(key, out var entry) ||
            entry.Kind != (directory ? "dir" : "file"))
            throw new InvalidDataException("Bu dosya veya klasör seçilmedi. Lütfen yeniden açın.");
        return entry;
    }

    private static bool IsLink(FileSystemInfo info) =>
        (info.Attributes & FileAttributes.ReparsePoint) != 0 && info.LinkTarget != null;

    internal static void CheckPath(string path, bool directory = false)
    {
        // Sembolik bağlantı ve bağlantı noktalarını izlemeden çalış. OneDrive
        // gibi bir bağlantı hedefi bulunmayan bulut dosyaları normal dosyalardır.
        FileSystemInfo info = directory ? new DirectoryInfo(path) : new FileInfo(path);
        if (IsLink(info)) throw new IOException("Bağlantı yerine asıl dosya veya klasörü seçin.");
    }

    internal string MediaPath(string? key)
    {
        var path = Find(key, false).Hint;
        CheckPath(path);
        return path;
    }

    internal string? FolderPath(string? key) => string.IsNullOrEmpty(key) ? null : Find(key, true).Hint;

    internal Entry PickDirectory(string path)
    {
        if (!Directory.Exists(path)) throw new DirectoryNotFoundException();
        CheckPath(path, true);
        return Grant(path, true);
    }

    internal Entry PickFile(string path)
    {
        var info = new FileInfo(path);
        if (!info.Exists) throw new FileNotFoundException();
        CheckPath(path);
        return Grant(info.FullName, false, info.Length);
    }

    internal OpenSelection Select(IEnumerable<string> paths)
    {
        Entry? folder = null;
        var entries = new List<Entry>();
        int skipped = 0;
        foreach (string path in paths.Distinct(PathComparer))
        {
            try
            {
                if (Directory.Exists(path))
                {
                    if (folder is null) folder = PickDirectory(path);
                    else skipped++;
                }
                else if (entries.Count < 32) entries.Add(PickFile(path));
                else skipped++;
            }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException or ArgumentException or NotSupportedException)
            {
                skipped++;
            }
        }
        return new OpenSelection(folder, entries.ToArray(), skipped == 0 ? null :
            $"{skipped} öğe açılamadı. Bir defada bir klasör ve en fazla 32 dosya seçin.");
    }

    internal FolderListing List(string? key)
    {
        var dir = new DirectoryInfo(Find(key, true).Hint);
        if (!dir.Exists) throw new DirectoryNotFoundException();
        CheckPath(dir.FullName, true);
        var items = new List<Entry>();
        var options = new EnumerationOptions
        {
            IgnoreInaccessible = true, RecurseSubdirectories = false, ReturnSpecialDirectories = false,
            AttributesToSkip = FileAttributes.System
        };
        foreach (var item in dir.EnumerateFileSystemInfos("*", options))
        {
            if (items.Count == MaxItems) return new FolderListing(items.ToArray(), true);
            try
            {
                bool subdir = item is DirectoryInfo;
                if ((subdir && Omitted.Contains(item.Name)) || IsLink(item)) continue;
                items.Add(Grant(item.FullName, subdir, (item as FileInfo)?.Length));
            }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { /* Erişilemeyen girdi. */ }
        }
        return new FolderListing(items.ToArray(), false);
    }

    private static byte[] ReadBounded(string path, int limit)
    {
        CheckPath(path);
        using var input = new FileStream(path, FileMode.Open, FileAccess.Read,
            FileShare.ReadWrite | FileShare.Delete, 65536, FileOptions.SequentialScan);
        long length = input.Length;
        if (length > limit) throw new InvalidDataException("Dosya, boyut sınırını aşıyor (düzenleme: 8 MiB, dizinde arama: 1 MiB).");
        var bytes = new byte[(int)length];
        input.ReadExactly(bytes);
        if (input.Length != length) throw new IOException("Okuma sırasında dosya değişti. Tekrar açın.");
        return bytes;
    }

    private static string Hash(byte[] data) => Convert.ToHexString(SHA256.HashData(data));

    internal ReadResult Read(string? key, bool scan)
    {
        var entry = Find(key, false);
        var bytes = ReadBounded(entry.Hint, scan ? MaxScanBytes : MaxBytes);
        if (!scan) opened.Add(entry.Key);
        return new ReadResult(bytes, scan ? null : Hash(bytes));
    }

    private static string Stamp(string path)
    {
        try { return Hash(ReadBounded(path, MaxBytes)); }
        catch (FileNotFoundException) { return Missing; }
    }

    // Yeni hedef yolu yalnızca SaveFileDialog üretebilir. Mevcut hedefte önce
    // SHA-256 karşılaştırılır; çakışmada kullanıcının kararına kadar diske dokunma.
    internal SaveResult Save(Request request, string? dialogPath)
    {
        byte[] bytes = request.Data ?? throw new InvalidDataException("Yazılacak veri bulunamadı.");
        if (bytes.Length > MaxBytes) throw new InvalidDataException("Bir dosya en fazla 8 MiB olabilir.");
        string path;
        string? expected;
        if (request.Key is not null)
        {
            var entry = Find(request.Key, false);
            if (!opened.Contains(entry.Key)) throw new InvalidDataException("Yazmadan önce dosyayı düzenleyicide açın.");
            path = entry.Hint;
            expected = request.Stamp ?? throw new InvalidDataException("Dosya sürümü bilinmiyor. Farklı Kaydet’i kullanın.");
        }
        else
        {
            path = Path.GetFullPath(dialogPath ?? throw new InvalidDataException("Kayıt konumu seçilmedi."));
            expected = null;
        }
        foreach (string other in request.Avoid ?? [])
        {
            if (byKey.TryGetValue(other, out var tab) && PathComparer.Equals(tab.Hint, path))
                throw new InvalidDataException("Bu dosya başka bir sekmede açık. Önce o sekmeyi kapatın.");
        }
        if (Directory.Exists(path)) throw new IOException("Kayıt konumu olarak bir dosya seçin.");
        if (expected is not null)
        {
            string before = Stamp(path);
            if (before != expected) return new SaveResult(true, null, before);
        }
        else if (File.Exists(path)) CheckPath(path);
        string folder = Path.GetDirectoryName(path) ?? throw new DirectoryNotFoundException();
        CheckPath(folder, true);
        string temporary = Path.Combine(folder, $".dize-{Guid.NewGuid():N}.tmp");
        bool created = false;
        try
        {
            using (var output = new FileStream(temporary, FileMode.CreateNew, FileAccess.Write,
                FileShare.None, 65536, FileOptions.WriteThrough))
            {
                created = true;
                output.Write(bytes);
                output.Flush(flushToDisk: true);
            }
            if (expected is not null)
            {
                string current = Stamp(path);
                if (current != expected) return new SaveResult(true, null, current);
            }
            if (expected == Missing || !File.Exists(path)) File.Move(temporary, path);
            else File.Replace(temporary, path, null);
            created = false;
            var saved = Grant(path, false, bytes.LongLength);
            opened.Add(saved.Key);
            return new SaveResult(false, saved, Hash(bytes));
        }
        finally
        {
            if (created) try { File.Delete(temporary); } catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { }
        }
    }
}
