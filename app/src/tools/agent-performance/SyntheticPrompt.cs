using System.Diagnostics.Metrics;
using PixelForge.Harness.Core;
using PixelForge.Harness.Core.Context;
using PixelForge.Harness.Core.Diagnostics;
using PixelForge.Harness.Core.Prompting;
using PixelForge.Protocol;

// The probe never loads user instructions, settings, credentials or recorded history.
sealed class SyntheticPrompt : ISystemPromptContextProvider
{
    public Task<SystemPromptContext> BuildAsync(AgentRun run, ModelContextSnapshot snapshot, CancellationToken token)
    {
        token.ThrowIfCancellationRequested();
        var definition = AgentToolDefinitionCatalog.Find("read", "1.0.0")!;
        var capability = new PromptCapability(definition.ToolId, definition.ToolVersion, definition.Description, definition.Scope,
            AgentToolDefinitionCatalog.CanonicalSchemaJson(definition.InputSchema),
            AgentToolDefinitionCatalog.ComputeSchemaDigest(definition.InputSchema), null, "enabled");
        return Task.FromResult(new SystemPromptContext(SystemPromptContext.PromptContextSchemaVersion, "pixelforge", "standard",
            new PromptEnvironment("synthetic-model", "windows", "en-US", "UTC", "2026-10-21", "synthetic"), [], [capability],
            // Runtime state changes now and then, not on every step (receipt-only changes are
            // not resent). Every ten retained entries is about every five steps, so a sample
            // replaces a snapshot that stayed current across several steps: the case that
            // must keep the provider's cached prefix intact.
            new PromptRuntimeContext([new PromptReference("benchmark_state", "synthetic observations",
                "Retained entries (tens): " + snapshot.Entries.Count / 10)])));
    }
}

sealed class ProbeMetrics : IDisposable
{
    private readonly MeterListener _listener = new();
    public ProbeMetrics(Timings stats)
    {
        _listener.InstrumentPublished = (instrument, owner) =>
        {
            if (instrument.Meter.Name == HarnessPerformance.MeterName) owner.EnableMeasurementEvents(instrument);
        };
        _listener.SetMeasurementEventCallback<double>((instrument, value, tags, _) =>
        {
            if (instrument.Name == "ru.agent.phase.duration") stats.Add("phase." + tags[0].Value, value);
        });
        _listener.SetMeasurementEventCallback<long>((instrument, value, tags, _) =>
        {
            if (instrument.Name == "ru.agent.context.cache.lookups") stats.Add("cache." + tags[0].Value, value);
            if (instrument.Name == "ru.agent.context.projection.lookups") stats.Add("projection." + tags[0].Value, value);
        });
        _listener.Start();
    }
    public void Dispose() => _listener.Dispose();
}
