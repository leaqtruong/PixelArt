using PixelForge.Harness.Core;

namespace PixelForge.Harness.Core.Workspace;

public enum WorkspaceTrustDecision
{
    Approve,
    Deny,
}

public sealed record WorkspaceTrustResponse(
    TrustRequestId RequestId,
    WorkspaceIdentity Workspace,
    string DisplayedIdentityHash,
    WorkspaceTrustDecision Decision);
