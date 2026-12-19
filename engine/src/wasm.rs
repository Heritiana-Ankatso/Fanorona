//! WebAssembly interface: one engine instance, FEP commands in, text out.
//!
//! JavaScript side (see `wasm/fanorona-engine.js`):
//!   ptr = fep_alloc(len); write UTF-8 command bytes at ptr;
//!   out = fep_command(ptr, len); text = bytes at out, length fep_output_len().
//! The module imports `env.now_ms` (return `performance.now()`).

use crate::protocol::Engine;

static mut ENGINE: Option<Engine> = None;
static mut INPUT: Vec<u8> = Vec::new();
static mut OUTPUT: String = String::new();

#[allow(static_mut_refs)]
fn engine() -> &'static mut Engine {
    unsafe { ENGINE.get_or_insert_with(Engine::new) }
}

/// Reserve `len` bytes for the next command and return where to write them.
#[no_mangle]
#[allow(static_mut_refs)]
pub extern "C" fn fep_alloc(len: usize) -> *mut u8 {
    unsafe {
        INPUT.clear();
        INPUT.resize(len, 0);
        INPUT.as_mut_ptr()
    }
}

/// Run the command(s) written at `ptr` (one per line). Returns a pointer to the UTF-8 response.
#[no_mangle]
#[allow(static_mut_refs)]
pub extern "C" fn fep_command(ptr: *const u8, len: usize) -> *const u8 {
    unsafe {
        let bytes = std::slice::from_raw_parts(ptr, len);
        let text = String::from_utf8_lossy(bytes).into_owned();
        OUTPUT.clear();
        let e = engine();
        for line in text.lines() {
            let mut out = String::new();
            e.handle(line, &mut out);
            OUTPUT.push_str(&out);
        }
        OUTPUT.as_ptr()
    }
}

/// Length in bytes of the last response.
#[no_mangle]
#[allow(static_mut_refs)]
pub extern "C" fn fep_output_len() -> usize {
    unsafe { OUTPUT.len() }
}

/// Load endgame tables from a bundle (`fanorona-engine study tb-bundle`) written at the
/// pointer `fep_alloc` returned. Returns the largest stone count loaded, or 0 on error.
#[no_mangle]
#[allow(static_mut_refs)]
pub extern "C" fn tb_load(ptr: *const u8, len: usize) -> u32 {
    let bytes = unsafe { std::slice::from_raw_parts(ptr, len) };
    match crate::egtb::Tablebase::from_bundle(bytes) {
        Ok(t) => {
            let n = t.max_stones as u32;
            engine().searcher.add_tables(t);
            // The bundle bytes are no longer needed: give their memory back to the allocator.
            unsafe {
                INPUT = Vec::new();
            }
            n
        }
        Err(_) => 0,
    }
}
