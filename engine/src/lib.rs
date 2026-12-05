//! Fanorona engine: rules for Fanoron-telo, -dimy and -sivy, a searching
//! engine with strength levels, and the FEP text protocol.

pub mod clock;
pub mod egtb;
pub mod eval;
pub mod game;
pub mod geometry;
pub mod moves;
pub mod position;
pub mod protocol;
pub mod rules;
pub mod search;
pub mod selfplay;
pub mod solve;
#[cfg(not(target_arch = "wasm32"))]
pub mod study;
#[cfg(target_arch = "wasm32")]
pub mod wasm;
