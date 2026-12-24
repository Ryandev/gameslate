/* Ours, in place of the one Mono's configure writes: only what its headers need to compile for Linux
 * on x86-64. Unity's player build (its external/buildscripts/build.pl) adds `--enable-minimal=com`;
 * it turns on neither netcore, big arrays nor the small config, the switches that move a struct. */
#define SIZEOF_VOID_P 8
#define SIZEOF_REGISTER 8
#define TARGET_SIZEOF_VOID_P 8
#define TARGET_BYTE_ORDER G_LITTLE_ENDIAN
#define TARGET_AMD64 1
#define HOST_AMD64 1
#define HOST_LINUX 1
#define HAVE_BOEHM_GC 1
#define DISABLE_COM 1
#define UNITY 1
#define HAVE_PTHREAD_H 1
#define HAVE_UNISTD_H 1
#define HAVE_SYS_TIME_H 1
#define HAVE_SEMAPHORE_H 1
#define USE_GCC_ATOMIC_OPS 1
