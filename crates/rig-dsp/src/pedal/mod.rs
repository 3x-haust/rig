//! Catalog pedals: control values (by role) to block parameters, ported from src/audio/families.ts,
//! around.ts, options.ts, pedal.ts and the legacy models of models.ts. The control-to-role mapping
//! (`roleOf`, `pedalParams`) stays in TypeScript; it hands over a [`PedalSpec`] per pedal.

pub mod chain;
pub mod legacy;
pub mod map;
pub mod models;
pub mod options;
pub mod params;
pub mod roles;
pub mod spec;

pub use map::{cal_target, is_drive, Center, Model, Pedal, PedalMap};
pub use roles::RoleView;
pub use spec::{CaptureSpec, ParamDef, PedalSpec, Values};
