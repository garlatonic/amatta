using System;
using System.Collections.Generic;
using System.Threading.Tasks;
using System.Windows.Forms;
using Windows.Foundation;
using Windows.UI.Notifications;
using Windows.UI.Notifications.Management;

internal sealed class CaptureWindow
{
    public const string SenderId = "OpenAI.Codex_2p2nqsd0c76g0!App";
    private readonly DateTimeOffset since;
    private readonly HashSet<Tuple<uint, long>> seen = new HashSet<Tuple<uint, long>>();

    public CaptureWindow(DateTimeOffset since) { this.since = since; }

    public bool Record(uint id, DateTimeOffset created)
    {
        return created >= since && seen.Add(Tuple.Create(id, created.UtcTicks));
    }
}

internal sealed class NotificationProbe : Form
{
    private readonly Button start = new Button { Text = "알림 읽기 시작", AutoSize = true };
    private readonly Label status = new Label { Text = "시작하면 Windows에 알림 읽기 권한을 요청합니다.", AutoSize = true };
    private readonly ListBox arrivals = new ListBox { Dock = DockStyle.Fill };

    [STAThread]
    private static void Main()
    {
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        Application.Run(new NotificationProbe());
    }

    private NotificationProbe()
    {
        Text = "Amatta · ChatGPT 알림 검증";
        ClientSize = new System.Drawing.Size(540, 270);
        var layout = new TableLayoutPanel { Dock = DockStyle.Fill, Padding = new Padding(12), ColumnCount = 1, RowCount = 4 };
        layout.RowStyles.Add(new RowStyle(SizeType.AutoSize));
        layout.RowStyles.Add(new RowStyle(SizeType.AutoSize));
        layout.RowStyles.Add(new RowStyle(SizeType.AutoSize));
        layout.RowStyles.Add(new RowStyle(SizeType.Percent, 100));
        layout.Controls.Add(new Label { Text = "Windows 권한은 모든 앱 알림에 적용됩니다. ChatGPT 알림의 시각과 ID만 표시합니다.", AutoSize = true }, 0, 0);
        layout.Controls.Add(start, 0, 1);
        layout.Controls.Add(status, 0, 2);
        layout.Controls.Add(arrivals, 0, 3);
        Controls.Add(layout);
        start.Click += async delegate { await Observe(); };
    }

    // Use the WinRT completion callback with the metadata shipped in Windows.
    private static async Task<T> ResultAsync<T>(IAsyncOperation<T> operation)
    {
        var complete = new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously);
        try
        {
            operation.Completed = (sender, state) => complete.TrySetResult(true);
            await complete.Task;
            return operation.GetResults();
        }
        finally { operation.Close(); }
    }

    private async Task Observe()
    {
        start.Enabled = false;
        arrivals.Items.Clear();
        try
        {
            var listener = UserNotificationListener.Current;
            if (await ResultAsync(listener.RequestAccessAsync()) != UserNotificationListenerAccessStatus.Allowed)
            {
                status.Text = "읽기 권한이 없습니다. Windows의 알림 액세스 설정을 확인하세요.";
                return;
            }

            var capture = new CaptureWindow(DateTimeOffset.UtcNow);
            status.Text = "새 ChatGPT 알림을 기다립니다. 창을 닫으면 수집을 마칩니다.";
            while (!IsDisposed)
            {
                if (listener.GetAccessStatus() != UserNotificationListenerAccessStatus.Allowed) break;
                var notifications = await ResultAsync(listener.GetNotificationsAsync(NotificationKinds.Toast));
                if (IsDisposed) return;
                if (listener.GetAccessStatus() != UserNotificationListenerAccessStatus.Allowed) break;
                foreach (var item in notifications)
                {
                    var app = item.AppInfo;
                    if (app == null || app.AppUserModelId != CaptureWindow.SenderId) continue;
                    if (capture.Record(item.Id, item.CreationTime))
                    {
                        arrivals.Items.Insert(0, String.Format("{0:HH:mm:ss.fff}   ChatGPT   ID {1}", item.CreationTime.ToLocalTime(), item.Id));
                    }
                }
                await Task.Delay(1000);
            }
            if (!IsDisposed) status.Text = "알림 읽기 권한이 해제되어 수집을 멈췄습니다.";
        }
        catch (Exception error)
        {
            if (!IsDisposed) status.Text = String.Format("Windows 알림 접근 실패 (0x{0:X8})", error.HResult);
        }
        finally
        {
            if (!IsDisposed) start.Enabled = true;
        }
    }
}
