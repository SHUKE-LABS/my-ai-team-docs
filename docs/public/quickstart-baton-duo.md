# Baton duo quickstart (headless, no tmux)

Run a **duo** session (Dev + Reviewer) headlessly through Baton on Linux or
Windows Git Bash. This page covers setup, unattended delivery, monitoring,
and operator steering without a tmux server.

## 1. Prerequisites

- **baton ≥ 0.2.0** (the `service` control plane). **0.3.0** adds Windows
  service/task ownership — use 0.3.0+ on Windows. **Duo sessions additionally
  require a baton ≥ 0.19.0, which carries batch mode and the per-role outcome
  summary through the service path (`--agent-input` and `service outcome`)**: the
  launch verifies the client and any live service before provisioning a
  mailbox and refuses with the required version otherwise. Verify: `baton
  service
  status --control ~/.baton/service` parses without an unknown-command error.
- **mat installed** (`mat --version`) with at least one backend nickname
  registered in `~/.config/mat/backends.json` whose **kind has a headless
  adapter**. A kind without one is refused at launch, naming role + nick +
  kind, before any mailbox or worktree exists.
- **`gh` authenticated** to the repo you will run against.
- **The repo**: a normal clone with a default branch. File your work as
  issues in it (`mat issue create --repo <owner>/<name>`), ready them
  (`mat issue ready <N>`); duo works the ready list.

## 2. The supervisor: automatic, or once per host by hand

You do not need to start anything. When a launch finds no live service on the
resolved endpoint, `mat` registers `baton service run --control <control>` with
the host's per-user supervisor — systemd on Linux, launchd on macOS, or Task
Scheduler on Windows — waits up to the default 30 seconds for liveness, and
then submits the serves. The supervisor restarts after an unexpected exit and
survives re-login; `mat` does not own it as a background child.

On Linux, when the standard systemd user bus at `/run/user/<uid>/bus` is active,
`mat` can reach it even if a headless shell has not inherited
`XDG_RUNTIME_DIR` or `DBUS_SESSION_BUS_ADDRESS`; it supplies the standard bus
values for its manager calls.

The control directory is resolved from `MAT_BATON_CONTROL_DIR`, then
`git config mat.batonControlDir`, then `~/.baton/service`. The default needs no
extra config; an override gives the session a separate service endpoint.

**Opt out** with `MAT_BATON_SERVICE_AUTO_START=0` (or the broader
`MAT_INSTALL_SKIP_SYSTEMD=1`, which disables every host-supervisor
registration mat performs). Then a live service is a precondition, not a
fallback, and a launch without one fails fast and cleanly, creating nothing: the
error names the control path, tells you to start a supervisor with
`baton service run --control <control>`, and states that auto-start is disabled
by `MAT_BATON_SERVICE_AUTO_START=0`.

**Manual path.** If auto-start is disabled or no per-user supervisor is
available, start and inspect the service yourself:

```bash
baton service run --control ~/.baton/service &
baton service status --control ~/.baton/service
```

`service run` blocks forever. Keep it alive with your OS service manager; see
[baton's service docs](https://github.com/shukebeta/baton/blob/main/docs/service.md)
for systemd, launchd, and Windows setup. A manually started service is reused
by `mat` after its liveness is confirmed.

### Independent crash recovery

The host service also runs an independent recovery check on a bounded cadence;
the relay poller is not the only watcher. If a desired-running Baton Team loses
its role services and poller together, the host service retains ownership while
it verifies and repairs the services, then re-arms the poller. During an
all-role crash the retained poller does not deliver work or issue wakes. A
paused, stopping, ambiguous, or otherwise unverified session is left alone, and
an operator alert is emitted if recovery cannot restore the session.

This backstop also repairs a failed resident poller for a healthy session. It
is part of the host service on Linux, macOS, and Windows, and is refreshed when
the host service definition is updated without taking down a live session.

**Environment refresh.** A host service keeps the environment it received at
startup. When `mat` registers or refreshes the endpoint, it privately saves
`MAT_ANTHROPIC_GATEWAY`, `MAT_GATEWAY_WORKER_NAMESPACE`, and the directories of
the configured backend CLIs when those values are available. A later launch
from a shell where one is absent preserves the earlier saved value; restart the
host service after changing it. The saved files are private to the endpoint
and are mode `0600` on POSIX hosts. Windows Git Bash `noacl` NTFS mounts cannot
expose that POSIX mode after `chmod`; there, the live capability check uses the
manifest's readability and advertised CLI/gateway entries instead, and still
refuses missing capabilities.

Before `duo` or `team` creates a worktree, mailbox, or session state, it checks
the live service's advertised CLI and shared gateway capabilities. An existing
service from an older installation may therefore refuse once with a precise
restart command. Run that command, then retry the launch; the refusal prevents
roles from starting with a stale service environment.

**Windows start failures.** A Task Scheduler start only *submits* the task;
success from `schtasks /run` does not mean the service is live. Each launch
attempt writes its own log, `<control>/mat-baton-<id>.launcher.<unique>.log`,
holding the launcher's output and any error from starting Git Bash, so a stale
process holding an older log can never block a start. If the launcher cannot
create its log or cannot start, it records the endpoint, log path and cause in
the Windows Application event log (source `WSH`). When a launch reports that
the service did not become live, check the newest attempt log, then:

```powershell
Get-WinEvent -FilterHashtable @{LogName='Application';ProviderName='WSH'} -MaxEvents 5
```

Attempt logs are small and are never deleted automatically.

During an install or upgrade, Windows Run-key registration is only the
login-time convenience path. If that registration fails but the direct launch
succeeds, the install still completes and the relay remains running. The
install reports failure only when it cannot leave the relay running; an
already-running relay is preserved when its replacement cannot be proved safe.

## 3. Launch the session

From inside the repo's working tree:

```bash
MAT_DRIVER=baton mat duo <dev-nick> <reviewer-nick>
```

(Or persist the driver for the repo: `git config mat.driver baton`, then a
bare `mat duo`.) The launch prints the two backends and the teardown command:

```
duo (baton) started.
dev - <dev>
reviewer - <reviewer>
teardown - "mat baton teardown <project>_duo_<dev>_<reviewer>"
```

The launch boots the Dev with a bootstrap kick; its first turn runs
`mat next-work` and claims the top ready issue on its own — no manual wake
needed for the first task.

### One-off sessions

By default a duo is persistent: after each work cycle it takes the next ready
issue. A one-off duo runs one work cycle and then ends itself:

```bash
mat duo --oneoff <dev-nick> <reviewer-nick>
```

`--persistent` forces the default. Without either flag, `git config
mat.baton.oneoff true|false` decides: the repository's own setting first, then
your global one; unset means persistent. The two flags are mutually exclusive,
and a setting that is not a boolean refuses the launch before anything starts.

The choice is recorded in the session's durable recovery record at launch, so
later config changes and host restarts do not alter a running session.

The cycle ends when the work merges or is parked. From then on the session
claims no further issue. After the role's turn, the session tears itself down,
but only when all of these hold:

- no open issue still carries the session's delivery label;
- its worktree is clean and back on its placeholder branch;
- its durable queue holds no queued, claimed, or unproved work.

Otherwise it keeps everything, logs the reason (`mat baton logs <session>`),
and still takes no new task. Fix the reason, then run
`mat baton teardown <session> --oneoff-complete`; it exits 3 while the session
is still kept. After a host restart, an unfinished cycle recovers as usual. A
finished cycle is never restarted: recovery runs the same checks and tears the
session down, or reports why it kept it.

### Durable session metadata

The session keeps a small durable recovery record outside its temporary session
files. It contains only non-secret identity, backend, lifecycle, and issue/task
references; mailbox contents, transcripts, queue contents, and credentials are
never copied there. The record is complete before the role services start, and
it becomes runnable only after both roles, the bootstrap handoff, and the
resident poller are ready.

Its lifecycle follows the operator actions: pause/resume transitions are
recorded, stop records a stopped session, and teardown records `stopping` before
cleanup. Teardown stages the temporary state while it publishes `terminal`.
If terminal publication or final staged-file removal fails, teardown restores
the remaining session files and returns an error; an existing recovery record
stays non-runnable at `stopping`.

### Durable queue and replay behavior

The active duo queue is stored outside the temporary session files under the
framework's durable state directory, in
`duo-recovery/<safe-session>/queue/`. It contains
the role mailboxes and one transition record per message. The
queue uses Baton’s message ID as its stable identity and records these states:
`queued`, `claimed`, `completed`, and `acknowledged`.

If a host disappears, queued work is replayed once, acknowledged work is
retired, and completed work is finalized without running the backend again.
Work that a role is still handling stays with that role until the role is
gone, so a restart never takes work away from a role that is still running it.
Claimed or ambiguous work is preserved for review with a
durable reason; recovery never starts a worker automatically. A duplicate
acknowledged message is a no-op. Teardown removes the queue only when all
transitions are terminal; otherwise it keeps the queue and recovery metadata
so the work can be inspected safely.

When the pair starts a new ticket, messages acknowledged more than 24 hours ago
are deleted from the queue, together with their replies. They then no longer
appear in the console's message list. Messages in any other state are kept.

## 4. Feed it work

File and ready issues as usual:

```bash
mat issue create --repo <owner>/<name> --title "…" --body-file <file>
mat issue ready <N> --repo <owner>/<name>
```

Within and between cycles, `mat` claims the issue, runs the plan and review
gate, implements the change, opens and merges the PR, closes the issue, and
picks up the next ready issue under your `gh` account. The resident poller
wakes the Dev between cycles; `mat baton stop` or `mat baton teardown` cancels
it. The independent host-service check can re-arm a failed poller or repair a
crashed session; if it cannot, `mat baton status` reports the session as
`crashed` and the normal operator channel receives an alert.

Every merged cycle also leaves two fixed comments on the GitHub issue: an
issue-side structured review verdict naming the PR before merge, and an issue-side
`## Cycle done` naming the PR and server merge SHA after merge. Missing either
comment is a failed cycle signal; PR comments are not the durable destination.

## 5. Watch it run

```bash
mat agents                 # live sessions, kind + status (standby/busy/degraded/stranded/pausing/paused/resuming/live)
mat baton status           # detailed read-only per-role health; add --json for automation
mat baton watch            # repaint the same health view every 2 seconds (TTY only)
mat baton show <session>   # backends, mailbox, worktree, serve sessions + pids
mat baton logs <session>   # one breadcrumb per operator action
```

`mat baton watch` is read-only and refreshes the same health view every two
seconds. It needs a TTY; use `--interval N` for a different positive interval.
`[!!]` marks a stranded, crashed, stale, or otherwise degraded session, and a
role whose latest reply was an error. Each role row shows that reply's kind as
`last_reply`, and for an error the start of its text as `last_error`, so a role
that fails every turn (for example on revoked GitHub credentials) does not read
as healthy and idle. `Ctrl-C` exits cleanly. Use `mat baton status <session>` for one session and
`mat baton show <session>` for its worktree, mailbox, and current transcripts;
these status commands do not modify the session or query GitHub. A status read
has a shared 30-second budget for service and role-health probes. If Git Bash
or a native probe stops answering, status still returns a schema-valid row with
`probe_status: degraded`, a `probe_error`, and `null` for values it could not
establish.

`stranded` and `degraded` are different answers. `stranded` means the session was
read as unable to continue on its own: it is idle and nothing will wake it.
`degraded` means a health check failed or gave no answer, so the session may
still be working. Read `probe_error` and check again before you stop or restart
a `degraded` session.

For a crashed Team, text status includes how long the crash has lasted. The
JSON form adds `crash_duration_seconds`, measured from the first confirmed
crash in the current recovery episode; it is `null` when the session is not
crashed or the episode cannot be verified. Reading status is safe and
read-only: it does not trigger recovery or send an alert.

### How the two roles talk

Three facts explain most of what you see in that health view:

- **A role's inbox is the only way in.** A message reaches a role because
  something wrote it into that role's inbox — its peer, you, or a system wake.
  The outbox is the opposite: an archive of what a turn replied, kept for the
  record and forwarded nowhere.
- **A role speaks only when it decides to.** Finishing a turn is not the same
  as saying something. If a role wants to reach its peer it makes an explicit
  send during its turn; the text it prints at the end of a turn goes to no one.
- **A turn that sends nothing is a normal end.** The Reviewer that merged the
  PR and closed the cycle has nothing left to say. A quiet role is not by
  itself a stuck role — `mat baton status` is what tells you the difference.

Sends are one-way and unacknowledged: a sender never learns whether its peer
read the message. Recovering a genuinely stalled pair is `mat`'s own job, which
is why the poller and the idle fallback exist rather than a delivery receipt.

## 6. Intervene mid-run

The operator surface is `mat baton <verb> <session>` (interactive umbrella:
`mat baton manage`):

- **Steer a running cycle** — `mat baton send <session> dev "<instruction>"`.
  Steering continues that role's current conversation; no task selector is
  needed. Queued steering resolves the conversation when the role handles it,
  after any turn already running. Use `--inbox` only for a wedged role when
  normal routing cannot deliver.
- **Reply from Telegram** — reply directly to a Baton-origin message, whose
  header ends `baton:<session>:dev (reply only)`; the relay routes the reply to
  that role. A
  literal TUI command such as `/clear` is refused because Baton has no pane.
  Telegram replies continue the addressed role's current conversation too.
- **Pause without losing work** — `mat baton pause <session>` stops the session
  taking new work. The turn already running finishes; nothing further starts,
  and every queued message stays queued. `mat baton resume <session>` puts it
  back to work and the held messages are delivered in the order they arrived.
  Pausing is the graceful alternative to `stop`, which kills a running turn.
  - The status word tracks the change: `pausing` while the last turn finishes,
    `paused` once it has, `resuming` briefly after the resume, then back to
    `standby` or `busy`.
  - `pause` is safe to repeat. `resume` only applies to a session that is
    actually `paused`; from anything else it refuses and changes nothing.
  - A paused session is still a running service. `stop` and `restart` behave as
    they always do — they end whatever turn is in flight — so pause when you
    want the work kept, and stop when you want the services down.
  - Caucus sessions do not support either verb — a caucus is one finite
    deliberation, not a continuously armed session.
- **Rescue a role** — `mat baton restart <session>` re-arms the serves and
  verifies or re-creates the session's task host from saved state when its
  recorded worktree still exists as a directory. If the worktree is missing or
  no longer a directory, restart names the path and asks you to relaunch the
  duo session; it does not recreate the worktree. If the task host cannot be
  verified or re-created, restart fails closed instead of reporting a healthy
  session.
  Restart also selects the GitHub account again from your current
  configuration before it restarts either role, so a changed token variable or
  owner mapping applies without a relaunch; if no account can be selected, it
  refuses and leaves the session unchanged.
- **Stop or reap** — `mat baton stop <session>` (halts serves, keeps state)
  preserves state; `mat baton teardown <session>` stops the services and removes
  the session state, durable queue, mailbox, and launch-created worktree after
  terminal verification. Neither command touches the repo root. If queue or
  owner-record cleanup cannot be verified, the durable queue and session state
  remain in place.
  Both fail closed: if a background task cannot be verified as finished, the
  command exits non-zero, says which task host it left running, and keeps that
  session's state, mailbox, and worktree so the task is not stranded. Re-run it
  once the task settles.
  Teardown finalizes only messages with recorded completion proof; an envelope
  in `done/` alone does not prove completion. If queued or claimed work remains,
  the default command refuses and retains the queue. Use
  `mat baton teardown <session> --abandon-queue` only when you intend to
  irreversibly discard that work. It lists each affected message and its
  envelope paths, warns that
  the messages will not be replayed, and records abandonment separately from
  successful completion. The durable audit remains available after teardown,
  and the command prints its location. Relaunching the same duo keeps that
  audit: it moves, unchanged, from `abandonments/` into
  `abandonments/history/` in the same location, and no longer blocks
  `mat baton restart`. If the earlier teardown did not finish,
  the relaunch is refused and names what remains; rerun
  `mat baton teardown <session> --abandon-queue` first.

## 7. Known boundaries

- If a provider cannot resume a conversation for a recognized reason, mat
  retries without that session. Other failures are reported instead of silently
  starting a new conversation.
- **Windows residue**: serve sessions replaced by `restart` linger in
  `baton service status` as `liveness: "unresolved"` (fail-closed — baton
  will neither clear nor signal what it cannot prove dead). Harmless; gone
  after teardown.

## Troubleshooting

### `bg-run` says it must run inside a baton-hosted role

`bg-run` is available only from a role that the Baton driver launched. It is
not available from an operator shell, even when that shell is open in the same
repository. Start the session with `mat duo` or `mat team` under
`MAT_DRIVER=baton` (or set the repository `mat.driver` to `baton`), then run
`bg-run` from the launched role.

### `bg-run` says the state file records no `task_host_session`

The session state is missing its `task_host_session`, the Baton task host
assigned to the running role. The state may predate task-host support or may
have lost that value. Run `mat baton restart <session>` to re-arm the session.
If the task host is still missing, run `mat baton teardown <session>` and
launch the session again.

### `bg-run` says `task_host_session` is not live on control

A Baton service restart that takes down its whole process group — a launchd
restart, or a manual stop and start outside the managed paths — can mint new
session ids, so a recorded `task_host_session` can go stale even though the
process behind it is still running. The normal `mat upgrade` refresh is
narrower: on Windows it restarts the host node only, and on Linux with systemd
it hands off only the Baton supervisor; both verify that live role session ids
and pollers remain unchanged. `bg-run` retries once automatically: it
looks for exactly one currently live session whose inbox matches this
session's own task-host mailbox and, if found, updates the state file and
proceeds — no operator action needed. If it finds zero or more than one
match, it still fails closed, and the message names the recorded id and every
live session it found on the control. In that case, run `mat baton restart
<session>` to re-arm the session, or `mat baton teardown <session>` and
launch again if the task host is still missing afterward.

### The launch says the baton service was started from a baton binary that is no longer there

A baton install that moved — upgrading from a native binary to the npm package,
say — leaves the previous daemon running. It was started from the old path, so it
can no longer start a serve, and every new session fails inside it. mat finds
this from the endpoint's own definition: with no live session to lose it stops
that daemon and re-registers the endpoint against the baton this client
resolved; with a live session still running it updates the definition in place,
leaves the session alone, and stops the launch with the endpoint's restart
command. Running that command once the live sessions have ended clears the state.

## Related pages

- [Linux quickstart](quickstart-linux.md) / [macOS quickstart](quickstart-macos.md)
  — for the base install this guide assumes.

## Worker failures and automatic wakes

Two consecutive failed worker invocations mark the affected role as degraded.
`mat baton status <session>` shows its latest diagnostic in `probe_error`; an
idle live session reports `degraded`, even when its mailbox is `idle-done`.
A successful invocation clears the failure streak.

Two consecutive errors with the same diagnostic pause automatic wakes to that
role. A GitHub auth error reporting `credential-unavailable` or `state-invalid`
pauses them after the first failure. The next automatic health check sends one
action alert naming the session, role, and error. Different errors remain
visible and retry on the usual cadence. The pollers keep running while wakes
are paused; restarting a poller or adding ready work does not clear the pause.

A provider quota, rate-limit, or overload error is different: the worker
cannot run until the provider recovers, so it pauses nothing. The role keeps
its automatic wakes and is re-driven on a backoff instead, and the operator is
alerted once, after the wait has lasted 6 hours. A wait that ends clears
itself, and a later outage starts a new wait with its own 6-hour allowance.

Repair the reported cause, then run `mat baton restart <session>` to replace
its role services and allow another attempt. A change to the session's recorded
GitHub auth binding also allows another attempt. A successful manually submitted
turn clears the failure and alert episode. Explicit operator messages and peer
handoffs remain available. `mat baton resume <session>` handles an operator
pause; it does not clear a worker-failure pause.

Unreadable or malformed failure evidence shows unavailable health and defers
automatic wakes. Status and watch commands only read health; they never notify
or change it. Operator pause and crash status words retain precedence over
`degraded`, with the failure diagnostic still visible.

Idle recovery also respects that safety boundary. It never wakes a role whose
automatic wakes are paused, and it does not spend a resend on unavailable or
unverified health. Instead, the recovery window is recorded and one action
alert is sent after three consecutive idle windows if the gate remains. A
recovery resend that was already delivered still proceeds to the next safe
resend or escalation after a terminal/no-output turn, so an open stall does not
go quiet.
