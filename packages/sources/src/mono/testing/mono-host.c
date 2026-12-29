/* Runs a Unity game's own Mono with none of the game: prints what Mono itself says of the classes of
 * two assemblies, then waits to be read (mono-library.test.ts, MONO-06). Given a line, it sets up the
 * classes it had left (`later` lines) and waits again.
 *   mono-host <Mono library> <Managed folder> <Mono etc folder> <runtime version>
 * Builds for Linux, and for Windows (to run a Windows library under Proton). */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#ifdef _WIN32
#include <fcntl.h>
#include <io.h>
#include <windows.h>
#define OPEN(file) ((P)LoadLibraryA(file))
#define FIND(library, name) ((P)GetProcAddress((HMODULE)(library), name))
#else
#include <dlfcn.h>
#define OPEN(file) dlopen(file, RTLD_NOW | RTLD_GLOBAL)
#define FIND(library, name) dlsym(library, name)
#endif

typedef void *P;
#define MONO(r, n, ...) static r (*n)(__VA_ARGS__)
MONO(P, mono_jit_init_version, const char *, const char *);
MONO(void, mono_set_dirs, const char *, const char *);
MONO(void, mono_set_assemblies_path, const char *);
MONO(P, mono_domain_assembly_open, P, const char *);
MONO(P, mono_assembly_get_image, P);
MONO(P, mono_get_corlib, void);
MONO(P, mono_get_int32_class, void);
MONO(int, mono_image_get_table_rows, P, int);
MONO(P, mono_class_get, P, unsigned);
MONO(const char *, mono_class_get_name, P);
MONO(const char *, mono_class_get_namespace, P);
MONO(P, mono_class_get_nesting_type, P);
MONO(P, mono_class_get_parent, P);
MONO(int, mono_class_init, P);
MONO(int, mono_class_is_valuetype, P);
MONO(P, mono_class_get_fields, P, P *);
MONO(const char *, mono_field_get_name, P);
MONO(unsigned, mono_field_get_offset, P);
MONO(unsigned, mono_field_get_flags, P);
MONO(P, mono_class_vtable, P, P);
MONO(P, mono_vtable_get_static_field_data, P);
MONO(P, mono_string_new, P, const char *);
MONO(P, mono_array_new, P, P, size_t);
MONO(char *, mono_array_addr_with_size, P, int, size_t);
MONO(unsigned, mono_gchandle_new, P, int);

#define TYPES 2
#define TYPE_TOKEN 0x02000000

static void need(P library, const char *name, P *into) {
    *into = FIND(library, name);
    if (!*into) {
        fprintf(stderr, "the library exports no %s\n", name);
        exit(2);
    }
}
#define NEED(n) need(library, #n, (P *)&n)

/* a class as a query names it, `Outer/Inner` when nested; the outermost one's namespace */
static const char *path_of(P cls, char *into, size_t size) {
    P outer = mono_class_get_nesting_type(cls);
    if (!outer) {
        snprintf(into, size, "%s", mono_class_get_name(cls));
        return mono_class_get_namespace(cls);
    }
    const char *space = path_of(outer, into, size);
    size_t length = strlen(into);
    snprintf(into + length, size - length, "/%s", mono_class_get_name(cls));
    return space;
}

static void list_fields(P cls) {
    P field, at = 0;
    while ((field = mono_class_get_fields(cls, &at)))
        printf("\t%s %d %u", mono_field_get_name(field), (int)mono_field_get_offset(field),
               mono_field_get_flags(field));
}

static void fields_of(P cls) {
    list_fields(cls);
    printf("\n");
}

/* a class with a parent made from a generic one (`Holder<Pin>`): all its parents' fields, nearest first */
static void inherited_of(P cls, const char *assembly, const char *space, const char *name) {
    P parent = mono_class_get_parent(cls);
    while (parent && !strchr(mono_class_get_name(parent), '`')) parent = mono_class_get_parent(parent);
    if (!parent) return;
    printf("inherits\t%s\t%s\t%s\t0", assembly, space, name);
    for (P p = mono_class_get_parent(cls); p; p = mono_class_get_parent(p)) list_fields(p);
    printf("\n");
}

static void statics_of(P cls, P table, const char *assembly) {
    char name[4096];
    const char *space = path_of(cls, name, sizeof name);
    printf("statics\t%s\t%s\t%s\t%llu\n", assembly, space, name,
           (unsigned long long)(size_t)mono_vtable_get_static_field_data(table));
}

/* classes laid out but not set up until the reader has looked at them once */
#define LATER 400
static P later[LATER];
static int later_count = 0;

/* every tenth class is only named, so Mono lists it without finishing it (an `unused` line) */
static void classes(P domain, P image, const char *assembly) {
    int count = mono_image_get_table_rows(image, TYPES);
    for (int i = 2; i <= count; i++) {
        P cls = mono_class_get(image, TYPE_TOKEN | i);
        if (!cls) continue;
        char name[4096];
        const char *space = path_of(cls, name, sizeof name);
        if (i % 10 == 0) {
            printf("unused\t%s\t%s\t%s\n", assembly, space, name);
            continue;
        }
        if (!mono_class_init(cls)) continue;
        if (i % 10 == 5 && later_count < LATER && !strchr(name, '`')) {
            later[later_count++] = cls;
            printf("later\t%s\t%s\t%s\t%d", assembly, space, name, mono_class_is_valuetype(cls));
            fields_of(cls);
            continue;
        }
        /* before the fields: making it is what marks the per-thread ones (offset -1). An open
         * generic class has no statics of its own */
        P table = strchr(name, '`') ? 0 : mono_class_vtable(domain, cls);
        printf("class\t%s\t%s\t%s\t%d", assembly, space, name, mono_class_is_valuetype(cls));
        fields_of(cls);
        if (table) statics_of(cls, table, assembly);
        if (table) inherited_of(cls, assembly, space, name);
    }
}

int main(int argc, char **argv) {
    if (argc != 5) return 1;
#ifdef _WIN32
    _setmode(_fileno(stdout), _O_BINARY);
#endif
    P library = OPEN(argv[1]);
    if (!library) {
        fprintf(stderr, "the library can't be loaded\n");
        return 1;
    }
    NEED(mono_jit_init_version); NEED(mono_set_dirs); NEED(mono_set_assemblies_path);
    NEED(mono_domain_assembly_open); NEED(mono_assembly_get_image); NEED(mono_get_corlib);
    NEED(mono_get_int32_class); NEED(mono_image_get_table_rows); NEED(mono_class_get);
    NEED(mono_class_get_name); NEED(mono_class_get_namespace); NEED(mono_class_get_nesting_type);
    NEED(mono_class_get_parent);
    NEED(mono_class_init); NEED(mono_class_is_valuetype); NEED(mono_class_get_fields); NEED(mono_field_get_name);
    NEED(mono_field_get_offset); NEED(mono_field_get_flags); NEED(mono_class_vtable);
    NEED(mono_vtable_get_static_field_data); NEED(mono_string_new); NEED(mono_array_new);
    NEED(mono_array_addr_with_size); NEED(mono_gchandle_new);
    mono_set_dirs(argv[2], argv[3]);
    mono_set_assemblies_path(argv[2]);
    P domain = mono_jit_init_version("mono-host", argv[4]);
    char file[4096];
    snprintf(file, sizeof file, "%s/Assembly-CSharp.dll", argv[2]);
    P game = mono_domain_assembly_open(domain, file);
    if (!game) return 3;
    classes(domain, mono_get_corlib(), "mscorlib");
    classes(domain, mono_assembly_get_image(game), "Assembly-CSharp");
    P text = mono_string_new(domain, "Known text");
    P numbers = mono_array_new(domain, mono_get_int32_class(), 3);
    for (int i = 0; i < 3; i++) *(int *)mono_array_addr_with_size(numbers, 4, i) = 70 + i;
    mono_gchandle_new(text, 1);
    mono_gchandle_new(numbers, 1);
    printf("objects\t%llu\t%llu\nready\n", (unsigned long long)(size_t)text,
           (unsigned long long)(size_t)numbers);
    fflush(stdout);
    /* until the test asks, or closes our input */
    if (getchar() == EOF) return 0;
    for (int i = 0; i < later_count; i++)
        statics_of(later[i], mono_class_vtable(domain, later[i]), "later");
    printf("ready\n");
    fflush(stdout);
    getchar();
    return 0;
}
