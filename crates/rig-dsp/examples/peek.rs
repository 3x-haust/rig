use rig_dsp::cases::{load, run};
fn main() {
    let id = std::env::args().nth(1).unwrap();
    let (fx, web, di) = load();
    let c = fx.cases.iter().find(|c| c.id == id).unwrap();
    let r = run(c, &fx.specs, &di);
    for (s, w) in &web[&id] {
        let m = &r[s];
        println!("{s}: level rust {:.2} web {:.2}", m.level_db, w.level_db);
        if !m.steps.is_empty() {
            for (a, b) in m.steps.iter().zip(&w.steps) {
                println!("   gain {:.2}/{:.2} thd {:.1}/{:.1}", a[0], b[0], a[3], b[3]);
            }
        }
        if !m.bands.is_empty() {
            println!("   bands r {:?}", m.bands.iter().map(|v| (v * 10.0).round() / 10.0).collect::<Vec<_>>());
            println!("   bands w {:?}", w.bands);
        }
        if !m.decay.is_empty() { println!("   decay r {:?} w {:?}", m.decay, w.decay); }
        println!("   echo {:?}/{:?} rate {:?}/{:?} mod {:?}/{:?} side {:?}/{:?}", m.echo_ms, w.echo_ms, m.rate_hz, w.rate_hz, m.mod_db, w.mod_db, m.side_db, w.side_db);
    }
}
