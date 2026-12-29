using PixelForge.Client;

namespace PixelForgeApp.Services;

public sealed record AgentContextEstimateEventArgs(string RunId, string SessionId, AgentUsageEstimateModel Estimate);
