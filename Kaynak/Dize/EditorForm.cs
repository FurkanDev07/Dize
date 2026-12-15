using System.Runtime.InteropServices;
using System.Text.Json;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace Dize;

internal sealed class EditorForm : Form
{
    // Metin/kod türleri: ikili medya ve çalıştırılabilir programlar bu listede yoktur.
    private static readonly Desktop.DefaultApps Defaults = new("Dize", "Metin ve kod düzenleyici",
        [".txt", ".md", ".log", ".csv", ".json", ".xml", ".ini", ".yml", ".yaml", ".toml", ".cfg", ".conf",
         ".tsv", ".markdown", ".rst", ".sql", ".html", ".htm", ".css", ".scss", ".less", ".js", ".mjs", ".cjs",
         ".jsx", ".ts", ".tsx", ".vue", ".svelte", ".py", ".cs", ".csproj", ".c", ".cpp", ".cc", ".h", ".hpp",
         ".java", ".kt", ".go", ".rs", ".php", ".rb", ".lua", ".swift", ".dart", ".r", ".tex", ".properties"]);
    private readonly WebView2 view;
    private readonly FileStore store = new();
    private readonly MediaFiles media = new();
    private readonly DevelopmentSessions sessions = new();
    private readonly CancellationTokenSource closing = new();
    private bool fullscreen;
    private Rectangle restoreRect;
    private FormWindowState restoreState;
    private readonly SemaphoreSlim queue = new(1, 1);
    private string[] launchPaths;
    private bool dirty, failed, mayQuit, light;
    private int saving;

    internal EditorForm(string[] args)
    {
        launchPaths = args;
        Text = "Dize — Metin ve Kod Düzenleyici";
        using var stream = EmbeddedSite.Open("Dize.ico");
        Icon = new Icon(stream, 32, 32);
        BackColor = Color.FromArgb(25, 25, 25);
        AutoScaleDimensions = new SizeF(96, 96);
        AutoScaleMode = AutoScaleMode.Dpi;
        StartPosition = FormStartPosition.CenterScreen;
        ClientSize = new Size(1376, 850);
        MinimumSize = new Size(635, 415);
        view = new WebView2 { Dock = DockStyle.Fill, DefaultBackgroundColor = BackColor };
        Controls.Add(view);
    }

    [DllImport("dwmapi.dll", ExactSpelling = true)]
    private static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int value, int size);

    private void SetTitleTheme(bool isLight)
    {
        light = isLight;
        if (!OperatingSystem.IsWindowsVersionAtLeast(10, 0, 17763) || !IsHandleCreated) return;
        int enabled = light ? 0 : 1;
        int attr = OperatingSystem.IsWindowsVersionAtLeast(10, 0, 18985) ? 20 : 19;
        _ = DwmSetWindowAttribute(Handle, attr, ref enabled, sizeof(int));
        if (OperatingSystem.IsWindowsVersionAtLeast(10, 0, 22000))
        {
            int color = light ? 0xEDF2EF : 0x191919;
            _ = DwmSetWindowAttribute(Handle, 35, ref color, sizeof(int));
        }
    }

    protected override void OnHandleCreated(EventArgs e)
    {
        base.OnHandleCreated(e);
        SetTitleTheme(light);
    }

    protected override void OnLoad(EventArgs e)
    {
        base.OnLoad(e);
        var area = Screen.FromControl(this).WorkingArea;
        if (Width >= area.Width - 36 || Height >= area.Height - 36)
        {
            Size = new Size(area.Width * 9 / 10, area.Height * 9 / 10);
            CenterToScreen();
            WindowState = FormWindowState.Maximized;
        }
    }

    protected override async void OnShown(EventArgs e)
    {
        base.OnShown(e);
        try
        {
            string profile = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "Dize", "WebView2");
            Directory.CreateDirectory(profile);
            var options = new CoreWebView2EnvironmentOptions { Language = "tr-TR" };
            var env = await CoreWebView2Environment.CreateAsync(null, profile, options);
            if (IsDisposed || Disposing) return;
            await view.EnsureCoreWebView2Async(env);
            if (IsDisposed || Disposing) return;
            var core = view.CoreWebView2;
            try { view.AllowExternalDrop = true; } catch (NotImplementedException) { }
            core.DocumentTitleChanged += (_, _) =>
            {
                if (EmbeddedSite.IsEditor(core.Source) && core.DocumentTitle.Contains("Dize"))
                    Text = core.DocumentTitle;
            };
            core.ProcessFailed += (_, info) =>
            {
                if (info.ProcessFailedKind is CoreWebView2ProcessFailedKind.BrowserProcessExited
                    or CoreWebView2ProcessFailedKind.RenderProcessExited)
                    Fail("Düzenleyici beklenmedik biçimde durdu. Lütfen Dize’yi yeniden başlatın.");
            };
            core.WebMessageReceived += OnMessage;
            core.NavigationCompleted += (_, result) =>
            {
                if (result.IsSuccess) view.Focus();
                else if (result.WebErrorStatus != CoreWebView2WebErrorStatus.OperationCanceled)
                    Fail("Gömülü arayüz açılamadı: " + result.WebErrorStatus);
            };
            core.ContainsFullScreenElementChanged += (_, _) => SetFullScreen(core.ContainsFullScreenElement);
            EmbeddedSite.Start(core, media);
        }
        catch (Exception ex)
        {
            if (IsDisposed || Disposing) return;
            failed = true;
            if (ex.GetBaseException() is WebView2RuntimeNotFoundException) Program.ShowRuntimeHelp();
            else Program.ShowError("Dize açılamadı. Microsoft Edge WebView2 Runtime’ın güncel olduğundan emin olun.", ex);
            Close();
        }
    }

    private void SetFullScreen(bool enabled)
    {
        if (fullscreen == enabled || IsDisposed || Disposing) return;
        fullscreen = enabled;
        SuspendLayout();
        try
        {
            if (enabled)
            {
                restoreState = WindowState;
                restoreRect = WindowState == FormWindowState.Normal ? Bounds : RestoreBounds;
                var area = Screen.FromControl(this).Bounds;
                WindowState = FormWindowState.Normal;
                FormBorderStyle = FormBorderStyle.None;
                Bounds = area;
            }
            else
            {
                FormBorderStyle = FormBorderStyle.Sizable;
                Bounds = restoreRect;
                WindowState = restoreState;
            }
        }
        finally { ResumeLayout(true); }
    }

    private void Fail(string message)
    {
        if (failed || IsDisposed || Disposing) return;
        failed = true;
        BeginInvoke(() =>
        {
            MessageBox.Show(this, message, "Dize", MessageBoxButtons.OK, MessageBoxIcon.Error);
            Close();
        });
    }

    private string[] SelectFiles()
    {
        using var dialog = new OpenFileDialog
        {
            Title = "Dize — Dosya aç",
            Filter = "Tüm dosyalar (*.*)|*.*|Metin ve kod|*.txt;*.md;*.json;*.html;*.css;*.js;*.ts;*.py;*.cs;*.c;*.cpp;*.xml;*.yml;*.ini;*.log;*.sql;*.csv|Görseller|*.png;*.apng;*.jpg;*.jpeg;*.jfif;*.pjpeg;*.webp;*.gif;*.bmp;*.svg;*.avif;*.ico|Videolar|*.mp4;*.m4v;*.webm;*.mov;*.ogv;*.mkv;*.avi",
            Multiselect = true, CheckFileExists = true, RestoreDirectory = true, AddToRecent = false
        };
        return dialog.ShowDialog(this) == DialogResult.OK ? dialog.FileNames : [];
    }

    private string? SelectPythonExecutable()
    {
        using var dialog = new OpenFileDialog
        {
            Title = "Dize — Güvendiğiniz Python yorumlayıcısını seçin",
            Filter = "Python yorumlayıcısı (python.exe)|python.exe;python3*.exe", DefaultExt = "exe",
            CheckFileExists = true, RestoreDirectory = true, AddToRecent = false
        };
        return dialog.ShowDialog(this) == DialogResult.OK ? dialog.FileName : null;
    }

    private PythonScript? SelectPythonScript(string? folderKey)
    {
        string root = store.FolderPath(folderKey) ?? throw new InvalidDataException("Önce proje klasörünü seçin.");
        using var dialog = new OpenFileDialog
        {
            Title = "Dize — Projenizdeki Python sunucu dosyasını seçin", InitialDirectory = root,
            Filter = "Python dosyası (*.py)|*.py", DefaultExt = "py", CheckFileExists = true,
            RestoreDirectory = true, AddToRecent = false
        };
        return dialog.ShowDialog(this) == DialogResult.OK ? sessions.Python.AllowScript(root, dialog.FileName) : null;
    }

    private string? SelectFolder()
    {
        using var dialog = new FolderBrowserDialog
        {
            Description = "Dize — Proje klasörünü seçin", UseDescriptionForTitle = true,
            ShowNewFolderButton = true, AutoUpgradeEnabled = true, AddToRecent = false
        };
        return dialog.ShowDialog(this) == DialogResult.OK ? dialog.SelectedPath : null;
    }

    private string? SelectDestination(Request request)
    {
        string name = Path.GetFileName(request.Name ?? "");
        if (string.IsNullOrWhiteSpace(name) || name.IndexOfAny(Path.GetInvalidFileNameChars()) != -1)
            name = "Adsız.txt";
        using var dialog = new SaveFileDialog
        {
            Title = "Dize — Farklı kaydet", FileName = name,
            Filter = "Tüm dosyalar (*.*)|*.*", AddExtension = false,
            ValidateNames = true, CheckPathExists = true, OverwritePrompt = true,
            RestoreDirectory = true, AddToRecent = false
        };
        string? folder = store.FolderPath(request.Folder);
        if (folder != null && Directory.Exists(folder)) dialog.InitialDirectory = folder;
        return dialog.ShowDialog(this) == DialogResult.OK ? dialog.FileName : null;
    }

    private async Task<object?> Dispatch(Request message, string[] dropped)
    {
        switch (message.Method)
        {
            case "defaults":
                return await Defaults.QueryAsync();
            case "setDefaults":
                return await Defaults.QueryAsync(configure: true);
            case "hello":
                string[] args = launchPaths;
                launchPaths = [];
                return await Task.Run(() => store.Select(args));
            case "pick":
                var paths = SelectFiles();
                if (paths.Length > 32) throw new InvalidDataException("Tek seferde en fazla 32 dosya seçin.");
                return await Task.Run(() => paths.Select(store.PickFile).ToArray());
            case "folder":
                var folder = SelectFolder();
                return folder is null ? null : await Task.Run(() => store.PickDirectory(folder));
            case "drop":
                if (dropped.Length == 0) throw new InvalidDataException("Dosyayı Dosya → Dosya aç menüsünden seçin.");
                return await Task.Run(() => store.Select(dropped));
            case "list":
                return await Task.Run(() => store.List(message.Key));
            case "media":
                return await Task.Run(() => media.Allow(store, message.Key));
            case "mediaDrop":
                media.Forget(message.Text);
                return true;
            case "pythonChoose":
                string? executable = SelectPythonExecutable();
                return executable == null ? null : await sessions.Python.ChooseAsync(executable, closing.Token);
            case "pythonScript":
                return SelectPythonScript(message.Folder);
            case "sessionStart":
                return sessions.Start(message, store);
            case "sessionStop":
                sessions.Stop(message.Session);
                return true;
            case "serverOpen":
                System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(sessions.ServerAddress(message.Session))
                { UseShellExecute = true });
                return true;
            case "read":
                return await Task.Run(() => store.Read(message.Key, message.Scan));
            case "save":
                string? destination = null;
                if (message.Key == null)
                {
                    destination = SelectDestination(message);
                    if (destination is null) return null;
                }
                return await Task.Run(() => store.Save(message, destination));
            case "copy":
                if (!string.IsNullOrEmpty(message.Text) && message.Text.Length <= FileStore.MaxBytes)
                    Clipboard.SetText(message.Text, TextDataFormat.UnicodeText);
                return true;
            case "paste":
                var text = Clipboard.GetText(TextDataFormat.UnicodeText);
                if (text.Length > FileStore.MaxBytes) throw new InvalidDataException("Pano içeriği fazla büyük.");
                return text;
            default: throw new InvalidDataException("Geçersiz işlem.");
        }
    }

    private static string Describe(Exception error) => error switch
    {
        InvalidDataException => error.Message,
        FileNotFoundException => "Dosya bulunamadı. Taşınmış veya silinmiş olabilir.",
        DirectoryNotFoundException => "Klasör bulunamadı. Lütfen yeniden seçin.",
        UnauthorizedAccessException => "Erişim reddedildi. Dosya izinlerini kontrol edin veya Farklı Kaydet’i kullanın.",
        PathTooLongException => "Dosya yolu çok uzun. Daha kısa bir konum seçin.",
        IOException => "Dosya işlemi tamamlanamadı: " + error.Message,
        _ => "İşlem tamamlanamadı: " + error.Message
    };

    private void Reply(int id, object? result, string? error)
    {
        if (IsDisposed || Disposing || failed || mayQuit) return;
        try
        {
            var core = view.CoreWebView2;
            if (core != null && EmbeddedSite.IsEditor(core.Source))
                core.PostWebMessageAsJson(JsonSerializer.Serialize(new { id, result, error }, Request.Json));
        }
        catch (Exception ex) when (ex is InvalidOperationException or COMException)
        {
            Fail("Arayüz ile bağlantı kesildi. Lütfen Dize’yi yeniden başlatın.");
        }
    }

    private async void OnMessage(object? sender, CoreWebView2WebMessageReceivedEventArgs args)
    {
        if (failed || IsDisposed || Disposing || mayQuit || !EmbeddedSite.IsEditor(args.Source)) return;
        Request? msg = null;
        bool isSave = false;
        try
        {
            msg = JsonSerializer.Deserialize<Request>(args.WebMessageAsJson, Request.Json);
            if (msg == null) return;
            switch (msg.Method)
            {
                case "state": dirty = msg.Dirty; return;
                case "theme": SetTitleTheme(msg.Light); return;
                case "quit":
                    if (saving == 0)
                    {
                        mayQuit = true;
                        BeginInvoke(Close);
                    }
                    return;
            }
            if (msg.Id <= 0) return;
            // Python denetimi diskteki belge işlemlerini ve terminali bekletmez.
            if (msg.Method == "pythonDetect")
            {
                Reply(msg.Id, await sessions.Python.FindAsync(closing.Token), null);
                return;
            }
            // Terminalin kısa G/Ç çağrıları modal dosya işlemlerinin arkasında beklemez.
            if (msg.Method == "sessionRead") { Reply(msg.Id, sessions.Read(msg.Session), null); return; }
            if (msg.Method == "sessionInput") { sessions.Input(msg); Reply(msg.Id, true, null); return; }
            if (msg.Method == "sessionResize") { sessions.Resize(msg); Reply(msg.Id, true, null); return; }
            string[] dropped = [];
            if (msg.Method == "drop")
                dropped = args.AdditionalObjects.OfType<CoreWebView2File>().Select(f => f.Path).Take(33).ToArray();
            isSave = msg.Method == "save";
            if (isSave) saving++;
            // Modal pencereyi WebView2'nin olay yığını üzerinde açmayın.
            await Task.Yield();
            await queue.WaitAsync();
            try
            {
                if (IsDisposed || Disposing || failed || mayQuit) return;
                object? response = await Dispatch(msg, dropped);
                Reply(msg.Id, response, null);
            }
            finally { queue.Release(); }
        }
        catch (Exception ex)
        {
            if (msg is { Id: > 0 }) Reply(msg.Id, null, Describe(ex));
        }
        finally { if (isSave) saving--; }
    }

    protected override void OnFormClosed(FormClosedEventArgs e)
    {
        closing.Cancel();
        sessions.Dispose();
        closing.Dispose();
        base.OnFormClosed(e);
    }

    protected override void OnFormClosing(FormClosingEventArgs e)
    {
        if (!mayQuit && !failed && (dirty || saving > 0 || sessions.Any) && e.CloseReason != CloseReason.TaskManagerClosing)
        {
            e.Cancel = true;
            if (saving == 0)
            {
                try { view.CoreWebView2.PostWebMessageAsJson("{\"event\":\"requestClose\"}"); }
                catch (Exception ex) when (ex is InvalidOperationException or COMException)
                {
                    var answer = MessageBox.Show(this, "Arayüze erişilemiyor. Oturumlar sonlandırılıp kaydetmeden çıkılsın mı?", "Dize",
                        MessageBoxButtons.YesNo, MessageBoxIcon.Warning, MessageBoxDefaultButton.Button2);
                    e.Cancel = answer != DialogResult.Yes;
                }
            }
        }
        base.OnFormClosing(e);
    }
}
