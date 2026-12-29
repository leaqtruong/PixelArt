using System.Text.Json.Nodes;
using PixelForge.Broker.Configuration;
using PixelForge.Broker.Policy;
using PixelForge.Broker.Tools;
using PixelForge.Protocol;
using Xunit;

namespace PixelForge.Broker.Tests;

public sealed class ToolAcceptanceMatrixTests
{
    [Fact]
    public void Runtime_catalog_binds_every_available_canonical_definition()
    {
        var executors = ToolBindingRegistryTests.ExecutableStubs();
        var options = new WebOptions();

        var bindings = new ToolCatalog(executors, options).Registry.List();

        foreach (var binding in bindings)
        {
            var definition = AgentToolDefinitionCatalog.Find(
                binding.Manifest.Id,
                binding.Manifest.Version);
            Assert.NotNull(definition);
            Assert.Equal(
                AgentToolDefinitionCatalog.ComputeSchemaDigest(definition.InputSchema),
                AgentToolDefinitionCatalog.ComputeSchemaDigest(binding.Manifest.InputSchema));
            Assert.True(binding.ModelEnabled);
        }

        var expectedIds = AgentToolDefinitionCatalog.Get()
            // ask_user is Host-intercepted and deliberately has no Broker binding;
            // the Broker's execution surface is all non-intercepted definitions.
            .Where(definition => PixelForge.Protocol.Tools.AgentToolDescriptorTable.Find(definition.ToolId)!.IsBrokerBound)
            .Select(definition => definition.ToolId)
            .OrderBy(id => id, StringComparer.Ordinal);
        Assert.Equal(expectedIds, bindings.Select(binding => binding.Manifest.Id));
    }

    [Fact]
    public void Model_contracts_are_exactly_the_model_enabled_canonical_definitions()
    {
        var catalog = new ToolCatalog(ToolBindingRegistryTests.ExecutableStubs(), new WebOptions());

        // The retired model-contract projection mirrored the canonical catalog; the live invariant
        // is that every broker-bound canonical definition is advertised to the Agent model and
        // nothing Host-intercepted leaks into that model surface.
        var expected = AgentToolDefinitionCatalog.Get()
            .Where(definition => PixelForge.Protocol.Tools.AgentToolDescriptorTable.Find(definition.ToolId)!.IsBrokerBound)
            .Select(definition => definition.ToolId)
            .OrderBy(id => id, StringComparer.Ordinal);
        var advertised = catalog.Registry.ModelCapabilities(CapabilityProfile.Agent)
            .Where(binding => binding.ModelEnabled)
            .Select(binding => binding.Manifest.Id);

        Assert.Equal(expected, advertised);
    }

    private static ValueTask<ToolExecutionOutcome> Succeeded(
        ToolExecutionContext context,
        JsonObject arguments,
        CancellationToken cancellationToken) =>
        ValueTask.FromResult(ToolExecutionOutcome.Succeeded(
            new JsonObject(),
            ToolVerificationStates.NotRequired,
            "completed"));
}
