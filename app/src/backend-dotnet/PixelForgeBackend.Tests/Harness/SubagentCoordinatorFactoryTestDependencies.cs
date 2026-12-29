using PixelForge.Harness.Core;
using PixelForge.Harness.Core.Subagents;
using PixelForge.Harness.Persistence;
using PixelForge.Harness.Persistence.Subagents;
using PixelForgeBackend.Harness;
using PixelForgeBackend.Harness.Broker;
using PixelForgeBackend.Harness.Subagents;

namespace PixelForgeBackend.Tests.Harness;

/// <summary>A clock frozen at one instant, for tests whose attempts were admitted at a fixture timestamp.</summary>
internal sealed class FixedTestClock(DateTimeOffset now) : ITimeProvider
{
    public DateTimeOffset UtcNow { get; } = now;
}

internal sealed record SubagentCoordinatorFactoryTestDependencies(
    SubagentRuntimeBinder Binder,
    IAgentFamilyBudget FamilyBudget,
    ISubagentInbox Inbox)
{
    public static SubagentCoordinatorFactoryTestDependencies Create(
        BackendHarnessTestFixture fixture,
        IToolGatewayFactory gateways,
        SqliteSubagentStore? store = null,
        ITimeProvider? budgetTime = null)
    {
        store ??= new SqliteSubagentStore(fixture.Options, fixture.PayloadStore);
        return new(
            new SubagentRuntimeBinder(fixture.EventStore, store,
                new SqliteSubagentScopeStore(fixture.Options, new WorkspaceJournalProtector(fixture.KeyStore)), gateways),
            new SubagentFamilyBudget(fixture.EventStore, store,
                new SqliteSubagentBudgetStore(fixture.Options), budgetTime ?? new SystemTimeProvider()),
            store);
    }
}
