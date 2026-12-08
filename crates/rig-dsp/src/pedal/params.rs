use crate::registry::FamilyInfo;

/// A full parameter vector for one block, filled by name. Control-thread only.
pub struct Params {
    info: &'static FamilyInfo,
    v: Vec<f32>,
}

impl Params {
    pub fn new(info: &'static FamilyInfo) -> Self {
        Self { info, v: info.params.iter().map(|p| p.default).collect() }
    }

    pub fn set(&mut self, id: &str, v: f64) -> &mut Self {
        let i = self.info.index(id).unwrap_or_else(|| panic!("{}: no parameter {id}", self.info.id));
        self.v[i] = v as f32;
        self
    }

    pub fn band(&mut self, i: usize, kind: f64, hz: f64, q: f64, db: f64) -> &mut Self {
        let b = 3 + 4 * i;
        self.v[b] = kind as f32;
        self.v[b + 1] = hz as f32;
        self.v[b + 2] = q as f32;
        self.v[b + 3] = db as f32;
        self
    }

    pub fn into_vec(self) -> Vec<f32> {
        self.v
    }
}
