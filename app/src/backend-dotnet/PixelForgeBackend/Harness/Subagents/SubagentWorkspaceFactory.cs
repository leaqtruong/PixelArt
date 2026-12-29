using System.Text.Json;
using PixelForge.Harness.Core;
using PixelForge.Harness.Core.Policy;
using PixelForge.Harness.Persistence.Subagents;
using PixelForge.Protocol.Subagents;
using PixelForgeBackend.Harness.Broker;
using PixelForgeBackend.Harness.Workspace;

using PixelForge.Protocol.Harness;
namespace PixelForgeBackend.Harness.Subagents;

public sealed record PreparedSubagentWorkspace(string Root, PolicySnapshot Policy, string? ManifestJson);

public interface ISubagentWorkspaceFactory
{
    Task<PreparedSubagentWorkspace> CreateAsync(AgentRun parent, string parentRoot, PolicySnapshot parentPolicy,
        string agentId, SubagentRole role, CancellationToken ct);
}

public sealed class SubagentWorkspaceFactory(IToolGatewayFactory gateways, WorkspaceTrustService workspaces,
    string stateDirectory, SqliteSubagentWorkspaceAllocationStore allocations) : ISubagentWorkspaceFactory
{
    public async Task<PreparedSubagentWorkspace> CreateAsync(AgentRun parent, string parentRoot, PolicySnapshot parentPolicy,
        string agentId, SubagentRole role, CancellationToken ct)
    {
        if (role == SubagentRole.Review) return new(parentRoot, parentPolicy, null);
        if (role != SubagentRole.Coding || parent.Preset == AgentPermissionPreset.Plan)
            throw new SubagentConfigurationException("subagent_role_denied");
        var reservation = await allocations.ReserveAsync(parent.RunId, agentId, ct).ConfigureAwait(false);
        PixelForge.Broker.Subagents.Workspaces.SubagentWorkspaceManifest manifest;
        try
        {
            manifest = await gateways.ProvisionSubagentWorkspaceAsync(parent.RunId, agentId, stateDirectory, ct,
                PolicySnapshotMapper.ToWire(parentPolicy), new AllocationObserver(reservation, allocations)).ConfigureAwait(false);
        }
        catch (PixelForge.Broker.Subagents.Workspaces.SubagentWorkspaceException error) when (error.NoWorkspaceAllocated)
        {
            // The Broker proved that no filesystem allocation started. Remove only
            // this unchanged reservation; failure to do so must remain uncertain.
            await allocations.ReleaseUnallocatedAsync(reservation, ct).ConfigureAwait(false);
            throw new SubagentControlRejectedException(error.Code);
        }
        if (!string.Equals(parentRoot, manifest.Snapshot.ParentRoot, StringComparison.OrdinalIgnoreCase)
            || manifest.Snapshot.ParentRunId != parent.RunId.Value || manifest.AgentId != agentId)
            throw new SubagentConfigurationException("subagent_workspace_invalid");
        // Registration stores encrypted identity only. It does not grant global trust;
        // the child derives authority from the parent through the Broker binding.
        var registration = await workspaces.EnsureTrustRequestAsync(manifest.WorkspaceRoot, ct).ConfigureAwait(false);
        var policy = PolicySnapshotCanonicalizer.Create(parentPolicy.Version, parentPolicy.Preset,
            registration.Workspace, parentPolicy.OrderedRules, parentPolicy.CreatedAt);
        return new(manifest.WorkspaceRoot, policy, JsonSerializer.Serialize(manifest));
    }

    private sealed class AllocationObserver(SubagentWorkspaceAllocation reservation, SqliteSubagentWorkspaceAllocationStore store)
        : ISubagentWorkspaceAllocationObserver
    {
        public SubagentWorkspaceAllocation Reservation => reservation;
        public Task RecordAsync(SubagentWorkspaceAllocation evidence, CancellationToken cancellationToken)
        {
            if (evidence.RootRunId != reservation.RootRunId || evidence.AgentId != reservation.AgentId || evidence.SnapshotId != reservation.SnapshotId)
                throw new SubagentConfigurationException("subagent_allocation_invalid");
            return store.RecordAsync(evidence, cancellationToken);
        }
    }
}
