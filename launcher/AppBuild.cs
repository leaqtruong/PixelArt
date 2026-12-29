using System;
using System.Diagnostics;
using System.IO;
using System.Text;

internal static class Program
{
    private static string appDir;
    private static string rootDir;
    private static string srcDir;
    private static string distDir;
    private static string publishDir;
    private static bool buildOnly;
    private static bool noLaunch;
    private static bool checkMode;

    private static int Main(string[] args)
    {
        foreach (string arg in args)
        {
            if (arg == "--build-only") buildOnly = true;
            else if (arg == "--no-launch") noLaunch = true;
            else if (arg == "--check") checkMode = true;
        }

        try { Console.OutputEncoding = Encoding.UTF8; } catch { }
        appDir = AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\');
        rootDir = Path.GetDirectoryName(appDir);
        srcDir = Path.Combine(appDir, "src");
        distDir = Path.Combine(appDir, "dist");
        publishDir = Path.Combine(srcDir, "gui-winui3", "bin", "Release", "net10.0-windows10.0.26100.0", "win-x64", "publish");
        try { Console.Title = "PixelForge app build"; } catch { }

        Console.WriteLine("PixelForge Desktop app folder: " + appDir);

        string distExe = Path.Combine(distDir, "PixelForge.exe");
        if (checkMode)
        {
            if (!File.Exists(distExe))
            {
                Console.WriteLine("APP_BUILD_CHECK_FAILED: app\\dist\\PixelForge.exe is missing. Run app\\Build.exe.");
                return 1;
            }
            Console.WriteLine("Desktop app binary: " + distExe);
            Console.WriteLine("APP_BUILD_CHECK_OK");
            return 0;
        }

        try
        {
            bool needBuild = !File.Exists(distExe) || (!buildOnly && !noLaunch) || buildOnly;
            if (buildOnly && !File.Exists(distExe)) needBuild = true;
            if (buildOnly && File.Exists(distExe))
            {
                Console.WriteLine("Rebuilding desktop app...");
            }
            if (needBuild) BuildDesktopApp();
            if (!buildOnly && !noLaunch)
            {
                if (!File.Exists(distExe)) throw new Exception("Build finished but app\\dist\\PixelForge.exe is missing.");
                ProcessStartInfo info = new ProcessStartInfo();
                info.FileName = distExe;
                info.WorkingDirectory = distDir;
                info.UseShellExecute = true;
                Process.Start(info);
                Console.WriteLine("PixelForge Desktop launched.");
            }
            return 0;
        }
        catch (Exception error)
        {
            Console.WriteLine();
            Console.WriteLine("App build error: " + error.Message);
            Console.WriteLine("Press Enter to close.");
            Console.ReadLine();
            return 1;
        }
    }

    private static void BuildDesktopApp()
    {
        if (!File.Exists(Path.Combine(srcDir, "build.bat"))) throw new Exception("app\\src\\build.bat was not found.");

        string dotnetDir = FindDotnetDir();
        if (dotnetDir == null) throw new Exception("The .NET 10 SDK was not found. Install it or set PIXELFORGE_DOTNET to its folder.");
        string dotnetExe = Path.Combine(dotnetDir, "dotnet.exe");
        if (!File.Exists(dotnetExe)) throw new Exception("dotnet.exe was not found in " + dotnetDir);

        StopRunningDesktop(distDir);

        Console.WriteLine("Building PixelForge Desktop with " + dotnetExe + " ...");
        ProcessStartInfo info = new ProcessStartInfo();
        info.FileName = "cmd.exe";
        info.Arguments = "/c build.bat";
        info.WorkingDirectory = srcDir;
        info.UseShellExecute = false;
        string path = Environment.GetEnvironmentVariable("PATH") ?? "";
        info.EnvironmentVariables["PATH"] = dotnetDir + ";" + path;
        info.EnvironmentVariables["DOTNET_CLI_HOME"] = dotnetDir;
        info.EnvironmentVariables["DOTNET_CLI_TELEMETRY_OPTOUT"] = "1";
        info.EnvironmentVariables["DOTNET_NOLOGO"] = "1";
        Process process = Process.Start(info);
        process.WaitForExit();
        if (process.ExitCode != 0) throw new Exception("build.bat exited with code " + process.ExitCode + ".");

        string builtExe = Path.Combine(publishDir, "PixelForge.exe");
        if (!File.Exists(builtExe)) throw new Exception("The publish folder does not contain PixelForge.exe: " + publishDir);

        Console.WriteLine("Copying publish output to app\\dist ...");
        if (Directory.Exists(distDir)) Directory.Delete(distDir, true);
        CopyDirectory(publishDir, distDir);
        string finalExe = Path.Combine(distDir, "PixelForge.exe");
        if (!File.Exists(finalExe)) throw new Exception("Copy finished but app\\dist\\PixelForge.exe is missing.");
        Console.WriteLine("Built: " + finalExe);
    }

    private static string FindDotnetDir()
    {
        string env = Environment.GetEnvironmentVariable("PIXELFORGE_DOTNET");
        string profile = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
        string programFiles = Environment.GetEnvironmentVariable("ProgramFiles");
        string[] candidates = new string[]
        {
            env,
            profile == null ? null : Path.Combine(profile, ".dotnet"),
            programFiles == null ? null : Path.Combine(programFiles, "dotnet")
        };
        foreach (string candidate in candidates)
        {
            if (!string.IsNullOrWhiteSpace(candidate) && File.Exists(Path.Combine(candidate, "dotnet.exe")) && Directory.Exists(Path.Combine(candidate, "sdk"))) return candidate;
        }
        string path = Environment.GetEnvironmentVariable("PATH") ?? "";
        foreach (string part in path.Split(';'))
        {
            string dir = part.Trim();
            if (dir.Length > 0 && File.Exists(Path.Combine(dir, "dotnet.exe")) && Directory.Exists(Path.Combine(dir, "sdk"))) return dir;
        }
        return null;
    }

    private static void StopRunningDesktop(string directory)
    {
        try
        {
            foreach (Process process in Process.GetProcessesByName("PixelForge"))
            {
                try
                {
                    if (process.MainModule != null && process.MainModule.FileName.StartsWith(directory, StringComparison.OrdinalIgnoreCase))
                    {
                        process.Kill();
                        process.WaitForExit(4000);
                    }
                }
                catch { }
            }
        }
        catch { }
    }

    private static void CopyDirectory(string source, string destination)
    {
        Directory.CreateDirectory(destination);
        foreach (string file in Directory.GetFiles(source))
        {
            File.Copy(file, Path.Combine(destination, Path.GetFileName(file)), true);
        }
        foreach (string directory in Directory.GetDirectories(source))
        {
            CopyDirectory(directory, Path.Combine(destination, Path.GetFileName(directory)));
        }
    }
}
