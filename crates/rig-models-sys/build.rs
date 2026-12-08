use std::path::{Path, PathBuf};

fn sources(dir: &Path, out: &mut Vec<PathBuf>) {
    let mut entries: Vec<_> = std::fs::read_dir(dir)
        .unwrap_or_else(|e| panic!("{}: {e}", dir.display()))
        .filter_map(|e| e.ok().map(|e| e.path()))
        .filter(|p| p.extension().is_some_and(|x| x == "cpp"))
        .collect();
    entries.sort();
    out.extend(entries);
}

fn main() {
    let manifest = PathBuf::from(std::env::var("CARGO_MANIFEST_DIR").unwrap());
    let engine = manifest.join("../../third_party/rig-engine");
    let nam = engine.join("third_party/NeuralAmpModelerCore");
    let rtn = engine.join("third_party/RTNeural");
    let json = nam.join("Dependencies/nlohmann/json.hpp");
    for required in [nam.join("NAM/dsp.h"), rtn.join("RTNeural/RTNeural.h"), nam.join("Dependencies/eigen/Eigen/Dense")] {
        if !required.exists() {
            panic!("missing {}: run `git submodule update --init --recursive`", required.display());
        }
    }

    let mut files = vec![
        manifest.join("csrc/rig_capi.cpp"),
        engine.join("src/cpp/nam_model.cpp"),
        engine.join("src/cpp/rtn_models.cpp"),
    ];
    sources(&nam.join("NAM"), &mut files);
    sources(&nam.join("NAM/wavenet"), &mut files);
    let rt_check = std::env::var_os("CARGO_FEATURE_RT_CHECK").is_some();
    if rt_check {
        files.push(manifest.join("csrc/rt_check.cpp"));
    }

    let target_os = std::env::var("CARGO_CFG_TARGET_OS").unwrap();
    let target_arch = std::env::var("CARGO_CFG_TARGET_ARCH").unwrap();
    let msvc = std::env::var("CARGO_CFG_TARGET_ENV").unwrap() == "msvc";

    let mut b = cc::Build::new();
    b.cpp(true)
        .std("c++20")
        .opt_level(3)
        .warnings(false)
        .files(&files)
        .include(nam.join("Dependencies/eigen"))
        .include(nam.join("Dependencies/nlohmann"))
        .include(&nam)
        .include(&rtn)
        .include(engine.join("src/cpp"))
        .include(manifest.join("csrc"))
        .define("NAM_SAMPLE_FLOAT", None)
        .define("NAM_USE_INLINE_GEMM", None)
        .define("NAM_ENABLE_A2_FAST", None)
        .define("EIGEN_STACK_ALLOCATION_LIMIT", "131072")
        .define("RTNEURAL_USE_EIGEN", "1")
        .define("RTNEURAL_DEFAULT_ALIGNMENT", "16")
        .define("RTNEURAL_NAMESPACE", "RTNeural");
    if rt_check {
        b.define("RIG_RT_CHECK", None).define("EIGEN_RUNTIME_NO_MALLOC", None);
    } else {
        b.define("NDEBUG", None);
    }

    let rt_header = manifest.join("csrc/rt_check.h");
    if msvc {
        b.flag("/EHsc")
            .flag("/bigobj")
            .flag("/permissive-")
            .flag("/Zc:__cplusplus")
            .flag("/utf-8")
            .define("NOMINMAX", None)
            .define("WIN32_LEAN_AND_MEAN", None)
            .define("_USE_MATH_DEFINES", None)
            .flag(format!("/FI{}", rt_header.display()))
            .flag(format!("/FI{}", json.display()));
    } else {
        b.flag("-include").flag(rt_header.to_str().unwrap());
        b.flag("-include").flag(json.to_str().unwrap());
        if target_os == "windows" {
            b.define("_USE_MATH_DEFINES", None).define("NOMINMAX", None);
        }
    }
    if target_os == "macos" && target_arch == "x86_64" {
        b.flag("-mmacosx-version-min=10.15");
    }
    b.link_lib_modifier("+whole-archive");
    b.compile("rig_models");

    println!("cargo:rerun-if-changed=csrc");
    println!("cargo:rerun-if-changed={}", engine.join("src/cpp").display());
    println!("cargo:rerun-if-env-changed=CARGO_FEATURE_RT_CHECK");
}
