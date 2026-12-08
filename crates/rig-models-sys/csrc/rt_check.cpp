// Allocation tripwire for tests: counts C++ heap use (operator new/delete and Eigen) on threads marked real-time.
#include <atomic>
#include <cstdlib>
#include <new>

#include <Eigen/Core>

namespace
{
thread_local bool tRealtime = false;
std::atomic<long> gViolations{0};
std::atomic<const char*> gLast{""};

void Note()
{
  if (tRealtime)
  {
    gLast.store("operator new/delete", std::memory_order_relaxed);
    gViolations.fetch_add(1, std::memory_order_relaxed);
  }
}
} // namespace

extern "C" {

void rigm_rt_violation(const char* what)
{
  gLast.store(what, std::memory_order_relaxed);
  gViolations.fetch_add(1, std::memory_order_relaxed);
}

const char* rigm_rt_last() { return gLast.load(std::memory_order_relaxed); }

void rigm_rt_enter()
{
  tRealtime = true;
  Eigen::internal::set_is_malloc_allowed(false);
  Eigen::internal::set_is_free_allowed(false);
}

void rigm_rt_leave()
{
  tRealtime = false;
  Eigen::internal::set_is_malloc_allowed(true);
  Eigen::internal::set_is_free_allowed(true);
}

long rigm_rt_violations() { return gViolations.load(std::memory_order_relaxed); }

} // extern "C"

void* operator new(std::size_t n)
{
  Note();
  if (void* p = std::malloc(n ? n : 1))
    return p;
  throw std::bad_alloc();
}

void* operator new[](std::size_t n)
{
  Note();
  if (void* p = std::malloc(n ? n : 1))
    return p;
  throw std::bad_alloc();
}

void* operator new(std::size_t n, const std::nothrow_t&) noexcept
{
  Note();
  return std::malloc(n ? n : 1);
}

void* operator new[](std::size_t n, const std::nothrow_t&) noexcept
{
  Note();
  return std::malloc(n ? n : 1);
}

void operator delete(void* p) noexcept
{
  if (p)
    Note();
  std::free(p);
}

void operator delete[](void* p) noexcept
{
  if (p)
    Note();
  std::free(p);
}

void operator delete(void* p, std::size_t) noexcept
{
  if (p)
    Note();
  std::free(p);
}

void operator delete[](void* p, std::size_t) noexcept
{
  if (p)
    Note();
  std::free(p);
}
