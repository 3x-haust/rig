"""Builds src-tauri/media/piano.rigkeys from Salamander Grand Piano V3 (Alexander Holm, CC BY 3.0).

  python3 scripts/build-piano-pack.py OUT.rigkeys     needs ffmpeg with the AudioToolbox AAC encoder (macOS)

File: b"RIGKEYS1", u32 LE header length, JSON header, then the AAC (ADTS) samples back to back.
"""
import concurrent.futures as cf
import json
import shutil
import struct
import subprocess
import sys
import tempfile
import urllib.request
from pathlib import Path

BASE = "https://raw.githubusercontent.com/sfzinstruments/SalamanderGrandPiano/master/Samples/"
FFMPEG = shutil.which("ffmpeg") or "/opt/homebrew/bin/ffmpeg"
NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]
# Velocity layer -> the MIDI velocity it was played at.
LAYERS = {4: 40, 8: 60, 12: 92, 15: 117}
# Cents that bring each recorded note in tune, measured from the recordings. Both ends keep some stretch.
RETUNE = [0, 0, 0, 0, 2, 5, 7, 4, 6, 8, 2, 6, 0, 4, 0, 3, 0, -3, -4, -3, -4, 0, 2, -3, -1, -8, -1, -10, -16, -12]
LENGTH = [(21, 14.0), (60, 10.0), (84, 4.5), (108, 2.4)]


def seconds(note, layer):
    for (a, x), (b, y) in zip(LENGTH, LENGTH[1:]):
        if note <= b:
            s = x + (y - x) * (note - a) / (b - a)
            return s * (0.8 if layer < 8 else 1.0)
    return LENGTH[-1][1]


def build(job):
    i, note, layer, tmp = job
    name = f"{NAMES[note % 12]}{note // 12 - 1}v{layer}"
    flac, aac = tmp / f"{name}.flac", tmp / f"{name}.aac"
    with urllib.request.urlopen(BASE + name.replace("#", "%23") + ".flac", timeout=60) as r:
        flac.write_bytes(r.read())
    s = seconds(note, layer)
    fade = min(2.0, s * 0.3)
    subprocess.run([FFMPEG, "-v", "error", "-y", "-i", flac, "-t", f"{s}", "-af", f"afade=t=out:st={s - fade}:d={fade}:curve=qsin",
                    "-ar", "48000", "-c:a", "aac_at", "-b:a", "160k", "-f", "adts", aac], check=True)
    flac.unlink()
    return {"note": note, "velocity": LAYERS[layer], "cents": RETUNE[i]}, aac.read_bytes()


def main(out):
    with tempfile.TemporaryDirectory() as d:
        jobs = [(i, 21 + 3 * i, layer, Path(d)) for i in range(30) for layer in LAYERS]
        with cf.ThreadPoolExecutor(8) as pool:
            done = list(pool.map(build, jobs))
    blobs, samples, at = [], [], 0
    for info, data in done:
        samples.append({**info, "offset": at, "bytes": len(data)})
        blobs.append(data)
        at += len(data)
    head = json.dumps({
        "name": "Salamander Grand Piano V3", "author": "Alexander Holm", "license": "CC BY 3.0",
        "source": "https://github.com/sfzinstruments/SalamanderGrandPiano", "samples": samples,
    }).encode()
    with open(out, "wb") as f:
        f.write(b"RIGKEYS1" + struct.pack("<I", len(head)) + head)
        f.writelines(blobs)
    print(out, len(samples), "samples", round(at / 1e6, 1), "MB")


if __name__ == "__main__":
    main(sys.argv[1])
