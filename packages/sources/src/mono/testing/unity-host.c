/* Runs a few of a Unity engine's own functions on objects of ours, with none of the game: prints
 * where the engine says each object stands, then waits to be read (unity-library.test.ts, MONO-19).
 *   unity-host <engine> <link> <get_transform> <get_position> <the layout's 12 offsets>
 * The engine is a program linked to fixed addresses: its pages are mapped where it wants them, and
 * nothing of it is started. The three functions touch only what they are given. */
#include <elf.h>
#include <fcntl.h>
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

static int cached, game_object, components, first, tree_at, index_at, places, parents, transforms;
static int place_bytes, rotation, scale;

static void put(char *at, int offset, void *value) { memcpy(at + offset, &value, sizeof value); }

static void map_engine(const char *file) {
    int fd = open(file, O_RDONLY);
    struct stat size;
    if (fd < 0 || fstat(fd, &size)) exit(2);
    char *whole = mmap(0, size.st_size, PROT_READ, MAP_PRIVATE, fd, 0);
    Elf64_Ehdr *head = (Elf64_Ehdr *)whole;
    if (whole == MAP_FAILED || head->e_type != ET_EXEC) exit(3);
    Elf64_Phdr *part = (Elf64_Phdr *)(whole + head->e_phoff);
    for (int i = 0; i < head->e_phnum; i++, part++) {
        if (part->p_type != PT_LOAD || (part->p_flags & PF_W)) continue;
        unsigned long skip = part->p_vaddr % PAGE;
        int flags = PROT_READ | (part->p_flags & PF_X ? PROT_EXEC : 0);
        if (mmap((void *)(part->p_vaddr - skip), part->p_filesz + skip, flags,
                 MAP_PRIVATE | MAP_FIXED_NOREPLACE, fd, part->p_offset - skip) == MAP_FAILED)
            exit(4);
    }
}

static float number(float most) { return (rand() / (float)RAND_MAX * 2 - 1) * most; }

/* an object with an engine half, as the engine finds one from the other */
static char *engine_half(char *managed) {
    char *half = calloc(1, 0x100);
    put(managed, cached, half);
    put(half, MANAGED, managed);
    int kind = DIRECT;
    memcpy(half + MANAGED_KIND, &kind, sizeof kind);
    return half;
}

int main(int argc, char **argv) {
    if (argc != 17) return 1;
    int *offsets[] = {&cached,  &game_object, &components, &first,       &tree_at,  &index_at,
                      &places,  &parents,     &transforms, &place_bytes, &rotation, &scale};
    for (int i = 0; i < 12; i++) *offsets[i] = atoi(argv[5 + i]);
    map_engine(argv[1]);
    void (*link)(char *, char **, int *, int) = (void *)strtoul(argv[2], 0, 0);
    char *(*get_transform)(char *) = (void *)strtoul(argv[3], 0, 0);
    void (*get_position)(char *, float *) = (void *)strtoul(argv[4], 0, 0);
    srand(502);
    for (int t = 0; t < TREES; t++) {
        char *tree = calloc(1, 0x100), *managed[MOST], *was[MOST];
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
            char *thing = calloc(1, 0x100), *list = calloc(4, 16);
            put(thing, components, list);
            all[n] = engine_half(calloc(1, 0x40));
            put(all[n], game_object, thing);
            put(list, first, all[n]);
            managed[n] = calloc(1, 0x40);
            put(engine_half(managed[n]), game_object, thing);
            was[n] = calloc(1, 0x100);
        }
        /* the engine itself tells every transform its tree and its number */
        link(tree, was, map, order[0]);
        for (int n = 0; n < MOST; n++) {
            char *held;
            int index;
            memcpy(&held, all[n] + tree_at, sizeof held);
            memcpy(&index, all[n] + index_at, sizeof index);
            if (held != tree || index != n) return 5;
            float at[3];
            /* from the component to its transform to its place, as a script's `transform.position` */
            get_position(get_transform(managed[n]), at);
            printf("at\t%lu\t%.9g\t%.9g\t%.9g\n", (unsigned long)managed[n], at[0], at[1], at[2]);
        }
    }
    puts("ready");
    fflush(stdout);
    /* until the test closes our input */
    getchar();
    return 0;
}
