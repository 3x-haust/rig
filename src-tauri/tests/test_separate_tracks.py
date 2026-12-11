"""Exercise the bundled worker's track routing and overlap without downloading a model."""
import sys
import tempfile
import unittest
from pathlib import Path

import numpy as np
import soundfile as sf

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))
from separate_tracks import HEADS, select_heads, separate


class TrackRoutingTest(unittest.TestCase):
    def test_model_keeps_only_requested_masks_in_export_order(self):
        from torch import nn

        names = [f"unused-{n}" for n in range(43)] + list(reversed(HEADS))
        network = nn.Module()
        network.mask_estimators = nn.ModuleList(nn.Identity() for _ in names)
        original = list(network.mask_estimators)
        select_heads(network, names)
        self.assertEqual(network.num_stems, 10)
        self.assertEqual(list(network.mask_estimators), [original[names.index(head)] for head in HEADS])

    def test_alignment_and_reconstruction(self):
        scales = {name: (n + 1) / 100 for n, name in enumerate(HEADS)}
        window, hop = 256, 103
        for count in (1, hop, window, 2_803):
            with self.subTest(count=count), tempfile.TemporaryDirectory() as folder:
                out = Path(folder)
                original = np.random.default_rng(42).uniform(-0.8, 0.8, (count, 2)).astype("float32")
                sf.write(out / "mix.wav", original, 44100, subtype="FLOAT")
                progress = []

                def estimate(block):
                    return np.stack([block * scales[head] for head in HEADS])

                separate(out / "mix.wav", out, window, hop, estimate,
                         lambda done, total: progress.append(done / total))
                self.assertEqual(progress[-1], 1)
                self.assertEqual(progress, sorted(set(progress)))
                tracks = []
                for name in (*HEADS, "other"):
                    data, rate = sf.read(out / (name + ".wav"), dtype="float32", always_2d=True)
                    self.assertEqual(rate, 44100)
                    self.assertEqual(data.shape, original.shape)
                    scale = scales.get(name, 1 - sum(scales.values()))
                    np.testing.assert_allclose(data, original * scale, atol=2e-7, rtol=0)
                    tracks.append(data)
                np.testing.assert_allclose(np.sum(tracks, axis=0), original, atol=2e-7, rtol=0)


if __name__ == "__main__":
    unittest.main()
