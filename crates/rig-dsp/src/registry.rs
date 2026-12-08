use crate::block::Block;
use crate::fam;
use serde::Serialize;

#[derive(Serialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Taper {
    Linear,
    Log,
}

#[derive(Serialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum ParamKind {
    Continuous,
    Toggle,
    Choice,
}

#[derive(Serialize, Clone, Copy, Debug)]
pub struct ParamInfo {
    pub id: &'static str,
    pub label: &'static str,
    pub unit: &'static str,
    pub min: f32,
    pub max: f32,
    pub default: f32,
    pub taper: Taper,
    pub kind: ParamKind,
    pub options: &'static [&'static str],
}

#[derive(Serialize, Clone, Copy, Debug)]
pub struct FamilyInfo {
    pub id: &'static str,
    pub category: &'static str,
    pub label: &'static str,
    pub stereo: bool,
    pub params: &'static [ParamInfo],
}

impl FamilyInfo {
    pub fn index(&self, id: &str) -> Option<usize> {
        self.params.iter().position(|p| p.id == id)
    }
}

pub const fn lin(id: &'static str, label: &'static str, unit: &'static str, min: f32, max: f32, default: f32) -> ParamInfo {
    ParamInfo { id, label, unit, min, max, default, taper: Taper::Linear, kind: ParamKind::Continuous, options: &[] }
}

pub const fn log(id: &'static str, label: &'static str, unit: &'static str, min: f32, max: f32, default: f32) -> ParamInfo {
    ParamInfo { id, label, unit, min, max, default, taper: Taper::Log, kind: ParamKind::Continuous, options: &[] }
}

pub const fn toggle(id: &'static str, label: &'static str, default: f32) -> ParamInfo {
    ParamInfo { id, label, unit: "", min: 0.0, max: 1.0, default, taper: Taper::Linear, kind: ParamKind::Toggle, options: &[] }
}

pub const fn choice(id: &'static str, label: &'static str, options: &'static [&'static str], default: f32) -> ParamInfo {
    ParamInfo { id, label, unit: "", min: 0.0, max: (options.len() - 1) as f32, default, taper: Taper::Linear, kind: ParamKind::Choice, options }
}

static FAMILIES: [FamilyInfo; 24] = [
    fam::drive::INFO,
    fam::rat::INFO,
    fam::compressor::INFO,
    fam::compressor::COMP_INFO,
    fam::compressor::LIMITER_INFO,
    fam::gate::INFO,
    fam::gate::GATE_INFO,
    fam::clip::INFO,
    fam::wah::INFO,
    fam::eq::INFO,
    fam::chorus::INFO,
    fam::phaser::INFO,
    fam::tremolo::INFO,
    fam::delay::INFO,
    fam::reverb::INFO,
    fam::octave::INFO,
    fam::synth::INFO,
    fam::freeze::INFO,
    fam::ringmod::INFO,
    fam::lofi::INFO,
    fam::volume::INFO,
    fam::volume::THRU_INFO,
    fam::around::INFO,
    fam::amp::INFO,
];

/// Every block the crate can build, with its parameters (index = position in `params`).
pub fn families() -> &'static [FamilyInfo] {
    &FAMILIES
}

pub fn info(id: &str) -> Option<&'static FamilyInfo> {
    let id = block_for_family(id);
    FAMILIES.iter().find(|f| f.id == id)
}

/// Maps the web app's family names (`dsp.family` in the catalog) to the block that renders them.
pub fn block_for_family(f: &str) -> &str {
    match f {
        "overdrive-soft" | "overdrive-transparent" | "overdrive-amp" | "distortion-hard" | "fuzz-germanium" | "fuzz-muff" | "boost" | "bass-preamp" => "drive",
        "eq-graphic" => "eq",
        "flanger" => "chorus",
        "vibe" => "phaser",
        "delay-digital" | "delay-analog" | "delay-tape" => "delay",
        "other" => "thru",
        x => x,
    }
}

/// Builds a block by id (or by a catalog family name). Allocation happens here and in `prepare`.
pub fn create(family_id: &str) -> Option<Box<dyn Block>> {
    Some(match block_for_family(family_id) {
        "drive" => Box::new(fam::drive::Drive::new()),
        "rat" => Box::new(fam::rat::Rat::new()),
        "compressor" => Box::new(fam::compressor::Compressor::new()),
        "comp" => Box::new(fam::compressor::RawComp::new(false)),
        "limiter" => Box::new(fam::compressor::RawComp::new(true)),
        "noise-gate" => Box::new(fam::gate::NoiseGate::new()),
        "gate" => Box::new(fam::gate::NoiseGate::raw()),
        "clip" => Box::new(fam::clip::ClipBlock::new()),
        "wah" => Box::new(fam::wah::Wah::new()),
        "eq" => Box::new(fam::eq::Eq::new()),
        "chorus" => Box::new(fam::chorus::Chorus::new()),
        "phaser" => Box::new(fam::phaser::Phaser::new()),
        "tremolo" => Box::new(fam::tremolo::Tremolo::new()),
        "delay" => Box::new(fam::delay::DelayBlock::new()),
        "reverb" => Box::new(fam::reverb::Reverb::new()),
        "octave" => Box::new(fam::octave::Octave::new()),
        "synth" => Box::new(fam::synth::Synth::new()),
        "freeze" => Box::new(fam::freeze::Freeze::new()),
        "ringmod" => Box::new(fam::ringmod::RingMod::new()),
        "lofi" => Box::new(fam::lofi::Lofi::new()),
        "volume" => Box::new(fam::volume::Volume::new()),
        "thru" => Box::new(fam::volume::Thru),
        "around" => Box::new(fam::around::Around::new(None)),
        "amp-eq" => Box::new(fam::amp::AmpEq::new()),
        _ => return None,
    })
}
