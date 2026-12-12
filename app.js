'use strict';
const $ = (id) => document.getElementById(id);
const MAX_BYTES = 250 * 1024 * 1024;
const BLOCKED = /(^|\.)(youtube\.com|youtu\.be|tiktok\.com|instagram\.com|facebook\.com|fb\.watch|x\.com|twitter\.com|snapchat\.com)$/i;
let ffmpeg = null, busy = false, outUrl = null;

function status(text, kind) { const s = $('status'); s.textContent = text; s.dataset.kind = kind || ''; }
function setBusy(b) { busy = b; $('go').disabled = b; $('pick').disabled = b; $('link').disabled = b; $('bar').hidden = !b; }

async function fromLink(raw) {
  let u;
  try { u = new URL(raw.trim()); } catch { throw new Error('الرابط غير صحيح.'); }
  if (u.protocol !== 'https:') throw new Error('لازم الرابط يبدأ بـ https.');
  if (BLOCKED.test(u.hostname)) throw new Error('روابط المنصات (تيك توك، يوتيوب، إنستغرام...) ما تنفع لأنها مضغوطة أصلًا. استخدم ملف الكاميرا الأصلي.');
  let res;
  try { res = await fetch(u.href, { credentials: 'omit', referrerPolicy: 'no-referrer' }); }
  catch { throw new Error('هذا الرابط ما يسمح للمتصفح بتحميله. حمّل الملف على جوالك واختره بزر «اختر ملف».'); }
  if (!res.ok) throw new Error('تعذّر تحميل الرابط (' + res.status + ').');
  const len = Number(res.headers.get('content-length') || 0);
  if (len > MAX_BYTES) throw new Error('المقطع كبير. الحد الأقصى 250 ميغابايت.');
  const type = (res.headers.get('content-type') || '').toLowerCase();
  if (!type.startsWith('video/') && !type.startsWith('application/octet-stream')) throw new Error('الرابط ليس ملف فيديو مباشر.');
  const blob = await res.blob();
  if (blob.size > MAX_BYTES) throw new Error('المقطع كبير. الحد الأقصى 250 ميغابايت.');
  return { blob, ext: type.includes('quicktime') ? 'mov' : 'mp4' };
}

function fromFile(file) {
  if (!file.type.startsWith('video/')) throw new Error('اختر ملف فيديو.');
  if (file.size > MAX_BYTES) throw new Error('المقطع كبير. الحد الأقصى 250 ميغابايت.');
  const m = /\.([a-z0-9]{2,4})$/i.exec(file.name);
  return { blob: file, ext: m ? m[1].toLowerCase() : 'mp4' };
}

function readDims(blob) {
  return new Promise((resolve) => {
    const v = document.createElement('video'), url = URL.createObjectURL(blob);
    const done = (d) => { URL.revokeObjectURL(url); resolve(d); };
    v.preload = 'metadata'; v.muted = true;
    v.onloadedmetadata = () => done({ w: v.videoWidth, h: v.videoHeight });
    v.onerror = () => done({ w: 1080, h: 1920 });
    v.src = url;
  });
}

async function loadFFmpeg() {
  if (ffmpeg) return;
  const f = new FFmpegWASM.FFmpeg();
  f.on('progress', ({ progress }) => { $('bar').value = Math.min(1, Math.max(0, progress)); });
  const base = location.origin + '/ffmpeg/';
  await f.load({ coreURL: base + 'ffmpeg-core.js', wasmURL: base + 'ffmpeg-core.wasm' });
  ffmpeg = f;
}

async function run({ blob, ext }) {
  setBusy(true); $('result').hidden = true;
  const inName = 'input.' + ext;
  try {
    status('جاري تجهيز المعالج...');
    await loadFFmpeg();
    const { w, h } = await readDims(blob);
    const scale = h >= w ? 'scale=-2:1920:flags=lanczos' : 'scale=1920:-2:flags=lanczos';
    await ffmpeg.writeFile(inName, new Uint8Array(await blob.arrayBuffer()));
    status('جاري رفع الجودة. خل الشاشة مفتوحة...');
    const code = await ffmpeg.exec(['-i', inName, '-vf', scale + ',unsharp=5:5:0.6:5:5:0.0',
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '16', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', 'out.mp4']);
    if (code !== 0) throw new Error('تعذّرت المعالجة. جرّب ملف الكاميرا الأصلي بصيغة MP4 أو MOV.');
    const data = await ffmpeg.readFile('out.mp4');
    if (outUrl) URL.revokeObjectURL(outUrl);
    outUrl = URL.createObjectURL(new Blob([data.buffer], { type: 'video/mp4' }));
    $('preview').src = outUrl; $('dl').href = outUrl; $('result').hidden = false;
    status('تم التجهيز.', 'ok');
  } catch (e) {
    status(typeof e === 'string' ? 'خطأ في المعالج: ' + e : (e && e.message) || 'صار خطأ غير متوقع.', 'err');
  } finally {
    for (const n of [inName, 'out.mp4']) { try { await ffmpeg.deleteFile(n); } catch {} }
    setBusy(false);
  }
}

async function start(getter) {
  if (busy) return;
  try { status('جاري التحميل...'); await run(await getter()); }
  catch (e) { status(e.message, 'err'); setBusy(false); }
}

$('f').addEventListener('submit', (e) => { e.preventDefault(); const v = $('link').value; if (!v.trim()) return status('الصق رابط المقطع أولًا.', 'err'); start(() => fromLink(v)); });
$('pick').addEventListener('click', () => $('file').click());
$('file').addEventListener('change', (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) start(async () => fromFile(f)); });
$('again').addEventListener('click', () => { $('result').hidden = true; $('preview').removeAttribute('src'); $('link').value = ''; status(''); });
