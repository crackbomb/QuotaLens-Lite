using System;
using System.Drawing;
using System.IO;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;

namespace QuotaLensLite
{
    // Only compiled for -QA. The packaged meter runs against a synthetic CODEX_HOME.
    internal sealed partial class MainWindow
    {
        protected override bool ShowWithoutActivation { get { return true; } }

        void PlaceOffscreen()
        {
            ShowInTaskbar = false;
            StartPosition = FormStartPosition.Manual;
            Location = new Point(-24000, -24000);
            Opacity = 0;
        }

        async Task SavePreview(string name)
        {
            await Task.Delay(400);
            using (var file = File.Create(Path.Combine(Product.Here, name + ".png")))
                await page.CoreWebView2.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png, file);
        }

        async Task<string> Card(string name)
        {
            var encoded = await page.ExecuteScriptAsync("document.getElementById('poster').toDataURL('image/png').split(',')[1]");
            var base64 = new JavaScriptSerializer().Deserialize<string>(encoded);
            File.WriteAllBytes(Path.Combine(Product.Here, name + ".png"), Bridge.CardBytes(base64));
            return base64;
        }

        async void CheckPage(object sender, CoreWebView2NavigationCompletedEventArgs args)
        {
            string status = "navigation " + args.WebErrorStatus;
            Environment.ExitCode = 1;
            try
            {
                if (!args.IsSuccess) return;
                for (int i = 0; i < 120; i++)
                {
                    status = await page.ExecuteScriptAsync("document.body.dataset.state");
                    if (status == "\"ready\"" || status == "\"error\"") break;
                    await Task.Delay(100);
                }
                await SavePreview("startup");
                if (status != "\"ready\"") return;
                status = await page.ExecuteScriptAsync("document.querySelector('#amount')?.textContent || ''");
                if (!status.Contains("$") || !status.Contains("1")) return;
                await page.ExecuteScriptAsync("document.getElementById('share').click()");
                await SavePreview("share");
                string amountCard = await Card("poster");
                await page.ExecuteScriptAsync("document.getElementById('hideMoney').click()");
                status = "hidden amount";
                if (amountCard == await Card("poster-hidden")) return;
                await page.ExecuteScriptAsync("document.getElementById('modal').close()");
                ClientSize = new Size(MinimumSize.Width, MinimumSize.Height);
                await SavePreview("compact");
                status = await page.ExecuteScriptAsync("document.body.scrollWidth <= innerWidth + 1");
                if (status != "true") return;
                status = "OK";
                Environment.ExitCode = 0;
            }
            catch (Exception e) { status = e.GetType().Name; }
            finally
            {
                File.WriteAllText(Path.Combine(Product.Here, "check.txt"), status);
                Close();
            }
        }
    }
}
