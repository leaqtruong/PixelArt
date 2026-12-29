using PixelForge.Harness.Core.Context;

namespace PixelForge.Harness.Core.Prompting;

public interface ISystemPromptContextProvider
{
    Task<SystemPromptContext> BuildAsync(
        AgentRun run,
        ModelContextSnapshot modelContext,
        CancellationToken cancellationToken);
}
