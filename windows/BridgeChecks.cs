using System;
using System.IO;
using System.Text;

// The test bridge runs the packaged scanner against the isolated synthetic fixture.
namespace QuotaLensLite
{
    static class BridgeChecks
    {
        static void Check(bool valid)
        {
            if (!valid) throw new InvalidOperationException("Bridge check failed");
        }

        static int Main()
        {
            try
            {
                using (var instance = new Bridge())
                {
                    string reply = instance.Handle(null, "{\"type\":\"scan\"}").GetAwaiter().GetResult();
                    Check(reply.Contains("\"result\"") && reply.Contains("gpt-6.3-astra") && reply.Contains("\"input\":100000"));
                    Check(!reply.Contains("private-example") && !reply.Contains("rollout-"));
                    Check(instance.Handle(null, "{\"type\":\"run\"}").Result.Contains("\"error\""));
                    Check(instance.Handle(null, "{\"type\":\"copyCard\",\"png\":\"not-a-card\"}").Result.Contains("\"error\""));
                    Check(instance.Handle(null, "invalid").Result.Contains("\"error\""));
                }
                string file = Path.Combine(Product.Here, "fixture.json");
                const string value = "{\"text\":\"测试\"}";
                File.WriteAllBytes(file, Bridge.SummaryBytes(value));
                Check(Bridge.ReadSummary(file) == value);
                File.WriteAllText(file, value, new UTF8Encoding(true));
                Check(Bridge.ReadSummary(file) == value);
                using (var stream = File.OpenWrite(file)) stream.SetLength(Bridge.SummaryLimit);
                try { Bridge.ReadSummary(file); return 1; } catch (InvalidDataException) { }
                File.Delete(file);
                Check(Bridge.CardBytes("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=").Length == 68);
                return 0;
            }
            catch { return 1; }
        }
    }
}
