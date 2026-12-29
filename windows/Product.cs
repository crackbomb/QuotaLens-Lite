using System;
using System.IO;
using System.Reflection;

[assembly: AssemblyTitle("QuotaLens Lite")]
[assembly: AssemblyProduct("QuotaLens Lite")]
[assembly: AssemblyVersion("1.0.0.0")]
[assembly: AssemblyFileVersion("1.0.0.0")]

namespace QuotaLensLite
{
    internal static class Product
    {
        internal const string Name = "QuotaLens Lite";
        internal const string Executable = "QuotaLensLite.exe";
        internal static readonly string Version = typeof(Product).Assembly.GetName().Version.ToString(3);
        internal static readonly string Here = AppDomain.CurrentDomain.BaseDirectory;
#if TEST
        internal const string InUse = @"Local\QuotaLensLite.Tests";
        internal static readonly string Local = Environment.GetEnvironmentVariable("LITE_TEST_SANDBOX") ?? Path.Combine(Here, "sandbox");
#elif QA
        internal const string InUse = @"Local\QuotaLensLite.Tests";
        internal static readonly string Local = Path.Combine(Here, "sandbox");
#else
        internal const string InUse = @"Local\QuotaLensLite.InUse";
        internal static readonly string Local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
#endif
        internal static readonly string Profile = Path.Combine(Local, "QuotaLensLite", "WebView");
    }
}
