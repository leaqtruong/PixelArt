using System;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;

internal static class Program
{
    private const int PgPort = 5433;
    private const string PgDatabase = "pixelforge";

    private static string appDir;
    private static string pgBinDir;
    private static string pgDataDir;
    private static Process postgresProcess;
    private static Process serverProcess;
    private static Process engineProcess;
    private static Process desktopProcess;
    private static bool postgresWasStarted;
    private static bool checkMode;
    private static bool noBrowser;
    private static bool noApp;
    private static readonly object logLock = new object();

    private static int Main(string[] args)
    {
        foreach (string arg in args)
        {
            if (arg == "--check") checkMode = true;
            else if (arg == "--no-browser") noBrowser = true;
            else if (arg == "--no-app") noApp = true;
        }

        try { Console.OutputEncoding = Encoding.UTF8; } catch { }

        appDir = AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\');
        Directory.SetCurrentDirectory(appDir);
        try { Console.Title = "PixelForge launcher"; } catch { }

        Console.WriteLine("PixelForge - AI Pixel Art Studio (web + desktop app)");
        Console.WriteLine("Folder: " + appDir);
        Console.WriteLine();

        try
        {
            EnsureEnvFile();
            EnsureNodeModules();
            EnsurePostgres();

            if (!IsServerUp()) StartServer();
            else Console.WriteLine("A web server is already running on port 4310.");

            if (!IsEngineUp())
            {
                StartEngineIfAvailable();
                if (engineProcess != null)
                {
                    Console.Write("Waiting for the PixelForge engine");
                    if (!WaitForEngine(60))
                    {
                        Console.WriteLine();
                        Console.WriteLine("The engine is still starting; it will appear in the studio shortly.");
                    }
                    else Console.WriteLine();
                }
            }
            else Console.WriteLine("PixelForge engine is already running on port 8310.");

            if (!WaitForServer(90)) throw new Exception("The web server did not start. Check logs\\server.log for details.");

            string health = Fetch("http://127.0.0.1:4310/api/health");
            bool usesPostgres = health.IndexOf("\"engine\":\"postgres\"", StringComparison.OrdinalIgnoreCase) >= 0;
            if (!usesPostgres)
            {
                throw new Exception("The web server is not using PostgreSQL. Check DATABASE_URL in .env and make sure PostgreSQL is running. Health: " + health);
            }
            int tables = ReadInt(health, "tables");
            int foreignKeys = ReadInt(health, "foreignKeys");
            Console.WriteLine("Database ready: PostgreSQL, " + tables + " tables, " + foreignKeys + " foreign keys.");

            string appExe = Path.Combine(appDir, "app", "dist", "PixelForge.exe");
            if (checkMode)
            {
                bool engineReady = IsEngineUp();
                Console.WriteLine("Engine: " + (engineReady ? "ready" : "not ready"));
                if (!engineReady) throw new Exception("The PixelForge engine did not become ready.");
                if (!File.Exists(appExe)) throw new Exception("Desktop app is not built yet. Run app\\Build.exe first.");
                desktopProcess = StartDesktopApp(appExe);
                string title = WaitForDesktopTitle(desktopProcess, 30);
                if (string.IsNullOrEmpty(title)) throw new Exception("The desktop app started but no PixelForge window appeared.");
                Console.WriteLine("Desktop app: " + title);
                Console.WriteLine("BUILD_CHECK_OK");
                return 0;
            }

            if (!noApp)
            {
                if (File.Exists(appExe))
                {
                    desktopProcess = StartDesktopApp(appExe);
                    Console.WriteLine("Desktop app launched: " + appExe);
                }
                else
                {
                    Console.WriteLine("Desktop app is not built yet. Run app\\Build.exe once, then use this Build.exe again.");
                }
            }

            if (!noBrowser) OpenBrowser("http://127.0.0.1:4310/");

            Console.WriteLine();
            Console.WriteLine("Web ready: http://127.0.0.1:4310/");
            Console.WriteLine("Desktop app: " + (desktopProcess != null ? "running" : "not launched"));
            Console.WriteLine("Press Enter to stop everything and close this window.");
            Console.ReadLine();
            return 0;
        }
        catch (Exception error)
        {
            Console.WriteLine();
            Console.WriteLine("Launcher error: " + error.Message);
            if (checkMode)
            {
                Console.WriteLine("BUILD_CHECK_FAILED");
                return 1;
            }
            Console.WriteLine("Press Enter to close.");
            Console.ReadLine();
            return 1;
        }
        finally
        {
            StopChild(desktopProcess);
            StopChild(engineProcess);
            StopChild(serverProcess);
            StopPostgres();
        }
    }

    private static string ReadEnvValue(string text, string key)
    {
        foreach (string rawLine in text.Replace("\r\n", "\n").Split('\n'))
        {
            string line = rawLine.Trim();
            if (line.Length == 0 || line.StartsWith("#")) continue;
            int equals = line.IndexOf('=');
            if (equals <= 0) continue;
            if (line.Substring(0, equals).Trim() == key) return line.Substring(equals + 1).Trim();
        }
        return "";
    }

    private static string SetEnvValue(string text, string key, string value)
    {
        string normalized = text.Replace("\r\n", "\n");
        string[] lines = normalized.Split('\n');
        bool replaced = false;
        StringBuilder builder = new StringBuilder();
        for (int i = 0; i < lines.Length; i++)
        {
            string line = lines[i];
            string trimmed = line.Trim();
            int equals = trimmed.IndexOf('=');
            if (!trimmed.StartsWith("#") && equals > 0 && trimmed.Substring(0, equals).Trim() == key)
            {
                builder.Append(key).Append('=').Append(value).Append('\n');
                replaced = true;
            }
            else
            {
                builder.Append(line);
                if (i < lines.Length - 1) builder.Append('\n');
            }
        }
        string result = builder.ToString();
        if (!replaced)
        {
            if (!result.EndsWith("\n")) result += "\n";
            result += key + "=" + value + "\n";
        }
        return result;
    }

    private static string GenerateRandomString(string alphabet, int length)
    {
        byte[] bytes = new byte[length];
        using (RNGCryptoServiceProvider rng = new RNGCryptoServiceProvider()) rng.GetBytes(bytes);
        StringBuilder builder = new StringBuilder(length);
        for (int i = 0; i < length; i++) builder.Append(alphabet[bytes[i] % alphabet.Length]);
        return builder.ToString();
    }

    private static string GeneratePassword(int length)
    {
        return GenerateRandomString("ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789", length);
    }

    private static string GenerateHex(int bytes)
    {
        byte[] data = new byte[bytes];
        using (RNGCryptoServiceProvider rng = new RNGCryptoServiceProvider()) rng.GetBytes(data);
        StringBuilder builder = new StringBuilder(bytes * 2);
        foreach (byte value in data) builder.Append(value.ToString("x2"));
        return builder.ToString();
    }

    private static bool NeedsValue(string value, int minimum)
    {
        return string.IsNullOrWhiteSpace(value) || value.StartsWith("change-me", StringComparison.OrdinalIgnoreCase) || value.Length < minimum;
    }

    private static void EnsureEnvFile()
    {
        string envPath = Path.Combine(appDir, ".env");
        string examplePath = Path.Combine(appDir, ".env.example");
        bool created = false;
        string text;
        if (File.Exists(envPath)) text = File.ReadAllText(envPath);
        else if (File.Exists(examplePath))
        {
            text = File.ReadAllText(examplePath);
            created = true;
        }
        else return;

        string adminEmail = ReadEnvValue(text, "ADMIN_EMAIL");
        string demoEmail = ReadEnvValue(text, "DEMO_EMAIL");
        if (string.IsNullOrWhiteSpace(adminEmail)) adminEmail = "admin@pixelforge.studio";
        if (string.IsNullOrWhiteSpace(demoEmail)) demoEmail = "demo@pixelforge.studio";

        bool changed = created;
        bool generatedAdmin = false;
        bool generatedDemo = false;
        string adminPassword = ReadEnvValue(text, "ADMIN_PASSWORD");
        string demoPassword = ReadEnvValue(text, "DEMO_PASSWORD");
        if (NeedsValue(adminPassword, 12))
        {
            adminPassword = GeneratePassword(20);
            text = SetEnvValue(text, "ADMIN_PASSWORD", adminPassword);
            changed = true;
            generatedAdmin = true;
        }
        if (NeedsValue(demoPassword, 8))
        {
            demoPassword = GeneratePassword(16);
            text = SetEnvValue(text, "DEMO_PASSWORD", demoPassword);
            changed = true;
            generatedDemo = true;
        }
        if (string.IsNullOrWhiteSpace(ReadEnvValue(text, "APP_SECRET")))
        {
            text = SetEnvValue(text, "APP_SECRET", GenerateHex(32));
            changed = true;
        }
        if (string.IsNullOrWhiteSpace(ReadEnvValue(text, "DATABASE_URL")))
        {
            text = SetEnvValue(text, "DATABASE_URL", "postgresql://postgres@127.0.0.1:5433/pixelforge");
            changed = true;
        }
        if (!changed) return;

        File.WriteAllText(envPath, text, new UTF8Encoding(false));
        Console.WriteLine(created ? "Created .env from .env.example for local PostgreSQL." : "Updated missing credentials in .env.");
        if (generatedAdmin) Console.WriteLine("  Admin login: " + adminEmail + " / " + adminPassword);
        if (generatedDemo) Console.WriteLine("  Demo login:  " + demoEmail + " / " + demoPassword);
        Console.WriteLine();
    }

    private static void EnsureNodeModules()
    {
        if (Directory.Exists(Path.Combine(appDir, "node_modules"))) return;
        Console.WriteLine("Installing Node dependencies (first run, this can take a minute)...");
        RunBlocking("cmd.exe", "/c npm install --no-audit --no-fund");
        Console.WriteLine();
    }

    private static string FindPostgresBin()
    {
        string env = Environment.GetEnvironmentVariable("PIXELFORGE_PG_BIN");
        string profile = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
        string[] candidates = new string[]
        {
            env,
            Path.Combine(appDir, "pgsql", "bin"),
            Path.Combine(appDir, "tools", "pgsql", "pgsql", "bin"),
            Path.Combine(appDir, "tools", "pgsql", "bin"),
            profile == null ? null : Path.Combine(profile, "pgsql", "bin")
        };
        foreach (string candidate in candidates)
        {
            if (!string.IsNullOrWhiteSpace(candidate) && File.Exists(Path.Combine(candidate, "postgres.exe"))) return candidate;
        }
        return null;
    }

    private static void EnsurePostgres()
    {
        if (TcpOpen("127.0.0.1", PgPort))
        {
            Console.WriteLine("PostgreSQL is already running on port " + PgPort + ".");
            return;
        }

        pgBinDir = FindPostgresBin();
        if (pgBinDir == null) throw new Exception("PostgreSQL binaries were not found. Expected pgsql\\bin in the project folder (or tools\\pgsql\\bin, C:\\Users\\Dat\\pgsql\\bin). Set PIXELFORGE_PG_BIN to override.");

        string envData = Environment.GetEnvironmentVariable("PIXELFORGE_PG_DATA");
        string profile = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
        string projectData = Path.Combine(appDir, "pixelforge-pgdata");
        string legacyData = profile == null ? null : Path.Combine(profile, "pixelforge-pgdata");
        if (!string.IsNullOrWhiteSpace(envData)) pgDataDir = envData;
        else if (File.Exists(Path.Combine(projectData, "PG_VERSION"))) pgDataDir = projectData;
        else if (legacyData != null && File.Exists(Path.Combine(legacyData, "PG_VERSION"))) pgDataDir = legacyData;
        else pgDataDir = projectData;

        if (!File.Exists(Path.Combine(pgDataDir, "PG_VERSION")))
        {
            Console.WriteLine("Initializing the PixelForge PostgreSQL cluster...");
            Directory.CreateDirectory(pgDataDir);
            RunBlocking(Path.Combine(pgBinDir, "initdb.exe"), "-D \"" + pgDataDir + "\" -U postgres -A trust -E UTF8 --locale=C");
        }

        Console.WriteLine("Starting PostgreSQL on 127.0.0.1:" + PgPort + "...");
        postgresProcess = StartHidden(Path.Combine(pgBinDir, "postgres.exe"), "-D \"" + pgDataDir + "\" -p " + PgPort + " -c listen_addresses=127.0.0.1", Path.Combine(appDir, "logs", "postgres.log"));
        postgresWasStarted = true;

        bool ready = false;
        for (int i = 0; i < 160; i++)
        {
            if (TcpOpen("127.0.0.1", PgPort)) { ready = true; break; }
            if (postgresProcess.HasExited) throw new Exception("PostgreSQL exited during startup. See logs\\postgres.log.");
            Thread.Sleep(250);
        }
        if (!ready) throw new Exception("PostgreSQL did not start listening on port " + PgPort + ". See logs\\postgres.log.");

        EnsureDatabase();
        Console.WriteLine("PostgreSQL ready on 127.0.0.1:" + PgPort + " (database: " + PgDatabase + ").");
    }

    private static void EnsureDatabase()
    {
        string psql = Path.Combine(pgBinDir, "psql.exe");
        string createdb = Path.Combine(pgBinDir, "createdb.exe");
        if (!File.Exists(psql) || !File.Exists(createdb)) return;

        string query = "-h 127.0.0.1 -p " + PgPort + " -U postgres -d postgres -tAc \"SELECT 1 FROM pg_database WHERE datname='" + PgDatabase + "'\"";
        for (int attempt = 0; attempt < 20; attempt++)
        {
            string output;
            int code = RunCapture(psql, query, out output);
            if (code == 0)
            {
                if (output.Trim() != "1")
                {
                    RunBlocking(createdb, "-h 127.0.0.1 -p " + PgPort + " -U postgres " + PgDatabase);
                    Console.WriteLine("Created PostgreSQL database " + PgDatabase + ".");
                }
                return;
            }
            Thread.Sleep(500);
        }
        throw new Exception("Could not connect to PostgreSQL with psql.exe after startup.");
    }

    private static void StopPostgres()
    {
        if (!postgresWasStarted) return;
        postgresWasStarted = false;
        if (pgBinDir != null && pgDataDir != null)
        {
            string pgCtl = Path.Combine(pgBinDir, "pg_ctl.exe");
            if (File.Exists(pgCtl))
            {
                try
                {
                    string output;
                    RunCapture(pgCtl, "stop -D \"" + pgDataDir + "\" -m fast -w -t 10", out output);
                    return;
                }
                catch { }
            }
        }
        StopChild(postgresProcess);
    }

    private static bool IsServerUp() { return HttpOk("http://127.0.0.1:4310/api/health", 1500); }
    private static bool IsEngineUp() { return HttpOk("http://127.0.0.1:8310/health", 1200); }

    private static bool HttpOk(string url, int timeoutMs)
    {
        try
        {
            HttpWebRequest request = (HttpWebRequest)WebRequest.Create(url);
            request.Timeout = timeoutMs;
            request.ReadWriteTimeout = timeoutMs;
            using (HttpWebResponse response = (HttpWebResponse)request.GetResponse()) return (int)response.StatusCode == 200;
        }
        catch { return false; }
    }

    private static string Fetch(string url)
    {
        HttpWebRequest request = (HttpWebRequest)WebRequest.Create(url);
        request.Timeout = 5000;
        request.ReadWriteTimeout = 5000;
        using (HttpWebResponse response = (HttpWebResponse)request.GetResponse())
        using (StreamReader reader = new StreamReader(response.GetResponseStream(), Encoding.UTF8)) return reader.ReadToEnd();
    }

    private static int ReadInt(string json, string key)
    {
        Match match = Regex.Match(json, "\"" + Regex.Escape(key) + "\"\\s*:\\s*(\\d+)");
        if (!match.Success) return 0;
        int value;
        return int.TryParse(match.Groups[1].Value, out value) ? value : 0;
    }

    private static bool TcpOpen(string host, int port)
    {
        try
        {
            using (TcpClient client = new TcpClient())
            {
                IAsyncResult result = client.BeginConnect(host, port, null, null);
                bool connected = result.AsyncWaitHandle.WaitOne(600);
                if (!connected || !client.Connected) return false;
                client.EndConnect(result);
                return true;
            }
        }
        catch { return false; }
    }

    private static bool WaitForEngine(int seconds)
    {
        int attempts = seconds * 4;
        for (int i = 0; i < attempts; i++)
        {
            if (IsEngineUp()) return true;
            Console.Write(".");
            Thread.Sleep(250);
        }
        return false;
    }

    private static bool WaitForServer(int seconds)
    {
        int attempts = seconds * 4;
        for (int i = 0; i < attempts; i++)
        {
            if (IsServerUp()) return true;
            Thread.Sleep(250);
        }
        return false;
    }

    private static void StartServer()
    {
        Directory.CreateDirectory(Path.Combine(appDir, "logs"));
        Console.WriteLine("Starting web server...");
        serverProcess = StartHidden("node", "web/server/index.js", Path.Combine(appDir, "logs", "server.log"));
    }

    private static void StartEngineIfAvailable()
    {
        string python = Path.Combine(appDir, ".venv", "Scripts", "python.exe");
        if (!File.Exists(python))
        {
            Console.WriteLine("The PixelForge engine is not installed - skipping it.");
            Console.WriteLine("Run scripts\\setup-engine.ps1 to install the PixelForge engine.");
            return;
        }
        Console.WriteLine("Starting the PixelForge engine (model loads on first use)...");
        engineProcess = StartHidden(python, "web/engine/server.py", Path.Combine(appDir, "logs", "engine.log"));
    }

    private static Process StartDesktopApp(string exePath)
    {
        ProcessStartInfo info = new ProcessStartInfo();
        info.FileName = exePath;
        info.WorkingDirectory = Path.GetDirectoryName(exePath);
        info.UseShellExecute = true;
        return Process.Start(info);
    }

    private static string WaitForDesktopTitle(Process process, int seconds)
    {
        for (int i = 0; i < seconds * 4; i++)
        {
            if (process == null) return null;
            if (process.HasExited) return null;
            process.Refresh();
            if (process.MainWindowHandle != IntPtr.Zero && !string.IsNullOrEmpty(process.MainWindowTitle)) return process.MainWindowTitle;
            Thread.Sleep(250);
        }
        return null;
    }

    private static Process StartHidden(string file, string arguments, string logPath)
    {
        try
        {
            Directory.CreateDirectory(Path.GetDirectoryName(logPath));
            if (!File.Exists(logPath)) File.WriteAllText(logPath, "");
        }
        catch { }

        ProcessStartInfo info = new ProcessStartInfo();
        info.FileName = file;
        info.Arguments = arguments;
        info.WorkingDirectory = appDir;
        info.UseShellExecute = false;
        info.CreateNoWindow = true;
        info.RedirectStandardOutput = true;
        info.RedirectStandardError = true;
        try
        {
            info.StandardOutputEncoding = Encoding.UTF8;
            info.StandardErrorEncoding = Encoding.UTF8;
            info.EnvironmentVariables["PYTHONUNBUFFERED"] = "1";
            info.EnvironmentVariables["PYTHONIOENCODING"] = "utf-8";
        }
        catch { }

        Process process = new Process();
        process.StartInfo = info;
        process.OutputDataReceived += delegate(object sender, DataReceivedEventArgs eventArgs) { AppendLog(logPath, eventArgs.Data); };
        process.ErrorDataReceived += delegate(object sender, DataReceivedEventArgs eventArgs) { AppendLog(logPath, eventArgs.Data); };
        process.Start();
        process.BeginOutputReadLine();
        process.BeginErrorReadLine();
        return process;
    }

    private static void AppendLog(string path, string line)
    {
        if (line == null) return;
        lock (logLock)
        {
            try { File.AppendAllText(path, "[" + DateTime.Now.ToString("HH:mm:ss") + "] " + line + Environment.NewLine); }
            catch { }
        }
    }

    private static void OpenBrowser(string url)
    {
        string programFiles = Environment.GetEnvironmentVariable("ProgramFiles");
        string programFilesX86 = Environment.GetEnvironmentVariable("ProgramFiles(x86)");
        string localAppData = Environment.GetEnvironmentVariable("LocalAppData");
        string[] candidates = new string[]
        {
            programFiles == null ? null : Path.Combine(programFiles, "Google", "Chrome", "Application", "chrome.exe"),
            programFilesX86 == null ? null : Path.Combine(programFilesX86, "Google", "Chrome", "Application", "chrome.exe"),
            localAppData == null ? null : Path.Combine(localAppData, "Google", "Chrome", "Application", "chrome.exe")
        };
        foreach (string candidate in candidates)
        {
            if (candidate != null && File.Exists(candidate))
            {
                Process.Start(candidate, "\"" + url + "\"");
                Console.WriteLine("Opened Chrome.");
                return;
            }
        }
        Console.WriteLine("Chrome not found - opening the default browser.");
        Process.Start("cmd.exe", "/c start \"\" \"" + url + "\"");
    }

    private static void RunBlocking(string file, string arguments)
    {
        ProcessStartInfo info = new ProcessStartInfo();
        info.FileName = file;
        info.Arguments = arguments;
        info.WorkingDirectory = appDir;
        info.UseShellExecute = false;
        info.CreateNoWindow = true;
        Process process = Process.Start(info);
        process.WaitForExit();
        if (process.ExitCode != 0) throw new Exception(file + " exited with code " + process.ExitCode);
    }

    private static int RunCapture(string file, string arguments, out string output)
    {
        ProcessStartInfo info = new ProcessStartInfo();
        info.FileName = file;
        info.Arguments = arguments;
        info.WorkingDirectory = appDir;
        info.UseShellExecute = false;
        info.CreateNoWindow = true;
        info.RedirectStandardOutput = true;
        info.RedirectStandardError = true;
        using (Process process = Process.Start(info))
        {
            output = process.StandardOutput.ReadToEnd();
            process.WaitForExit(15000);
            return process.ExitCode;
        }
    }

    private static void StopChild(Process process)
    {
        if (process == null) return;
        try
        {
            if (!process.HasExited)
            {
                ProcessStartInfo info = new ProcessStartInfo("taskkill", "/PID " + process.Id + " /T /F");
                info.UseShellExecute = false;
                info.CreateNoWindow = true;
                Process.Start(info);
                process.WaitForExit(5000);
            }
        }
        catch { }
    }
}
