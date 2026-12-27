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
  if (!Context) return;
  audio = audio || new Context();
  if (audio.state !== 'running') audio.resume();
}
// iPhone only allows sound after a touch
for (const type of ['pointerdown', 'touchend']) {
  document.addEventListener(type, unlockAudio, true);
}

window.playSound = function (kind) {
  unlockAudio();
  if (!audio) return;
  // one item: two quick notes. whole day: a short rising run
  const notes = kind === 'all' ? [523, 659, 784, 1047] : [660, 990];
  notes.forEach((frequency, i) => {
    const start = audio.currentTime + i * 0.09;
    const tone = audio.createOscillator();
    const volume = audio.createGain();
    tone.type = 'sine';
    tone.frequency.value = frequency;
    volume.gain.setValueAtTime(0.0001, start);
    volume.gain.exponentialRampToValueAtTime(0.18, start + 0.015);
    volume.gain.exponentialRampToValueAtTime(0.0001, start + 0.25);
    tone.connect(volume).connect(audio.destination);
    tone.start(start);
    tone.stop(start + 0.27);
  });
};

// A dialog with real inputs: phones open their keyboard reliably for these.
window.askForm = function (title, fieldsJson) {
  return new Promise((resolve) => {
    const make = (tag, css, parent) => {
      const el = document.createElement(tag);
      el.style.cssText = css;
      if (parent) parent.appendChild(el);
      return el;
    };
    const back = make('div', 'position:fixed;inset:0;z-index:9999;background:rgba(0,0,0,.45);' +
      'display:flex;justify-content:center;align-items:flex-start;padding:12vh 20px 0;' +
      'font-family:-apple-system,system-ui,sans-serif', document.body);
    const form = make('form', 'background:#fff;border-radius:20px;padding:20px;width:100%;' +
      'max-width:340px;box-sizing:border-box', back);
    make('div', 'font-weight:700;font-size:18px;color:#1C1B22;text-align:center', form)
      .textContent = title;
    const inputs = JSON.parse(fieldsJson).map((f) => {
      const area = f.type === 'area';
      const input = make(area ? 'textarea' : 'input',
        'display:block;width:100%;box-sizing:border-box;margin-top:12px;padding:12px;' +
        'font-size:16px;border:1px solid #ddd;border-radius:12px;color:#1C1B22;background:#fff', form);
      if (area) {
        input.rows = 8;
      } else if (f.type === 'decimal' || f.type === 'numeric') {
        input.type = 'text';
        input.inputMode = f.type;
      } else {
        input.type = f.type;
      }
      input.placeholder = f.label;
      input.value = f.value;
      input.autocapitalize = f.type === 'text' ? 'sentences' : 'off';
      return input;
    });
    const row = make('div', 'display:flex;gap:10px;margin-top:16px', form);
    const button = (label, type, css) => {
      const b = make('button', 'flex:1;padding:12px;font-size:16px;font-weight:700;border:0;' +
        'border-radius:12px;' + css, row);
      b.type = type;
      b.textContent = label;
      return b;
    };
    const done = (value) => {
      back.remove();
      resolve(value);
    };
    button('Cancel', 'button', 'background:#eee;color:#1C1B22').onclick = () => done('');
    button('Save', 'submit', 'background:#FF7A30;color:#fff');
    form.onsubmit = (e) => {
      e.preventDefault();
      done(JSON.stringify(inputs.map((i) => i.value.trim())));
    };
    // keep typing away from the app underneath
    for (const type of ['keydown', 'keyup', 'keypress']) {
      back.addEventListener(type, (e) => e.stopPropagation());
    }
    inputs[0].focus();
  });
};
