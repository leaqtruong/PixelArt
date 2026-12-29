using System.Text.Json.Nodes;
using PixelForge.Harness.Core;
using PixelForge.Harness.Core.Policy;

namespace PixelForgeBackend.Harness.Broker;

/// <summary>
/// The factory seam the Host reaches the execution authority through. The
/// in-process factory (<see cref="InProcessToolGatewayFactory"/>) exposes the
/// member surface call sites need without knowing the implementation.
/// </summary>
public interface IToolGatewayFactory : IAsyncDisposable
{
    bool IsConfigured { get; }

    Task ReclaimSubagentWorkspaceAsync(PixelForge.Protocol.Subagents.SubagentCollectionSource source, CancellationToken ct) =>
        Task.FromException(new ToolTransportException("subagent_cleanup_unavailable"));

    Task<PixelForge.Protocol.Subagents.SubagentApplyInspection> InspectSubagentApplyAsync(ToolProposal proposal,
        PixelForge.Protocol.Subagents.SubagentChangeSet changes, PixelForge.Protocol.Subagents.SubagentApplyJournalState journal,
        CancellationToken ct) => Task.FromException<PixelForge.Protocol.Subagents.SubagentApplyInspection>(
            new ToolTransportException("subagent_inspection_unavailable"));

    Task<ToolProposalDecision> EvaluateSubagentApplyAsync(ToolProposal proposal,
        PixelForge.Protocol.Subagents.SubagentChangeSet changes, CancellationToken ct) =>
        Task.FromException<ToolProposalDecision>(new ToolTransportException("subagent_apply_unavailable"));

    Task<PixelForge.Protocol.Subagents.SubagentApplyOutcome> ApplySubagentChangesAsync(ToolProposal proposal,
        PixelForge.Protocol.Subagents.SubagentChangeSet changes, string canonicalIntentToken, long? gatewayGeneration,
        PixelForge.Protocol.Subagents.ISubagentApplyJournal journal, CancellationToken ct) =>
        Task.FromException<PixelForge.Protocol.Subagents.SubagentApplyOutcome>(new ToolTransportException("subagent_apply_unavailable"));

    Task<PixelForge.Broker.Subagents.Workspaces.SubagentWorkspaceManifest> ProvisionSubagentWorkspaceAsync(
        RunId parentRunId, string agentId, string stateDirectory, CancellationToken cancellationToken,
        PixelForge.Protocol.Harness.BrokerPolicySnapshotWire? parentCeiling = null,
        PixelForge.Protocol.Subagents.ISubagentWorkspaceAllocationObserver? observer = null) =>
        Task.FromException<PixelForge.Broker.Subagents.Workspaces.SubagentWorkspaceManifest>(
            new InvalidOperationException("subagent_workspace_unavailable"));

    Task ReclaimSubagentAllocationAsync(PixelForge.Protocol.Subagents.SubagentWorkspaceAllocation evidence,
        string stateDirectory, CancellationToken ct) =>
        Task.FromException(new ToolTransportException("subagent_cleanup_unavailable"));

    Task<PixelForge.Protocol.Subagents.SubagentChangeSet> CollectSubagentChangesAsync(
        PixelForge.Protocol.Subagents.SubagentCollectionSource source, long resultVersion,
        IReadOnlyDictionary<string, string> appliedBaseHashes, CancellationToken ct) =>
        Task.FromException<PixelForge.Protocol.Subagents.SubagentChangeSet>(
            new PixelForge.Protocol.AgentProtocolException("subagent_collection_unavailable"));

    Task BindDelegationAsync(RunId parentRunId, RunId childRunId,
        PixelForge.Protocol.Subagents.SubagentRole role, CancellationToken cancellationToken) =>
        Task.FromException(new InvalidOperationException("subagent_delegation_unavailable"));

    Task BindDelegationAsync(RunId parentRunId, RunId childRunId,
        PixelForge.Protocol.Subagents.SubagentRole role,
        PixelForge.Protocol.Subagents.SubagentParentPolicyIdentity expectedParentPolicy, CancellationToken cancellationToken,
        PixelForge.Protocol.Harness.BrokerPolicySnapshotWire? parentCeiling = null) =>
        Task.FromException(new InvalidOperationException("subagent_delegation_unavailable"));

    /// <summary>Binds a detached child (ADR 0045), which may outlive a normal close of its parent's lease.</summary>
    Task BindDetachedDelegationAsync(RunId parentRunId, RunId childRunId,
        PixelForge.Protocol.Subagents.SubagentRole role,
        PixelForge.Protocol.Subagents.SubagentParentPolicyIdentity expectedParentPolicy,
        PixelForge.Protocol.Harness.BrokerPolicySnapshotWire parentCeiling, CancellationToken cancellationToken) =>
        Task.FromException(new InvalidOperationException("subagent_delegation_unavailable"));

    /// <summary>Retains the live parent's snapshot so a detached child can still bind after the parent closes.</summary>
    Task RetainDetachedParentAsync(RunId parentRunId, CancellationToken cancellationToken) =>
        Task.FromException(new InvalidOperationException("subagent_delegation_unavailable"));

    /// <summary>
    /// Opens (or reuses) the run's gateway against the authority. The runtime
    /// open is awaited, so cancellation of the creating run propagates instead
    /// of parking a thread-pool thread on the 10s envelope.
    /// </summary>
    Task<IToolGateway> CreateAsync(
        string workspaceRoot,
        PolicySnapshot policySnapshot,
        RunId runId,
        string? agentSessionId,
        CancellationToken cancellationToken);

    Task<JsonObject> ListSessionTasksAsync(
        string runId,
        PixelForge.Protocol.SessionTaskRequest request,
        CancellationToken cancellationToken);

    /// <summary>
    /// Reads the run workspace's bounded, read-only repository facts for prompt
    /// context. Context, not evidence: a missing gateway or a failed probe answers
    /// null, and the prompt omits the snapshot instead of failing.
    /// </summary>
    Task<PixelForge.Broker.Tools.Git.WorkspaceGitSnapshot?> WorkspaceGitSnapshotAsync(
        string runId,
        CancellationToken cancellationToken) =>
        Task.FromResult<PixelForge.Broker.Tools.Git.WorkspaceGitSnapshot?>(null);

    /// <summary>
    /// Reads one pending approval without consuming it or issuing a token. The Host checks <c>Known</c> before it
    /// commits an allow, and refuses allow_always unless <c>Rememberable</c>. The default answers unknown, so an
    /// authority that cannot answer fails closed.
    /// </summary>
    Task<BrokerApprovalProbe> ProbeApprovalAsync(string runId, string hostApprovalId, CancellationToken cancellationToken) =>
        Task.FromResult(BrokerApprovalProbe.Unknown);

    /// <summary>
    /// Resolves a pending approval on the authority. The remember plan the Broker built for that approval comes
    /// from the same consuming call that issues the one-time token, and is null when nothing was authorized.
    /// </summary>
    Task<(bool Authorized, string? AuthorizationToken, PixelForge.Broker.Policy.ApprovalRememberPlan? RememberPlan)> RespondApprovalAsync(
        string runId,
        string hostApprovalId,
        string command,
        CancellationToken cancellationToken);

    Task<bool> RevokeSessionGrantsAsync(string sessionId, CancellationToken cancellationToken);

    /// <summary>
    /// Closes one Agent session on the authority: its run leases and pending
    /// approvals are dropped, and the execution service stops terminal tasks
    /// and clears approvals, todos and output spools.
    /// Idempotent; a session the authority never opened is a no-op.
    /// </summary>
    Task CloseSessionAsync(string sessionId, CancellationToken cancellationToken);

    /// <summary>
    /// Drops the run's Host-side state and closes its authority run lease.
    /// The close is awaited so teardown orders deterministically; it stays
    /// best effort (an authority that already closed the run is not an error).
    /// </summary>
    Task CloseRunAsync(string runId);
}
