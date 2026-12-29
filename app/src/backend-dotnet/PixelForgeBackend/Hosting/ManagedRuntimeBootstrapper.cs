using System.Diagnostics;
using Microsoft.Extensions.Configuration;
using PixelForge.Hosting;
using PixelForge.Protocol.Harness;

namespace PixelForgeBackend.Hosting;

// Managed runtime bootstrap BEFORE DI: resolve paths, check any fixed-port
// conflict, acquire single instance and generate credentials. Descriptor
// publication waits until Kestrel reports its actual bound address. Moved from
// Program.cs so startup order is unchanged. The execution authority itself is
// composed in DI (InProcessExecutionAuthority); this bootstrap no longer starts
// or owns any child process.
internal sealed record ManagedRuntimeBootstrap(
    string? PublicBearer,
    RuntimeDescriptorWriter DescriptorWriter,
    PublicHostSingleInstance SingleInstance);

internal sealed class HostStartupException : Exception
{
    public int ExitCode { get; }

    public HostStartupException(string message, int exitCode) : base(message)
    {
        ExitCode = exitCode;
    }
}

internal static class ManagedRuntimeBootstrapper
{
    // Web tool configuration is defined once and shared: the in-process
    // execution authority receives it through the environment and parses it
    // with the Broker child's rules.
    public const string BrokerWebSearchEndpoint = "https://www.bing.com/search";

    internal static async Task<ManagedRuntimeBootstrap> StartAsync(IConfiguration configuration, string projectRoot)
    {
        string? managedPublicBearer = null;

        var configDataRoot = configuration["PIXELFORGE_DATA_ROOT"] ?? Environment.GetEnvironmentVariable("PIXELFORGE_DATA_ROOT");
        var configLogRoot = configuration["PIXELFORGE_LOG_ROOT"] ?? Environment.GetEnvironmentVariable("PIXELFORGE_LOG_ROOT");
        // Resolve descriptor path via hosting options
        var descriptorPath = PixelForge.Hosting.PublicHostRuntimeOptions.ResolveDescriptorPath(configDataRoot, configLogRoot, projectRoot);
        var managedDescriptorWriter = new PixelForge.Hosting.RuntimeDescriptorWriter(descriptorPath);

        // The managed launcher passes --urls. Port zero asks Kestrel to bind an
        // available loopback port; fixed user configuration keeps its explicit
        // conflict check and port guard.
        var bindUrl = configuration["PixelForgeBackend:BindUrl"]
            ?? configuration["urls"]
            ?? PixelForge.Hosting.PublicHostRuntimeOptions.DefaultBindUrl;
        var publicPort = Uri.TryCreate(bindUrl, UriKind.Absolute, out var bindUri)
            ? bindUri.Port
            : 0;

        // Fixed ports fail with a stable code when already held. Port zero is
        // reserved by Kestrel at startup and has no pre-bind conflict to probe.
        if (publicPort > 0 && IsPortOccupied(publicPort) && managedDescriptorWriter.IsStale())
        {
            throw new HostStartupException("{\"error_code\":\"public_host_port_conflict\"}", 2);
        }

        // The single instance is the shared data root and log root, not only the
        // port: a host on another port would publish its runtime descriptor over
        // the same data root, and a host with another data root would host its
        // in-process execution session under the same log root. Both roots are
        // claimed before the descriptor is published and held for the host
        // lifetime. A held lock fails closed; only a namespace this account
        // cannot create falls back to Local.
        var effectiveDataRoot = string.IsNullOrWhiteSpace(configDataRoot)
            ? PublicHostRuntimeOptions.GetDefaultBusinessRoot(projectRoot)
            : configDataRoot;
        var managedLogRoot = PublicHostRuntimeOptions.ResolveLogRoot(projectRoot, configLogRoot);
        var managedSingleInstance = publicPort == 0
            ? PixelForge.Hosting.PublicHostSingleInstance.AcquireForDataAndLogRoot(effectiveDataRoot, managedLogRoot)
            : PixelForge.Hosting.PublicHostSingleInstance.AcquireForPortAndDataRoot(publicPort, effectiveDataRoot, managedLogRoot);
        if (!managedSingleInstance.IsAcquired)
        {
            await managedSingleInstance.DisposeAsync().ConfigureAwait(false);
            throw new HostStartupException("{\"error_code\":\"public_host_already_running\"}", 3);
        }

        managedPublicBearer = configuration["PIXELFORGE_DESKTOP_TOKEN"] ?? Environment.GetEnvironmentVariable("PIXELFORGE_DESKTOP_TOKEN");
        if (string.IsNullOrWhiteSpace(managedPublicBearer))
        {
            managedPublicBearer = PixelForge.Hosting.PublicHostRuntimeOptions.GenerateBearerToken();
            Environment.SetEnvironmentVariable("PIXELFORGE_DESKTOP_TOKEN", managedPublicBearer);
            configuration["PIXELFORGE_DESKTOP_TOKEN"] = managedPublicBearer;
            configuration["PixelForgeBackend:DesktopToken"] = managedPublicBearer;
        }
        Environment.SetEnvironmentVariable("PIXELFORGE_LOG_ROOT", managedLogRoot);
        configuration["PIXELFORGE_LOG_ROOT"] = managedLogRoot;

        // Web tool configuration is defined once and shared: the Host's
        // in-process execution authority reads these variables at composition
        // time. Whether a web call needs approval is the permission policy's
        // decision, not a variable's.
        Environment.SetEnvironmentVariable("PIXELFORGE_BROKER_WEB_ENABLED", "true");
        Environment.SetEnvironmentVariable("PIXELFORGE_BROKER_WEB_SEARCH_ENDPOINT", BrokerWebSearchEndpoint);

        return new ManagedRuntimeBootstrap(
            managedPublicBearer,
            managedDescriptorWriter,
            managedSingleInstance);
    }

    internal static async Task<bool> PublishDescriptorAsync(
        ManagedRuntimeBootstrap bootstrap,
        Uri boundAddress,
        CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(bootstrap);
        ArgumentNullException.ThrowIfNull(boundAddress);
        if (!boundAddress.IsLoopback
            || boundAddress.Scheme != Uri.UriSchemeHttp
            || boundAddress.Port is < 1024 or > 65535)
        {
            throw new InvalidOperationException("public_host_bound_address_invalid");
        }

        var proc = Process.GetCurrentProcess();
        var descriptor = new RuntimeDescriptor(
            RuntimeDescriptor.CurrentProtocolVersion,
            new UriBuilder(boundAddress) { Path = "/", Query = string.Empty, Fragment = string.Empty }.Uri.AbsoluteUri,
            bootstrap.PublicBearer ?? throw new InvalidOperationException("managed_public_bearer_missing"),
            proc.Id,
            proc.StartTime.ToUniversalTime().ToString("O"),
            PixelForge.Hosting.PublicHostRuntimeOptions.GenerateNonce(),
            DateTimeOffset.UtcNow.ToString("O"));
        return await bootstrap.DescriptorWriter
            .TryWriteIfUnclaimedAsync(descriptor, cancellationToken)
            .ConfigureAwait(false);
    }

    private static bool IsPortOccupied(int port)
        => PixelForge.Hosting.PortProbe.IsLoopbackPortOccupied(port);
}
