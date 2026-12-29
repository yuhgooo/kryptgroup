// Turns speech into text on this PC, in its own process so the buddy never freezes. The voice model (about 80 MB)
// is downloaded once, the first time someone talks. What you say never leaves the computer.
import { env, pipeline } from '@huggingface/transformers';

const MODEL = 'onnx-community/whisper-base.en';
const port = process.parentPort;
env.cacheDir = process.argv[2];

let model;
const ready = () => (model ??= pipeline('automatic-speech-recognition', MODEL, {
  dtype: 'q8',
  device: 'cpu',
  progress_callback: (p) => { if (p.status === 'progress_total') port.postMessage({ progress: Math.round(p.progress) }); },
}).catch((e) => { model = undefined; throw e; }));

port.on('message', async ({ data: { id, audio } }) => {
  try {
    const { text } = await (await ready())(audio);
    // Whisper writes things like [BLANK_AUDIO] or (music) when nobody is speaking.
    port.postMessage({ id, text: text.replace(/\[[^\]]*\]|\([^)]*\)/g, '').trim() });
  } catch (e) {
    port.postMessage({ id, error: e.message });
  }
});
