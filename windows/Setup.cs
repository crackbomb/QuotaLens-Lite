using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

namespace QuotaLensLite
{
    internal static class Setup
    {
        static readonly string Folder = Path.Combine(Product.Local, "Programs", "QuotaLens Lite");
        static readonly string App = Path.Combine(Folder, Product.Executable);
        static readonly string Remover = Path.Combine(Folder, "Uninstall.exe");
        static readonly string[] Payload = {
            Product.Executable, "meter.exe", "Microsoft.Web.WebView2.Core.dll", "Microsoft.Web.WebView2.WinForms.dll",
            "WebView2Loader.dll", "WebView2-LICENSE.txt", "WebView2-NOTICE.txt", "LICENSE", "THIRD_PARTY_NOTICES.md"
        };
#if TEST
        static readonly string Menu = Path.Combine(Product.Local, "menu");
        static readonly string Temp = Path.Combine(Product.Local, "temp");
#else
        static readonly string Menu = Environment.GetFolderPath(Environment.SpecialFolder.Programs);
        static readonly string Temp = Path.Combine(Product.Local, "Temp");
        const string Registration = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\QuotaLensLite";
#endif
        static readonly string Shortcut = Path.Combine(Menu, Product.Name + ".lnk");

        static void Register()
        {
            Directory.CreateDirectory(Menu);
            dynamic shell = Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell"));
            dynamic link = shell.CreateShortcut(Shortcut);
            link.TargetPath = App;
            link.WorkingDirectory = Folder;
            link.IconLocation = App + ",0";
            link.Save();
#if !TEST
            using (var item = Registry.CurrentUser.CreateSubKey(Registration))
            {
                item.SetValue("DisplayName", Product.Name);
                item.SetValue("DisplayVersion", Product.Version);
                item.SetValue("DisplayIcon", App);
                item.SetValue("InstallLocation", Folder);
                item.SetValue("UninstallString", "\"" + Remover + "\" --uninstall");
                item.SetValue("QuietUninstallString", "\"" + Remover + "\" --uninstall --silent");
                item.SetValue("NoModify", 1);
                item.SetValue("NoRepair", 1);
            }
#endif
        }

        static void Extract(Stream source, string destination)
        {
            using (source)
            using (var file = new FileStream(destination, FileMode.CreateNew, FileAccess.Write))
                source.CopyTo(file);
        }

        static void Install()
        {
            Directory.CreateDirectory(Folder);
            if ((File.GetAttributes(Folder) & FileAttributes.ReparsePoint) != 0) throw new IOException();
            string stage = Path.Combine(Folder, ".install-" + Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(stage);
            string[] files = Payload.Concat(new[] { "Uninstall.exe" }).ToArray();
            int applied = 0;
            try
            {
                var assembly = typeof(Setup).Assembly;
                using (var zip = new ZipArchive(assembly.GetManifestResourceStream("portable.zip"), ZipArchiveMode.Read))
                    foreach (string name in Payload)
                        Extract(zip.GetEntry(name).Open(), Path.Combine(stage, name));
                Extract(assembly.GetManifestResourceStream("remove.exe"), Path.Combine(stage, "Uninstall.exe"));

                // Stage the entire release, then replace only our named files.
                foreach (string name in files)
                {
                    string next = Path.Combine(stage, name), live = Path.Combine(Folder, name);
                    if (File.Exists(live)) File.Replace(next, live, next + ".bak");
                    else File.Move(next, live);
                    applied++;
                }
                Register();
            }
            catch
            {
                while (applied > 0)
                {
                    string name = files[--applied];
                    string old = Path.Combine(stage, name) + ".bak", live = Path.Combine(Folder, name);
                    if (File.Exists(old)) File.Replace(old, live, null);
                    else File.Delete(live);
                }
                throw;
            }
            finally
            {
                // Leave the backups alone if a rollback was interrupted.
                foreach (string name in files)
                {
                    File.Delete(Path.Combine(stage, name));
                    if (applied == files.Length) File.Delete(Path.Combine(stage, name) + ".bak");
                }
                DeleteEmpty(stage);
            }
        }

        static void DeleteEmpty(string path)
        {
            if (Directory.Exists(path) && !Directory.EnumerateFileSystemEntries(path).Any())
                Directory.Delete(path);
        }

        static void Uninstall()
        {
            if (Directory.Exists(Folder) && (File.GetAttributes(Folder) & FileAttributes.ReparsePoint) != 0)
                throw new IOException();
            foreach (string name in Payload) File.Delete(Path.Combine(Folder, name));
            if (String.Equals(Application.ExecutablePath, Remover, StringComparison.OrdinalIgnoreCase))
            {
                // Running Windows executables cannot be deleted. Move the small remover
                // to the user's temporary folder on the same volume as the installation.
                Directory.CreateDirectory(Temp);
                File.Move(Remover, Path.Combine(Temp, "QuotaLensLite-" + Guid.NewGuid().ToString("N") + ".tmp"));
            }
            else File.Delete(Remover);
            File.Delete(Shortcut);
            DeleteEmpty(Folder);
#if !TEST
            Registry.CurrentUser.DeleteSubKey(Registration, false);
#endif
            // The private browser profile can be in use briefly after the last window closes.
            try
            {
                string home = Path.GetDirectoryName(Product.Profile);
                if (Directory.Exists(home) && (File.GetAttributes(home) & FileAttributes.ReparsePoint) != 0) return;
                if (Directory.Exists(Product.Profile) && (File.GetAttributes(Product.Profile) & FileAttributes.ReparsePoint) == 0)
                    Directory.Delete(Product.Profile, true);
                DeleteEmpty(home);
            }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
        }

        static bool Confirm(bool remove)
        {
            using (var dialog = new Form())
            {
                dialog.Text = Product.Name;
                dialog.Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
                dialog.StartPosition = FormStartPosition.CenterScreen;
                dialog.FormBorderStyle = FormBorderStyle.FixedDialog;
                dialog.MaximizeBox = dialog.MinimizeBox = false;
                dialog.AutoScaleDimensions = new SizeF(96, 96);
                dialog.AutoScaleMode = AutoScaleMode.Dpi;
                dialog.BackColor = Color.White;
                dialog.Font = new Font("Microsoft YaHei UI", 9);
                dialog.ClientSize = new Size(446, 200);
                string action = remove ? "卸载" : File.Exists(App) ? "更新" : "安装";
                var badge = new PictureBox { Location = new Point(22, 24), Size = new Size(44, 44),
                    Image = dialog.Icon.ToBitmap(), SizeMode = PictureBoxSizeMode.Zoom };
                var title = new Label { Text = action + " " + Product.Name + " " + Product.Version,
                    Location = new Point(78, 29), Size = new Size(350, 34), Font = new Font(dialog.Font.FontFamily, 13, FontStyle.Bold) };
                var detail = new Label { Location = new Point(24, 84), Size = new Size(402, 52),
                    Text = remove ? "移除应用和开始菜单快捷方式。\n已保存的图片、汇总和 Codex 记录都会保留。"
                    : "仅为当前 Windows 用户安装，可从开始菜单打开。\n使用本机的 Codex 记录估算费用，无需登录。" };
                var ok = new Button { Text = action, DialogResult = DialogResult.OK, Location = new Point(236, 148),
                    Size = new Size(90, 32), BackColor = Color.FromArgb(25, 68, 60), ForeColor = Color.White, FlatStyle = FlatStyle.Flat };
                var cancel = new Button { Text = "取消", DialogResult = DialogResult.Cancel, Location = new Point(334, 148), Size = new Size(90, 32) };
                dialog.Controls.AddRange(new Control[] { badge, title, detail, ok, cancel });
                dialog.AcceptButton = remove ? cancel : ok;
                dialog.CancelButton = cancel;
                return dialog.ShowDialog() == DialogResult.OK;
            }
        }

        [STAThread]
        static int Main(string[] args)
        {
            Application.EnableVisualStyles();
            bool quiet = args.Contains("--silent");
#if REMOVER
            bool remove = true;
#else
            bool remove = args.Contains("--uninstall");
#endif
            try
            {
                if (!quiet && !Confirm(remove)) return 0;
                bool first;
                using (var gate = new Mutex(false, Product.InUse + ".Setup", out first))
                {
                    if (!first) return 2;
                    Mutex running;
                    while (Mutex.TryOpenExisting(Product.InUse, out running))
                    {
                        running.Dispose();
                        if (quiet || MessageBox.Show("请先退出 QuotaLens Lite，再点击重试。", Product.Name,
                            MessageBoxButtons.RetryCancel, MessageBoxIcon.Information) != DialogResult.Retry) return 2;
                    }

                    if (remove) Uninstall();
                    else Install();
                }
                if (!remove && !args.Contains("--no-launch"))
                    Process.Start(new ProcessStartInfo(App) { UseShellExecute = false, WorkingDirectory = Folder });
                return 0;
            }
            catch
            {
                if (!quiet) MessageBox.Show((remove ? "卸载" : "安装") + "未完成。请关闭应用，确认本机目录可写后再试。",
                    Product.Name, MessageBoxButtons.OK, MessageBoxIcon.Error);
                return 1;
            }
        }
    }
}
