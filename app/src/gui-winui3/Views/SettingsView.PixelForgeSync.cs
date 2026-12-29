using System;
using System.Threading.Tasks;
using Microsoft.UI.Xaml;
using PixelForgeApp.Services;

namespace PixelForgeApp.Views
{
    public sealed partial class SettingsView
    {
        private bool _pixelForgeSyncBusy;

        private async void OnPixelForgeSyncLoaded(object sender, RoutedEventArgs e)
        {
            ApplyPixelForgeSyncResult(PixelForgeSyncService.Instance.Describe());
            if (PixelForgeSyncService.Instance.IsConnected && !_pixelForgeSyncBusy)
            {
                await RunPixelForgeSyncAsync(() => PixelForgeSyncService.Instance.SyncAsync(), clearPassword: false);
            }
        }

        private async void OnPixelForgeSignInClick(object sender, RoutedEventArgs e)
        {
            if (_pixelForgeSyncBusy) return;
            var email = PixelForgeEmailBox.Text.Trim();
            var password = PixelForgePasswordBox.Password;
            await RunPixelForgeSyncAsync(() => PixelForgeSyncService.Instance.SignInAsync(email, password), clearPassword: true);
        }

        private async void OnPixelForgePairClick(object sender, RoutedEventArgs e)
        {
            if (_pixelForgeSyncBusy) return;
            await RunPixelForgeSyncAsync(() => PixelForgeSyncService.Instance.PairAsync(PixelForgeCodeBox.Text), clearPassword: false);
        }

        private async void OnPixelForgeSyncClick(object sender, RoutedEventArgs e)
        {
            if (_pixelForgeSyncBusy) return;
            await RunPixelForgeSyncAsync(() => PixelForgeSyncService.Instance.SyncAsync(), clearPassword: false);
        }

        private void OnPixelForgeOpenWebClick(object sender, RoutedEventArgs e)
        {
            _ = Windows.System.Launcher.LaunchUriAsync(new Uri(PixelForgeSyncService.Instance.WebSyncUrl));
        }

        private async Task RunPixelForgeSyncAsync(Func<Task<PixelForgeSyncResult>> action, bool clearPassword)
        {
            _pixelForgeSyncBusy = true;
            PixelForgeSyncStatusText.Text = "Talking to PixelForge…";
            try
            {
                var result = await action();
                if (result.Ok && clearPassword)
                {
                    PixelForgePasswordBox.Password = string.Empty;
                }
                ApplyPixelForgeSyncResult(result);
            }
            finally
            {
                _pixelForgeSyncBusy = false;
            }
        }

        private void ApplyPixelForgeSyncResult(PixelForgeSyncResult result)
        {
            var state = result.State;
            if (result.Ok)
            {
                var synced = DateTime.TryParse(state.LastSyncUtc, null, System.Globalization.DateTimeStyles.RoundtripKind, out var when)
                    ? when.ToLocalTime().ToString("HH:mm")
                    : "just now";
                PixelForgeSyncStatusText.Text = $"Connected as {state.UserEmail} · {state.PlanName} plan · {state.Credits} credits · last sync {synced}";
                PixelForgeSyncDetailText.Text = $"{state.ConversationCount} synced conversations · {state.WorkspaceCount} workspaces · {state.CredentialCount} provider keys available to this client.";
            }
            else if (state.Token.Length > 0)
            {
                PixelForgeSyncStatusText.Text = $"Signed in as {state.UserEmail}. {result.Message}";
                PixelForgeSyncDetailText.Text = string.Empty;
            }
            else
            {
                PixelForgeSyncStatusText.Text = result.Message;
                PixelForgeSyncDetailText.Text = string.Empty;
            }
        }
    }
}
