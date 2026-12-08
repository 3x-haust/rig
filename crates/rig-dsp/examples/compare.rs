use rig_dsp::cases::{compare, load, run};
use std::collections::BTreeMap;

fn f(v: Option<f64>, k: usize) -> String {
    v.map_or("-".into(), |x| format!("{x:.k$}"))
}

fn main() {
    let only: Vec<String> = std::env::args().skip(1).collect();
    let (fx, web, di) = load();
    let mut fams: BTreeMap<String, Vec<String>> = BTreeMap::new();
    println!("{:<52} {:>7} {:>7} {:>6} {:>6} {:>6} {:>6} {:>6} {:>7} {:>6} {:>5}", "case", "lvl", "implvl", "di", "sweep", "imp", "thd", "env", "decay", "echo", "rate");
    for c in &fx.cases {
        if !only.is_empty() && !only.iter().any(|o| c.id.contains(o.as_str()) || c.family == *o) {
            continue;
        }
        let Some(w) = web.get(&c.id) else { continue };
        let r = run(c, &fx.specs, &di);
        let d = compare(&r, w);
        let line = format!(
            "{:<52} {:>7.2} {:>7.2} {:>6} {:>6} {:>6} {:>6} {:>6} {:>7} {:>6} {:>5}",
            &c.id[..c.id.len().min(52)],
            d.level_db,
            d.imp_level_db,
            f(d.di_spec_db, 2),
            f(d.sweep_spec_db, 2),
            f(d.imp_spec_db, 2),
            f(d.thd_db, 1),
            f(d.env_db, 2),
            f(d.decay_ratio, 2),
            f(d.echo_ms, 1),
            f(d.rate_ratio, 2)
        );
        println!("{line}");
        fams.entry(c.family.clone()).or_default().push(line);
    }
}
