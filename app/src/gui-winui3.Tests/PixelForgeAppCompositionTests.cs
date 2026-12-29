using PixelForgeApp.Services;
using Xunit;

namespace PixelForgeApp.Tests;

public sealed class PixelForgeAppCompositionTests
{
    [Fact]
    public async Task Harness_composition_returns_external_session_without_starting_children()
    {
        var provider = new FakePixelForgeBackendSessionProvider(
            BackendSession.FromLoopback(18001, "secret"));
        var composition = PixelForgeAppComposition.ForHarness(provider, "events.jsonl");

        var session = await composition.BackendProvider.StartAsync(
            "D:/LLM",
            CancellationToken.None);

        Assert.NotNull(session);
        Assert.Equal(18001, session!.HttpBaseUri.Port);
        Assert.Equal(0, provider.StartManagedBackendCalls);
    }

    [Fact]
    public void Harness_composition_exposes_safe_events()
    {
        var provider = new FakePixelForgeBackendSessionProvider(
            BackendSession.FromLoopback(18001, "secret"));
        using var composition = PixelForgeAppComposition.ForHarness(provider, "events.jsonl");

        Assert.NotNull(composition.HarnessEvents);
        Assert.True(composition.IsHarness);
    }

    private sealed class FakePixelForgeBackendSessionProvider : IPixelForgeBackendSessionProvider
    {
        private readonly BackendSession _session;

        public FakePixelForgeBackendSessionProvider(BackendSession session)
        {
            _session = session;
        }

        public int StartManagedBackendCalls { get; private set; }
        public string DisplayName => "fake";
        public BackendSession? Session => _session;
        public event EventHandler? BackendExited
        {
            add { }
            remove { }
        }

        public Task<BackendSession?> StartAsync(
            string projectRoot,
            CancellationToken cancellationToken)
        {
            return Task.FromResult<BackendSession?>(_session);
        }

        public void Dispose()
        {
        }
    }
}
