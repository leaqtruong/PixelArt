using PixelForge.Harness.Core;
using PixelForgeBackend.Conversation;

namespace PixelForgeBackend.Harness;

public sealed class AgentReplyPolicy : IAgentReplyPolicy
{
    private readonly IMetadataPolicy _metadata;

    public AgentReplyPolicy(IMetadataPolicy metadata)
    {
        _metadata = metadata ?? throw new ArgumentNullException(nameof(metadata));
    }

    public ValueTask<AgentReplyPresentation> PrepareAsync(
        AgentRun run,
        string rawText,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(run);
        ArgumentNullException.ThrowIfNull(rawText);
        cancellationToken.ThrowIfCancellationRequested();

        var visible = _metadata.VisibleText(rawText);
        return ValueTask.FromResult(new AgentReplyPresentation(visible));
    }
}
