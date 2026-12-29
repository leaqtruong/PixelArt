using System;
using System.Collections.Generic;
using System.IO;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Threading.Tasks;

namespace PixelForgeApp.Services
{
    public sealed class PixelForgeSyncState
    {
        public string ApiBase { get; set; } = "http://127.0.0.1:4310";
        public string Token { get; set; } = "";
        public string UserEmail { get; set; } = "";
        public string UserName { get; set; } = "";
        public long DeviceId { get; set; }
        public string LastSyncUtc { get; set; } = "";

        // Account data stays in PostgreSQL and is refreshed from the API; only the device link is stored on this PC.
        [JsonIgnore] public int Credits { get; set; }
        [JsonIgnore] public string PlanName { get; set; } = "";
        [JsonIgnore] public int ConversationCount { get; set; }
        [JsonIgnore] public int WorkspaceCount { get; set; }
        [JsonIgnore] public int CredentialCount { get; set; }
        [JsonIgnore] public List<string> ConversationTitles { get; set; } = new();
    }

    public sealed class PixelForgeSyncResult
    {
        public bool Ok { get; init; }
        public string Message { get; init; } = "";
        public PixelForgeSyncState State { get; init; } = new();
    }

    /// <summary>
    /// Connects the PixelForge desktop client to the PixelForge web backend:
    /// email sign-in or one-time pairing code, then syncs credits, plan, preferences,
    /// provider credentials, conversations and workspaces.
    /// </summary>
    public sealed class PixelForgeSyncService
    {
        public static PixelForgeSyncService Instance { get; } = new();

        private static readonly JsonSerializerOptions JsonOptions = new() { PropertyNameCaseInsensitive = true };
        private readonly HttpClient _http = new() { Timeout = TimeSpan.FromSeconds(30) };
        private PixelForgeSyncState _state;

        public string WebSyncUrl => $"{_state.ApiBase.TrimEnd('/')}/sync.html";
        public bool IsConnected => !string.IsNullOrWhiteSpace(_state.Token);

        private PixelForgeSyncService()
        {
            _state = LoadState();
            if (string.IsNullOrWhiteSpace(_state.ApiBase))
            {
                var configured = Environment.GetEnvironmentVariable("PIXELFORGE_API_BASE");
                _state.ApiBase = string.IsNullOrWhiteSpace(configured) ? "http://127.0.0.1:4310" : configured.Trim();
            }
        }

        private static string ConfigDirectory => Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "PixelForge");

        private static string StatePath => Path.Combine(ConfigDirectory, "sync.json");

        public PixelForgeSyncResult Describe()
        {
            if (!IsConnected)
            {
                return new PixelForgeSyncResult
                {
                    Ok = false,
                    Message = "Not connected. Sign in with your PixelForge email and password, or enter a pairing code from the web Sync page.",
                    State = _state,
                };
            }
            return new PixelForgeSyncResult
            {
                Ok = true,
                Message = "Connected",
                State = _state,
            };
        }

        public async Task<PixelForgeSyncResult> SignInAsync(string email, string password)
        {
            if (string.IsNullOrWhiteSpace(email) || string.IsNullOrWhiteSpace(password))
            {
                return Fail("Enter your PixelForge email and password.");
            }
            try
            {
                var payload = new
                {
                    email = email.Trim(),
                    password,
                    deviceName = Environment.MachineName,
                    platform = "windows",
                };
                using var request = new HttpRequestMessage(HttpMethod.Post, $"{_state.ApiBase.TrimEnd('/')}/api/client/login")
                {
                    Content = new StringContent(JsonSerializer.Serialize(payload), Encoding.UTF8, "application/json"),
                };
                using var response = await _http.SendAsync(request);
                return await CompleteAuthAsync(response);
            }
            catch (Exception error)
            {
                return Fail($"Could not reach PixelForge at {_state.ApiBase}: {error.Message}");
            }
        }

        public async Task<PixelForgeSyncResult> PairAsync(string code)
        {
            var normalized = (code ?? string.Empty).Trim().ToUpperInvariant();
            if (normalized.Length < 8)
            {
                return Fail("Enter the pairing code shown on the PixelForge web Sync page (PF-XXXX-XXXX).");
            }
            try
            {
                var payload = new
                {
                    code = normalized,
                    deviceName = Environment.MachineName,
                    platform = "windows",
                };
                using var request = new HttpRequestMessage(HttpMethod.Post, $"{_state.ApiBase.TrimEnd('/')}/api/client/pair")
                {
                    Content = new StringContent(JsonSerializer.Serialize(payload), Encoding.UTF8, "application/json"),
                };
                using var response = await _http.SendAsync(request);
                return await CompleteAuthAsync(response);
            }
            catch (Exception error)
            {
                return Fail($"Could not reach PixelForge at {_state.ApiBase}: {error.Message}");
            }
        }

        public async Task<PixelForgeSyncResult> SyncAsync()
        {
            if (!IsConnected)
            {
                return Fail("Not connected. Sign in or pair this PC first.");
            }
            try
            {
                using var request = new HttpRequestMessage(HttpMethod.Get, $"{_state.ApiBase.TrimEnd('/')}/api/client/bootstrap");
                request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", _state.Token);
                using var response = await _http.SendAsync(request);
                var text = await response.Content.ReadAsStringAsync();
                if (!response.IsSuccessStatusCode)
                {
                    if ((int)response.StatusCode == 401)
                    {
                        _state.Token = "";
                        SaveState();
                        return Fail("This device link is no longer valid. Sign in or pair again from the web Sync page.");
                    }
                    return Fail(ExtractError(text) ?? $"Sync failed ({response.StatusCode}).");
                }

                using var document = JsonDocument.Parse(text);
                var root = document.RootElement;
                if (root.TryGetProperty("user", out var user))
                {
                    _state.UserEmail = GetString(user, "email");
                    _state.UserName = GetString(user, "displayName");
                }
                if (root.TryGetProperty("credits", out var credits) && credits.TryGetProperty("balance", out var balance) && balance.TryGetInt32(out var balanceValue))
                {
                    _state.Credits = balanceValue;
                }
                if (root.TryGetProperty("plan", out var plan) && plan.ValueKind == JsonValueKind.Object)
                {
                    _state.PlanName = GetString(plan, "name");
                }

                var titles = new List<string>();
                if (root.TryGetProperty("conversations", out var conversations) && conversations.ValueKind == JsonValueKind.Array)
                {
                    foreach (var conversation in conversations.EnumerateArray())
                    {
                        var title = GetString(conversation, "title");
                        if (!string.IsNullOrWhiteSpace(title)) titles.Add(title);
                    }
                }
                _state.ConversationTitles = titles;
                _state.ConversationCount = titles.Count;
                _state.WorkspaceCount = root.TryGetProperty("workspaces", out var workspaces) && workspaces.ValueKind == JsonValueKind.Array ? workspaces.GetArrayLength() : 0;
                _state.CredentialCount = root.TryGetProperty("providerCredentials", out var credentials) && credentials.ValueKind == JsonValueKind.Array ? credentials.GetArrayLength() : 0;
                _state.LastSyncUtc = DateTime.UtcNow.ToString("o");
                SaveState();

                await SendHeartbeatAsync();
                return new PixelForgeSyncResult { Ok = true, Message = "Synced", State = _state };
            }
            catch (Exception error)
            {
                return Fail($"Sync failed: {error.Message}");
            }
        }

        public async Task<PixelForgeSyncResult> PushConversationAsync(string title, string providerSlug, string modelKey, IReadOnlyList<(string Role, string Content)> messages)
        {
            if (!IsConnected) return Fail("Not connected. Sign in or pair this PC first.");
            try
            {
                using var create = AuthorizedRequest(HttpMethod.Post, "/api/client/conversations",
                    new { title, providerSlug, modelKey });
                using var created = await _http.SendAsync(create);
                var createdText = await created.Content.ReadAsStringAsync();
                if (!created.IsSuccessStatusCode) return Fail(ExtractError(createdText) ?? "Could not create the synced conversation.");
                using var doc = JsonDocument.Parse(createdText);
                var conversationId = doc.RootElement.GetProperty("conversation").GetProperty("id").GetInt64();
                foreach (var (role, content) in messages)
                {
                    using var add = AuthorizedRequest(HttpMethod.Post, $"/api/client/conversations/{conversationId}/messages",
                        new { role, content, modelKey });
                    using var added = await _http.SendAsync(add);
                    if (!added.IsSuccessStatusCode)
                    {
                        return Fail(ExtractError(await added.Content.ReadAsStringAsync()) ?? "Could not append the synced message.");
                    }
                }
                return await SyncAsync();
            }
            catch (Exception error)
            {
                return Fail($"Could not push the conversation: {error.Message}");
            }
        }

        private async Task<PixelForgeSyncResult> CompleteAuthAsync(HttpResponseMessage response)
        {
            var text = await response.Content.ReadAsStringAsync();
            if (!response.IsSuccessStatusCode)
            {
                return Fail(ExtractError(text) ?? $"PixelForge sign in failed ({response.StatusCode}).");
            }
            using var document = JsonDocument.Parse(text);
            var root = document.RootElement;
            var token = GetString(root, "token");
            if (string.IsNullOrWhiteSpace(token)) return Fail("PixelForge did not return a device token.");
            _state.Token = token;
            if (root.TryGetProperty("user", out var user))
            {
                _state.UserEmail = GetString(user, "email");
                _state.UserName = GetString(user, "displayName");
            }
            if (root.TryGetProperty("device", out var device) && device.TryGetProperty("id", out var deviceId) && deviceId.TryGetInt64(out var id))
            {
                _state.DeviceId = id;
            }
            SaveState();
            return await SyncAsync();
        }

        private HttpRequestMessage AuthorizedRequest(HttpMethod method, string path, object body)
        {
            var request = new HttpRequestMessage(method, $"{_state.ApiBase.TrimEnd('/')}{path}")
            {
                Content = new StringContent(JsonSerializer.Serialize(body), Encoding.UTF8, "application/json"),
            };
            request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", _state.Token);
            return request;
        }

        private async Task SendHeartbeatAsync()
        {
            try
            {
                using var heartbeat = AuthorizedRequest(HttpMethod.Post, "/api/client/heartbeat", new
                {
                    syncState = new
                    {
                        client = "pixelforge-desktop",
                        shell = "PixelForge",
                        conversations = _state.ConversationCount,
                        workspaces = _state.WorkspaceCount,
                        providerKeys = _state.CredentialCount,
                    },
                });
                using var response = await _http.SendAsync(heartbeat);
            }
            catch
            {
                // Heartbeat is best effort; the next bootstrap still updates last-seen.
            }
        }

        private static string GetString(JsonElement element, string name)
        {
            if (element.ValueKind != JsonValueKind.Object || !element.TryGetProperty(name, out var value)) return "";
            return value.ValueKind == JsonValueKind.String ? value.GetString() ?? "" : "";
        }

        private static string? ExtractError(string text)
        {
            try
            {
                using var doc = JsonDocument.Parse(text);
                if (doc.RootElement.TryGetProperty("error", out var error))
                {
                    if (error.ValueKind == JsonValueKind.String) return error.GetString();
                    if (error.ValueKind == JsonValueKind.Object && error.TryGetProperty("message", out var message)) return message.GetString();
                }
            }
            catch
            {
                // ignore malformed error payloads
            }
            return null;
        }

        private static PixelForgeSyncResult Fail(string message) => new() { Ok = false, Message = message, State = Instance._state };

        private static PixelForgeSyncState LoadState()
        {
            try
            {
                if (File.Exists(StatePath))
                {
                    var json = File.ReadAllText(StatePath);
                    var loaded = JsonSerializer.Deserialize<PixelForgeSyncState>(json, JsonOptions);
                    if (loaded is not null) return loaded;
                }
            }
            catch
            {
                // A corrupt state file must never stop the app from starting.
            }
            return new PixelForgeSyncState();
        }

        private void SaveState()
        {
            try
            {
                Directory.CreateDirectory(ConfigDirectory);
                File.WriteAllText(StatePath, JsonSerializer.Serialize(_state, new JsonSerializerOptions { WriteIndented = true }));
            }
            catch
            {
                // Persisting sync state is best effort.
            }
        }
    }
}
