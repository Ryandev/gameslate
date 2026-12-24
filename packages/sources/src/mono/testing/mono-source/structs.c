/* Prints, as a `MonoStructs`, where a checkout of Unity's Mono puts what the reader reads
 * (mono-source.test.ts). OLD_MONO: the Mono of Unity 2017's libmono.so. */
#include <config.h>
#include <glib.h>
#include <stddef.h>
#include <stdio.h>
#include <string.h>
#include <mono/metadata/class-internals.h>
#include <mono/metadata/metadata-internals.h>
#include <mono/metadata/object-internals.h>
#include <mono/utils/mono-internal-hash.h>
#ifdef OLD_MONO
typedef struct _MonoClass Counted;
#define FIELD_COUNT field.count
#else
#include <mono/metadata/class-private-definition.h>
typedef struct _MonoClassDef Counted;
#define FIELD_COUNT field_count
#endif

#define AT(type, member) ((int)offsetof(type, member))
#define CLASS(member) AT(struct _MonoClass, member)

/* a bit field has no offsetof: set it, and look which byte changed */
static union { struct _MonoClass c; unsigned char bytes[sizeof(struct _MonoClass)]; } cls;
static union { struct _MonoType t; unsigned char bytes[sizeof(struct _MonoType)]; } type;
static int changed(const unsigned char *bytes) {
    int at = 0;
    while (!bytes[at]) at++;
    return at;
}

int main(void) {
    int cache = AT(struct _MonoImage, class_cache);
    cls.c.inited = 1;
    type.t.attrs = 1;
    int finished = changed(cls.bytes);
    printf("{\"assembly\":{\"name\":%d,\"image\":%d},",
           AT(struct _MonoAssembly, aname) + AT(MonoAssemblyName, name),
           AT(struct _MonoAssembly, image));
    printf("\"classTable\":{\"size\":%d,\"rows\":%d},", cache + AT(MonoInternalHashTable, size),
           cache + AT(MonoInternalHashTable, table));
    printf("\"cls\":{\"bytes\":%d,\"finished\":{\"at\":%d,\"bit\":%d},",
           AT(Counted, next_class_cache) + (int)sizeof(void *), finished, cls.bytes[finished]);
    printf("\"image\":%d,\"parent\":%d,\"nestedIn\":%d,\"name\":%d,\"namespace\":%d,", CLASS(image),
           CLASS(parent), CLASS(nested_in), CLASS(name), CLASS(name_space));
    printf("\"fieldCount\":%d,\"fields\":%d,\"runtimeInfo\":%d,\"nextInRow\":%d,",
           AT(Counted, FIELD_COUNT), CLASS(fields), CLASS(runtime_info),
           AT(Counted, next_class_cache));
#ifdef OLD_MONO
    printf("\"genericInstance\":null},");
    printf("\"statics\":{\"kind\":\"slot\",\"at\":%d},", AT(MonoVTable, data));
#else
    printf("\"genericInstance\":{\"kindAt\":%d,\"kind\":%d,\"madeFrom\":%d,\"definition\":%d}},",
           CLASS(class_kind), MONO_CLASS_GINST, AT(struct _MonoClassGenericInst, generic_class),
           AT(struct _MonoGenericClass, container_class));
    printf("\"statics\":{\"kind\":\"after-methods\",\"methods\":%d,\"methodCount\":%d},",
           AT(MonoVTable, vtable), CLASS(vtable_size));
#endif
    printf("\"field\":{\"bytes\":%d,\"type\":%d,\"name\":%d,\"offset\":%d},",
           (int)sizeof(struct _MonoClassField), AT(struct _MonoClassField, type),
           AT(struct _MonoClassField, name), AT(struct _MonoClassField, offset));
    printf("\"typeAttributes\":%d,", changed(type.bytes));
    printf("\"runtimeInfo\":{\"lastDomain\":%d,\"tables\":%d},", AT(MonoClassRuntimeInfo, max_domain),
           AT(MonoClassRuntimeInfo, domain_vtables));
    printf("\"objectHeader\":%d,\"objects\":{", (int)sizeof(MonoObject));
    printf("\"stringLength\":%d,\"stringChars\":%d,\"arrayLength\":%d,\"arrayItems\":%d}}\n",
           AT(MonoString, length), AT(MonoString, chars), AT(MonoArray, max_length),
           AT(MonoArray, vector));
    return 0;
}
