"""RIG's local multi-track worker. The Rust host prepares a 44.1 kHz stereo float mix."""
from contextlib import ExitStack
from pathlib import Path
import sys
import json

MODEL = "roformer-model-bs-roformer-mvsep-mega-53-stems"
# Broad categories such as "guitar" overlap their own children in this checkpoint.
# Select the two guitar heads separately; the complement retains anything unassigned.
HEADS = ("vocal", "drums", "bass", "electric-guitar", "acoustic-guitar",
         "piano", "synth", "organ", "strings", "wind")


def select_heads(network, names):
    from torch.nn import ModuleList

    if len(network.mask_estimators) != len(names) or len(set(names)) != len(names):
        raise ValueError("Separator heads do not match the checkpoint labels")
    # This pinned model applies each mask independently after one shared encoder.
    network.mask_estimators = ModuleList([network.mask_estimators[names.index(head)] for head in HEADS])
    network.num_stems = len(HEADS)


def separate(input_path, destination, window, hop, estimate, progress):
    import numpy as np
    import soundfile as sf

    if window < 4 or not 0 < hop < window:
        raise ValueError("Invalid model overlap")
    taper = np.hanning(window + 2)[1:-1].astype("float32")
    with sf.SoundFile(input_path) as source, ExitStack() as stack:
        if source.samplerate != 44100 or source.channels != 2 or source.frames == 0:
            raise ValueError("Expected a nonempty 44.1 kHz stereo mix")
        outputs = [stack.enter_context(sf.SoundFile(destination / (name + ".wav"), "w",
                   samplerate=44100, channels=2, subtype="FLOAT")) for name in (*HEADS, "other")]
        peaks = np.zeros((len(HEADS) + 1, 256), dtype="float32")
        bin_size = (source.frames + 255) // 256
        used = (source.frames + bin_size - 1) // bin_size
        acc = np.zeros((len(HEADS), 2, window), dtype="float32")
        weights = np.zeros(window, dtype="float32")
        # Start with left context. Emit a hop only after every prediction covering it is present.
        for pos in range(-(window - hop), source.frames, hop):
            first, last = max(0, pos), min(pos + window, source.frames)
            source.seek(first)
            audio = source.read(last - first, dtype="float32", always_2d=True)
            block = np.zeros((2, window), dtype="float32")
            block[:, first-pos:last-pos] = audio.T
            predictions = estimate(block)
            if predictions.shape != acc.shape or not np.isfinite(predictions).all():
                raise ValueError("Invalid separator output")
            acc += predictions * taper
            weights += taper
            start, end = max(0, pos), min(source.frames, pos + hop)
            if end > start:
                a, b = start-pos, end-pos
                tracks = acc[:, :, a:b] / weights[a:b]
                for out, samples in zip(outputs, tracks):
                    out.write(samples.T)
                residual = block[:, a:b] - tracks.sum(axis=0)
                outputs[-1].write(residual.T)
                for bin_idx in range(start // bin_size, (end - 1) // bin_size + 1):
                    left = max(0, bin_idx * bin_size - start)
                    right = min(end - start, (bin_idx + 1) * bin_size - start)
                    peaks[:-1, bin_idx] = np.maximum(peaks[:-1, bin_idx], np.abs(tracks[:, :, left:right]).max(axis=(1, 2)))
                    peaks[-1, bin_idx] = max(peaks[-1, bin_idx], np.abs(residual[:, left:right]).max())
                progress(end, source.frames)
            acc[:, :, :-hop] = acc[:, :, hop:]
            acc[:, :, -hop:] = 0
            weights[:-hop] = weights[hop:]
            weights[-hop:] = 0

    (destination / "peaks.json").write_text(json.dumps(peaks[:, :used].round(4).tolist()))

def main():
    import torch
    import yaml
    from ml_collections import ConfigDict
    from bs_roformer.checkpoints import checkpoint_metadata
    from bs_roformer.download import ensure_model_assets
    from bs_roformer.inference import SafeLoaderWithTuple
    from bs_roformer.utils import get_model_from_config, load_checkpoint_state

    source, output, models = map(Path, sys.argv[1:])
    torch.set_num_threads(2)
    checkpoint, cfg = ensure_model_assets(MODEL, models_dir=models)
    with open(cfg, encoding="utf-8") as f:
        config = ConfigDict(yaml.load(f, Loader=SafeLoaderWithTuple))
    network = get_model_from_config("bs_roformer", config, model_variation=checkpoint_metadata(MODEL).get("variation"))
    network.load_state_dict(load_checkpoint_state(checkpoint, map_location=torch.device("cpu")))
    select_heads(network, list(config.training.instruments))
    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    network.to(device).eval()
    window = int(config.inference.get("chunk_size") or config.audio.chunk_size)
    # ISTFT reconstructs a whole number of STFT hops. Keep each window sample-aligned.
    stride = network.stft_kwargs["hop_length"]
    window -= window % stride
    hop = window // max(2, int(config.inference.num_overlap))

    def estimate(block):
        with torch.inference_mode():
            result = network(torch.from_numpy(block).unsqueeze(0).to(device))[0]
            return result.detach().float().cpu().numpy()

    last_percent = -1
    def progress(done, total):
        nonlocal last_percent
        percent = int(100 * done / total)
        if percent != last_percent:
            print(f"RIG_PROGRESS {percent}", flush=True)
            last_percent = percent

    separate(source, output, window, hop, estimate, progress)


if __name__ == "__main__":
    main()
