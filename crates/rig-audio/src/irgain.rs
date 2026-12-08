//! Port of rig-engine's irGainDb: gain that brings an IR to unity mean in-band response.

use realfft::RealFftPlanner;

/// Power response averaged over `low_hz..high_hz` with equal weight per octave; returns the gain in dB
/// that brings it to unity. Channels are averaged first.
pub fn ir_gain_db(channels: &[Vec<f32>], sample_rate: f32, low_hz: f64, high_hz: f64) -> Option<f64> {
    let len = channels.iter().map(|c| c.len()).max()?;
    if len == 0 || !(sample_rate > 0.0) || !(high_hz > low_hz) || low_hz <= 0.0 {
        return None;
    }
    let sr = sample_rate as f64;
    let min_size = len.max((sr / (low_hz * 0.05)).ceil() as usize);
    let n = min_size.next_power_of_two();
    let mut buf = vec![0.0f64; n];
    for c in channels {
        for (i, v) in c.iter().enumerate() {
            buf[i] += *v as f64 / channels.len() as f64;
        }
    }
    let fft = RealFftPlanner::<f64>::new().plan_fft_forward(n);
    let mut spec = fft.make_output_vec();
    fft.process(&mut buf, &mut spec).ok()?;
    let bin = sr / n as f64;
    let first = ((low_hz / bin).ceil() as usize).max(1);
    let last = ((high_hz / bin).floor() as usize).min(n / 2);
    let (mut num, mut den) = (0.0, 0.0);
    for (k, c) in spec.iter().enumerate().take(last + 1).skip(first) {
        let w = 1.0 / (k as f64 * bin);
        num += w * c.norm_sqr();
        den += w;
    }
    if !(den > 0.0) {
        return None;
    }
    let mean = num / den;
    if !(mean > 0.0) || !mean.is_finite() {
        return None;
    }
    Some(-10.0 * mean.log10())
}
