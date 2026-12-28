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
  tap: [[880, 0, 0.14, 0.6]], // a soft pop
  item: [[587, 0, 0.32, 0.55], [880, 0.1, 0.5, 0.55]], // wooden double knock
  mini: [[1568, 0, 0.09, 0.3]], // side mission: tiny tick
  missions: [[1319, 0, 0.11, 0.3], [1760, 0.09, 0.2, 0.3]], // all side missions: two small blips
  all: [[523, 0, 0.9, 0.34], [659, 0.08, 0.9, 0.34], [784, 0.16, 0.9, 0.34], [1319, 0.3, 1.1, 0.34]], // warm chime
};

// Everything goes through a limiter, so it can be louder without crackling.
function speaker() {
  if (!audio.limiter) {
    const limiter = audio.createDynamicsCompressor();
    limiter.threshold.value = -8;
    limiter.knee.value = 6;
    limiter.ratio.value = 12;
    limiter.attack.value = 0.002;
    limiter.release.value = 0.15;
    limiter.connect(audio.destination);
    audio.limiter = limiter;
  }
  return audio.limiter;
}

window.playSound = function (kind) {
  unlockAudio().then(() => {
    const out = speaker();
    for (const [pitch, delay, length, loudness] of SOUNDS[kind] || SOUNDS.tap) {
      const start = audio.currentTime + 0.02 + delay;
      // the note, plus a quiet octave above it so phone speakers sound clear
      for (const [times, share, type] of [[1, 1, 'triangle'], [2, 0.3, 'sine']]) {
        const tone = audio.createOscillator();
        const volume = audio.createGain();
        const end = start + length * (times === 1 ? 1 : 0.6);
        tone.type = type;
        tone.frequency.setValueAtTime(pitch * times, start);
        // the pop slides down a little
        if (kind === 'tap') tone.frequency.exponentialRampToValueAtTime(pitch * times / 2, end);
        volume.gain.setValueAtTime(0.0001, start);
        volume.gain.exponentialRampToValueAtTime(loudness * share, start + 0.005);
        volume.gain.exponentialRampToValueAtTime(0.0001, end);
        tone.connect(volume).connect(out);
        tone.start(start);
        tone.stop(end + 0.05);
      }
    }
  }).catch((e) => console.warn('sound failed', e));
};

// Is the camera (top of the phone) on the left right now?
window.cameraOnLeft = function () {
  const angle = typeof window.orientation === 'number'
    ? window.orientation
    : (screen.orientation && screen.orientation.angle) || 0;
  return angle === 90;
};
addEventListener('orientationchange', () => setTimeout(() => window.onTurn && window.onTurn(), 350));

// A small .xlsx writer: an Excel file is a zip of XML files.
const CRC = Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});

function zip(files) {
  const enc = new TextEncoder();
  const parts = [];
  const central = [];
  let offset = 0;
  const bytes = (...fields) => {
    const out = [];
    for (const [value, size] of fields) {
      for (let i = 0; i < size; i++) out.push((value >>> (8 * i)) & 255);
    }
    return new Uint8Array(out);
  };
  for (const [name, text] of files) {
    const n = enc.encode(name);
    const data = enc.encode(text);
    let c = 0xffffffff;
    for (const b of data) c = CRC[(c ^ b) & 255] ^ (c >>> 8);
    c = (c ^ 0xffffffff) >>> 0;
    const common = [[20, 2], [0x0800, 2], [0, 2], [0, 2], [0x21, 2], [c, 4],
      [data.length, 4], [data.length, 4], [n.length, 2], [0, 2]];
    parts.push(bytes([0x04034b50, 4], ...common), n, data);
    central.push(bytes([0x02014b50, 4], [20, 2], ...common, [0, 2], [0, 2], [0, 2], [0, 4],
      [offset, 4]), n);
    offset += 30 + n.length + data.length;
  }
  const size = central.reduce((sum, p) => sum + p.length, 0);
  const end = bytes([0x06054b50, 4], [0, 2], [0, 2], [files.length, 2], [files.length, 2],
    [size, 4], [offset, 4], [0, 2]);
  return new Blob([...parts, ...central, end],
    { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

function buildXlsx(sheets) {
  const esc = (v) => String(v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  // text is written as text, so a name starting with = is never run as a formula
  const cell = (v) => typeof v === 'number'
    ? `<c><v>${v}</v></c>`
    : `<c t="inlineStr"><is><t xml:space="preserve">${esc(v ?? '')}</t></is></c>`;
  const names = Object.keys(sheets);
  const head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const main = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const type = 'application/vnd.openxmlformats-officedocument.spreadsheetml';
  return zip([
    ['[Content_Types].xml', `${head}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${type}.sheet.main+xml"/>${names.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="${type}.worksheet+xml"/>`).join('')}</Types>`],
    ['_rels/.rels', `${head}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ['xl/workbook.xml', `${head}<workbook xmlns="${main}" xmlns:r="${rel}"><sheets>${names.map((n, i) => `<sheet name="${esc(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels', `${head}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${names.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${rel}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}</Relationships>`],
    ...names.map((n, i) => [`xl/worksheets/sheet${i + 1}.xml`,
      `${head}<worksheet xmlns="${main}"><sheetFormatPr defaultColWidth="18" defaultRowHeight="15"/><sheetData>${sheets[n].map((row) => `<row>${row.map(cell).join('')}</row>`).join('')}</sheetData></worksheet>`]),
  ]);
}

window.exportXlsx = function (fileName, sheetsJson) {
  const blob = buildXlsx(JSON.parse(sheetsJson));
  const file = new File([blob], fileName, { type: blob.type });
  // iPhone: the share sheet lets you save to Files
  if (/iPhone|iPad/.test(navigator.userAgent) && navigator.canShare?.({ files: [file] })) {
    navigator.share({ files: [file] }).catch(() => {});
    return;
  }
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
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
      'display:flex;justify-content:center;align-items:flex-start;overflow-y:auto;' +
      'padding:min(12vh,90px) 20px 40px;box-sizing:border-box;' +
      'font-family:-apple-system,system-ui,sans-serif', document.body);
    const form = make('form', 'background:#fff;border-radius:20px;padding:20px;width:100%;' +
      'max-width:340px;box-sizing:border-box;flex-shrink:0', back);
    make('div', 'font-weight:700;font-size:18px;color:#1C1B22;text-align:center', form)
      .textContent = title;
    const inputs = JSON.parse(fieldsJson).map((f) => {
      const area = f.type === 'area';
      const input = make(area ? 'textarea' : 'input',
        'display:block;width:100%;box-sizing:border-box;margin-top:12px;padding:12px;' +
        'font-size:16px;border:1px solid #ddd;border-radius:12px;color:#1C1B22;background:#fff', form);
      if (area) {
        input.rows = innerHeight < 500 ? 3 : 8; // shorter when sideways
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
