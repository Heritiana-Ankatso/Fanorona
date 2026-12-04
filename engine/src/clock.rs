//! Milliseconds since an arbitrary origin. Native builds use the OS clock;
//! WASM builds import `env.now_ms` from JavaScript (e.g. `() => performance.now()`).

#[cfg(not(target_arch = "wasm32"))]
pub fn now_ms() -> f64 {
    use std::sync::OnceLock;
    use std::time::Instant;
    static START: OnceLock<Instant> = OnceLock::new();
    START.get_or_init(Instant::now).elapsed().as_secs_f64() * 1000.0
}

#[cfg(target_arch = "wasm32")]
mod imp {
    #[link(wasm_import_module = "env")]
    extern "C" {
        pub fn now_ms() -> f64;
    }
}

#[cfg(target_arch = "wasm32")]
pub fn now_ms() -> f64 {
    unsafe { imp::now_ms() }
}

/// Seed for the random number generator.
pub fn seed() -> u64 {
    let t = now_ms();
    (t * 1000.0) as u64 ^ 0x5DEECE66D
}
