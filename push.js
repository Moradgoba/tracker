// Asks for permission and subscribes this device to reminders.
window.enablePush = async function (key) {
  try {
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
      return 'error: On iPhone, open the app from its Home Screen icon';
    }
    if ((await Notification.requestPermission()) !== 'granted') {
      return 'error: Notifications were not allowed';
    }
    const reg = await navigator.serviceWorker.register('push_sw.js', { scope: 'push-scope/' });
    if (!reg.active) {
      await new Promise((resolve) => {
        const worker = reg.installing || reg.waiting;
        worker.addEventListener('statechange', () => {
          if (worker.state === 'activated') resolve();
        });
      });
    }
    const sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: key,
    });
    return JSON.stringify(sub);
  } catch (e) {
    return 'error: ' + e.message;
  }
};
