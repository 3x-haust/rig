// Regenerates the wasm reference outputs: node make.mjs (needs the rig-engine submodule's committed dist/).
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const engine = path.resolve(here, '../../../../third_party/rig-engine');
const create = (await import(pathToFileURL(path.join(engine, 'dist/rig-engine.mjs')).href)).default;
const M = await create({ wasmBinary: readFileSync(path.join(engine, 'dist/rig-engine.wasm')) });

export function signal(n, sr) {
  let s = 0x12345678;
  const y = new Float32Array(n);
  let lp = 0;
  let env = 0;
  const period = Math.floor(sr * 0.25);
  for (let i = 0; i < n; i++) {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    const w = s / 4294967296 * 2 - 1;
    if (i % period === 0) env = 0.6;
    env *= 0.99985;
    lp += 0.05 * (w - lp);
    y[i] = env * lp * 4;
  }
  return y;
}

const cases = [
  { name: 'nam-wavenet', file: 'third_party/NeuralAmpModelerCore/example_models/wavenet.nam', sr: 48000 },
  { name: 'nam-lstm', file: 'third_party/NeuralAmpModelerCore/example_models/lstm.nam', sr: 48000 },
  { name: 'nam-a2', file: 'third_party/NeuralAmpModelerCore/example_models/A2.nam', sr: 48000 },
  { name: 'nam-wavenet-44k', file: 'third_party/NeuralAmpModelerCore/example_models/wavenet.nam', sr: 44100 },
  { name: 'aidax-lstm', file: 'third_party/RTNeural/models/lstm.json', sr: 48000 },
];

const N = 36000;
const BLOCK = 128;
const manifest = { frames: N, block: BLOCK, cases: [] };
for (const c of cases) {
  const text = readFileSync(path.join(engine, c.file), 'utf8');
  const id = M._rig_create(c.sr, BLOCK);
  const len = M.lengthBytesUTF8(text) + 1;
  const p = M._malloc(len);
  M.stringToUTF8(text, p, len);
  const ok = M._rig_load(id, p, -1, 1, 0);
  M._free(p);
  if (!ok) {
    console.log(`skip ${c.name}: ${M.UTF8ToString(M._rig_last_error())}`);
    M._rig_destroy(id);
    continue;
  }
  const info = JSON.parse(M.UTF8ToString(M._rig_info(id)));
  const x = signal(N, c.sr);
  const y = new Float32Array(N);
  const bp = M._rig_buffer(id) >> 2;
  for (let off = 0; off < N; off += BLOCK) {
    const n = Math.min(BLOCK, N - off);
    M.HEAPF32.set(x.subarray(off, off + n), bp);
    M._rig_process(id, n);
    y.set(M.HEAPF32.subarray(bp, bp + n), off);
  }
  M._rig_destroy(id);
  writeFileSync(path.join(here, `${c.name}.f32`), Buffer.from(y.buffer));
  manifest.cases.push({ ...c, info: { format: info.format, architecture: info.architecture, latencySamples: info.latencySamples, outputGainDb: info.outputGainDb, loudnessSource: info.loudnessSource } });
  console.log(c.name, info.format, info.architecture, info.loudnessSource, info.outputGainDb.toFixed(2), 'dB');
}
writeFileSync(path.join(here, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
