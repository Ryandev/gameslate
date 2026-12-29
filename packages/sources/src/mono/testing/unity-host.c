/* Runs a few of a Unity engine's own functions on objects of ours, with none of the game: prints
 * where the engine says each object stands and whether it is switched on and drawn, then waits to be read (unity-library.test.ts, MONO-19).
 *   unity-host <engine> <link> <get_transform> <get_position> <get_active> <get_enabled>
 *              <set_enabled> <get_color> <transform type> <the layout's 12 offsets>
 *              <the sprite renderer's kind> <every renderer's kind...>
 * The engine is a program linked to fixed addresses, or a Windows UnityPlayer.dll: its pages are mapped
 * where it wants them, and nothing of it is started. The functions touch only what they are given
 * and the engine's own data, of which this has a copy, so a Windows one's run here too, called its way. */
#include <elf.h>
#include <fcntl.h>
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/mman.h>
#include <sys/stat.h>
#include <unistd.h>

#define TREES 40
#define MOST 24
#define PAGE 4096UL

/* what the engine reads and a layout has no need of: how it gets from an engine half back to the
 * managed object, and the order a tree is walked in */
#define MANAGED_KIND 0x20
#define MANAGED 0x28
#define DIRECT 2
#define NEXT 0x80
/* whether an object is switched on is worked out from its own switch and its parent's transform; a
 * list says how many components it has and each one's type, and which types are transforms is
 * numbered as the engine starts */
#define SELF 0x5e
#define ACTIVE 0x5f
#define NOT_YET 0xff
#define COUNT 0x40
#define PARENT 0x90
#define TRANSFORM_TYPE 7
/* a renderer that is in no scene has no number there */
#define NODE 0x168
#define HALF 0x200

static int cached, game_object, components, first, tree_at, index_at, places, parents, transforms;
static int place_bytes, rotation, scale;

static unsigned long sprite;
/* the engine's functions, by address, each called the way its system calls one */
static int is_windows = 0;
typedef unsigned long At;
#define CALL(r, at, types, ...)                                                                    \
    (is_windows ? ((r(__attribute__((ms_abi)) *) types)(at))(__VA_ARGS__)                          \
                : ((r(*) types)(at))(__VA_ARGS__))
static At transform_of, position_of, active_of, enabled_of, colour_of;
static char *get_transform(char *a) { return CALL(char *, transform_of, (char *), a); }
static void get_position(char *a, float *to) { CALL(void, position_of, (char *, float *), a, to); }
static unsigned char get_active(char *a) { return CALL(unsigned char, active_of, (char *), a); }
static unsigned char get_enabled(char *a) { return CALL(unsigned char, enabled_of, (char *), a); }
static void get_colour(char *a, float *to) { CALL(void, colour_of, (char *, float *), a, to); }

static void put(char *at, int offset, void *value) { memcpy(at + offset, &value, sizeof value); }

/* a DLL's parts sit in the file at other places than in memory, so they are copied in */
static void map_windows(const char *whole) {
    unsigned int nt, bytes, at, held, from;
    unsigned short parts, optional;
    unsigned long base;
    memcpy(&nt, whole + 0x3c, 4);
    memcpy(&parts, whole + nt + 6, 2);
    memcpy(&optional, whole + nt + 20, 2);
    memcpy(&base, whole + nt + 24 + 24, 8);
    memcpy(&bytes, whole + nt + 24 + 56, 4);
    if (mmap((void *)base, bytes, PROT_READ | PROT_WRITE | PROT_EXEC,
             MAP_PRIVATE | MAP_ANONYMOUS | MAP_FIXED_NOREPLACE, -1, 0) == MAP_FAILED)
        exit(4);
    for (int i = 0; i < parts; i++) {
        const char *part = whole + nt + 24 + optional + 40 * i;
        memcpy(&at, part + 12, 4);
        memcpy(&held, part + 16, 4);
        memcpy(&from, part + 20, 4);
        memcpy((char *)base + at, whole + from, held);
    }
    is_windows = 1;
}

static void map_engine(const char *file) {
    int fd = open(file, O_RDONLY);
    struct stat size;
    if (fd < 0 || fstat(fd, &size)) exit(2);
    char *whole = mmap(0, size.st_size, PROT_READ, MAP_PRIVATE, fd, 0);
    Elf64_Ehdr *head = (Elf64_Ehdr *)whole;
    if (whole == MAP_FAILED) exit(3);
    if (whole[0] == 'M' && whole[1] == 'Z') {
        map_windows(whole);
        return;
    }
    if (head->e_type != ET_EXEC) exit(3);
    Elf64_Phdr *part = (Elf64_Phdr *)(whole + head->e_phoff);
    for (int i = 0; i < head->e_phnum; i++, part++) {
        if (part->p_type != PT_LOAD) continue;
        unsigned long skip = part->p_vaddr % PAGE;
        int flags = PROT_READ | (part->p_flags & PF_X ? PROT_EXEC : 0) |
                    (part->p_flags & PF_W ? PROT_WRITE : 0);
        if (mmap((void *)(part->p_vaddr - skip), part->p_filesz + skip, flags,
                 MAP_PRIVATE | MAP_FIXED_NOREPLACE, fd, part->p_offset - skip) == MAP_FAILED)
            exit(4);
    }
}

static float number(float most) { return (rand() / (float)RAND_MAX * 2 - 1) * most; }

/* an object with an engine half, as the engine finds one from the other */
static char *engine_half(char *managed) {
    char *half = calloc(1, HALF);
    put(managed, cached, half);
    put(half, MANAGED, managed);
    int kind = DIRECT;
    memcpy(half + MANAGED_KIND, &kind, sizeof kind);
    return half;
}

/* what the engine says of one object; `kind` is 0 for one that is no renderer */
static void say(char *managed, char *thing, unsigned long kind) {
    float at[3], colour[4] = {0};
    char *managed_thing = calloc(1, 0x40);
    put(managed_thing, cached, thing);
    /* from the component to its transform to its place, as a script's `transform.position` */
    get_position(get_transform(managed), at);
    if (kind && kind == sprite) get_colour(managed, colour);
    printf("at\t%lu\t%.9g\t%.9g\t%.9g\t%d\t%d\t%.9g\n", (unsigned long)managed, at[0], at[1], at[2],
           get_active(managed_thing), kind ? get_enabled(managed) : -1,
           kind && kind == sprite ? colour[3] : NAN);
}

int main(int argc, char **argv) {
    if (argc < 24) return 1;
    int *offsets[] = {&cached,  &game_object, &components, &first,       &tree_at,  &index_at,
                      &places,  &parents,     &transforms, &place_bytes, &rotation, &scale};
    for (int i = 0; i < 12; i++) *offsets[i] = atoi(argv[10 + i]);
    map_engine(argv[1]);
    At link_with = strtoul(argv[2], 0, 0), enable_with = strtoul(argv[7], 0, 0);
    transform_of = strtoul(argv[3], 0, 0);
    position_of = strtoul(argv[4], 0, 0);
    active_of = strtoul(argv[5], 0, 0);
    enabled_of = strtoul(argv[6], 0, 0);
    colour_of = strtoul(argv[8], 0, 0);
    int *transform_types = (void *)strtoul(argv[9], 0, 0);
    transform_types[0] = TRANSFORM_TYPE;
    transform_types[1] = 1;
    sprite = strtoul(argv[22], 0, 0);
    char **kinds = argv + 23;
    int kind_count = argc - 23;
    srand(502);
    for (int t = 0; t < TREES; t++) {
        char *tree = calloc(1, 0x100), *managed[MOST], *was[MOST], *things[MOST];
        char **all = calloc(MOST, sizeof *all);
        char *own = aligned_alloc(16, MOST * place_bytes);
        int *parent = calloc(MOST, sizeof *parent), *next = calloc(MOST, sizeof *next);
        int order[MOST], map[MOST] = {0};
        put(tree, places, own);
        put(tree, parents, parent);
        put(tree, transforms, all);
        put(tree, NEXT, next);
        /* numbers in any order: a parent's may be above its child's */
        for (int i = 0; i < MOST; i++) order[i] = i;
        for (int i = MOST - 1; i > 0; i--) {
            int j = rand() % (i + 1), held = order[i];
            order[i] = order[j];
            order[j] = held;
        }
        for (int i = 0; i < MOST; i++) {
            int n = order[i];
            /* the first tree is one chain, as deep as they go */
            parent[n] = i == 0 ? -1 : order[t == 0 ? i - 1 : rand() % i];
            next[n] = i + 1 < MOST ? order[i + 1] : -1;
            float *at = (float *)(own + n * place_bytes);
            for (int f = 0; f < place_bytes / 4; f++) at[f] = number(300);
            /* a rotation needn't be of length 1, and a scale may mirror */
            for (int f = 0; f < 4; f++) at[rotation / 4 + f] = number(1);
            for (int f = 0; f < 3; f++) at[scale / 4 + f] = number(1.5);
            char *thing = things[n] = calloc(1, 0x100), *list = calloc(4, 16);
            put(thing, components, list);
            put(thing, COUNT, (void *)1);
            memcpy(list, transform_types, sizeof(int));
            /* the first tree is all on; one in eight of the others is switched off */
            thing[SELF] = t == 0 || rand() % 8 != 0;
            thing[ACTIVE] = (char)NOT_YET;
            all[n] = engine_half(calloc(1, 0x40));
            put(all[n], game_object, thing);
            put(list, first, all[n]);
            managed[n] = calloc(1, 0x40);
            put(engine_half(managed[n]), game_object, thing);
            was[n] = calloc(1, 0x100);
        }
        /* the engine itself tells every transform its tree and its number */
        CALL(void, link_with, (char *, char **, int *, int), tree, was, map, order[0]);
        for (int n = 0; n < MOST; n++) {
            char *held;
            int index;
            memcpy(&held, all[n] + tree_at, sizeof held);
            memcpy(&index, all[n] + index_at, sizeof index);
            if (held != tree || index != n) return 5;
            if (parent[n] >= 0) put(all[n], PARENT, all[parent[n]]);
        }
        for (int n = 0; n < MOST; n++) {
            say(managed[n], things[n], 0);
            /* a renderer on the same object, of each kind in turn, switched by the engine */
            unsigned long kind = strtoul(kinds[(t * MOST + n) % kind_count], 0, 0);
            char *renderer = calloc(1, 0x40), *half = engine_half(renderer);
            int none = -1;
            for (int at = 0x180; at < HALF; at += 4) {
                float any = number(1);
                memcpy(half + at, &any, sizeof any);
            }
            put(half, 0, (void *)kind);
            put(half, game_object, things[n]);
            memcpy(half + NODE, &none, sizeof none);
            CALL(void, enable_with, (char *, char), renderer, 1);
            if (rand() % 2) CALL(void, enable_with, (char *, char), renderer, 0);
            say(renderer, things[n], kind);
        }
    }
    puts("ready");
    fflush(stdout);
    /* until the test closes our input */
    getchar();
    return 0;
}
