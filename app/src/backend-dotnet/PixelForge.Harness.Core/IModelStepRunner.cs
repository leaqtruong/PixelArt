using PixelForge.Harness.Core.Prompting;

namespace PixelForge.Harness.Core;

public interface IModelStepRunner
{
    Task<ModelStepResult> RunStepAsync(
        ModelStepRequest request,
        Func<AssistantDelta, ValueTask> publishDelta,
        CancellationToken cancellationToken);
}

public interface IProviderBackedModelStepRunner : IModelStepRunner
{
}
