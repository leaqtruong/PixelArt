using PixelForge.Protocol;
using PixelForge.Runtime.Model;
using Xunit;

namespace PixelForge.Runtime.Model.Tests;

/// <summary>
/// The model generation bound and the provider stream assemblers all enforce one outer
/// tool-call argument bound, so that bound comes from Protocol instead of a private copy
/// that can drift from the payload store and the JSON schemas.
/// </summary>
public sealed class ToolArgumentLimitParityTests
{
    [Fact]
    public void Generation_argument_bound_is_the_protocol_tool_argument_bound()
    {
        Assert.Equal(AgentToolArgumentLimits.MaximumArgumentBytes, ModelGenerationBounds.MaxToolArgumentsBytes);
    }
}
