use rig_dsp::analysis::{self, measure};
use rig_dsp::cases::render;
use rig_dsp::dsp::reverb::Space;
use rig_dsp::fam::reverb::{Reverb, INFO};
use rig_dsp::pedal::map::reverb_rt;
use rig_dsp::Block;

fn tank(i: usize, rt: f64, x: &[f32]) -> (f64, f64) {
    let mut r = Reverb::new();
    let set = |r: &mut Reverb, k: &str, v: f64| r.set_param(INFO.index(k).unwrap(), v as f32);
    set(&mut r, "space", i as f64);
    set(&mut r, "decay_s", rt);
    set(&mut r, "pre_s", 0.0);
    set(&mut r, "tone_hz", 22000.0);
    set(&mut r, "hp_hz", 10.0);
    set(&mut r, "dry", 0.0);
    set(&mut r, "wet", 1.0);
    let (l, rr) = render(&mut r, x, 64);
    let m = measure("imp_long", x, &l, &rr);
    ((m.decay[1] + m.decay[2] + m.decay[3]) / 3.0, m.level_db)
}

fn main() {
    if std::env::args().nth(1).as_deref() == Some("curve") {
        let x = analysis::signal("imp_long", &[]).unwrap();
        for i in [0usize, 1] {
            let row: Vec<String> = [0.1, 0.2, 0.3, 0.5, 0.75, 1.0, 1.5, 2.0, 3.0, 4.0, 6.0, 8.0, 11.0, 15.0, 20.0].iter().map(|rt| { let (m, l) = tank(i, *rt, &x); format!("{rt}:{m:.3}/{l:.2}") }).collect();
            println!("{i} {}", row.join(" "));
        }
        return;
    }
    let irs: serde_json::Value = serde_json::from_slice(&std::fs::read(rig_dsp::cases::fixtures_dir().join("irs.json")).unwrap()).unwrap();
    let x = analysis::signal("imp_long", &[]).unwrap();
    for (i, name) in ["spring", "plate", "room", "hall", "star"].iter().enumerate() {
        let space = Space::from_index(i as f32);
        let table = irs[name]["by_keep"].as_array().unwrap();
        let mut diffs = Vec::new();
        for row in table.iter() {
            let keep = row[0].as_f64().unwrap();
            let (web_rt, web_lvl) = (row[1].as_f64().unwrap(), row[2].as_f64().unwrap());
            let mut r = Reverb::new();
            let set = |r: &mut Reverb, k: &str, v: f64| r.set_param(INFO.index(k).unwrap(), v as f32);
            set(&mut r, "space", i as f64);
            set(&mut r, "decay_s", reverb_rt(space, keep));
            set(&mut r, "pre_s", 0.0);
            set(&mut r, "tone_hz", 22000.0);
            set(&mut r, "hp_hz", 10.0);
            set(&mut r, "dry", 0.0);
            set(&mut r, "wet", 1.0);
            let (l, rr) = render(&mut r, &x, 64);
            let m = measure("imp_long", &x, &l, &rr);
            let rt = (m.decay[1] + m.decay[2] + m.decay[3]) / 3.0;
            diffs.push(web_lvl - m.level_db);
            if std::env::var("V").is_ok() { println!("{name:<7} keep {keep:.2} rt web {web_rt:.2} rust {rt:.2} (set {:.2})  level web {web_lvl:.2} rust {:.2}  trim {:.2}", reverb_rt(space, keep), m.level_db, web_lvl - m.level_db); }
        }
        println!("{name}: [{}],", diffs.iter().map(|d| format!("{d:.2}")).collect::<Vec<_>>().join(", "));
    }
}
