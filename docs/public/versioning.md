# Versioning policy

Release versions are cut **automatically and unattended** on every accepted
change. The version number follows the mechanical rule below, not semver's
human-defined major/minor meaning.

## The rule: version encodes cumulative feature count

`major * 100 + minor` equals the number of released features. Each released
change advances the version by exactly one step:

```
feature:  minor += 1;  major += minor / 100;  minor %= 100;  patch = 0
other:    patch += 1
```

- A feature advances the feature count by one; every 100 features carries into
  the major (the 100th feature lands as `x.0`).
- Every other change advances `patch` only; `major` and `minor` are left
  untouched. `patch` is uncapped — it counts non-feature releases since the last
  feature.
- The bump is fully automatic, monotonic, and has **no human gate**.

## Breaking changes get no special treatment

Breaking changes bump like any other feature; they do not force a major version.
`mat` treats the version as a numeric release identifier:

- `mat upgrade` compares the version string it is offered against the one you
  have installed; it does not parse semver precedence. The offered tag, or that
  tag plus a commit suffix (`v3.63.0-1-gabc1234`), already covers the release
  and is left in place.
- Version ordering is numeric across the three components, regardless of what
  they signify.

Read the [Changelog](../../CHANGELOG.md) to know what a version actually
contains.

## Official releases and test builds

Every accepted change is published as a **test build** with its own version
number. Once a day the newest test build becomes the **official release**, the
version `mat upgrade` installs; an urgent fix can be made official sooner. The
official release is the same file as the test build, not a rebuild.

To try a test build before it becomes official, install it by name with
`mat upgrade --to <version>`. Plain `mat upgrade` brings you back to the official
release.

## Upgrade and rollback

```bash
mat upgrade                 # fetch and install the official release
mat upgrade --check         # report only; change nothing
mat upgrade --list          # list the versions still available to you
mat upgrade --to v3.49.0    # install that specific version instead
mat --version               # the version currently installed
```

`mat upgrade` is in-place: it replaces the installed runtime under
`~/.local/share/my-ai-team/` and leaves your configuration and agent homes
untouched. Running agents keep the runtime they launched with — a new version
takes effect at the next session launch, so upgrade between cycles rather than
mid-cycle.

To roll back, run `mat upgrade --to <version>` with a version from
`mat upgrade --list`. It installs that exact release through the same verified,
in-place path a normal upgrade uses. `mat upgrade` on its own always goes to the
official release, so on a newer test build it takes you back to it. If
`mat --version` is the offered tag plus a commit suffix, replacing
it with the tag would be a rollback. `--force` installs the release tarball
anyway; `--to <tag>` installs that exact tag.

`mat upgrade --list` reports what the release store still holds, newest first,
test builds included.
Older releases are pruned on a rolling basis, so the list is how far back you can
go — a version that is no longer held is refused and nothing is installed. If you
need to go back further than the list reaches, unpack the earlier release tarball
you were sent and run its `./install.sh` again; keeping the tarball of the
release you are running is still worth doing before you upgrade. Configuration is
forward- and backward-compatible within a major, so a rollback does not require
reverting config files.

If `mat upgrade` fails with:

```
released payload is missing a baked VERSION stamp; refusing to install
```

your installed installer predates the single-top-level-directory release
layout and cannot consume the tarball it just downloaded. `mat upgrade`
cannot recover itself — it is the failing channel — so recover manually:
download a current release tarball, then

```bash
tar xzf <tarball>
cd my-ai-team
./install.sh
```

This replaces the installer with a current one; every `mat upgrade` afterward
works normally again.

The [user guide](user-guide.md#upgrading) covers the upgrade flags in full.
