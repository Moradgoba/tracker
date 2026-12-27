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

// Small sounds made in the browser, so there are no audio files to download.
let audio;
function unlockAudio() {
  const Context = window.AudioContext || window.webkitAudioContext;
  if (!Context) return Promise.reject(new Error('no audio'));
  if (!audio || audio.state === 'closed') audio = new Context();
  return audio.state === 'running' ? Promise.resolve() : audio.resume();
}
// iPhone only allows sound after a touch
for (const type of ['pointerdown', 'pointerup', 'touchend', 'click']) {
  document.addEventListener(type, () => unlockAudio().catch(() => {}), true);
}

// [pitch, delay in seconds, length, loudness]
const SOUNDS = {
  tap: [[880, 0, 0.12, 0.5]], // a soft pop
  item: [[587, 0, 0.3, 0.5], [880, 0.1, 0.45, 0.5]], // wooden double knock
  all: [[523, 0, 0.9, 0.3], [659, 0.08, 0.9, 0.3], [784, 0.16, 0.9, 0.3], [1319, 0.3, 1.1, 0.3]], // warm chime
};

window.playSound = function (kind) {
  unlockAudio().then(() => {
    for (const [pitch, delay, length, loudness] of SOUNDS[kind] || SOUNDS.tap) {
      const start = audio.currentTime + 0.02 + delay;
      const tone = audio.createOscillator();
      const volume = audio.createGain();
      tone.type = 'triangle';
      // the pop slides down a little
      tone.frequency.setValueAtTime(pitch, start);
      if (kind === 'tap') tone.frequency.exponentialRampToValueAtTime(pitch / 2, start + length);
      volume.gain.setValueAtTime(0.0001, start);
      volume.gain.exponentialRampToValueAtTime(loudness, start + 0.008);
      volume.gain.exponentialRampToValueAtTime(0.0001, start + length);
      tone.connect(volume).connect(audio.destination);
      tone.start(start);
      tone.stop(start + length + 0.05);
    }
  }).catch((e) => console.warn('sound failed', e));
};
