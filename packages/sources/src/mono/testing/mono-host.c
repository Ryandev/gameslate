/* Runs a Unity game's own Mono with none of the game: prints what Mono itself says of the classes of
 * two assemblies, then waits to be read (mono-library.test.ts, MONO-06).
 *   mono-host <Mono library> <Managed folder> <Mono etc folder> <runtime version> */
#include <dlfcn.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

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
MONO(int, mono_class_init, P);
MONO(int, mono_class_is_valuetype, P);
MONO(P, mono_class_get_fields, P, P *);
MONO(const char *, mono_field_get_name, P);
MONO(unsigned, mono_field_get_offset, P);
MONO(unsigned, mono_field_get_flags, P);
MONO(P, mono_class_vtable, P, P);
MONO(P, mono_vtable_get_static_field_data, P);
MONO(P, mono_string_new, P, const char *);
MONO(P, mono_array_new, P, P, unsigned long);
MONO(char *, mono_array_addr_with_size, P, int, unsigned long);
MONO(unsigned, mono_gchandle_new, P, int);

#define TYPES 2
#define TYPE_TOKEN 0x02000000

static void need(P library, const char *name, P *into) {
    *into = dlsym(library, name);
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
        /* before the fields: making it is what marks the per-thread ones (offset -1). An open
         * generic class has no statics of its own */
        P table = strchr(name, '`') ? 0 : mono_class_vtable(domain, cls);
        P field, at = 0;
        printf("class\t%s\t%s\t%s\t%d", assembly, space, name, mono_class_is_valuetype(cls));
        while ((field = mono_class_get_fields(cls, &at)))
            printf("\t%s %d %u", mono_field_get_name(field), (int)mono_field_get_offset(field),
                   mono_field_get_flags(field));
        printf("\n");
        if (table)
            printf("statics\t%s\t%s\t%s\t%lu\n", assembly, space, name,
                   (unsigned long)mono_vtable_get_static_field_data(table));
    }
}

int main(int argc, char **argv) {
    if (argc != 5) return 1;
    P library = dlopen(argv[1], RTLD_NOW | RTLD_GLOBAL);
    if (!library) {
        fprintf(stderr, "%s\n", dlerror());
        return 1;
    }
    NEED(mono_jit_init_version); NEED(mono_set_dirs); NEED(mono_set_assemblies_path);
    NEED(mono_domain_assembly_open); NEED(mono_assembly_get_image); NEED(mono_get_corlib);
    NEED(mono_get_int32_class); NEED(mono_image_get_table_rows); NEED(mono_class_get);
    NEED(mono_class_get_name); NEED(mono_class_get_namespace); NEED(mono_class_get_nesting_type);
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
    printf("objects\t%lu\t%lu\nready\n", (unsigned long)text, (unsigned long)numbers);
    fflush(stdout);
    /* until the test closes our input */
    getchar();
    return 0;
}
