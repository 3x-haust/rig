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

/// CPU time the calling thread has used, in nanoseconds (None where the platform has no cheap,
/// fine-grained per-thread clock). Against wall-clock time it tells real work from preemption.
#[inline]
pub fn thread_cpu_ns() -> Option<u64> {
    #[cfg(target_os = "macos")]
    unsafe {
        extern "C" {
            fn clock_gettime_nsec_np(clock: u32) -> u64;
        }
        const CLOCK_THREAD_CPUTIME_ID: u32 = 16;
        Some(clock_gettime_nsec_np(CLOCK_THREAD_CPUTIME_ID))
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    unsafe {
        #[repr(C)]
        struct Timespec {
            sec: i64,
            nsec: i64,
        }
        extern "C" {
            fn clock_gettime(clock: i32, ts: *mut Timespec) -> i32;
        }
        let mut ts = Timespec { sec: 0, nsec: 0 };
        (clock_gettime(3, &mut ts) == 0).then(|| ts.sec as u64 * 1_000_000_000 + ts.nsec as u64)
    }
    #[cfg(not(unix))]
    {
        None
    }
}

/// The calling thread's real-time scheduling, as (period, computation, constraint) in microseconds.
/// None when the thread runs under the ordinary time-sharing policy.
pub fn realtime_policy() -> Option<(f32, f32, f32)> {
    #[cfg(target_os = "macos")]
    unsafe {
        extern "C" {
            fn pthread_self() -> usize;
            fn pthread_mach_thread_np(t: usize) -> u32;
            fn thread_policy_get(thread: u32, flavor: u32, info: *mut u32, count: *mut u32, get_default: *mut i32) -> i32;
            fn mach_timebase_info(info: *mut [u32; 2]) -> i32;
        }
        const THREAD_TIME_CONSTRAINT_POLICY: u32 = 2;
        let mut info = [0u32; 4];
        let mut count = 4u32;
        let mut get_default = 0i32;
        let thread = pthread_mach_thread_np(pthread_self());
        if thread_policy_get(thread, THREAD_TIME_CONSTRAINT_POLICY, info.as_mut_ptr(), &mut count, &mut get_default) != 0 || get_default != 0 {
            return None;
        }
        let mut tb = [0u32; 2];
        mach_timebase_info(&mut tb);
        let us = |t: u32| (t as f64 * tb[0] as f64 / tb[1].max(1) as f64 / 1000.0) as f32;
        Some((us(info[0]), us(info[1]), us(info[2])))
    }
    #[cfg(not(target_os = "macos"))]
    {
        None
    }
}

/// Wires `data`'s pages into RAM, so the audio thread never waits on a page coming back from swap or
/// compressed memory. Off the audio thread only; returns whether it worked.
pub fn lock_pages<T>(data: &[T]) -> bool {
    #[cfg(unix)]
    unsafe {
        extern "C" {
            fn mlock(addr: *const std::ffi::c_void, len: usize) -> i32;
        }
        let len = std::mem::size_of_val(data);
        len > 0 && mlock(data.as_ptr() as *const _, len) == 0
    }
    #[cfg(not(unix))]
    {
        let _ = data;
        false
    }
}

/// Undoes [`lock_pages`].
pub fn unlock_pages<T>(data: &[T]) {
    #[cfg(unix)]
    unsafe {
        extern "C" {
            fn munlock(addr: *const std::ffi::c_void, len: usize) -> i32;
        }
        let len = std::mem::size_of_val(data);
        if len > 0 {
            munlock(data.as_ptr() as *const _, len);
        }
    }
    #[cfg(not(unix))]
    let _ = data;
}
