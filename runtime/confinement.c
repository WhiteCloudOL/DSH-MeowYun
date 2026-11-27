#define _GNU_SOURCE
#include <fcntl.h>
#include <linux/landlock.h>
#include <linux/magic.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/prctl.h>
#include <sys/stat.h>
#include <sys/statfs.h>
#include <sys/statvfs.h>
#include <sys/syscall.h>
#include <sys/sysmacros.h>
#include <unistd.h>

/* Availability depends on the kernel ABI, not the base image's Linux headers. */
#ifndef LANDLOCK_ACCESS_FS_TRUNCATE
#define LANDLOCK_ACCESS_FS_TRUNCATE (1ULL << 14)
#endif

static const uint64_t writes =
    LANDLOCK_ACCESS_FS_WRITE_FILE | LANDLOCK_ACCESS_FS_REMOVE_DIR |
    LANDLOCK_ACCESS_FS_REMOVE_FILE | LANDLOCK_ACCESS_FS_MAKE_CHAR |
    LANDLOCK_ACCESS_FS_MAKE_DIR | LANDLOCK_ACCESS_FS_MAKE_REG |
    LANDLOCK_ACCESS_FS_MAKE_SOCK | LANDLOCK_ACCESS_FS_MAKE_FIFO |
    LANDLOCK_ACCESS_FS_MAKE_BLOCK | LANDLOCK_ACCESS_FS_MAKE_SYM |
    LANDLOCK_ACCESS_FS_REFER | LANDLOCK_ACCESS_FS_TRUNCATE;

static void fail(const char *message) {
    fprintf(stderr, "dsh-meowyun: %s\n", message);
    exit(78);
}

static void grant(int ruleset, int fd, uint64_t rights) {
    const struct landlock_path_beneath_attr rule = {
        .allowed_access = rights,
        .parent_fd = fd,
    };
    if (syscall(SYS_landlock_add_rule, ruleset, LANDLOCK_RULE_PATH_BENEATH, &rule, 0))
        fail("could not apply filesystem write policy");
}

static void grant_device(int ruleset, const char *path, unsigned int major_id, unsigned int minor_id) {
    struct stat st;
    int fd = open(path, O_PATH | O_NOFOLLOW | O_CLOEXEC);
    if (fd < 0 || fstat(fd, &st) || !S_ISCHR(st.st_mode) ||
        major(st.st_rdev) != major_id || minor(st.st_rdev) != minor_id)
        fail("unexpected device identity");
    grant(ruleset, fd, LANDLOCK_ACCESS_FS_WRITE_FILE);
    close(fd);
}

static void check_workspace_mount(void) {
    FILE *mounts = fopen("/proc/self/mountinfo", "re");
    if (!mounts) fail("could not inspect runtime mounts");
    char *line = NULL;
    size_t length = 0;
    int workspace_mounts = 0;
    while (getline(&line, &length, mounts) >= 0) {
        char target[4096];
        if (sscanf(line, "%*d %*d %*s %*s %4095s", target) != 1)
            fail("could not read a runtime mount");
        if (!strcmp(target, "/workspace")) ++workspace_mounts;
        if (!strncmp(target, "/workspace/", sizeof("/workspace/") - 1))
            fail("nested mounts under /workspace are forbidden");
    }
    if (ferror(mounts) || workspace_mounts != 1)
        fail("expected one workspace mount");
    free(line);
    fclose(mounts);
}

int main(int argc, char **argv) {
    struct statfs disk;
    struct statvfs root, workspace;
    if (argc < 2 || getuid() != 1000 || geteuid() != 1000 || getgid() != 1000)
        fail("run as UID/GID 1000 with a command");
    if (statvfs("/", &root) || !(root.f_flag & ST_RDONLY))
        fail("the container root must be read-only");
    check_workspace_mount();
    const int folder = open("/workspace", O_DIRECTORY | O_NOFOLLOW | O_RDONLY | O_CLOEXEC);
    if (folder < 0 || fstatvfs(folder, &workspace) || (workspace.f_flag & ST_RDONLY) ||
        faccessat(folder, ".", R_OK | W_OK | X_OK, AT_EACCESS))
        fail("workspace mount must be accessible and writable by UID/GID 1000");
    if (syscall(SYS_landlock_create_ruleset, NULL, 0, LANDLOCK_CREATE_RULESET_VERSION) < 3)
        fail("Landlock ABI 3 or later is required");
    const struct landlock_ruleset_attr policy = { .handled_access_fs = writes };
    const int ruleset = syscall(SYS_landlock_create_ruleset, &policy, sizeof(policy), 0);
    if (ruleset < 0) fail("could not create the filesystem write policy");
    grant(ruleset, folder, writes);
    grant_device(ruleset, "/dev/null", 1, 3);
    grant_device(ruleset, "/dev/zero", 1, 5);
    grant_device(ruleset, "/dev/tty", 5, 0);
    int pty = open("/dev/pts", O_PATH | O_DIRECTORY | O_NOFOLLOW | O_CLOEXEC);
    if (pty < 0 || fstatfs(pty, &disk) || disk.f_type != DEVPTS_SUPER_MAGIC)
        fail("unexpected PTY mount");
    grant(ruleset, pty, LANDLOCK_ACCESS_FS_WRITE_FILE);
    if (fchdir(folder) || prctl(PR_SET_NO_NEW_PRIVS, 1, 0, 0, 0) ||
        syscall(SYS_landlock_restrict_self, ruleset, 0))
        fail("could not activate filesystem confinement");
    close(pty);
    close(folder);
    close(ruleset);
    umask(0077);
    execvp(argv[1], argv + 1);
    fail("could not start the runtime command");
}
