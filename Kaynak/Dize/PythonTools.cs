using System.ComponentModel;
using System.Diagnostics;
using System.Runtime.Versioning;
using System.Text;
using System.Text.Json;
using Microsoft.Win32;

namespace Dize;

internal sealed record PythonInfo(string Key, string Version, string Executable, string Source);
internal sealed record PythonScript(string Key, string Name);

// Yalnızca bu pencereye ait izinler. WebView bir EXE yolu, bir komut satırı veya
// gezginde listelenen rastgele bir dosyanın anahtarı ile Python başlatamaz.
internal sealed class PythonTools
{
    internal readonly record struct Candidate(string Path, string Source, bool Launcher = false);
    private sealed record Verified(PythonInfo Info, long Length, DateTime Modified);
    private readonly Dictionary<string, Verified> runtimes = new();
    private readonly Dictionary<string, (string Folder, string Path)> scripts = new();
    private static readonly StringComparer Names = OperatingSystem.IsWindows()
        ? StringComparer.OrdinalIgnoreCase : StringComparer.Ordinal;
    internal static string SafeDirectory => OperatingSystem.IsWindows() ? Environment.SystemDirectory : "/";

    // -I: çalışma dizinini, kullanıcı paketlerini ve PYTHON* değişkenlerini alma.
    // -S: site, .pth ve sitecustomize kodlarını çalıştırma. Sürüm metni ya da
    // dosya varlığı yetmez: gerçekten çalışan bir yorumlayıcı ve http.server gerekir.
    private const string Check = "import sys,json,http.server;print(json.dumps([list(sys.version_info[:3]),sys.executable]))";

    internal static ProcessStartInfo CreateStart(string file, string directory)
    {
        var start = new ProcessStartInfo(file)
        {
            WorkingDirectory = directory, UseShellExecute = false, CreateNoWindow = true,
            RedirectStandardInput = true, RedirectStandardOutput = true, RedirectStandardError = true,
            StandardOutputEncoding = Encoding.UTF8, StandardErrorEncoding = Encoding.UTF8
        };
        foreach (string key in new[] { "PYLAUNCHER_ALLOW_INSTALL", "PYLAUNCHER_ALWAYS_INSTALL", "PYLAUNCHER_DRYRUN",
            "PYTHONHOME", "PYTHONPATH", "PYTHONSTARTUP", "PYTHONINSPECT", "PYTHONEXECUTABLE", "__PYVENV_LAUNCHER__" })
            start.Environment.Remove(key);
        start.Environment["PYTHON_MANAGER_AUTOMATIC_INSTALL"] = "false";
        return start;
    }

    private static bool Local(string path) => !string.IsNullOrWhiteSpace(path) && Path.IsPathFullyQualified(path) &&
        !path.StartsWith(@"\\", StringComparison.Ordinal) && !path.StartsWith("//", StringComparison.Ordinal);

    internal static bool IsPython(string path, bool launcher = false)
    {
        if (!Local(path)) return false;
        if (OperatingSystem.IsWindows() && !Path.GetExtension(path).Equals(".exe", StringComparison.OrdinalIgnoreCase))
            return false;
        // Windows’un Python kurulu değilken mağaza açan App Execution Alias kısayollarını atla.
        string? parent = Path.GetDirectoryName(path);
        if (string.IsNullOrEmpty(parent) || Path.GetFileName(parent).Equals("WindowsApps", StringComparison.OrdinalIgnoreCase))
            return false;
        string name = Path.GetFileName(path).ToLowerInvariant();
        if (name.EndsWith(".exe", StringComparison.Ordinal)) name = name[..^4];
        if (launcher) return name == "py";
        return name == "python" || (name.StartsWith("python3", StringComparison.Ordinal) &&
            name.Length <= 12 && name[7..].All(c => char.IsAsciiDigit(c) || c is '.' or 't'));
    }

    internal static IEnumerable<Candidate> Candidates()
    {
        bool win = OperatingSystem.IsWindows();
        string exe = win ? "python.exe" : "python";
        // Yalnızca Dize'ye miras kalan etkin ortam. Açılan projede python.exe,
        // .venv, activate.bat, sunucu betiği vb. kendiliğinden çalıştırılmaz.
        foreach (string variable in new[] { "VIRTUAL_ENV", "CONDA_PREFIX" })
        {
            string? env = Environment.GetEnvironmentVariable(variable);
            if (env == null || !Local(env)) continue;
            string dir = variable == "VIRTUAL_ENV" ? Path.Combine(env, win ? "Scripts" : "bin")
                : win ? env : Path.Combine(env, "bin");
            yield return new(Path.Combine(dir, exe), "Etkin ortam");
        }
        var path = (Environment.GetEnvironmentVariable("PATH") ?? "").Split(Path.PathSeparator)
            .Select(p => p.Trim().Trim('"')).Where(Local).Take(256).ToArray();
        foreach (string dir in path)
            foreach (string name in win ? new[] { "python.exe", "python3.exe" } : new[] { "python3", "python" })
                yield return new(Path.Combine(dir, name), "PATH");
        if (!OperatingSystem.IsWindows()) yield break;

        string local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
        foreach (string dir in path.Append(Environment.GetFolderPath(Environment.SpecialFolder.Windows))
            .Append(Path.Combine(local, "Programs", "Python", "Launcher")))
            yield return new(Path.Combine(dir, "py.exe"), "py -3", true);
        foreach (var entry in Registered()) yield return entry;
        // Mağazanın genel python.exe takma adından farklı olarak yalnız Python
        // paketinin kendi kurulum dizinini dene. Eksikse mağazayı başlatma.
        string packages = Path.Combine(local, "Microsoft", "WindowsApps");
        if (Local(packages))
        {
            string[] installs;
            try { installs = Directory.GetDirectories(packages, "PythonSoftwareFoundation.Python.3.*"); }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { installs = []; }
            foreach (string dir in installs.OrderDescending(StringComparer.OrdinalIgnoreCase).Take(24))
                yield return new(Path.Combine(dir, exe), "Mağaza kurulumu");
        }
        foreach (string dir in new[] { Path.Combine(local, "Programs", "Python"), Path.Combine(local, "Python"),
            Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),
            Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86) })
        {
            if (!Local(dir)) continue;
            string[] subdirs;
            try { subdirs = Directory.GetDirectories(dir, "Python*"); }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { continue; }
            foreach (string sub in subdirs.OrderDescending(StringComparer.OrdinalIgnoreCase).Take(32))
                yield return new(Path.Combine(sub, exe), "Windows");
        }
    }

    [SupportedOSPlatform("windows")]
    private static List<Candidate> Registered()
    {
        var result = new List<Candidate>();
        foreach (var hive in new[] { RegistryHive.CurrentUser, RegistryHive.LocalMachine })
        foreach (var view in new[] { RegistryView.Registry64, RegistryView.Registry32 })
        try
        {
            using var registry = RegistryKey.OpenBaseKey(hive, view);
            using var root = registry.OpenSubKey(@"Software\Python\PythonCore");
            if (root == null) continue;
            foreach (string tag in root.GetSubKeyNames().Where(t => t.StartsWith('3'))
                .OrderByDescending(t => Version.TryParse(t.TrimEnd('t').Split('-')[0], out var v) ? v : new Version()))
            {
                using var install = root.OpenSubKey(tag + @"\InstallPath");
                string? file = install?.GetValue("ExecutablePath") as string;
                if (file == null && install?.GetValue(null) is string dir) file = Path.Combine(dir, "python.exe");
                if (!string.IsNullOrWhiteSpace(file)) result.Add(new(file.Trim('"'), "Windows kaydı"));
            }
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or System.Security.SecurityException) { }
        return result;
    }

    private static async Task<string> ReadLimited(StreamReader stream, CancellationToken token)
    {
        var buffer = new char[16384];
        int count = 0;
        while (count < buffer.Length)
        {
            int n = await stream.ReadAsync(buffer.AsMemory(count), token).ConfigureAwait(false);
            if (n == 0) return new string(buffer, 0, count).Trim();
            count += n;
        }
        throw new InvalidDataException("Beklenmeyen Python yanıtı.");
    }

    private static async Task<(string Executable, string Version)?> ProbeAsync(Candidate candidate, CancellationToken token)
    {
        var start = CreateStart(candidate.Path, SafeDirectory);
        if (candidate.Launcher) start.ArgumentList.Add("-3");
        foreach (string arg in new[] { "-I", "-S", "-B", "-X", "utf8", "-c", Check }) start.ArgumentList.Add(arg);
        using var process = new Process { StartInfo = start };
        if (!process.Start()) return null;
        try
        {
            process.StandardInput.Close();
            var result = ReadLimited(process.StandardOutput, token);
            var errors = ReadLimited(process.StandardError, token);
            await Task.WhenAll(result, errors, process.WaitForExitAsync(token)).WaitAsync(token).ConfigureAwait(false);
            if (process.ExitCode != 0) return null;
            using var payload = JsonDocument.Parse(await result.ConfigureAwait(false));
            var data = payload.RootElement;
            if (data.ValueKind != JsonValueKind.Array || data.GetArrayLength() != 2 ||
                data[0].ValueKind != JsonValueKind.Array || data[0].GetArrayLength() != 3 ||
                !data[0][0].TryGetInt32(out int major) || !data[0][1].TryGetInt32(out int minor) ||
                !data[0][2].TryGetInt32(out int patch) || major != 3 || minor < 8 || patch < 0 ||
                data[1].GetString() is not string path || !IsPython(path) || !File.Exists(path)) return null;
            return (Path.GetFullPath(path), $"{major}.{minor}.{patch}");
        }
        finally
        {
            try { if (!process.HasExited) process.Kill(entireProcessTree: true); }
            catch (Exception ex) when (ex is InvalidOperationException or Win32Exception or NotSupportedException) { }
        }
    }

    // Adayları ve sürüm yoklamasını UI iş parçacığından ayır. Hatalı kurulumlar
    // diğer adayları engellemez. py -3'ün bulduğu gerçek EXE'yi ayrıca doğrula.
    internal Task<PythonInfo?> FindAsync(CancellationToken cancel = default, IEnumerable<Candidate>? only = null) =>
        Task.Run(async () =>
        {
            using var budget = CancellationTokenSource.CreateLinkedTokenSource(cancel);
            budget.CancelAfter(TimeSpan.FromSeconds(9));
            var seen = new HashSet<string>(Names);
            foreach (var candidate in only ?? Candidates())
            {
                if (budget.IsCancellationRequested) break;
                try
                {
                    if (!IsPython(candidate.Path, candidate.Launcher)) continue;
                    string path = Path.GetFullPath(candidate.Path);
                    if (!seen.Add(path) || !File.Exists(path)) continue;
                    using var limit = CancellationTokenSource.CreateLinkedTokenSource(budget.Token);
                    limit.CancelAfter(TimeSpan.FromSeconds(4));
                    var checkedPy = await ProbeAsync(candidate with { Path = path }, limit.Token).ConfigureAwait(false);
                    if (checkedPy is not { } value) continue;
                    if (candidate.Launcher || !Names.Equals(value.Executable, path))
                    {
                        var direct = await ProbeAsync(new(value.Executable, candidate.Source), limit.Token).ConfigureAwait(false);
                        if (direct == null || !Names.Equals(direct.Value.Executable, value.Executable) ||
                            direct.Value.Version != value.Version) continue;
                    }
                    var file = new FileInfo(value.Executable);
                    if (!file.Exists || limit.IsCancellationRequested) continue;
                    lock (runtimes)
                    {
                        foreach (var saved in runtimes.Values)
                            if (Names.Equals(saved.Info.Executable, value.Executable) && saved.Info.Version == value.Version &&
                                saved.Info.Source == candidate.Source && Matches(saved, file)) return saved.Info;
                        PythonInfo info = new(Guid.NewGuid().ToString("N"), value.Version, value.Executable, candidate.Source);
                        runtimes.Add(info.Key, new(info, file.Length, file.LastWriteTimeUtc));
                        return info;
                    }
                }
                catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or Win32Exception or
                    ArgumentException or NotSupportedException or OperationCanceledException or InvalidOperationException or
                    InvalidDataException or JsonException) { }
            }
            cancel.ThrowIfCancellationRequested();
            return null;
        }, cancel);

    internal async Task<PythonInfo> ChooseAsync(string path, CancellationToken token = default) =>
        await FindAsync(token, [new(path, "Elle seçildi")]) ??
        throw new InvalidDataException("Bu dosyayla Python 3.8 veya üstü çalıştırılamadı. Geçerli bir python.exe seçin.");

    private static bool Matches(Verified value, FileInfo file) => file.Exists && file.Length == value.Length &&
        file.LastWriteTimeUtc == value.Modified;

    internal PythonInfo Require(string? key)
    {
        lock (runtimes)
        {
            if (key == null || !runtimes.TryGetValue(key, out var item) || !Matches(item, new(item.Info.Executable)))
                throw new InvalidDataException("Python bulunamadı veya değişti. Yeniden tarayın ya da python.exe seçin.");
            return item.Info;
        }
    }

    private static string CheckScript(string folder, string path)
    {
        if (!Path.IsPathFullyQualified(path) || !Path.GetExtension(path).Equals(".py", StringComparison.OrdinalIgnoreCase))
            throw new InvalidDataException("Bir .py sunucu dosyası seçin.");
        string relative = Path.GetRelativePath(folder, path);
        if (Path.IsPathRooted(relative) || relative.Split(Path.DirectorySeparatorChar).Contains(".."))
            throw new InvalidDataException("Sunucu dosyası seçilen proje klasörünün içinde olmalı.");
        if (!File.Exists(path)) throw new InvalidDataException("Sunucu dosyası bulunamadı. Dosyayı yeniden seçin.");
        for (var d = Directory.GetParent(path); d != null && !Names.Equals(d.FullName, folder); d = d.Parent)
            FileStore.CheckPath(d.FullName, true);
        FileStore.CheckPath(path);
        return relative;
    }

    internal PythonScript AllowScript(string folder, string path)
    {
        string script = CheckScript(folder, path);
        string key = Guid.NewGuid().ToString("N");
        scripts.Add(key, (folder, path));
        return new(key, script);
    }

    internal string? ScriptPath(string? key, string folder)
    {
        if (key == null) return null;
        if (!scripts.TryGetValue(key, out var file) || !Names.Equals(folder, file.Folder))
            throw new InvalidDataException("Proje klasöründeki .py dosyasını yeniden seçin.");
        CheckScript(folder, file.Path);
        return file.Path;
    }
}
