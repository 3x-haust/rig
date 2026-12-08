//! Audio-thread hygiene: denormal flushing and the debug allocation guard.

/// Sets flush-to-zero (and denormals-are-zero on x86) for the current thread and returns the previous control word.
#[inline]
pub fn flush_denormals() -> usize {
    #[cfg(target_arch = "aarch64")]
    unsafe {
        let prev: usize;
        std::arch::asm!("mrs {}, fpcr", out(reg) prev, options(nomem, nostack, preserves_flags));
        std::arch::asm!("msr fpcr, {}", in(reg) prev | (1 << 24), options(nomem, nostack, preserves_flags));
        prev
    }
    #[cfg(any(target_arch = "x86_64", target_arch = "x86"))]
    unsafe {
        let mut csr: u32 = 0;
        std::arch::asm!("stmxcsr [{}]", in(reg) &mut csr, options(nostack, preserves_flags));
        let next = csr | 0x8040;
        std::arch::asm!("ldmxcsr [{}]", in(reg) &next, options(nostack, preserves_flags));
        csr as usize
    }
    #[cfg(not(any(target_arch = "aarch64", target_arch = "x86_64", target_arch = "x86")))]
    {
        0
    }
}

#[inline]
pub fn restore_fp_mode(prev: usize) {
    #[cfg(target_arch = "aarch64")]
    unsafe {
        std::arch::asm!("msr fpcr, {}", in(reg) prev, options(nomem, nostack, preserves_flags));
    }
    #[cfg(any(target_arch = "x86_64", target_arch = "x86"))]
    unsafe {
        let csr = prev as u32;
        std::arch::asm!("ldmxcsr [{}]", in(reg) &csr, options(nostack, preserves_flags));
    }
    #[cfg(not(any(target_arch = "aarch64", target_arch = "x86_64", target_arch = "x86")))]
    let _ = prev;
}

/// Flushes denormals while alive and restores the previous mode on drop (offline rendering, tests).
pub struct DenormalScope(usize);

impl DenormalScope {
    pub fn new() -> Self {
        DenormalScope(flush_denormals())
    }
}

impl Default for DenormalScope {
    fn default() -> Self {
        Self::new()
    }
}

impl Drop for DenormalScope {
    fn drop(&mut self) {
        restore_fp_mode(self.0)
    }
}

/// Runs `f` with heap use forbidden in debug builds (aborts if the binary installs
/// `assert_no_alloc::AllocDisabler` as its global allocator, as rig-cli and the tests do).
#[inline]
pub fn no_alloc<T>(f: impl FnOnce() -> T) -> T {
    #[cfg(debug_assertions)]
    {
        assert_no_alloc::assert_no_alloc(f)
    }
    #[cfg(not(debug_assertions))]
    {
        f()
    }
}
