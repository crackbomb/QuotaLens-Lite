using System;
using System.Drawing;
using System.IO;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace QuotaLensLite
{
    internal sealed partial class MainWindow : Form
    {
        readonly Bridge bridge = new Bridge();
        readonly WebView2 page = new WebView2();
        bool closing;

        [STAThread]
        static void Main()
        {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            using (var running = new Mutex(false, Product.InUse))
            using (var window = new MainWindow())
                Application.Run(window);
        }

        MainWindow()
        {
            Text = Product.Name;
            Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            BackColor = Color.FromArgb(18, 31, 30);
            StartPosition = FormStartPosition.CenterScreen;
            var area = Screen.FromPoint(Cursor.Position).WorkingArea.Size;
            using (var graphics = CreateGraphics())
            {
                var scale = graphics.DpiX / 96f;
                var max = new Size(area.Width - 24, area.Height - (int)(56 * scale));
                MinimumSize = new Size(Math.Min(max.Width, (int)(820 * scale)), Math.Min(max.Height, (int)(600 * scale)));
                ClientSize = new Size(Math.Min(max.Width, (int)(1160 * scale)), Math.Min(max.Height, (int)(800 * scale)));
            }
            page.CreationProperties = new CoreWebView2CreationProperties {
                UserDataFolder = Product.Profile, IsInPrivateModeEnabled = true,
                AdditionalBrowserArguments = "--disable-background-networking --disable-sync"
            };
            page.DefaultBackgroundColor = BackColor;
            page.Dock = DockStyle.Fill;
            Controls.Add(page);
            FormClosed += delegate { closing = true; bridge.Dispose(); };
            Shown += LoadPage;
#if QA
            PlaceOffscreen();
#endif
        }

        async void LoadPage(object sender, EventArgs args)
        {
            try
            {
                await page.EnsureCoreWebView2Async();
                if (closing) return;
                var browser = page.CoreWebView2;
                var settings = browser.Settings;
                settings.AreDevToolsEnabled = false;
                settings.AreDefaultContextMenusEnabled = false;
                settings.AreBrowserAcceleratorKeysEnabled = false;
                settings.AreHostObjectsAllowed = false;
                settings.AreDefaultScriptDialogsEnabled = false;
                settings.IsStatusBarEnabled = false;
                settings.IsGeneralAutofillEnabled = false;
                settings.IsPasswordAutosaveEnabled = false;
                page.AllowExternalDrop = false;

                // One embedded document. No file URL, local HTTP server or external resources.
                // NavigateToString announces data:text/html but exposes about:blank to the page.
                bool initial = true;
                browser.NavigationStarting += (s, e) => {
                    e.Cancel = !initial || (e.Uri != "about:blank" && !e.Uri.StartsWith("data:text/html", StringComparison.Ordinal));
                    initial = false;
                };
                browser.FrameNavigationStarting += (s, e) => e.Cancel = true;
                browser.NewWindowRequested += (s, e) => e.Handled = true;
                browser.DownloadStarting += (s, e) => e.Cancel = true;
                browser.PermissionRequested += (s, e) => e.State = CoreWebView2PermissionState.Deny;
                browser.AddWebResourceRequestedFilter("*", CoreWebView2WebResourceContext.All);
                browser.WebResourceRequested += (s, e) => {
                    e.Response = browser.Environment.CreateWebResourceResponse(Stream.Null, 403, "Blocked", "");
                };
                browser.WebMessageReceived += (s, e) => {
                    if (closing || e.Source != "about:blank") return;
                    string message;
                    try { message = e.TryGetWebMessageAsString(); }
                    catch (ArgumentException) { return; }
                    // A modal file picker must run after the WebView2 callback returns.
                    BeginInvoke(new Action(() => Receive(message)));
                };
#if QA
                browser.NavigationCompleted += CheckPage;
#endif
                using (var html = new StreamReader(typeof(MainWindow).Assembly.GetManifestResourceStream("index.html")))
                    browser.NavigateToString(html.ReadToEnd());
            }
            catch (Exception error)
            {
                if (closing) return;
                Environment.ExitCode = 1;
#if QA
                File.WriteAllText(Path.Combine(Product.Here, "check.txt"), "startup " + error.GetType().Name);
#else
                MessageBox.Show(this, error is WebView2RuntimeNotFoundException
                    ? "需要安装 Microsoft Edge WebView2 运行时。安装后请重新打开应用。"
                    : "无法打开本机界面。请检查 WebView2 运行时及应用文件是否完整。",
                    Product.Name, MessageBoxButtons.OK, MessageBoxIcon.Error);
#endif
                Close();
            }
        }

        async void Receive(string message)
        {
            if (closing) return;
            string reply = await bridge.Handle(this, message);
            if (closing) return;
            try { await page.ExecuteScriptAsync("window.lensReceive(" + reply + ")"); }
            catch (InvalidOperationException) { /* The WebView has already closed. */ }
        }
    }
}
