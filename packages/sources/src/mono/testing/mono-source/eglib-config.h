/* Ours, in place of the one eglib's configure writes: only what its headers need on Linux x86-64. */
#ifndef __EGLIB_CONFIG_H
#define __EGLIB_CONFIG_H
#include <stddef.h>
#include <sys/types.h>
#define G_GNUC_PRETTY_FUNCTION __PRETTY_FUNCTION__
#define G_GNUC_UNUSED __attribute__((__unused__))
#define G_BYTE_ORDER G_LITTLE_ENDIAN
#define G_GNUC_NORETURN __attribute__((__noreturn__))
#define G_SEARCHPATH_SEPARATOR ':'
#define G_DIR_SEPARATOR '/'
#define G_OS_UNIX
#define G_HAVE_ALLOCA_H
#define G_HAVE_UNISTD_H
typedef unsigned long gsize;
typedef signed long gssize;
typedef int GPid;
#endif
