using System.Net;
using System.Net.Sockets;

namespace Dize;

internal sealed record SessionInfo(string Id, string Mode, string Shell, int? Pid, string Directory, int Port, string? Url,
    string? PythonVersion = null, string? PythonExecutable = null, string? ScriptName = null)
{
    public int WindowsBuild => Environment.OSVersion.Version.Build;
}
internal sealed record SessionFrame(string Output, bool Finished, int? ExitCode, bool Listening, int Requests);

// Bir pencereye ait uçbirimler ve sunucular. Sürdürme/durdurma işlemleri yalnızca
// bu sınıfın ürettiği oturum kimlikleri ile yapılabilir. Dışarıdan PID alınmaz.
internal sealed class DevelopmentSessions : IDisposable
{
    private sealed class Item(SessionInfo info, TerminalProcess? terminal, LocalSite? site, PythonServer? python) : IDisposable
    {
        internal readonly SessionInfo Info = info;
        internal readonly TerminalProcess? Terminal = terminal;
        internal readonly LocalSite? Site = site;
        internal readonly PythonServer? Python = python;
        private volatile bool listening = site != null;
        internal bool Listening => Python == null ? listening :
            Python.Running && (Python.IsHttp ? Python.Listening : listening);
        private readonly CancellationTokenSource shutdown = new();

        // Özel sunucu için yalnızca kullanıcının belirttiği yerel portu bekle.
        internal async Task WaitUntilReadyAsync()
        {
            var token = shutdown.Token;
            try
            {
                while (!token.IsCancellationRequested)
                {
                    await Task.Delay(800, token).ConfigureAwait(false);
                    using var client = new TcpClient(AddressFamily.InterNetwork);
                    try
                    {
                        await client.ConnectAsync(IPAddress.Loopback, Info.Port, token).ConfigureAwait(false);
                        listening = true;
                        return;
                    }
                    catch (SocketException) { }
                }
            }
            catch (OperationCanceledException) { }
        }
        public void Dispose()
        {
            shutdown.Cancel();
            shutdown.Dispose();
            Terminal?.Dispose();
            Site?.Dispose();
            Python?.Dispose();
        }
    }

    private readonly Dictionary<string, Item> active = new(StringComparer.Ordinal);
    internal bool Any => active.Count > 0;
    internal PythonTools Python { get; } = new();

    internal SessionInfo Start(Request request, FileStore store)
    {
        if (active.Count >= 12) throw new InvalidDataException("En fazla 12 oturum çalıştırabilirsiniz.");
        var id = Guid.NewGuid().ToString("N");
        string mode = request.Mode ?? "";
        if (mode is not ("terminal" or "site" or "command" or "python")) throw new InvalidDataException("Geçersiz oturum türü.");
        string? folder = store.FolderPath(request.Folder);
        bool server = mode != "terminal";
        if (server && string.IsNullOrEmpty(folder)) throw new InvalidDataException("Bir proje klasörü seçin.");
        folder ??= Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
        if (!Directory.Exists(folder)) throw new DirectoryNotFoundException();
        FileStore.CheckPath(folder, true);
        int port = server ? request.Port : 0;
        if (server && port is < 1024 or > 65535) throw new InvalidDataException("Port 1024 ile 65535 arasında olmalıdır.");
        if (server && active.Values.Any(x => x.Info.Port == port)) throw new InvalidDataException("Bu port başka bir Dize sunucusuna ayrılmış.");
        string? command = mode == "command" ? request.Command?.Trim() : null;
        if (mode == "command" && (string.IsNullOrWhiteSpace(command) || command.Length > 4096 ||
            command.IndexOfAny(['\r', '\n', '\0']) >= 0))
            throw new InvalidDataException("Geçerli bir tek satırlık başlatma komutu yazın.");
        string shell = mode is "site" or "python" ? "" : request.Shell ?? "";
        PythonInfo? interpreter = null;
        string? script = null;
        if (mode == "python")
        {
            if (new DirectoryInfo(folder).Parent == null)
                throw new InvalidDataException("Sürücü kökü yerine bir proje klasörü seçin.");
            if (!string.IsNullOrEmpty(request.Command) || !string.IsNullOrEmpty(request.Shell))
                throw new InvalidDataException("Python oturumunda kabuk komutu kullanılamaz.");
            interpreter = Python.Require(request.PythonKey);
            script = Python.ScriptPath(request.ScriptKey, folder);
        }
        PythonServer? python = null;
        LocalSite? site = null;
        TerminalProcess? terminal = null;
        try
        {
            if (mode == "site") site = new LocalSite(folder, port);
            else
            {
                if (mode is "command" or "python")
                {
                    using var check = new TcpListener(IPAddress.Loopback, port) { ExclusiveAddressUse = true };
                    // Unix'teki çapraz platform testlerinde TIME_WAIT, kullanımda
                    // olan bir dinleyici değildir. Windows'ta özel bağlamayı koru.
                    if (mode == "python" && !OperatingSystem.IsWindows())
                        check.Server.SetSocketOption(SocketOptionLevel.Socket, SocketOptionName.ReuseAddress, true);
                    check.Start(1);
                }
                if (interpreter != null) python = new PythonServer(interpreter, folder, port, script);
                else terminal = new TerminalProcess(shell, command, folder, request.Cols, request.Rows);
            }
        }
        catch (SocketException) { throw new InvalidDataException($"{port} portu kullanımda veya erişilemiyor. Başka bir port seçin."); }
        catch (EntryPointNotFoundException) { throw new InvalidDataException("Terminal için Windows 10 sürüm 1809 veya daha yenisi gerekir."); }
        var info = new SessionInfo(id, mode, shell, terminal?.Pid ?? python?.Pid, folder, port,
            server ? $"http://127.0.0.1:{port}/" : null, interpreter?.Version, interpreter?.Executable,
            script == null ? null : Path.GetRelativePath(folder, script));
        Item created = new(info, terminal, site, python);
        active.Add(id, created);
        if (mode == "command" || script != null) _ = created.WaitUntilReadyAsync();
        return info;
    }

    private Item Get(string? session) => session != null && active.TryGetValue(session, out var item)
        ? item : throw new InvalidDataException("Oturum artık çalışmıyor.");

    internal SessionFrame Read(string? session)
    {
        var item = Get(session);
        bool finished = item.Site?.Running == false;
        string text = item.Python?.Drain(out finished) ?? item.Terminal?.Drain(out finished) ?? string.Empty;
        var frame = new SessionFrame(text, finished, item.Python?.ExitCode ?? item.Terminal?.ExitCode,
            !finished && item.Listening, item.Python?.Hits ?? item.Site?.Hits ?? 0);
        if (finished) Stop(session);
        return frame;
    }

    internal void Input(Request msg) => Get(msg.Session).Terminal?.Send(msg.Text ?? "");
    internal void Resize(Request msg) => Get(msg.Session).Terminal?.Resize(msg.Cols, msg.Rows);

    internal string ServerAddress(string? session)
    {
        var item = Get(session);
        if (item.Info.Url == null || !item.Listening) throw new InvalidDataException("Sunucu henüz hazır değil.");
        return item.Info.Url;
    }
    internal void Stop(string? session)
    {
        if (session != null && active.Remove(session, out var item)) item.Dispose();
    }
    public void Dispose()
    {
        foreach (var item in active.Values) item.Dispose();
        active.Clear();
    }
}
