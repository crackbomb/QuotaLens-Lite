using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Globalization;
using System.IO;
using System.Text;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;

namespace QuotaLensLite
{
    // No path, command, URL or process argument is accepted from the page.
    internal sealed class Bridge : IDisposable
    {
        public sealed class Request
        {
            public string type { get; set; }
            public string json { get; set; }
            public string png { get; set; }
        }

        internal const int SummaryLimit = 8 * 1024 * 1024;
        static readonly Encoding Utf8 = new UTF8Encoding(false, true);
        readonly JavaScriptSerializer codec = new JavaScriptSerializer { MaxJsonLength = 32 * 1024 * 1024 };
        Process scanner;
        bool closed;

        async Task<object> Scan()
        {
            if (scanner != null || closed) throw new InvalidOperationException();
            using (var child = new Process())
            {
                child.StartInfo = new ProcessStartInfo(Path.Combine(Product.Here, "meter.exe")) {
                    WorkingDirectory = Product.Here, UseShellExecute = false, CreateNoWindow = true,
                    RedirectStandardOutput = true, StandardOutputEncoding = Utf8, RedirectStandardError = true
                };
                // The scanner needs a home directory and system time, never shell credentials.
                var env = child.StartInfo.EnvironmentVariables;
                env.Clear();
                foreach (string key in new[] { "SystemRoot", "USERPROFILE", "CODEX_HOME", "TZ" })
                {
                    string value = Environment.GetEnvironmentVariable(key);
                    if (!String.IsNullOrEmpty(value)) env[key] = value;
                }
#if TEST || QA
                env["USERPROFILE"] = Path.Combine(Product.Here, "fixture");
                env["CODEX_HOME"] = Path.Combine(env["USERPROFILE"], ".codex");
#endif
                child.Start();
                scanner = child;
                try
                {
                    // Drain both pipes while the scanner is running. Neither diagnostic output
                    // nor an exception message (which may contain a local path) enters the UI.
                    var drain = child.StandardError.BaseStream.CopyToAsync(Stream.Null);
                    string text = await child.StandardOutput.ReadToEndAsync();
                    await drain;
                    await Task.Run(() => child.WaitForExit());
                    if (closed || child.ExitCode != 0 || text.Length == 0) throw new InvalidDataException();
                    var data = codec.DeserializeObject(text) as Dictionary<string, object>;
                    if (data == null || !data.ContainsKey("rows")) throw new InvalidDataException();
                    return new { type = "result", data };
                }
                finally { scanner = null; }
            }
        }

        internal static string ReadSummary(string path)
        {
            using (var file = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.Read))
            {
                if (file.Length == 0 || file.Length >= SummaryLimit) throw new InvalidDataException();
                using (var reader = new StreamReader(file, Utf8, false))
                    return reader.ReadToEnd().TrimStart('\uFEFF');
            }
        }

        internal static byte[] SummaryBytes(string text)
        {
            if (String.IsNullOrWhiteSpace(text) || Utf8.GetByteCount(text) >= SummaryLimit)
                throw new InvalidDataException();
            return Utf8.GetBytes(text);
        }

        internal static byte[] CardBytes(string png)
        {
            var bytes = Convert.FromBase64String(png);
            byte[] signature = { 137, 80, 78, 71, 13, 10, 26, 10 };
            if (bytes.Length < 24) throw new InvalidDataException();
            for (int i = 0; i < signature.Length; i++)
                if (bytes[i] != signature[i]) throw new InvalidDataException();
            return bytes;
        }

        static void CopyCard(byte[] bytes)
        {
            using (var stream = new MemoryStream(bytes, false))
            using (var image = Image.FromStream(stream))
            using (var bitmap = new Bitmap(image))
            {
                var data = new DataObject();
                data.SetImage(bitmap);
                stream.Position = 0;
                data.SetData("PNG", false, stream);
                Clipboard.SetDataObject(data, true, 5, 100);
            }
        }

        static bool Save(IWin32Window owner, string ext, byte[] contents)
        {
            using (var dialog = new SaveFileDialog())
            {
                dialog.Filter = ext == "png" ? "PNG 图片|*.png" : "QuotaLens Lite 汇总|*.json";
                dialog.DefaultExt = ext;
                dialog.FileName = "QuotaLens-Lite-" + DateTime.Now.ToString("yyyyMMdd-HHmm", CultureInfo.InvariantCulture) + "." + ext;
                dialog.RestoreDirectory = true;
                if (dialog.ShowDialog(owner) != DialogResult.OK) return false;
                if (!String.Equals(Path.GetExtension(dialog.FileName), "." + ext, StringComparison.OrdinalIgnoreCase))
                    throw new InvalidDataException();
                File.WriteAllBytes(dialog.FileName, contents);
                return true;
            }
        }

        internal async Task<string> Handle(IWin32Window owner, string message)
        {
            string action = null;
            try
            {
                var request = codec.Deserialize<Request>(message);
                action = request.type;
                var cancel = new { type = "cancel" };
                switch (action)
                {
                    case "scan":
                        return codec.Serialize(await Scan());
                    case "updates":
                        // The user's release link is the only outgoing action.
                        Process.Start(new ProcessStartInfo("https://github.com/crackbomb/QuotaLens-Lite/releases/latest") {
                            UseShellExecute = true
                        });
                        break;
                    case "openSummary":
                        using (var dialog = new OpenFileDialog { Filter = "QuotaLens Lite 汇总|*.json", RestoreDirectory = true })
                        {
                            if (dialog.ShowDialog(owner) != DialogResult.OK) return codec.Serialize(cancel);
                            return codec.Serialize(new { type = "imported", json = ReadSummary(dialog.FileName) });
                        }
                    case "saveSummary":
                        if (!Save(owner, "json", SummaryBytes(request.json))) return codec.Serialize(cancel);
                        break;
                    case "saveCard":
                        if (!Save(owner, "png", CardBytes(request.png))) return codec.Serialize(cancel);
                        break;
                    case "copyCard":
                        CopyCard(CardBytes(request.png));
                        break;
                    default:
                        action = null;
                        throw new InvalidDataException();
                }
                return codec.Serialize(new { type = "done", action });
            }
            catch { return codec.Serialize(new { type = "error", action }); }
        }

        public void Dispose()
        {
            closed = true;
            try { if (scanner != null && !scanner.HasExited) scanner.Kill(); }
            catch (InvalidOperationException) { }
            catch (System.ComponentModel.Win32Exception) { }
        }
    }
}
