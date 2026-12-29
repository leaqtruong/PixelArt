using System;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Text;
using System.Threading;

internal static class Program
{
    private static string appDir;
    private static Process serverProcess;
    private static Process engineProcess;
    private static readonly object logLock = new object();

    private static void Main(string[] args)
    {
        try { Console.OutputEncoding = Encoding.UTF8; } catch { }

        appDir = AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\');
        Directory.SetCurrentDirectory(appDir);
        try { Console.Title = "PixelForge launcher"; } catch { }

        Console.WriteLine("PixelForge - AI Pixel Art Studio");
        Console.WriteLine("Folder: " + appDir);
        Console.WriteLine();

        try
        {
            if (!Directory.Exists(Path.Combine(appDir, "node_modules")))
            {
                Console.WriteLine("Installing Node dependencies (first run, this can take a minute)...");
                RunBlocking("cmd.exe", "/c npm install --no-audit --no-fund");
                Console.WriteLine();
            }

            bool serverWasUp = IsServerUp();
            if (!serverWasUp)
            {
                StartServer();
            }
            else
            {
                Console.WriteLine("A web server is already running on port 4310.");
            }

            if (!IsEngineUp())
            {
                StartEngineIfAvailable();
                if (engineProcess != null)
                {
                    Console.Write("Waiting for the local engine");
                    if (!WaitForEngine(20))
                    {
                        Console.WriteLine();
                        Console.WriteLine("The engine is still starting; it will appear in the studio shortly.");
                    }
                    else
                    {
                        Console.WriteLine();
                    }
                }
            }
            else
            {
                Console.WriteLine("Local engine is already running on port 8310.");
            }

            if (!serverWasUp && !WaitForServer(90))
            {
                Console.WriteLine();
                Console.WriteLine("The web server did not start.");
                Console.WriteLine("Check logs\\server.log for details.");
                Console.WriteLine("Press Enter to close.");
                Console.ReadLine();
                return;
            }

            OpenChrome("http://127.0.0.1:4310/");

            Console.WriteLine();
            Console.WriteLine("Studio ready: http://127.0.0.1:4310/");
            Console.WriteLine("Press Enter to stop the servers and close this window.");
            Console.ReadLine();
        }
        catch (Exception error)
        {
            Console.WriteLine();
            Console.WriteLine("Launcher error: " + error.Message);
            Console.WriteLine("Press Enter to close.");
            Console.ReadLine();
        }
        finally
        {
            StopChild(engineProcess);
            StopChild(serverProcess);
        }
    }

    private static bool IsServerUp()
    {
        try
        {
            HttpWebRequest request = (HttpWebRequest)WebRequest.Create("http://127.0.0.1:4310/api/health");
            request.Timeout = 1500;
            request.ReadWriteTimeout = 1500;
            using (HttpWebResponse response = (HttpWebResponse)request.GetResponse())
            {
                return (int)response.StatusCode == 200;
            }
        }
        catch
        {
            return false;
        }
    }

    private static bool IsEngineUp()
    {
        try
        {
            HttpWebRequest request = (HttpWebRequest)WebRequest.Create("http://127.0.0.1:8310/health");
            request.Timeout = 1000;
            request.ReadWriteTimeout = 1000;
            using (HttpWebResponse response = (HttpWebResponse)request.GetResponse())
            {
                return (int)response.StatusCode == 200;
            }
        }
        catch
        {
            return false;
        }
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

    private static void StartServer()
    {
        Directory.CreateDirectory(Path.Combine(appDir, "logs"));
        Console.WriteLine("Starting web server...");
        serverProcess = StartHidden("node", "backend/server/index.js", Path.Combine(appDir, "logs", "server.log"));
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
        engineProcess = StartHidden(python, "backend/engine/server.py", Path.Combine(appDir, "logs", "engine.log"));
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
        process.OutputDataReceived += delegate(object sender, DataReceivedEventArgs eventArgs)
        {
            AppendLog(logPath, eventArgs.Data);
        };
        process.ErrorDataReceived += delegate(object sender, DataReceivedEventArgs eventArgs)
        {
            AppendLog(logPath, eventArgs.Data);
        };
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
            try
            {
                File.AppendAllText(path, "[" + DateTime.Now.ToString("HH:mm:ss") + "] " + line + Environment.NewLine);
            }
            catch { }
        }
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

    private static void OpenChrome(string url)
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
        Process process = Process.Start(info);
        process.WaitForExit();
        if (process.ExitCode != 0)
        {
            throw new Exception(file + " exited with code " + process.ExitCode);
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
