// Native C ABI over rig-engine's model runners. Mirrors src/cpp/engine.cpp (the wasm entry point) per instance:
// input -> [resample to model rate] -> model -> [resample back] -> loudness gain (smoothed) -> 10 Hz DC blocker
// -> fade envelope. Exceptions never cross the boundary.
#include <algorithm>
#include <cmath>
#include <cstring>
#include <memory>
#include <mutex>
#include <string>
#include <vector>

#include "loudness.h"
#include "models.h"
#include "resampler.h"
#include "rt_check.h"

#ifndef M_PI
#define M_PI 3.14159265358979323846
#endif

namespace
{

using rig::Format;
using rig::Runner;

constexpr float kLoudnessTargetDb = -18.0f;
constexpr float kMaxNormalizeDb = 12.0f;
constexpr float kGainSmoothingCoeff = 0.99f;
constexpr float kGainSmoothingEpsilon = 1e-4f;
constexpr float kDcBlockerCutoffHz = 10.0f;
constexpr int kFadeInFrames = 1024;
constexpr int kFifoPrime = 2;

enum LoadFlags
{
  kFlagNormalize = 1,
  kFlagIgnoreMetadataLoudness = 2,
  kFlagLoudnessGiven = 4,
  kFlagNoFade = 8,
};

std::mutex& LoadMutex()
{
  static std::mutex m;
  return m;
}

double EstimateLoudnessDb(Runner& runner, int maxBlock)
{
  const double fs = runner.sampleRate;
  std::vector<float> y = rig::LoudnessStimulus(fs);
  for (size_t off = 0; off < y.size(); off += (size_t)maxBlock)
  {
    const int n = (int)std::min((size_t)maxBlock, y.size() - off);
    runner.Process(y.data() + off, y.data() + off, n);
  }
  for (float v : y)
    if (!std::isfinite(v))
      throw std::runtime_error("model produced non-finite output on the loudness test signal");
  const double db = rig::BurstTrainLoudnessDb(y, fs);
  runner.Reset();
  return db;
}

bool PlausibleLoudness(double db) { return std::isfinite(db) && db > -100.0 && db <= 24.0; }

} // namespace

struct RigModel
{
  float sampleRate = 48000.0f;
  int maxFrames = 128;

  std::unique_ptr<Runner> runner;
  bool resampling = false;
  rig::Resampler up, down;
  std::vector<float> modelBuf, downBuf, fifo;
  size_t fifoLen = 0;
  int underruns = 0;
  int latencySamples = 0;

  bool normalize = true;
  bool loudnessValid = false;
  double loudnessDb = 0.0;
  float targetGain = 1.0f;
  float gain = 1.0f;

  float dcCoeff = 0.0f, dcIn = 0.0f, dcOut = 0.0f;

  int fadeInRemaining = 0;
  bool rawOutput = false;
  std::string info = "null";
  std::string error;

  void ResetPost()
  {
    dcIn = dcOut = 0.0f;
    gain = targetGain;
  }

  void PushFifo(const float* x, int n)
  {
    const size_t room = fifo.size() - fifoLen;
    const size_t take = std::min(room, (size_t)n);
    std::memcpy(fifo.data() + fifoLen, x, sizeof(float) * take);
    fifoLen += take;
  }

  void PopFifo(float* out, int n)
  {
    const size_t take = std::min(fifoLen, (size_t)n);
    std::memcpy(out, fifo.data(), sizeof(float) * take);
    if (take < (size_t)n)
    {
      std::fill(out + take, out + n, 0.0f);
      underruns++;
    }
    std::memmove(fifo.data(), fifo.data() + take, sizeof(float) * (fifoLen - take));
    fifoLen -= take;
  }

  void Process(float* a, int frames)
  {
    if (runner)
    {
      if (resampling)
      {
        const int m = up.Process(a, frames, modelBuf.data());
        runner->Process(modelBuf.data(), modelBuf.data(), m);
        const int k = down.Process(modelBuf.data(), m, downBuf.data());
        PushFifo(downBuf.data(), k);
        PopFifo(a, frames);
      }
      else
      {
        runner->Process(a, a, frames);
      }

      if (!rawOutput)
      {
        if (std::fabs(targetGain - gain) > kGainSmoothingEpsilon)
        {
          float g = gain;
          for (int i = 0; i < frames; i++)
          {
            g = kGainSmoothingCoeff * g + (1.0f - kGainSmoothingCoeff) * targetGain;
            a[i] *= g;
          }
          gain = g;
        }
        else
        {
          gain = targetGain;
          for (int i = 0; i < frames; i++)
            a[i] *= gain;
        }
        float pi = dcIn, po = dcOut;
        const float c = dcCoeff;
        for (int i = 0; i < frames; i++)
        {
          const float x = a[i];
          const float y = x - pi + c * po;
          a[i] = y;
          pi = x;
          po = y;
        }
        dcIn = pi;
        dcOut = po;
      }
    }

    if (fadeInRemaining > 0)
    {
      for (int i = 0; i < frames && fadeInRemaining > 0; i++)
      {
        const float progress = 1.0f - (float)fadeInRemaining / (float)kFadeInFrames;
        a[i] *= progress;
        fadeInRemaining--;
      }
    }
  }

  void BuildInfo(const char* loudnessSource)
  {
    Runner& r = *runner;
    nlohmann::json j;
    j["format"] = rig::FormatName(r.format);
    j["architecture"] = r.architecture;
    j["sampleRate"] = r.sampleRate;
    j["sampleRateKnown"] = r.sampleRateKnown;
    j["contextSampleRate"] = sampleRate;
    j["resampled"] = resampling;
    j["latencySamples"] = latencySamples;
    if (loudnessValid)
    {
      j["loudnessDb"] = loudnessDb;
      j["loudnessSource"] = loudnessSource;
    }
    else
    {
      j["loudnessDb"] = nullptr;
      j["loudnessSource"] = "none";
    }
    j["normalized"] = normalize && loudnessValid;
    j["outputGainDb"] = 20.0 * std::log10(std::max(1e-9f, targetGain));
    nlohmann::json params = nlohmann::json::array();
    for (const auto& p : r.params)
      params.push_back({{"name", p.name}, {"min", p.min}, {"max", p.max}, {"default", p.def}});
    j["params"] = params;
    j["slimmable"] = r.IsSlimmable();
    j["slimmableBreakpoints"] = r.SlimmableBreakpoints();
    j["prewarmSamples"] = r.prewarmSamples;
    j["metadata"] = r.metadata;
    info = j.dump();
  }

  bool Load(const char* text, size_t len, float slimSize, int flags, float givenLoudnessDb)
  {
    std::lock_guard<std::mutex> lock(LoadMutex());
    const nlohmann::json j = nlohmann::json::parse(text, text + len);
    const Format format = rig::DetectFormat(j);
    std::unique_ptr<Runner> next;
    switch (format)
    {
      case Format::Nam: next = rig::MakeNamRunner(j, slimSize); break;
      case Format::AidaX: next = rig::MakeAidaXRunner(j); break;
      case Format::Proteus: next = rig::MakeProteusRunner(j); break;
      default:
        if (j.is_object() && j.contains("architecture") && !j.contains("config"))
          throw std::runtime_error("AIDA-X WaveNet models (aida-x-train \"architecture\": \"wavenet\") are not supported");
        throw std::runtime_error(
          "unrecognized model file: expected NAM (.nam), AIDA-X (RTNeural keras JSON) or Proteus (state_dict JSON)");
    }

    const bool resample = std::fabs(next->sampleRate - (double)sampleRate) > 0.5;
    rig::Resampler u, d;
    int maxBlock = maxFrames;
    if (resample)
    {
      u.Init(sampleRate, next->sampleRate);
      d.Init(next->sampleRate, sampleRate);
      maxBlock = u.MaxOutput(maxFrames);
    }
    next->Prepare(maxBlock);

    const bool norm = (flags & kFlagNormalize) != 0;
    bool fromMetadata = false;
    const char* source = "estimated";
    double loudness = 0.0;
    bool valid = false;
    if (next->hasLoudness && PlausibleLoudness(next->loudnessDb) && !(flags & kFlagIgnoreMetadataLoudness))
    {
      loudness = next->loudnessDb;
      valid = true;
      fromMetadata = true;
      source = "metadata";
    }
    else if (norm && (flags & kFlagLoudnessGiven))
    {
      loudness = givenLoudnessDb;
      valid = PlausibleLoudness(loudness);
      source = "provided";
    }
    else if (norm)
    {
      loudness = EstimateLoudnessDb(*next, maxBlock);
      valid = PlausibleLoudness(loudness);
    }

    runner = std::move(next);
    resampling = resample;
    latencySamples = 0;
    fifoLen = 0;
    underruns = 0;
    if (resampling)
    {
      up = std::move(u);
      down = std::move(d);
      modelBuf.assign((size_t)maxBlock + 8, 0.0f);
      downBuf.assign((size_t)down.MaxOutput(maxBlock) + 8, 0.0f);
      fifo.assign((size_t)maxFrames * 4 + 64, 0.0f);
      const float zeros[kFifoPrime] = {};
      PushFifo(zeros, kFifoPrime);
      latencySamples = (int)std::lround(up.LatencyOut() * sampleRate / runner->sampleRate + down.LatencyOut() + kFifoPrime);
      // The resamplers' history buffers grow on first use; run one block of silence now so the audio thread never does.
      std::vector<float> warm((size_t)maxFrames, 0.0f);
      for (int k = 0; k < 4; k++)
      {
        const int m = up.Process(warm.data(), maxFrames, modelBuf.data());
        down.Process(modelBuf.data(), m, downBuf.data());
      }
      up.Reset();
      down.Reset();
    }
    normalize = norm;
    loudnessValid = valid;
    loudnessDb = loudness;
    float target = 1.0f;
    if (norm && valid && (!fromMetadata || loudness <= 0.0))
    {
      const float db = std::clamp(kLoudnessTargetDb - (float)loudness, -kMaxNormalizeDb, kMaxNormalizeDb);
      target = std::pow(10.0f, db * 0.05f);
    }
    targetGain = target;
    ResetPost();
    fadeInRemaining = (flags & kFlagNoFade) ? 0 : kFadeInFrames;
    BuildInfo(source);
    return true;
  }
};

extern "C" {

RigModel* rigm_create(float sampleRate, int maxFrames)
{
  if (!(sampleRate >= 8000.0f && sampleRate <= 768000.0f) || maxFrames <= 0 || maxFrames > 65536)
    return nullptr;
  try
  {
    auto m = new RigModel();
    m->sampleRate = sampleRate;
    m->maxFrames = maxFrames;
    m->dcCoeff = 1.0f - 2.0f * (float)M_PI * kDcBlockerCutoffHz / sampleRate;
    return m;
  }
  catch (...)
  {
    return nullptr;
  }
}

void rigm_destroy(RigModel* m) { delete m; }

int rigm_load(RigModel* m, const char* text, size_t len, float slimSize, int flags, float loudnessDb)
{
  if (!m)
    return 0;
  try
  {
    m->error.clear();
    return m->Load(text, len, slimSize, flags, loudnessDb) ? 1 : 0;
  }
  catch (const std::exception& e)
  {
    m->error = e.what();
  }
  catch (...)
  {
    m->error = "unknown error while loading model";
  }
  return 0;
}

const char* rigm_info(const RigModel* m) { return m ? m->info.c_str() : "null"; }

const char* rigm_last_error(const RigModel* m) { return m ? m->error.c_str() : "null instance"; }

void rigm_process(RigModel* m, float* io, int frames)
{
  if (!m || !io || frames <= 0 || frames > m->maxFrames)
    return;
  m->Process(io, frames);
}

void rigm_set_param(RigModel* m, int index, float value)
{
  if (m && m->runner)
    m->runner->SetParam(index, value);
}

void rigm_reset(RigModel* m)
{
  if (!m || !m->runner)
    return;
  try
  {
    m->runner->Reset();
  }
  catch (...)
  {
  }
  if (m->resampling)
  {
    m->up.Reset();
    m->down.Reset();
    m->fifoLen = 0;
    const float zeros[kFifoPrime] = {};
    m->PushFifo(zeros, kFifoPrime);
  }
  m->ResetPost();
}

void rigm_reset_post(RigModel* m)
{
  if (m)
    m->ResetPost();
}

void rigm_set_raw_output(RigModel* m, int raw)
{
  if (m)
    m->rawOutput = raw != 0;
}

int rigm_latency(const RigModel* m) { return m ? m->latencySamples : 0; }

int rigm_underruns(const RigModel* m) { return m ? m->underruns : 0; }

int rigm_detect(const char* text, size_t len)
{
  try
  {
    return (int)rig::DetectFormat(nlohmann::json::parse(text, text + len));
  }
  catch (...)
  {
    return 0;
  }
}

const char* rigm_version()
{
  return "{\"engine\":\"0.1.0\",\"namCore\":\"0.6.0+d3189ed\",\"rtneural\":\"c74c295\"}";
}

} // extern "C"
