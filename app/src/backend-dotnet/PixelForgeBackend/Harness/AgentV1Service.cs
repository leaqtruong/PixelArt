using PixelForge.Harness.Core;
using PixelForge.Harness.Core.Approval;
using PixelForge.Harness.Core.Persistence;
using PixelForge.Harness.Core.Policy;
using PixelForge.Protocol.Harness;
using PixelForge.Runtime.Adapters.Models;

namespace PixelForgeBackend.Harness;

public sealed record AgentServiceResult(int StatusCode, object? Body);

/// <summary>
/// Stable pure projections retained for the SSE writer and deterministic tests.
/// HTTP endpoints resolve the resource services directly.
/// </summary>
public static class AgentV1Service
{
    public static bool IsVisionModel(string? model) => ModelImage.IsVisionModel(model);

    public static string MapHistoryWaitKind(HistoryWaitKind? kind) => AgentV1Shared.MapHistoryWaitKind(kind);

    public static string MapRunState(HarnessRunStatus status) => AgentV1Shared.MapRunState(status);

    internal static string MapRunState(HarnessRunStatus status, bool isWaitingInput) =>
        AgentV1Shared.MapRunState(status, isWaitingInput);
}
