using Microsoft.Web.WebView2.Core;

namespace Dize;

// Uygulama kabuğu için sunucu gerekmez. İstek, ağ katmanına gitmeden önce
// derlenmiş uygulamadaki kaynak akışıyla yanıtlanır.
internal static class EmbeddedSite
{
    private const string Page = "https://dize.invalid/index.html";
    private const string Headers =
        "Content-Type: text/html; charset=utf-8\r\n" +
        "Cache-Control: no-store\r\n" +
        "X-Content-Type-Options: nosniff\r\n" +
        "Content-Security-Policy: default-src 'none'; base-uri 'none'; form-action 'none'; " +
        "script-src 'unsafe-inline'; style-src 'unsafe-inline'; " +
        "img-src data: blob: https://dize.invalid; media-src blob: https://dize.invalid; font-src data:; connect-src 'none'; worker-src blob:; " +
        "frame-ancestors 'none'\r\n";

    internal static Stream Open(string name) =>
        typeof(EmbeddedSite).Assembly.GetManifestResourceStream("Dize." + name)
        ?? throw new InvalidDataException("Gömülü kaynak bulunamadı: " + name);

    internal static bool IsEditor(string uri) => string.Equals(uri, Page, StringComparison.Ordinal);

    internal static void Start(CoreWebView2 core, MediaFiles media)
    {
        var settings = core.Settings;
        settings.AreHostObjectsAllowed = false;
        settings.AreBrowserAcceleratorKeysEnabled = false;
        settings.AreDefaultContextMenusEnabled = false;
        settings.AreDevToolsEnabled = false;
        settings.IsStatusBarEnabled = false;
        settings.IsZoomControlEnabled = false;
        settings.IsBuiltInErrorPageEnabled = false;
        settings.IsWebMessageEnabled = true;
        try
        {
            settings.IsPinchZoomEnabled = false;
            settings.IsSwipeNavigationEnabled = false;
        }
        catch (NotImplementedException) { /* Eski WebView2 sürümü. */ }

        core.NewWindowRequested += (_, e) => e.Handled = true;
        core.DownloadStarting += (_, e) => e.Cancel = true;
        // İlk istekten sonra yenileme / gezinme, açık metinleri yok etmemeli.
        bool navigated = false;
        core.NavigationStarting += (_, e) =>
        {
            if (navigated || !IsEditor(e.Uri)) e.Cancel = true;
            else navigated = true;
        };
        core.PermissionRequested += (_, e) => e.State = CoreWebView2PermissionState.Deny;
        core.WebResourceRequested += (_, e) =>
        {
            if (IsEditor(e.Request.Uri) && e.Request.Method == "GET" &&
                e.ResourceContext == CoreWebView2WebResourceContext.Document)
            {
                // WebView2 yanıtı olaydan sonra okur; bu akışı burada kapatma.
                e.Response = core.Environment.CreateWebResourceResponse(Open("Dize.html"), 200, "OK", Headers);
            }
            else if (e.Request.Uri.StartsWith(MediaFiles.Prefix, StringComparison.Ordinal) &&
                     e.Request.Method is "GET" or "HEAD" &&
                     e.ResourceContext is CoreWebView2WebResourceContext.Media or CoreWebView2WebResourceContext.Image or CoreWebView2WebResourceContext.Other)
            {
                try
                {
                    string? range = e.Request.Headers.Contains("Range") ? e.Request.Headers.GetHeader("Range") : null;
                    var part = media.Open(e.Request.Uri, range, e.Request.Method == "HEAD");
                    e.Response = core.Environment.CreateWebResourceResponse(part.Content, part.Status, part.Reason,
                        part.Headers + "Content-Security-Policy: default-src 'none'; frame-ancestors 'none'\r\n");
                }
                catch (Exception)
                {
                    e.Response = core.Environment.CreateWebResourceResponse(Stream.Null, 404, "Not Found", "");
                }
            }
            else
            {
                e.Response = core.Environment.CreateWebResourceResponse(Stream.Null, 403, "Forbidden", "");
            }
        };
        foreach (var pattern in new[] { "https://*", "http://*" })
        {
            try
            {
                core.AddWebResourceRequestedFilter(pattern, CoreWebView2WebResourceContext.All,
                    CoreWebView2WebResourceRequestSourceKinds.All);
            }
            catch (NotImplementedException)
            {
                // Çerçeve yüklenmediği için eski iki parametreli API de yeterlidir.
                core.AddWebResourceRequestedFilter(pattern, CoreWebView2WebResourceContext.All);
            }
        }
        core.Navigate(Page);
    }
}
