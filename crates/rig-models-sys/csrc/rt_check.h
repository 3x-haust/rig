#pragma once

#ifdef RIG_RT_CHECK
extern "C" void rigm_rt_violation(const char* what);
#define eigen_assert(x)                                                                                                \
  do                                                                                                                   \
  {                                                                                                                    \
    if (!(x))                                                                                                          \
      rigm_rt_violation(#x);                                                                                           \
  } while (false)
#endif
