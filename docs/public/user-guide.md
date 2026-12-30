# User Guide

For installation, follow the [Linux](quickstart-linux.md) or
[macOS](quickstart-macos.md) quickstart. This guide covers configuration,
day-to-day commands, modes, Telegram control, and troubleshooting.

## Install

my-ai-team is distributed as a release tarball. After purchase you receive a
download link; unpack it anywhere and run its installer:

```bash
tar xzf my-ai-team-*.tar.gz
cd my-ai-team
./install.sh
```

The installer:

- copies a frozen runtime into `~/.local/share/my-ai-team`
- links the `mat` command and its helpers into `~/.local/bin`, pointing them at
  that frozen install root, and writes a version stamp you can print with
  `mat --version`
- writes **no** content under your personal `~/.claude`; each agent's home is
  built by the launcher on first launch, so nothing personal is rewritten
- on systemd hosts, installs and starts the Telegram relay service automatically
  (and restarts it on every later install so the running daemon picks up new
  code). Where no per-user service manager is reachable — some SSH and container
  hosts — it reports the skipped step and carries on; a failed service step
  never fails the install.
- on Windows Git Bash, registers the relay for autostart instead of through a
  service manager. A normal install writes a `mat-tg-relay` value into the
  per-user HKCU Run key, so the relay starts at logon. An install run from an
  elevated shell registers an S4U `mat-tg-relay` scheduled task instead, which
  starts at boot before anyone logs on, and falls back to the Run key when that
  boot task cannot be registered. Only one of the two is kept: once the boot
  task is in place the Run value is removed. If Windows Script Host is
  unavailable, or the Git Bash `bash.exe` the launcher needs cannot be
  resolved, the installer reports it and leaves the relay unregistered instead
  of failing the install. See [Which platforms are
  supported?](faq.md#which-platforms-are-supported) for what each mode means
  in practice.

On the first interactive Linux or macOS install, it opens the platform
quickstart. Upgrades, reinstalls, and non-interactive installs skip it.

The installer keeps its output short: one line saying the installation
started, one line naming the installed version, and — when a managed service
still needs a restart before the new code takes effect — one short block with
the exact command to run. Run `./install.sh --verbose` to see the full trace
of the same installation instead.

Set `AVAILABLE_AGENTS=claude,codex` before running `./install.sh` to provision
only selected backends. When `AVAILABLE_AGENTS` is unset, the installer scans for
existing backend config directories and provisions the ones it finds.

Agent homes are provisioned on first launch, not at install time, so an upgrade
takes effect the next time you start a session. Provisioning is idempotent and
self-repairing: it renders the role's prompt, writes the settings a long-running
unattended agent needs, installs mat's safety guards for backends that support
them, and marks the launched checkout trusted so the agent does not stop on a
trust prompt.

One of those guards shapes the action requests an agent sends you: a
`notify-user --action` is held until its message either lists what the agent
already tried under a `Tried:` header or asks for a choice under `Decision:`, so
an action notification states the attempts or the decision it needs from you. A
body sent with `--message-file` is checked the same way: the guard reads the file
and holds the message when it lacks both headers. It
covers Claude, Codex, Copilot, and pi agents; OpenCode and freebuff are not
covered. An agent can bypass it for one command with `MAT_ALLOW_BARE_ACTION=1`.

To upgrade later, run `mat upgrade` (see [Upgrading](#upgrading)); you can delete
the unpacked tarball directory once the install has completed.

## Backend and user config

`mat` reads optional user config from `${XDG_CONFIG_HOME:-~/.config}/mat/`.

- `backends.json` adds or overrides backend registry entries.
- `credentials.conf` lets two same-kind backends share one login.
- `user.conf` is a deprecated fallback for `MAT_DEFAULT_BACKEND` / `MAT_USER_NAME`.

Your default backend and display name are read from git config — the canonical
store:

```bash
git config --global mat.defaultBackend claude
git config --global mat.username "your name"
```

git config resolves system → global → local, so a per-repo override applies
inside that repo while global values apply everywhere else.

### One-command setup: `mat setup`

`mat setup --backend <kind> --make-default` writes the canonical registry
entry for one setup-capable backend family and makes it your default — the
first-run path used by the [agent-assisted quickstart](quickstart-agent-assisted.md).

The setup-capable kinds are `claude`, `codex`, `copilot`, `pi`, `opencode`,
`freebuff`, `grok`, `commandcode`, `agy`, and `codebuddy`. The registered `leg` family is a
manual-registration backend; add its entry to `backends.json` by hand instead
of passing it to `mat setup`.

It is non-interactive and safe to rerun:

- The entry is inserted, or reconciled in place if a backend with that
  nickname already exists. Every other entry in `backends.json` — including
  unrelated credential variables — is preserved untouched, and the generated
  file is the same human-readable JSON the installer writes.
- Token/API-key families (`claude`, `opencode`) name the environment variable
  that will hold your token or key (`CLAUDE_CODE_OAUTH_TOKEN`,
  `OPENCODE_API_KEY`) and never read, print, or store a secret value.
  Native-login families (`codex`, `copilot`, `pi`, `freebuff`, `grok`,
  `commandcode`, `agy`, `codebuddy`) get the native-login shape; authenticate later with
  the CLI's own login flow (`codex`, `gh auth login` for Copilot, `pi` with
  `/login`, `freebuff login`, the Grok Build TUI, `cmd login`, running `agy`
  once to sign in and finish its onboarding, running `codebuddy` once to sign
  in).
- `--make-default` sets `git config --global mat.defaultBackend <kind>` after
  the registry write succeeds.
- A registry you keep under version control as a symlink stays a symlink: the
  reconciled registry is written to the file the link points at, so the link
  and your checkout stay in sync. A link that dangles, loops, or points at a
  directory is rejected with a diagnostic and nothing is changed.
- Fail-closed: an unsupported or manual-registration kind, or a malformed
  existing `backends.json`, exits non-zero with a diagnostic and changes
  nothing.

After setup, run `mat doctor` for the short list of steps only you can do
(backend login/token, GitHub auth, license activation, Telegram credentials).

**The zero-config path.** The built-in registry contains a single Claude
backend. Run `claude setup-token`, export the result as `CLAUDE_CODE_OAUTH_TOKEN`
(mat sources `~/.bashrc.secret` at launch, so exporting it there is enough), and
you are ready — no `backends.json` required. Edit `backends.json` only for
multi-account setups, third-party endpoints, or other backend families.

A native Claude backend needs a token: with no token it fails fast at launch
rather than starting unauthenticated. The exception is a selector-only backend
routed through the [Light Anthropic gateway](#light-anthropic-gateway).

To reuse a multi-account setup, copy `examples/mat/backends.json` into
`~/.config/mat/backends.json` and trim the entries you do not want.
`examples/mat/user.conf` shows the supported `user.conf` exports.

### `backends.json` format

`backends.json` is a single object with a `backends` array. Each element is a
backend object:

```json
{
  "backends": [
    {
      "nickname": "ccw",
      "config_dir": "claudew",
      "auth_var": "CLAUDE_CODE_OAUTH_TOKEN_CCW",
      "prompt_file": "CLAUDE.md",
      "kind": "claude"
    },
    {
      "nickname": "ccd",
      "config_dir": "clauded",
      "auth_var": "DEEPSEEK_API_KEY",
      "prompt_file": "CLAUDE.md",
      "kind": "claude",
      "base_url_var": "DEEPSEEK_CLAUDE_BASE_URL"
    }
  ]
}
```

| Field | Meaning |
| --- | --- |
| `nickname` | Required. The CLI alias and the slot name used in commands and locks. |
| `config_dir` | Required. Home/config directory stem under `$HOME/.<config_dir>`. Kept independent from `nickname` on purpose. |
| `auth_var` | Optional. Name of the environment variable holding the auth token or API key. Omit it (or set `null`) when the backend uses its own login flow. A `leg` backend needs one unless it has a `gateway_selector`; a `claude` backend needs a token unless it is a selector-only gateway backend (see [Light Anthropic gateway](#light-anthropic-gateway)). |
| `prompt_file` | Required. Prompt filename written into that backend's home (`CLAUDE.md` for Claude, `AGENTS.md` for Codex, and so on). |
| `kind` | Required. Backend family: `claude`, `codex`, `copilot`, `pi`, `opencode`, `freebuff`, `grok`, `commandcode`, `agy`, `codebuddy`, or `leg`. The family decides which modes a backend can run — see [the notes below](#opencode-workers) and each family's subsection. |
| `base_url_var` | Optional. Name of the environment variable whose value becomes the backend's API endpoint. Omit it for the default endpoint or a native login flow. |
| `base_url` | Optional literal endpoint for an explicit Codex or pi provider, or a Grok BYOK backend. Use `base_url` or `base_url_var`, not both. |
| `gateway_selector` | Optional. The gateway pool the backend's requests go to (see [Light Anthropic gateway](#light-anthropic-gateway)). Characters `A-Z`, `a-z`, `0-9`, `_`, `-`. A `leg` backend can list several pools, separated by commas without spaces, as a failover order (see [Gateway pools](#gateway-pools)); any other kind takes one pool. |
| `pool_profiles` | Optional, `leg` only. The model, context window, and effort of each fallback pool in a `gateway_selector` list (see [Gateway pools](#gateway-pools)). |
| `tier` | Optional. `strong` or `weak`. A `weak` backend is refused for `explore` and `audit` (those roles produce the tickets everyone else works from) but stays usable as a Developer under a strong reviewer. Defaults to `strong`. |
| `default_model` | Optional. Model applied at launch, passed through verbatim. Omit it to launch with the backend's default. A `leg` backend needs a full model id (see [leg workers](#leg-workers)). |
| `default_effort` | Optional. Reasoning-effort level applied at launch. Omit it or set it to an empty string and effort falls back to `high`. Claude changes it in-session with `/effort`; leg applies it through `LEG_THINKING`. |
| `context_window_size` | Optional. Effective context window for auto-compaction: an integer (`250000`) or a `k`/`m` shorthand (`350k`, `1m`). Omit it and mat sets nothing, except on `leg`, which then defaults to `200000` (see [leg workers](#leg-workers)). |
| `max_output_tokens` | Optional for `kind: "pi"`. Positive integer or `k`/`K` shorthand (base 1000), such as `96000` or `96k`. Defaults to `64000` for pi model entries; an invalid value stops pi from launching. |

The auth and base-url variables name environment variables; mat reads their
values from `~/.bashrc.secret` when they are not already exported. mat records
the variable *name*, never the value.

A malformed backend object (a missing required field, an unsupported `kind`, an
invalid value) is warned about and skipped; the rest of the file still loads.
Invalid JSON, or a missing `backends` array, falls back to the built-in Claude
backend with a warning rather than aborting.

The registry accepts all ten backend families listed above. `leg` is a
manual-registration backend: `mat setup` creates entries for the nine
canonical setup kinds only, so a `leg` entry must be added by hand.

`MAT_USER_NAME` is rendered into prompt files anywhere `{{MAT_USER_NAME}}`
appears; when unset it falls back to `the user`.

### Codex backends

Codex has five routes. The classifier walks them in order — `gateway_selector`
wins over every other field, then endpoint, then auth_var alone, then legacy.
Every route ends up writing a real role-local Codex config (gateway,
official-auth-only, direct custom) or keeps the native `auth.json` /
`config.toml` credentials (legacy native).

- **Gateway-selected.** A non-empty `gateway_selector` field routes the
  entry through the shared gateway origin `MAT_ANTHROPIC_GATEWAY` — an
  operator running one gateway for several protocols exports the origin once. The
  selected value becomes the role's `base_url` with only one trailing `/`
  stripped and, when enabled, the [worker namespace](#per-worker-gateway-url)
  inserted: the
  gateway owns URL handling and joins Codex's `/responses` request path onto
  its pool member's base URL, so any origin shape the gateway accepts works,
  path prefixes included. Only when the
  variable is unset or empty does the launch fail, with a diagnostic naming
  it. The role is provisioned with a fixed mat-owned provider
  identity `mat-codex-gateway` and the selector value carried as
  `MAT_CODEX_API_KEY`. The declared `auth_var`, `base_url`, `base_url_var`,
  `model_provider`, `wire_api`, and `model_catalog_json` are deliberately
  ignored on this route — set them only as comments documenting the
  upstream subscription. `MAT_GATEWAY_QUOTA_URL` is scrubbed on every Codex
  route; the gateway route re-establishes it from the shared origin so
  the statusline queries the right pool's quota.
  Team/duo launches also scrub any inherited `OPENAI_API_KEY`,
  `OPENAI_BASE_URL`, and `CODEX_ACCESS_TOKEN` from the pane environment at
  the supervisor boundary, before the Codex TUI starts.

  ```json
  {
    "nickname": "codex-gateway",
    "config_dir": "codex-gateway",
    "prompt_file": "AGENTS.md",
    "kind": "codex",
    "gateway_selector": "chn"
  }
  ```

  ```text
  export MAT_ANTHROPIC_GATEWAY=http://gateway.local:8080
  ```

- **Official auth-only.** A non-empty `auth_var` with no endpoint and no
  other provider metadata uses the official Responses endpoint
  `https://chatgpt.com/backend-api/codex` with the provider identity
  `codex-team`. No `base_url` / `base_url_var` is required and no model
  catalog is copied.

  ```json
  {
    "nickname": "codex-account-a",
    "config_dir": "codex-account-a",
    "auth_var": "CODEX_TOKEN_ACCOUNT_A",
    "prompt_file": "AGENTS.md",
    "kind": "codex"
  }
  ```

- **Direct custom.** Any entry with an endpoint (`base_url` or
  `base_url_var`) is provisioned as a role-local Responses provider with
  the operator's chosen endpoint, `model_provider`, and `wire_api`.
  Declare the key source and endpoint rather than putting the token in
  `backends.json`:

  ```json
  {
    "nickname": "deepseek",
    "config_dir": "deepseek",
    "auth_var": "DEEPSEEK_API_KEY",
    "base_url_var": "DEEPSEEK_BASE_URL",
    "prompt_file": "AGENTS.md",
    "kind": "codex",
    "model_provider": "deepseek",
    "wire_api": "responses",
    "model_catalog_json": "~/.codex/models.json"
  }
  ```

- **Personal-subscription legacy.** An entry with neither `auth_var` nor
  provider metadata keeps Codex's own login: put `config.toml` in the
  backend's bare canonical home `~/.<config_dir>/`, and every role home
  links to it automatically. Add one entry per account to run multiple
  accounts.

- **Invalid direct.** An entry with provider metadata but no endpoint is
  refused before launch with an actionable diagnostic. Either set an
  endpoint or strip the metadata so the entry resolves to a valid route.

Every Codex launch starts in Standard mode; `/fast on` inside a running session
switches that one session to Fast.

For interactive launches, mat disables Codex's automatic TUI conversation recaps
with a process-scoped setting, so recap requests are not scheduled and do not
consume additional model tokens. Manual `/recap` remains available. This does
not disable automatic context compaction; a configured `context_window_size`
still controls the Codex compaction threshold.

### pi workers

`pi` is a multi-provider AI coding assistant. Add a `kind: "pi"` entry:

```json
{ "nickname": "pi", "config_dir": "pi", "prompt_file": "SYSTEM.md", "kind": "pi" }
```

The `prompt_file` **must** be `SYSTEM.md` — pi loads its system prompt from that
filename and ignores any other.

pi backends have three credential modes:

- **Shared login (default).** An entry with no provider metadata links every
  role to the bare agent dir `~/.<config_dir>/agent`: log in once there (run
  pi with no role and use `/login`) and every pi role inherits that auth,
  model, and settings config.
- **Explicit provider.** An entry that declares any of `auth_var`, `base_url`,
  `base_url_var`, `model_provider`, or `wire_api` is provisioned per role
  instead. mat writes a role-local `models.json` when an endpoint is declared
  and detaches the shared `auth.json` link — an explicit entry gives up the
  shared `/login` auth set, while the shared settings file stays linked. The
  key is never written to disk or the command line: `models.json` stores only
  the `$VARIABLE` reference pi resolves at request time, and mat exports
  `auth_var` for it.
- **Gateway.** An entry with a non-empty `gateway_selector` routes through the
  companion gateway (see [Light Anthropic gateway](#light-anthropic-gateway))
  with no vendor key on the worker. The selector is the only credential: mat
  exports it as `MAT_PI_API_KEY` and writes a role-local `models.json`
  provider block whose `baseUrl` is `MAT_ANTHROPIC_GATEWAY`, with the
  [worker namespace](#per-worker-gateway-url) inserted when enabled. `auth_var`, `base_url`,
  `base_url_var`, and `model_provider` are ignored. `wire_api` is optional and
  defaults to `anthropic` on this route. `default_model` is required. The
  recommended form is a bare model id (`claude-sonnet-4-5`): mat names the
  block `mat` and launches pi with `--model mat/<model-id>`. A
  `<prefix>/<model-id>` names the block `<prefix>` instead; only the first `/`
  splits, so `mat/vendor/model` routes model `vendor/model`. A prefix that
  matches a pi built-in provider also routes to the gateway, but a credential
  stored for that provider by an in-pane `/login` would take precedence, and
  `mat doctor` notes any prefix other than `mat`. An entry with no
  `default_model`, or with an empty model id (`gw/`), fails before pi starts,
  because pi would otherwise pick a model from a vendor provider. As with
  an explicit provider, the shared `auth.json` link is detached and the shared
  settings file stays linked.

```json
{
  "nickname": "pi-proxy",
  "config_dir": "pi-proxy",
  "auth_var": "PI_PROXY_KEY",
  "base_url_var": "PI_PROXY_URL",
  "wire_api": "anthropic",
  "default_model": "myproxy/claude-sonnet-4-5",
  "context_window_size": "256k",
  "max_output_tokens": "96k",
  "prompt_file": "SYSTEM.md",
  "kind": "pi"
}
```

`wire_api` names the wire protocol, not the vendor: `anthropic` (Anthropic
Messages), `openai` (OpenAI Chat Completions — the format most
OpenAI-compatible proxies clone), `responses` (OpenAI Responses), or `google`
(Google Generative AI). When an endpoint is declared without `wire_api`, mat
defaults to `openai`; a gateway entry without `wire_api` defaults to
`anthropic`. One provider per entry: `model_provider`, when set, and
the `provider/` prefix of `default_model` must agree — that agreement picks
the provider id written into `models.json`. `model_catalog_json` is not
supported for kind `pi`.

For gateway and endpoint-backed entries that set `default_model`, mat writes numeric
`maxTokens` from `max_output_tokens`, defaulting to `64000`, and writes numeric
`contextWindow` from `context_window_size` when configured. As a session grows,
pi can clamp each request's output allowance to fit the remaining context.
The selected endpoint must support the configured output cap. On a `responses`
wire, mat also writes `compat.supportsMaxOutputTokens: false` unless the entry
declares `max_output_tokens`, so pi sends no `max_output_tokens` and the upstream
default governs; some gateway-pool upstreams reject that parameter outright. These limits are
written only on a model entry: an endpoint without `default_model` keeps its
baseUrl-only provider block, and shared-login or auth-only routes do not gain one.

Each mat-managed model entry with `default_model` also sets pi's `reasoning` flag
so the `--thinking` effort selected at launch reaches pi's native request
builder. The control pi sends depends on the selected API:

| `wire_api` | pi API | Thinking control |
| --- | --- | --- |
| unset on a gateway, or `anthropic` | `anthropic-messages` | Anthropic `thinking` (budget-based unless pi selects adaptive thinking) |
| unset on an explicit endpoint, or `openai` | `openai-completions` | pi's detected compatibility format, commonly `reasoning_effort` |
| `responses` | `openai-responses` | `reasoning.effort` |
| `google` | `google-generative-ai` | Google `thinkingConfig` |

mat does not override pi's thinking format. If an endpoint rejects the controls
pi selects for its API, pi reports the request error and mat does not disable
thinking as a fallback.

```json
{
  "nickname": "pi-gateway",
  "config_dir": "pi-gateway",
  "gateway_selector": "chn",
  "default_model": "claude-sonnet-4-5",
  "prompt_file": "SYSTEM.md",
  "kind": "pi"
}
```

`default_model` and `default_effort` apply at launch like on any other backend:
the model forwards as `--model <provider/model-id>` (pass the model id exactly
as pi expects it, e.g. `deepseek/deepseek-v3`), and the effort forwards as
`--thinking <effort>` — always, falling back to `high` when `default_effort` is
unset. mat never passes `--provider` or an API key.

If pi is configured with an Anthropic-compatible provider, you can instead
register it as `kind: "claude"` with a `base_url_var` pointing at pi's endpoint —
no new config, reusing Claude's auth wiring.

### opencode workers

OpenCode workers support both OpenCode v1 and v2. mat detects the installed
major version at each launch (an unrecognised version is treated as v2) and
`mat doctor` reports it. On v2 mat starts the TUI with `--auto --standalone`
(a private server that exits with the pane) and selects the model and effort
through the role config as `<provider>/<model>#<effort>` from `default_model`
and `default_effort`. On v1 mat starts it with `--auto --agent build --model
<model>` and applies the effort through `agent.build.reasoningEffort`.

OpenCode workers are interactive-only. Register one with an API-key variable and
the nested prompt path OpenCode reads as its role instructions:

```json
{
  "nickname": "opencode",
  "config_dir": "opencode",
  "auth_var": "OPENCODE_API_KEY",
  "prompt_file": "config/opencode/AGENTS.md",
  "kind": "opencode",
  "default_model": "opencode/deepseek-v4-flash-free"
}
```

Each OpenCode role gets an isolated config tree, so its own config, skills, and
`AGENTS.md` stay per-role. mat writes the provider config with an env-backed key
and never puts the key on the command line. For an OpenAI-compatible BYOK
endpoint, add `base_url_var`:

```json
{
  "nickname": "opencode-byok",
  "config_dir": "opencode-byok",
  "auth_var": "OPENAI_API_KEY",
  "base_url_var": "OPENAI_BASE_URL",
  "prompt_file": "config/opencode/AGENTS.md",
  "kind": "opencode",
  "default_model": "opencode/my-model"
}
```

OpenCode has no write guard: the restricted modes (`explore`, `audit`, `review`)
continue after a warning that the agent has unrestricted write access, and the
headless delivery modes refuse an OpenCode backend outright. Keep OpenCode on
interactive modes, or leave worktree isolation on (the default) so a stray write
lands in a throwaway checkout rather than your main tree.

### freebuff workers

freebuff workers are interactive-only. Register one with:

```json
{
  "nickname": "freebuff",
  "config_dir": "freebuff",
  "auth_var": "-",
  "prompt_file": ".AGENTS.md",
  "kind": "freebuff",
  "tier": "strong"
}
```

The `prompt_file` **must** be `.AGENTS.md` — the leading dot is load-bearing;
freebuff reads a home-level dotfile and never a plain `AGENTS.md`. There is no
`auth_var`: run one interactive `freebuff login` from the operator's canonical
home (`~/.config/manicode/`), and every role links that `credentials.json`.
The release files (`freebuff`, its metadata, `tree-sitter.wasm`, and `rg`) are
also converged and hardlinked between the canonical home and each role, so a
role that downloads an update promotes it on the next launch without making
every other role download another copy. Role settings, history, projects,
analytics ID, and instance-owner state remain independent real files.

Three limits are worth knowing before you register one:

- **One active session per freebuff account.** Run only one freebuff instance at
  a time; concurrent-instance safety is not provided. Two panes on the same
  account otherwise evict each other — the later one takes over and the earlier
  stops responding.
- **No write guard.** Like OpenCode, freebuff runs restricted modes full-auto
  after a warning; keep it on interactive modes and leave worktree isolation on.
- **Hardlink/symlink degradation.** On different filesystems, or on Windows
  without symlink privilege, mat leaves role-local copies/files in place rather
  than copying stale credentials. Log in separately in that degraded case. The
  wrapper's rename-based binary update briefly breaks hardlinks and is repaired
  on the next launch.

freebuff's model catalog is re-tuned faster than a mat release, and a model can
be metered or closed for part of the day, so pin capability to the `tier` field
in `backends.json` rather than to a model name. Declare `weak` where the catalog
is limited — `explore` and `audit` gate on it.

### Command Code workers

Command Code workers run the `cmd` CLI headless-first: the duo, team, and
caucus delivery relays serve it, and `mat doctor` checks it like any other
backend. Register one with:

```json
{
  "nickname": "commandcode",
  "config_dir": "commandcode",
  "auth_var": null,
  "prompt_file": ".commandcode/AGENTS.md",
  "kind": "commandcode",
  "tier": "strong"
}
```

The equivalent compact registry entry is
`commandcode:commandcode:-:.commandcode/AGENTS.md:commandcode`.

There is no `auth_var`: authenticate once with an interactive `cmd login` in
your own home. Every role home links that `auth.json`, so one login serves all
roles. A worker's constitution renders at `<role home>/.commandcode/AGENTS.md`,
its skills project to `<role home>/.commandcode/skills`, and its session
transcripts stay under the role home — so a worker never reads or writes your
interactive Command Code history.

Two limits to know before you register one:

- **No write guard.** Like OpenCode and freebuff, Command Code runs restricted
  modes full-auto after a warning: mat has no hook surface to install a policy
  into. Keep worktree isolation on (the default) so a stray write lands in a
  throwaway checkout.
- **Interactive panes are not wired.** mat drives Command Code headless. The
  tmux and local pane drivers, including their relay send paths, are not
  adapted to the `cmd` TUI in this release — use Command Code for the headless
  delivery modes, and pick a pane-backed backend for interactive drivers.

### agy workers

agy workers run the Google Antigravity CLI (`agy`): the duo, team, and caucus
baton relays run it headless, and a pane runs agy's interactive TUI. Register
one with:

```bash
mat setup --backend agy
```

Add `--make-default` to make it your default backend. Setup writes the
canonical entry without a `tier`; to choose one, edit the entry or add it by
hand:

```json
{
  "nickname": "agy",
  "config_dir": "agy",
  "auth_var": null,
  "prompt_file": ".gemini/GEMINI.md",
  "kind": "agy",
  "tier": "strong"
}
```

The equivalent compact registry entry is
`agy:agy:-:.gemini/GEMINI.md:agy:-:strong`.

There is no `auth_var`: run `agy` once in your own shell to sign in and finish
its onboarding. agy keeps the login in the OS keyring, and role panes and
headless turns reuse it (on macOS, mat links your Keychains directory and
carries the non-credential session marker into each role home so the OS
keychain lookup still finds your sign-in). mat stages no token for agy and
does not copy or link its Google account file into role homes; each role runs
with `$HOME` set to its own role home, so its `.gemini` state and conversations
stay separate from yours and from other roles.
agy refuses a keyring login when it sees an SSH session, so mat starts agy
panes, headless turns, and the `mat quota` query without `SSH_CONNECTION`,
`SSH_CLIENT`, and `SSH_TTY`, letting it reuse the keyring login when you run mat
over SSH. Other backends keep those variables.

`mat quota` reports agy's own account quota for agy entries: it runs
`agy usage --json` (no model tokens) and prints one line per quota bucket with
the percentage left and the reset countdown. Every agy entry shares your one
OS-keyring login, so only the first agy entry runs the query; later entries
print `-> agy account (shared with <first nick>)`. If `agy` is not on your
`PATH`, the entry reads `error: agy CLI not found`; a failed or timed-out query
(20 seconds) reads `error: agy usage failed`.

mat links each role's skills into `~/.gemini/antigravity-cli/skills/` inside
the role home, where agy's `/skills` screen lists them under Global. Skills a
role is not allowed to use are left out. agy has no skill tool, so the role
constitution tells the model to read a skill's `SKILL.md` from that directory
and follow it.

A pane (for example `mat adhoc -n <agy-nick>`) starts `agy` with the role
constitution in `<role home>/.gemini/GEMINI.md`, the pane's working directory
as a workspace, and the startup prompt as its first turn. Before the pane
starts, mat carries your one-time onboarding answers into the role home and
nothing else:

- from `~/.gemini/antigravity-cli/cache/onboarding.json`, only the
  `consumerOnboardingComplete`, `enterpriseOnboardingComplete`, and
  `onboardingComplete` keys;
- from `~/.gemini/antigravity-cli/settings.json`, only `colorScheme`.

mat also adds the pane's working directory (for a live pane, the domain and
worktree directories too) to `trustedWorkspaces` in the role home's own
`.gemini/antigravity-cli/settings.json`, so agy does not ask whether you trust
the folder. The role's other settings and earlier trusted folders stay. mat
never copies your Google account file, your login, your own trusted folders,
or any other agy state.

It refuses the launch if you have not finished agy's onboarding, if either
`settings.json` is not valid JSON, or if the role constitution is empty or
larger than 24,000 bytes, the size agy reads before it truncates a rule file.

Every agy turn passes `--dangerously-skip-permissions`, so agy never stops to
ask for tool approval, and one `--add-dir` for each workspace the turn may
use. agy only grants access to directories passed with `--add-dir`: starting it
in a directory or naming a `--project` is not enough.

Restricted modes (`explore`, `audit`, `review`, `duo-review`, `live`) get a
PreToolUse write guard. mat keeps one hook named `mat-role-guard` in
`<role home>/.gemini/config/hooks.json`. It refuses tracked-file writes and
delivery commands, and read-only tools and unrestricted roles keep their
normal behavior. Other hooks in that file are left as they are. If the file is
not valid JSON, mat refuses to launch the role and leaves the file in place.
A workspace `.agents/hooks.json` is not used as the role guard.

mat also keeps a `statusLine` entry in the role home's
`.gemini/antigravity-cli/settings.json` that runs mat's status line. It shows
the model, the context window used (for example `262k/1.0m (25%)`), the effort
level, and agy's quota buckets with the percentage used and the local reset
time, such as `5h 88% @12:00pm | 7d 40% @Jan 5, 9:00am`. The quota comes from
what agy itself sends the status line, so rendering it makes no network call.
Disabled buckets are hidden, and a bucket that has not started yet shows no
reset time. If buckets come from more than one model family, each label keeps
its prefix, such as `gemini-5h`. The other settings in that file stay as they
are; if it is not valid JSON, mat refuses to launch the role and leaves the
file in place.

Set `context_window_size` on the backend entry to make agy compact earlier
than its model's full window. mat passes the value to agy as
`AGY_CLI_AUTO_COMPACT_OVERRIDE`, in tokens: `256000`, or the `k`/`m` shorthand
(`350k`, `1m`), which mat turns into `350000` and `1000000`. Omit it and agy
keeps its own default window. The status line then shows the window the
session actually compacts at, such as `150k/256k (58%)`, and the percentage
tracks that window instead of the model's full one.

A tmux `agy` pane takes relayed work like any other pane: `send-relay <role>
<file>` and a multi-line inline `send-relay` each land in the composer and are
submitted once. `mat agents` shows the pane busy while agy's footer reads
`esc to cancel` (a turn, a running tool, or a model retry) and standby once it
is back to `? for shortcuts`. `send-relay <role> /clear` runs agy's own
`/clear`, leaving an empty conversation; the text never reaches the model. A
skill command such as `$wrapup` is sent as `/wrapup`. A pane left on agy's
sign-in, onboarding, or workspace-trust screen is reported as blocked on a
prompt, never as idle. A pane stopped on agy's `Third-party quota reached`
message is a quota wait: idle recovery does not nudge or restart it, sends it
one nudge after the reset time agy reports, and notifies you once if no reset
time is known after six hours. mat never switches the model or touches your
credentials. The local pane driver is not adapted to agy; use the tmux driver for
interactive agy panes.

### codebuddy workers

codebuddy workers run Tencent CodeBuddy Code, also sold as WorkBuddy: the duo,
team, and caucus baton relays run it headless, and a tmux pane runs its
interactive TUI. Install the CLI with
`npm install -g @tencent-ai/codebuddy-code`, then register it:

```bash
mat setup --backend codebuddy
```

The entry looks like this; add `tier` or `default_model` if you need them:

```json
{
  "nickname": "codebuddy",
  "config_dir": "codebuddy",
  "prompt_file": "CODEBUDDY.md",
  "kind": "codebuddy"
}
```

Sign in one of two ways:

- **With the CLI.** Run `codebuddy` once in your own shell and sign in. Every
  role uses that sign-in; mat never copies it.
- **With an API key.** Put the key in an environment variable or in your host
  secret file, and name that variable in `auth_var`. mat passes it to the CLI
  as `CODEBUDDY_API_KEY`. Without `auth_var`, the CLI reads `CODEBUDDY_API_KEY`
  or `CODEBUDDY_AUTH_TOKEN` from the environment itself.

If your account is on the mainland China service, also set
`CODEBUDDY_INTERNET_ENVIRONMENT=internal` in the same place (`iOA` for the
Tencent intranet). Leave it unset for the international service.

`mat doctor` reports a missing `codebuddy` binary and a missing sign-in or key.

Each role has its own CodeBuddy settings, skills, and conversations, separate
from your `~/.codebuddy`. mat trusts the folder a pane opens, so no trust
prompt appears. CodeBuddy normally also stops at commands it calls high-risk,
such as `rm -rf <folder>`, even when permissions are skipped. In a mat role,
mat's own command rules decide instead: a command they refuse is blocked, and
one they accept runs without a prompt. Keep worktree isolation on (the default).

mat turns off CodeBuddy's suggested next prompt in role panes, because pressing
Enter on an empty input line would send it. The local pane driver is not adapted
to codebuddy; use the tmux driver for interactive panes.

### leg workers

leg workers run the leg CLI: the duo, team, and caucus baton relays run it
headless, and a pane (for example `mat adhoc -n <leg-nick>`) runs leg's own
TUI, `leg-tui`, which `leg install` places beside `leg`. Register one with:

```json
{
  "nickname": "leg",
  "config_dir": "leg",
  "auth_var": "ANTHROPIC_API_KEY",
  "prompt_file": "AGENTS.md",
  "kind": "leg",
  "tier": "strong"
}
```

The equivalent compact registry entry is
`leg:leg:ANTHROPIC_API_KEY:AGENTS.md:leg:-:strong`.

Without a `gateway_selector`, leg is token/API-key auth: `auth_var` is
required, and mat refuses to start a turn when it is missing or its value is
empty. A leg backend with a `gateway_selector` uses the gateway instead (see
[Gateway pools](#gateway-pools)). The credential reaches leg only
through its environment, never its command line. `mat doctor` checks that
`auth_var` resolves and reports how to fix a missing or empty value without
showing the credential. Two credential types work:

- An Anthropic API key: name the variable `ANTHROPIC_API_KEY`, and its value is
  passed as an API key.
- An Anthropic-compatible provider's key: use any other variable name together
  with a `base_url_var` naming the provider's endpoint. The key is passed as a
  bearer token (`ANTHROPIC_AUTH_TOKEN`) and the endpoint as
  `ANTHROPIC_BASE_URL`.

A Claude Code subscription token (from `claude setup-token`) is not supported:
leg is passed such a token as a bearer token, but every turn fails with a
`rate_limit_error`. Other Anthropic credential variables in your shell do not
reach leg.

Every leg turn carries the role's instructions (the entry's `prompt_file` in
the role home) as its system prompt. A turn or pane whose role instructions are
missing or empty fails before leg starts.

`default_model` must be a full model id such as `claude-opus-5-5`. leg sends it
to the provider verbatim, so mat refuses a Claude Code alias (`opus`, `sonnet`,
`haiku`, `fable`, `default`, `opusplan`) or a bracketed window suffix such as
`opus[1m]` before leg starts; set the window size in `context_window_size`
instead. Omit `default_model` to use leg's own default model.

`default_effort` reaches leg through `LEG_THINKING`. Leg accepts `off`,
`minimal`, `low`, `medium`, `high`, `xhigh`, and `max`; when the field is
omitted or empty, mat uses `high`. An already-exported `LEG_THINKING` value
wins over the registry. If the registry contains another non-empty value, mat
reports it once and leaves `LEG_THINKING` unset so leg uses its own default.

Each role keeps its own leg session store under its role home, so roles never
share a conversation. A task's later turns continue its session; if leg reports
that session is gone, mat starts that turn in a new session once. A pane keeps
its `leg-tui` state, sessions included, in `ui/` under its role home.

A role's skills live in the `skills` directory of its role home. mat points leg's
`CODEX_HOME` at the role home, headless turns and panes alike, so leg loads
them from `$CODEX_HOME/skills`; a `CODEX_HOME` you export yourself is replaced.
leg still scans your own `~/.claude/skills`: a role skill wins over one with
the same name there, and your other skills stay visible to the role.

The backend's `context_window_size` sets leg's compaction budget
(`LEG_CONTEXT_WINDOW_TOKENS`, required by leg 0.34.1 and later): omit the field
and mat exports `200000`, the standard Claude window. mat sets the budget
without clamping requests to the model's real limit — on a 1M-window model a
value this small only compacts earlier — and a value you export as
`LEG_CONTEXT_WINDOW_TOKENS` yourself wins over both the field and the default.

Restricted modes (`explore`, `audit`, `review`, `duo-review`, `live`) get a
write guard through leg's pre-tool hook. It refuses tracked-file writes and
delivery commands from leg's `bash`, `write`, and `edit` tools; reads and
unrestricted roles keep their normal behavior.

A `leg-tui` pane needs a terminal of at least 80x24. A pane launched with a
startup prompt, such as an auto-start `mat adhoc -n <leg-nick>` or its
supervised respawn, starts unattended: mat acknowledges leg's first-run notice,
picks **new** on the session picker so every launch opens a fresh `leg-tui`
session, and types the startup prompt once the composer is ready. Each of
those screens gets its key at most once. If the composer does not appear
within 60 seconds, mat logs one warning and stops without delivering the
startup prompt or retrying; the pane stays as `leg-tui` shows it, and any
screen still waiting for a key is yours to answer. A pane launched without a
startup prompt opens on leg's startup screen for you to dismiss. A pane left on
either startup screen is reported as blocked on a prompt, never as idle.

Once started, a `leg-tui` pane takes relayed work like any other pane:
`send-relay <role> <file>` pastes the handoff into the composer and submits it
once. `mat agents` shows the pane busy while leg's status line reads
`status: Running` or its composer is disabled for the turn, and standby once
the turn ends. `send-relay <role> /clear` presses F3 and picks **new** on the
session picker, so the pane continues in a fresh, empty session; if the picker
does not open, nothing else is sent and the relay fails. `leg-tui` has no
command menu, so any other single-word command such as `/compact` is refused
with an error and nothing is typed into the pane. Each pane turn has leg's response timeout raised to 600 seconds unless
you export `LEG_TIMEOUT_SECS` yourself. `mat setup` does not write leg
entries; add one to `backends.json` by hand.

#### Gateway pools

A leg backend with a `gateway_selector` sends its requests to the gateway
`MAT_ANTHROPIC_GATEWAY` names (see
[Light Anthropic gateway](#light-anthropic-gateway)). The pool name is leg's
bearer credential, so `auth_var` and `base_url_var` are not read and do not
reach leg. The launch fails when `MAT_ANTHROPIC_GATEWAY` is unset, and when
`MAT_ANTHROPIC_GATEWAY_BASIC_AUTH` is set: leg has no header to carry that edge
credential.

When a pool runs out of quota, leg (0.51.0 or later) can move to another one.
List the pools in failover order, separated by commas, and give every pool
after the first a profile:

```json
{
  "nickname": "legpool",
  "config_dir": "legpool",
  "prompt_file": "AGENTS.md",
  "kind": "leg",
  "gateway_selector": "minimax,zai",
  "default_model": "MiniMax-M4",
  "context_window_size": "200k",
  "pool_profiles": {
    "zai": { "model": "glm-5", "context_window_size": "128k", "effort": "medium" }
  }
}
```

The first pool uses the entry's `default_model`, `default_effort`, and
`context_window_size`. A pool name cannot carry the model, so each later pool
names its own in `pool_profiles`:

- `model` — required, a full model id, as for `default_model`.
- `context_window_size` — required, an integer or a `k`/`m` shorthand.
- `effort` — optional, one of leg's effort levels. Omit it and that pool uses
  the first pool's level.

mat passes the later pools to leg as `LEG_FALLBACK_ROUTES`, in list order, on
every launch: panes and headless turns alike. leg moves to the next pool when
the gateway reports the current one empty, and returns to the first once its
cooldown has passed. leg uses the smallest window of all pools as the
session's window. A role may change pools in the middle of a task; give a
backend one pool when it must not.

`mat quota`, the role start check, and the statusline read the first pool
only. A single pool launches exactly as before, without `LEG_FALLBACK_ROUTES`.

The launch fails with one line naming the backend and the pool when a pool is
listed twice, a later pool has no profile, a profile lacks `model` or a
positive `context_window_size`, a profile names a model or effort leg cannot
use, or `pool_profiles` names a pool that is not a later one in the list. A
comma list on a backend that is not `leg` fails the launch the same way.
`mat doctor` reports them for the default backend.

### HOME-mapped worker paths

`freebuff`, Command Code, and agy use `HOME` as their native home variable. For these
workers, mat sets `$HOME` to the per-session role snapshot so each role has an
isolated native configuration. That snapshot is not the operator's real home,
and a `~/` path must not be assumed to reach it.

Use these pinned anchors for operator-live paths:

- `GIT_CONFIG_GLOBAL` — the operator's Git global configuration.
- `GH_CONFIG_DIR` — the operator's GitHub CLI configuration.
- `MAT_GH_AUTH_CONFIG_DIR` — pins the same directory as `GH_CONFIG_DIR` (or
  your explicit value), so the `gh` credential gateway can find your GitHub CLI
  accounts from the worker. mat sets it only when that directory is readable;
  without one, the worker's `gh` refuses with the usual `gh auth login` remedy.
- `MAT_HOST_SECRET_FILE` — the operator's host secret file.
- `MAT_STATE_HOME` — mat's operator state directory.
- `MAT_WORKTREE_ROOT` — the operator's worktree root.

Non-git directories copied into the snapshot may be stale. Git-tracked snapshot
content refreshes with the snapshot contract; live operator content belongs in
git or behind an explicit anchor. This boundary does not change snapshot copy,
credential linking, or HOME mapping behavior.

### grok workers

Grok workers run the interactive Grok Build TUI. Register one with native
per-role login:

```json
{
  "nickname": "grok",
  "config_dir": "grok",
  "auth_var": null,
  "prompt_file": "AGENTS.md",
  "kind": "grok",
  "tier": "strong"
}
```

The equivalent compact registry entry is
`grok:grok:-:AGENTS.md:grok:-:strong`. Native login stores one identity in the
canonical `~/.grok/auth.json`; role homes link that file, so authenticate once
in the canonical Grok home rather than logging in separately for every role.

Grok supports three distinct authentication paths:

- Native login: omit `auth_var`, `base_url`, and `base_url_var` (or set
  `auth_var` to `null`).
- xAI API key: set `auth_var` to the key variable, such as `XAI_API_KEY`, and
  omit `base_url` and `base_url_var`.
- BYOK: set `auth_var` plus either a literal `base_url` or a `base_url_var`.
  mat exports both values as `XAI_API_KEY` and `GROK_MODELS_BASE_URL`.

For example, an xAI-key backend can use `"auth_var": "XAI_API_KEY"`; a BYOK
backend can use `"auth_var": "MY_GROK_KEY"` with either
`"base_url": "https://provider.example/v1"` or
`"base_url_var": "MY_GROK_BASE_URL"`.

Set `context_window_size` to configure Grok's auto-compaction window when
`default_model` is set. Grok applies the value to that selected model; without
`default_model`, mat leaves the native configuration unchanged.

The key and endpoint are read from the environment or `~/.bashrc.secret` when
needed and never appear on the command line. Ambient `XAI_API_KEY` and
`GROK_MODELS_BASE_URL` are scrubbed unless the backend declares the matching
path; a declared endpoint without a usable key, or an invalid endpoint, fails
closed rather than falling back to native login.

Grok workers serve both interactive sessions and the headless delivery modes
(the duo, team, and caucus baton relays). Headless grok turns are cold: each
turn runs on its own, with no session trail carried between turns, so a task
rebuilds context from the durable artifacts named in its prompt rather than
resuming an earlier conversation. Restricted interactive modes use a PreToolUse
write guard: tracked-file edits and delivery commands are refused, while
unrestricted roles keep their normal behavior. Each Grok role keeps mat's skills
in its own native skills directory, while Claude and Cursor compatibility scans
are disabled for the role so their operator-level instructions, skills, hooks,
and rules are not inherited.

### Light Anthropic gateway

Set the `MAT_ANTHROPIC_GATEWAY` environment variable to route native Claude
backends through a local companion gateway instead of talking to
`api.anthropic.com` directly. The gateway is a **separate companion service, not
bundled** with mat — this is only the integration point. Export it where the
launcher will see it (e.g. `~/.bashrc.secret`):

```text
export MAT_ANTHROPIC_GATEWAY=http://127.0.0.1:9949
```

Set it to the root origin of your gateway — no `/v1` or sub-path (Claude Code
appends `/v1/messages` itself).

- A backend with a `gateway_selector` field routes through the gateway (the
  selector is sent as the auth token, so a `base_url_var` on that backend is
  ignored). Point several workers at the same selector — most usefully the
  pooled `auto` selector — to let the gateway handle failover across them.
  A `leg` backend can list several pools for leg to fail over between (see
  [Gateway pools](#gateway-pools)).
- A backend with a `base_url_var` and no `gateway_selector` ignores the gateway
  and uses its vendor endpoint directly.
- A backend with `auth_var: null` is selector-only: valid on the gateway path,
  and it fails fast at launch when the gateway is unset. With
  `MAT_ANTHROPIC_GATEWAY` set it loads without a warning; with it unset or
  empty, loading `backends.json` warns that the backend requires
  `MAT_ANTHROPIC_GATEWAY` — set the gateway, or give the backend a
  `claude setup-token` token as its `auth_var`.

With the gateway unset, every backend behaves exactly as it does without this
feature.

`MAT_ANTHROPIC_GATEWAY` is the single gateway origin for Claude, Copilot,
Codex, and pi backends (see the Codex backends and pi workers sections above).
The value carries a gateway origin, not a
wire path — each client appends its own protocol path (`/v1/messages` for
Claude Code, `/responses` for Codex, the path of its `wire_api` protocol for
pi) and the gateway joins that inbound path onto the selected pool
member's base URL, so one gateway origin serves every protocol at once.
The retired `MAT_CODEX_GATEWAY` and `MAT_PI_GATEWAY` names are no longer read.
A backend that needs a different endpoint is not a gateway-selector backend:
give it a `base_url_var` naming that endpoint and an `auth_var` holding its
token. A per-backend gateway origin is no longer supported; an entry that still
sets one is skipped with a warning that names the backend.

Before a baton duo role takes its first turn, mat asks `MAT_ANTHROPIC_GATEWAY`
whether it serves the role's selector. When the gateway answers that it has no
such pool — or a gateway-routed backend runs with `MAT_ANTHROPIC_GATEWAY`
unset — the duo stops before any turn runs, the pending message stays queued,
and the error names the role, the selector, the gateway, and the pool it
needs. Point `MAT_ANTHROPIC_GATEWAY` at a gateway with that pool, or add the
pool, then start the duo again. A gateway that does not answer the check, or
answers it in an unrecognized way, does not block the role.

A `claude setup-token` credential cannot read usage directly: its OAuth token
carries inference scope only, and Anthropic's usage API requires `user:profile`.
`mat quota` reports this as `error: token lacks user:profile scope` and points
at `MAT_ANTHROPIC_GATEWAY` — configuring the gateway is the fix, since the
gateway's own quota endpoint doesn't need that scope.

`mat quota` (from your shell) and the agent statusline both read usage from the
gateway when it is active, printing per-window utilization and reset countdowns.
This includes a backend that has a `base_url_var` and a `gateway_selector`. A
backend with only a `base_url_var` is shown as `skipped`.
A gateway behind HTTP Basic auth is supported for Claude backends: declare the
credential in `user:pass` form as `MAT_ANTHROPIC_GATEWAY_BASIC_AUTH` next to the
gateway URL, and mat carries it through both the launch and the quota fetch
without ever placing it on a command line.
On this Claude Code path, mat pre-seeds the active Claude home's remembered
rejection for the gateway selector, preventing the CLI's selector confirmation
prompt while keeping `ANTHROPIC_API_KEY` available to Agent-SDK sub-agents.

A Copilot backend cannot traverse a Basic-auth-protected gateway: the Copilot
CLI's BYOK provider has no custom-header channel to carry the edge credential,
so a Copilot pane on the gateway path fails fast at launch when
`MAT_ANTHROPIC_GATEWAY_BASIC_AUTH` is set instead of silently 401ing at the
edge. Relax the gateway edge to also accept Bearer selectors, or route the
Copilot backend outside that gateway. A pi gateway backend has the same limit
and fails fast the same way.

#### Per-worker gateway URL

The worker namespace is off by default: every gateway client URL is the plain
gateway URL. Set `MAT_GATEWAY_WORKER_NAMESPACE=1` to enable it. Every client
URL that points at the gateway then carries the worker's `backends.json`
`nickname` in the gateway's reserved worker namespace, inserted between the
gateway origin and any path it has:

```text
MAT_GATEWAY_WORKER_NAMESPACE=1
MAT_ANTHROPIC_GATEWAY=http://127.0.0.1:8080/v1, nickname agent-a
  -> http://127.0.0.1:8080/_aqg/w/agent-a/v1
```

Enable it only when the gateway supports the worker namespace. It is useful
only for a gateway pool configured to spread workers (`concurrency > 1`). A
gateway without that support forwards the prefixed path upstream, and every
gateway-routed agent fails. Any value other than `1` leaves the namespace off.
Changing the setting re-provisions a Codex or pi role's provider file on its
next launch.

With the namespace enabled, the URL is derived at every launch — there is no
extra field to set and `backends.json` is never rewritten. The nickname is routing identity only: the
gateway uses it to keep each worker on its own pool member, while
`gateway_selector` still selects the pool and is still the only credential.
Claude, Copilot, Codex, and pi gateway launches all use the derived URL.

The statusline's quota endpoint follows it on the backends that have one: with
the namespace active, a Claude, Codex, or pi launch adds `&worker=<nick>` to
the quota URL it exports, so the quota that statusline reports is that worker's
instead of the whole pool its `gateway_selector` shares. With the namespace off
— and with a nickname the namespace leaves out — the quota URL carries no
`worker` parameter. `mat quota`, run from your shell, always reports the pool.
A Copilot gateway launch exports no quota endpoint at all, so there is nothing
to qualify there.

A nickname that is not a safe single URL segment — anything outside letters,
digits, `.`, `_`, `~`, and `-`, a leading `.`, or longer than 64 characters —
is left out: that worker uses the plain gateway URL and the gateway's shared,
non-per-worker routing.

## Configuration reference

These `mat.*` git-config keys show their environment aliases, purpose, and
defaults. Unless noted, Git resolves them from local to global configuration.

| Key | Env var | What it does | Default |
|-----|---------|--------------|---------|
| `mat.defaultBackend` | `MAT_DEFAULT_BACKEND` | Backend used when a command names none | claude |
| `mat.username` | `MAT_USER_NAME` | Your display name in prompts and notifications | — |
| `mat.enableWorktree` | `MAT_ENABLE_WORKTREE` (or `--worktree` / `--no-worktree`) | Run each mode in its own worktree | on |
| `mat.autoStart` | `-a` / `-n` flags | Start seeking work on launch | on |
| `mat.autoRefine` | `MAT_AUTO_REFINE` | Deprecated and inactive; unready backlog refinement belongs to resident `mat explore --auto-refine` | — |
| `mat.autoNotifyUser` | `MAT_AUTO_NOTIFY_USER` | Emit the built-in PR/merge status notifications | on |
| `mat.verbose` | `MAT_VERBOSE` (or `--verbose`) | Show full per-step launch progress | off |
| `mat.driver` | `MAT_DRIVER` | Session driver: `tmux`, `local`, or `baton` (Windows Git Bash: `local` or `baton` only — see below) | tmux (Windows Git Bash: baton) |
| `mat.ghAuthOwnerMap` | — | Repeatable global mapping from `owner=login` (or `host/owner=login`) to the GitHub identity used by Baton | — |
| `mat.ghAuthTokenVar` | — | Repeatable global mapping from `login=ENV_VAR_NAME` to a static credential variable | — |
| `mat.ghAuthTokenFile` | — | Repeatable global mapping from `login@owner=/absolute/path` or `login=/absolute/path` to a caller-refreshed credential file (Windows Git Bash also accepts drive-absolute paths) | — |
| `mat.auditPollMinutes` | `MAT_AUDIT_POLL_MINUTES` | Audit broad-sweep interval, in minutes | 300 |
| `mat.personalPromptOverride` | — | Enable user-global prompt overrides (see [Prompt overrides](#prompt-overrides)) | off |
| `mat.personalSkillsOverride` | — | Let a personal skill override a product skill of the same name | off |
| `mat.pairIdleCheck` | `MAT_PAIR_IDLE_CHECK` | Enable unified idle-recovery ladders for tmux and Baton; false/0 disables them | on |
| `mat.stallWatchdog` | `MAT_STALL_WATCHDOG` | Enable unified idle recovery for tmux and Baton, plus tmux human-wait checks; false/0 disables them | on |
| `mat.devopsHost` | `MAT_DEVOPS_HOST` | ssh host that also receives every `notify-user --action` message; the reserved value `local` runs `oncall-inbox` on this machine instead (see [Forwarding action messages](#forwarding-action-messages)) | — |

Worktree selection has its own precedence: `MAT_ENABLE_WORKTREE` first (the
`--worktree` and `--no-worktree` flags set this value for that launch), then
`mat.enableWorktree` from local or global Git config, then the deprecated
per-mode key for `adhoc` or `explore`, and finally the default of on. The flag
therefore overrides an inherited environment value; this is the deliberate
exception to the table's usual Git configuration resolution.

Set a key locally for one repo (`git config --local mat.<key> <value>`) or
globally for the machine (`git config --global …`). The two override toggles
(`personalPromptOverride`, `personalSkillsOverride`) are git-config only — no env
var — so a stale environment value can never flip them.

### GitHub credentials on Linux, macOS and Windows Git Bash

`install.sh` installs a small gateway in front of `gh` and the HTTPS Git
credential helper for `github.com`. Agents, Baton workers and background tasks
all reach GitHub through it, and it reads the selected account's credential
fresh on every command, so a rotated token applies to the next command with no
restart. If the credential is missing, empty or unreadable, the command is
refused rather than run unauthenticated. Which account and credential source a
Baton session uses is chosen at launch; after changing that choice (for example
removing a token variable or remapping an owner), run
`mat baton restart <session>` to choose again without relaunching. Restart
also verifies or re-creates a dead task host before re-arming duo/team serves
and pollers, and fails closed if that carrier cannot be verified. On Windows, use Git Bash; setup also
supports GitHub CLI's native `gh.exe` and Git's Windows credential-helper paths.
Agents whose shell is Windows PowerShell or PowerShell 7 also reach `gh`
through the gateway, with its normal output and exit status.
`mat doctor` shows a `gh gateway` line. If it warns or fails (for example after
upgrading `gh`, or when it reports the PowerShell `gh` forwarder incomplete),
run `install-gh-gateway` again.

### Refreshable GitHub App credentials for Baton

Baton normally uses the GitHub account available to `gh`. For a GitHub App
installation, map each repository owner to the App identity and point mat at
its caller-managed token file:

```bash
git config --global --add mat.ghAuthOwnerMap 'team-one=your-app[bot]'
git config --global --add mat.ghAuthOwnerMap 'team-two=your-app[bot]'
git config --global --add mat.ghAuthTokenFile 'your-app[bot]@team-one=/absolute/path/team-one-token'
git config --global --add mat.ghAuthTokenFile 'your-app[bot]@team-two=/absolute/path/team-two-token'
chmod 600 /absolute/path/team-one-token /absolute/path/team-two-token
```

Login and owner matching is case-insensitive. A matching `login@owner` entry
outranks a `login=/absolute/path` entry; the login-only form is a fallback when
that owner has no specific entry. The first valid entry for the same key wins,
and later duplicates warn. Each file must contain only its current installation
token. The caller refreshes it; mat does not mint tokens or handle an App private
key. Baton reads the selected file when choosing the account and again before
every worker turn, so replacing it takes effect on the next turn. If the chosen
file is unavailable or denied access at launch, mat warns and uses its normal
user-account selection without trying a less-specific file. If it becomes
unavailable during a session, that turn is refused instead of reusing an expired
token.

Token-file paths must be absolute for the current platform. On Windows Git Bash,
drive-absolute paths such as `C:/tokens/app-token` and `C:\tokens\app-token` are
accepted; drive paths are rejected on POSIX hosts.

The App appears on commits and pull requests as `your-app[bot]`. Its installation
needs `contents:write`, `issues:write`, and `pull_requests:write` for the normal
Baton delivery workflow.

## Your first project

1. `cd` into the repo you want to work on.
2. Start the relay session:

   ```bash
   team
   ```

The command is identical on Windows Git Bash. `team` derives the project identity
from the Git repository root; no project registration or name is required.

### Project naming

When a name *is* shown (session labels, worktree paths), mat uses lowercase
letters, digits, and `-`. It normalizes inputs like `my_project` to `my-project`.
Recommended names read like `my-project`, `customer-portal`, or `ops2`.

## Day-to-day commands

### The primary verbs

```bash
adhoc [-n] [--worktree|--no-worktree] [backend]
audit [--session] [backend]
team  [-n] [backends...]
explore [--worktree|--no-worktree] [backend]
live [--domain <name>] [backend]
duo [-n] [dev [reviewer]]
caucus [proposer [challenger]] [--topic-file <path>]
```

Run `adhoc`, `audit`, `team`, `duo`, and `caucus` from inside the repo you want
to work on. `explore` and `live` can run anywhere. `backend` defaults to your
`mat.defaultBackend`. `team` accepts 0–3 backends mapped to dev, plan, and
review in that order; `duo` accepts a dev and a reviewer.

Every mode launches its own tmux session, even when invoked from inside another
mat session. Reattach by rerunning the same command from the same repo, or
attach to the concrete session with `tmux -L mat attach -t <session>`. Stop one
by ending its agent or with `tmux -L mat kill-session -t <session>`.

**Auto-start** is the default: a fresh session claims work and begins on launch.
Pass `-n` / `--no-auto-start` to start cold and wake it later; `-a` /
`--autostart` forces it on for one launch. For a persistent opt-out, set
`git config --local mat.autoStart false`.

**Preview a launch** with `--dry-run` at any position — it prints what would be
spawned and exits without creating anything:

```bash
mat --dry-run duo
mat team --dry-run claude codex
```

### Status queries

Use these commands to inspect running sessions and their state:

```bash
mat agents        # every live agent session, grouped by project, with its state
mat agents --json # machine-readable: one JSON object per session
mat idle          # only the standby (idle) sessions
mat audit status  # audit poller, queue, and latest-wake diagnostics
```

Both `mat agents` and `mat idle` work outside a Git repository. Each row is
labelled by state:

- **standby** — idle with a poller available, waiting for ready work (shows a
  best-effort idle duration).
- **ghost** — the supervisor is still running, but its recorded tmux pane is
  gone. The row names its session, backend, and missing pane, for example
  `ghost (pane %1497 gone)`. It is excluded from `mat idle` and cannot receive
  pane-based messages. Listing it does not stop the supervisor or release its
  ownership protection. Older sessions whose tmux hosting cannot be confirmed
  retain their local status until restarted.
- **busy** — the agent is actively running a turn.
- **interactive** — an `explore` or `live` pane running a manual REPL, with no
  idle/busy claim.

If a supervised backend is exhausted or unusable before it can invoke its own
`/respawn`, an operator can request the same clean-slate boundary from any
shell by naming the session:

```bash
mat respawn <session>
```

This is available only for supervised `explore` and `adhoc` sessions. The
operator trigger validates the session state and published child pidfile,
writes the existing respawn sentinel, and then reaps the backend so the
supervisor launches a fresh child; it refuses `live`, `audit`, `team`, `duo`,
and `caucus` sessions. It also refuses the resident auto-refine worker
(`explore --auto-refine`) on every driver: that worker runs its own supervised
session with its own lifecycle, which this verb does not address. If the
backend reap cannot be arranged, the sentinel is removed without signaling the
backend, and the command returns non-zero.

A `team` (dev/plan/review) or `duo` (duo-dev/duo-review) session hosts several
supervised panes in one tmux session, so its respawn is per pane. Name the pane
with `--role`:

```bash
mat respawn <session> --role <role>
```

`<role>` is the supervisor role token — `dev`, `plan`, `review`, `duo-dev`, or
`duo-review` (not the `developer`/`reviewer` send-relay aliases). The trigger
rebirths only that pane: it writes the role's restart marker, reaps that pane's
backend, and confirms the supervisor has published a fresh child; the session's
other panes are untouched. The reborn pane comes back the way its role's cold
launch does — a coordinator (`plan`/`duo-dev`) self-driving, a passive pane
(`dev`/`review`/`duo-review`) idle — and reloads the currently installed runtime.
If the delayed reap cannot be arranged, the marker is removed without signaling
that pane's backend and the command returns non-zero.

`--role` is only for live `team`/`duo` sessions. It refuses an
`explore`/`adhoc`/`live`/`audit`/`caucus` session, a role outside the allowlist,
and a role with no live pane in that session (an already-down pane, or a role
that mode never runs — for example `--role dev` on a `duo` session). Each
refusal is non-zero with the reason on stderr and leaves every backend
untouched. If the reaped pane's supervisor does not republish a fresh child
within the verify window, the command fails loudly and leaves the marker and the
session event-log trail in place for manual recovery.

### Baton console

Baton sessions (`duo` and `caucus` on the baton driver) run headless, so there
is no tmux window to look at. The console is a web view of the same
information `mat baton status` prints, plus the relay timeline, a live tail of
each role, and the operator controls:

```bash
mat baton console              # serve on 127.0.0.1:7380 and open a browser
mat baton console --no-open    # print the URL only
mat baton console --port 7391  # pick another port
```

It needs Node.js 20 or newer on your `PATH`. If Node is missing or too old the
command prints a one-line hint and exits non-zero without starting a server.

The left rail lists every session `mat baton status` reports, grouped by
project, with its status, per-role queue depth, and how long ago its last
operator event was — `no events` for a session that has not had one yet. A
`[!!]` marker flags a session that is not ready to progress (a role or its
worktree is not ready, or the session is stranded); the rail's legend spells
out what `[!!]` and every status mean. Selecting a session shows its participants, a merged relay timeline — each message once, labelled with
its lane (pending, claimed, done, or outbox), with operator messages
highlighted and routine system wakes collapsed — and the controls below. When
a message is a handoff file reference, the console inlines the file's contents
(up to 64 KiB) if the file is still there and reports it as gone if it is not;
it will only read handoff files from the scratch directory, never an arbitrary
path a message names. New messages appear within a few seconds without a
reload.

The console reads the fleet only while a page is connected. With no page open
it stops reading, and it reads the fleet again as soon as a page comes back.

Timeline messages are labelled with names rather than transport identities.
Each role message is named for the role that sent or received it (`dev`,
`reviewer`, `proposer`, and so on), including older sessions whose messages
carry the generic `agent-a`/`agent-b` labels — the console works the role out
from the mailbox the message is in, and says `unknown role (agent-a)` rather
than guessing when it cannot. Your own messages are labelled with your
configured name (`mat.username`); with no name configured they read as `the
operator`.

Crashed and stale sessions are hidden until you turn on the dead-session
toggle. The list of dead sessions is read when the page loads. A session that
stops while the page is open, such as one you stop from the console, joins it
after the next refresh and stays there, so you can still open it and tear it
down, until a teardown from the console removes it. A teardown removes the
session from every open console page, not only the one you used, and a
session you create again under the same name shows up again on its own, with
no reload. Reload the page to re-read
the full dead-session list. Once shown, a dead session's row is dimmed and its own view carries a
distinct "dead" badge instead of a live status pill. Clicking one always
answers: a session the runtime can no longer describe still opens, showing its
name, the kind and status the session list knows, and a note saying its detail
is unavailable — so a dead session reads as dead rather than as a click that
did nothing.

The session header also shows why a session is degraded, when it is: whether
its roles and worktree are ready, and the reason a probe reported trouble.
Each role column's header carries the same per-role detail — whether its serve
is alive and any probe error — when the session kind publishes it.

Under the session header there is one column per configured role — two for a
duo or caucus session, three for a team. Each column tails what that role is
doing right now: its recent user and assistant turns, with every tool call
shown as a single line such as `Editing src/app.js`, `Reading README.md`,
`Running bash test/run.sh`, or `Searching TODO`. A tool the console does not
recognise is named outright (`Calling <tool>`), and a call it cannot describe
at all says `Unknown tool call running`. Tool inputs and outputs are never
shown — the one-line form is all a column carries. Columns update within a few
seconds of the role writing a new turn. Each column's header also names the issue
that role is working on (`issue #<number>`), or says `no task claimed` while the
role is on a turn that has not claimed one.

Not every backend records a transcript. A role that has none — a caucus role,
or a role that has not started one yet — says so and shows its latest sent
message instead of an empty panel.

A role's conversation belongs to one issue at a time, and the console holds each
column to that: when a role moves on to a new task, the previous task's turns
are cleared from its column and the column says which conversation it is waiting
for. That is what makes a column readable at a task boundary — an empty one
means the new task's turn has not recorded anything yet, not that the old
conversation is still running.

Under whichever of those a column shows, every column carries a *serve stderr*
section: the tail of that role's own serve log, which is where a backend that
is failing to start says why. Nothing has to be clicked to see it, and it
refreshes along with the turns above it, so a failing serve can be read against
the turns it did or did not produce. It scrolls in its own bounded area, and it
always says which case it is in: still loading, empty, unavailable with the
reason, or a long log shown as its tail only.

When a role does have a transcript, its column carries a *Rewind* link that
opens that conversation in a local Rewind transcript viewer, assumed to be at
`http://localhost:7373`. Set `MAT_REWIND_URL` if yours listens elsewhere.
Clicking it checks whether Rewind is already running and starts it for you if
not, then opens the link once it answers; if Rewind never comes up, you get a
message telling you to start it yourself instead of a dead tab. On a host with
no Rewind installed at all, that same tab goes to the Rewind product page
(<https://shukelabs.com/products/rewind/>) rather than asking you to start
something that is not there.

The columns fit the window rather than scrolling sideways: they share the width
evenly, wrap onto another row when the window is too narrow for all of them,
and wrap long lines inside their own panel, so nothing is hidden off the right
edge. The relay timeline sits below them in its own bordered, independently
scrolling panel — scrolling it moves the timeline, not the page, and its
position survives the periodic refresh, so reading back through a long
conversation is not interrupted. A timeline you have scrolled to the bottom
stays at the bottom as new messages arrive.

Some of this takes a moment, and the page says so rather than sitting still.
Picking a session shows its name and *Loading session…* until its detail
arrives — never the session you were looking at before — and a fetch that fails
says so in its place. A fleet refresh and a running action both show in the
status line at the top right, next to the live-connection state.

A slow host — native Windows especially, where `mat baton status` can take
over a minute — does not make the console lose a session. Once the page has
shown a session list or a session's detail, a refresh that is slow or never
answers keeps what was last shown and labels it instead of replacing it with an
error:

- **refreshing** — a refresh is still running behind the data on screen
  (*refresh still running; showing last known as of …*). The page updates on
  its own when the refresh finishes.
- **stale** — the last refresh failed or timed out, so the data on screen is
  the last good answer, with the time it was read and why the refresh failed
  (*stale as of … UTC: mat baton status --json timed out after …*). The next
  successful refresh clears it without a reload.
- **error** — there was nothing to fall back on (the very first load failed),
  so the page says the read failed rather than showing an empty list.

The fleet's state is shown in the status line; a session's is shown as a note
under the session header. A session disappears from the list only when a
successful `mat baton status` stops reporting it, never because a refresh
timed out. Each read is bounded — about 30 seconds for a status scan and 15
seconds for one session's detail, raised to 3 minutes and 2 minutes on Windows —
and a read that hits its bound is stopped together with everything it
started.

You can also intervene from the page. Each role column has its own message box
at the bottom, so you type under the role you are talking to and there is no
dropdown to aim wrong. **Enter** sends that column's message; **Shift+Enter**
and **Ctrl+J** insert a newline instead, and Enter while an input method is
composing commits the candidate rather than sending. What you have typed
survives the page's periodic refresh, including your cursor position, and it is
cleared only once the send actually succeeds — a refused or failed send leaves
the text there to retry. *Inject to inbox* is a separate control below the
columns that bypasses topology routing; it keeps its own role selector, and
stays disabled until you acknowledge the same unscoped-injection warning the
CLI prints. The action bar offers wake, pause or resume, stop, restart, and
teardown: stop asks for a confirmation dialog, and teardown — which is
destructive, stopping every service and removing the session's state — is
directly clickable and asks for two confirmations in a row, naming the session
it will tear down before the final one. Cancelling either dialog sends nothing.
Every control runs the same `mat baton` verb you would type in a
terminal, and the verb's own output — including its refusals, such as a caucus
session refusing wake — is shown verbatim afterwards, labelled with the role it
was routed to.

While a verb is running the controls are disabled and say which action it is —
the column that is sending reads *sending…*, and the others say what is holding
them. One action runs at a time, and the console refuses a second one until the
first answers, so a repeated Enter or a double click cannot send twice —
including after you switch to another session, where the busy note tells you
which session is still working. Some verbs take minutes, so nothing is lost by
waiting; if the request never answers at all, that is reported in the same place
the verb's own output would have been.

The console is deliberately local: it binds the loopback interface only and
refuses requests that do not come from it. It never edits a session's state,
mailbox, or transcript itself — every session mutation is the existing verb,
which keeps writing the operator event trail. The one exception is the Rewind
link's own start-it-for-me step, which is not a session mutation at all.
Because it is unauthenticated, do not expose the port beyond your own machine.

### Diff viewer

`mat pair-view` renders a unified diff in a browser window so you can read a
change the way a reviewer does. You produce the diff yourself — from `git diff`,
a pull request, or any tool that writes a unified diff — and hand the file to
the viewer:

```bash
git diff > /tmp/change.diff
mat pair-view open /tmp/change.diff
```

The command prints the URL of the viewer and opens it in a browser. The
viewer runs on your machine only: it binds the loopback interface, serves only
its own assets, and needs no npm, no Node, and no network access. It does need
`python3` on your `PATH`; without it the command prints a one-line reason and
exits non-zero without starting anything.

The window is placed for you. On a Linux X11 desktop or on Windows, `open`
puts one browser window in the top half of the primary screen and moves the
terminal you typed the command into the bottom half, so the diff and the
command line are on screen at the same time. The browser window belongs to the
session: it runs with its own profile, and a later `open` focuses and repositions
that same window instead of opening another one. On every other platform —
macOS included — the URL opens in your default browser.

Placement needs a Chromium-family browser — Chrome, Chromium, or Edge — and a
way to move native windows:

| Platform | Needs |
| --- | --- |
| Linux X11 | `wmctrl` and `xdotool` on `PATH` |
| Windows | PowerShell |

Placement is best effort and never fails the command. When a prerequisite is
missing, the session has no X11 display to place against — a Wayland session
without XWayland, for instance — or the window manager refuses the move,
`open` prints one line naming what was missing on the error stream and hands
the URL to your default browser instead:

```console
$ mat pair-view open /tmp/change.diff
http://127.0.0.1:53187/
mat pair-view: placement refused: wmctrl is required to place the window
```

On Windows that line names the cause the placement helper actually hit — a
display it could not read, a terminal window that is gone, or the helper's own
error — so you know which one to fix.

The URL is always printed, and the command always succeeds: the viewer is up
either way.

On Windows Git Bash, that hand-off to your default browser keeps Git Bash's
path rewriting out of the way, so the switch Windows needs arrives intact.

The page shows one section per file with old-side and new-side line numbers,
added and deleted lines coloured apart, local syntax highlighting, a file list
to jump between files, and a **Wrap** toggle that wraps long lines while the
line numbers stay in their column. The header stays pinned at the top while you
scroll and keeps a fixed height: the title, the focus control, and the **Wrap**
toggle share one row, and the file list sits below it, capped at about three
rows and scrolling on its own when a diff touches more files than fit.

An optional title is shown as plain text at the top of the page:

```bash
mat pair-view open /tmp/change.diff --title "Review: relay runtime"
```

The title is taken literally — it is escaped, never interpreted as markup — and
every later `open` replaces it. An `open` without `--title` clears it, so the
title always describes the diff currently on screen.

To point at the lines under discussion, focus them. The page updates in place,
without a reload:

```bash
mat pair-view focus src/app.py:42          # one new-side line
mat pair-view focus src/app.py:42-57       # a range of new-side lines
mat pair-view focus src/app.py:12,18,25    # several new-side lines
mat pair-view focus src/app.py:12:old      # an old-side (deleted) line
```

The path is a file in the loaded diff, and the spec is `N`, `N-M`, or a comma
list of those, with an optional `:old` suffix that addresses the old side
instead of the new side. The first target is scrolled to the centre of the
window and every target is highlighted; a later focus clears the previous
highlight. A target that names a file or a line the loaded diff does not
contain is refused with a one-line reason — a range or a list is refused
whole, never narrowed to the lines that happen to exist — and the current
highlight stays where it was. The reason also names the line ranges the
addressed side does have in the loaded diff, so one retry with a valid spec
is enough.

A focus can carry a label that names what is being discussed:

```bash
mat pair-view focus --label "Unit 3/12" src/app.py:42-57
```

The label appears in the header as plain text — escaped, never interpreted as
markup. While lines are focused, the header shows a control with the label, or
**Back to focus** when the focus has none; click it to scroll the focused lines
back to the centre after you have scrolled away. A later focus without
`--label` clears the label, and a refused focus leaves both the label and the
highlight unchanged. `--label` takes exactly one value and may be given once;
an unknown option is refused with a one-line reason before the viewer is
contacted.

Each session keeps one viewer. A second `open` replaces the diff and title in
the page that is already open, through the same server. To stop it:

```bash
mat pair-view close
```

The viewer stops on its own once the session's temporary files are cleaned up,
so an abandoned viewer does not keep running.

The viewer is deliberately local and unauthenticated, so do not expose its port
beyond your own machine.

### Pair review

`pair-review` is a built-in skill for reviewing a change with the agent, one
review unit at a time. Ask for a pair review — "pair review this pull
request", "walk me through this diff" — and the agent:

- picks the change set you mean (a pull request, a committed range, today's
  default-branch commits, or your working tree and index), writes it as a
  unified diff, and opens it in the [diff viewer](#diff-viewer);
- slices it into review units and tells you the plan — how many hunks, in how
  many units, starting where — before the first round;
- then takes one unit per round: it opens with the position (`Unit 3/12`),
  points the viewer at the lines, explains what the change does and what looks
  risky about it, and stops for your take.

The review runs as a conversation: you answer, the agent agrees or argues with
evidence and records the agreed explanation, and the next unit starts. A later
session on the same change picks up where the last one stopped — it reports
the next unit and the total, and does not re-explain settled units — so an
interrupted review is not lost. If the agent regroups the plan mid-walk, the
next round shows the new total and says why it changed. At the end the agent
reports how many units are done and how many remain, naming the next unit when
the review is unfinished. That progress lives outside the repository
under review, never in the tree itself.

The diff viewer is a reading aid, not a requirement: when it cannot be opened
or focused, the agent says so once and points at the file and line in its
message instead, and the review carries on unchanged.

Findings are yours to decide. The agent drafts a comment and shows its exact
text; nothing is posted until you confirm that text. In a repo you deliver, a
fix the review settles becomes an issue in the usual shape — problem,
approach, acceptance criteria — never a silent edit to the code under review.

The agent also checks what it already knows about the technologies the change
touches before it explains them, and at the end offers the facts the review
settled as notes for the [learned archive](#the-learned-archive), writing only
the ones you pick.

### `mat backlog` — delivery queue view

`mat backlog` prints a read-only snapshot of open issues by lifecycle, followed
by open PRs. It never mutates anything; use `mat next-work` for work selection.

```bash
mat backlog                   # human-readable listing
mat backlog --json            # JSON object (repo, counts, issues[], prs[])
mat backlog ready             # show only the ready section
mat backlog --repo owner/name # override repo slug
```

Each issue lands in one bucket: `umbrella` (a tracker), `delivery` (claimed),
`refining`, `blocked`, `ready`, `backlog`, or `other`. The `ready` section
lists the ready queue in the order `mat next-work` claims from. An issue
parked with `mat issue blocked <N> --until <time>` stays in `blocked` until
that UTC time passes, then moves to `ready`. A `ready` row
whose pull request is merging or merged, or whose merge state cannot be read,
stays listed but is marked `!` with a note naming the pull request or the
unreadable state: `mat next-work` does not claim it. In `--json` output the
same note appears in the issue's `notes`.

In `--json` output every issue also carries a `routing` object, derived from
the ticket's labels: `tier` (`S`, `M`, or `L` — the size, from a `size:S|M|L`
label), `topology_hint` (`adhoc`, `duo`, `team`, or `null` — from a
`topology:adhoc|duo|team` label), `escalated_from_adhoc` (true when the
ticket carries `escalated:from-adhoc`), and `source` — where the routing came
from: `conflict-tier-fallback`, `escalated-from-adhoc`, `conflict-highest`,
`topology-hint`, `size-label`, or `default-unlabeled` (no routing label at
all). `mat issue route <number> --json` prints the same object for a single
ticket.

A `delivery` or `refining` row that carries a hold names the holder and that
hold's state (`live`, `stale (dead-local)`, `stale (unknown-remote)`, or
`unknown`): a delivery lock reads `<lock> — <state>`, and an Explore hold —
a ticket labelled `explore-lock:<nick>` — reads `<nick> — <state>`. In
`--json` output the same two values are the issue's `lock` and `lock_state`
fields.

### `mat doctor`

Use one read-only command to name every unmet prerequisite:

```bash
mat doctor
```

It checks, one report line each:

- `bash` ≥ 4.3, and `tmux` / `git` / `jq` / `curl` on `PATH`.
- On Windows Git Bash, `jq` may be a native `jq.exe` (preferred) or an npm/pnpm
  global-bin script shim. mat runs a pnpm shim's JavaScript target through
  `node` with the arguments untouched; any other script shim runs with Git Bash
  path conversion on and a warning that path-like `jq` arguments may be
  rewritten. If `jq` cannot be launched at all (for example a
  `Cannot find module` error), the backend check reports that with `jq`'s own
  error and tells you to reinstall `jq`, rather than blaming `backends.json`.
- `python3` and `PyYAML` (used by the GitHub issue helper), with a platform
  install hint when python3 is present but the `yaml` module is missing.
- `gh` present **and** authenticated — an unauthenticated `gh` otherwise shows
  up later as an agent dying on its first issue or PR call.
- The installed `gh` version against the floor the Reviewer's merge PR read
  needs (`>= 2.72.0`) — below it, a `warn` names the required version rather
  than letting the read fail as an unrelated-looking error.
- `~/.local/bin` on `PATH`, and every installed command resolving back to *this*
  install root — so a half-installed or stale link set is named.
- The installed version and activation state (no network; the license key is
  never printed).
- The resolved default backend: which registry entry is in effect and whether
  its auth actually resolves — a token variable, or [gateway
  routing](#light-anthropic-gateway).
- Telegram credentials and whether the relay service is loaded and active.
- The super-global `~/.claude/CLAUDE.md`: benign (absent or empty) or populated.
  See [the managed Claude file](quickstart-linux.md#the-one-file-mat-manages).
- On Windows Git Bash: the `bash.exe` mat exports so Claude Code picks the Bash
  tool, not PowerShell — see [Windows Git Bash: agents get the Bash tool, not
  PowerShell](#windows-git-bash-agents-get-the-bash-tool-not-powershell); whether
  the active `git` can honour the configured SSL backend — see [Windows: one Git
  for Git Bash and the MSYS2 shell](#windows-one-git-for-git-bash-and-the-msys2-shell);
  and whether `/tmp` resolves to one directory across bash, native tools, and the
  agent's Read/Write tools.
- On Windows, whether the Windows Script Host is enabled. The Telegram relay
  autostarts through it, so mat reports a `warn` line when it is disabled.

Three verdicts, one exit rule:

| Verdict | Meaning | Exit status |
|---------|---------|-------------|
| `ok` | the prerequisite is met | unaffected |
| `warn` | worth reading, not an unmet prerequisite (e.g. an unactivated install) | unaffected |
| `FAIL` | an unmet prerequisite, printed with a `fix:` line | non-zero |

`mat doctor` exits non-zero if **any** check FAILs and never stops at the first
failure, so it is safe as a script gate. It is strictly diagnostic: it creates
no session, writes no config, prints no secret value, and never remediates — each
FAIL line tells you the command to run yourself. No launch path gates on it.

### Scratch-file handoffs

Prompt guidance follows the host operating system. On Linux and macOS, a direct
`/tmp/<name>.md` handoff is permitted only when `MAT_SCRATCH_DIR` is unset and
the effective root is the default `/tmp`; the file must exist, be readable, and
use the `.md` handoff contract before it is sent. If `MAT_SCRATCH_DIR` is set,
use its printed root or `mat scratch-file` instead. Use `mat scratch-file` when
you need collision-safe reservation or atomic stdin-backed writing.

Windows Git Bash/MSYS2 and unknown hosts use the conservative rule: use the
printed scratch root and `mat scratch-file` for relay files. This keeps Bash,
native tools, and agent file tools on one path. The runtime scratch commands and
relay transport are the same on every platform.

A relayed handoff must be a readable, non-empty file: `send-relay` checks the
path before delivery and refuses — with a non-zero exit, nothing delivered —
when the file is missing, unreadable, or empty. Write the file first, then send
its path. The atomic writer form `mat scratch-file <name> --` prints the path
only after the bytes are written, so it can never hand off a path without
content behind it; the reservation form `mat scratch-file <name>` prints a path
and creates nothing, so sending a reserved-but-unwritten path is refused.

A handoff path is recognized by its shape, not by the directory that holds it.
A `/tmp/<name>.md` path, a path under the session scratch root, and a nested
absolute Markdown path such as `/home/me/project/tools/reach_out.md` are all
file handoffs — the nested form needs at least one directory level below the
root, a `.md` extension, and no spaces in the path, and it is POSIX-shaped, so
on Windows Git Bash you still hand off through the printed scratch root. Every
other single-token slash command (`/clear`, `/model`, `/skills`) is still typed
into the pane as a command, and an absolute path with any other extension stays
a command too. A nested absolute path with no readable, non-empty file behind
it is refused before delivery, exactly like any other missing handoff.

A handoff written with `mat scratch-file` inside a session is durable: it
survives logoff, reboot and the end of the session that created it, and is
kept for 7 days. A file written straight into a temporary directory is not —
that directory is removed with the session.

To send a handoff directly to a pane, `send-relay %<pane-id> <handoff-file>`
also works outside a tmux client, such as from an SSH shell. Role-word targets
such as `reviewer` still require a tmux client.

To send to a Baton-hosted role from any sender driver, use the explicit target
form `send-relay baton:<session>:<role> <handoff-file>`. The session and role
must exist in the Baton session's own state and mailbox; an unknown session or
role is refused before anything is enqueued. The complete Baton address is
also used to prevent duplicate handoffs between sessions.

A handoff that reaches a pane whose prompt still holds a half-typed message is
never typed into it: the relay would be appended to the operator's own message
and sent with it. The sender waits for the operator to finish and send their
message, then delivers the handoff. The wait is bounded by
`TMAT_SEND_DRAFT_WAIT_SECONDS` (60 seconds by default). If the operator is
still typing when the wait ends, nothing is typed at all: the handoff file
stays on disk and the sender reports the failure, so you can send the handoff
again. A Telegram message that meets a held pane is answered in place: you are
told the message did not land, and which file it was saved to. A background
task that was waiting for its own result is the one exception — it keeps
trying to deliver its wake for as long as the pane is there.

In a Claude or Copilot pane, the sender also checks the prompt after it
presses Enter. If the handoff is still sitting there unsent on an idle pane,
it presses Enter once more. If the handoff is still there after that, the
send fails, naming the pane and the handoff, so it is not reported as sent
while it waits unseen. The check adds a fraction of a second to a normal
delivery.

### Claude session directories

Claude keeps Bash's working directory only inside the session's configured
directories. If a Bash call reports `Shell cwd was reset to <path>`, work
there by absolute path — `git -C <dir> ...`, or `cd <dir> && ...` within one
Bash call. To keep an existing directory across calls, add it from that Claude
pane with:

```bash
send-relay "$TMUX_PANE" "/add-dir <existing directory>"
```

The command is the one allowed self-send for Claude directory setup. It runs
only when the pane is idle: while a turn is running it types nothing and fails
with `pane busy; retry after the turn`. The path must exist and be a
directory. Other self-targeted messages and TUI commands remain refused.

mat marks the directory trusted in the pane's Claude home before typing the
command. A running Claude session may still show its add-directory trust
prompt; the send then selects `Yes, add it` only when the prompt names the
requested directory, offers `Yes, add it`, and has a selected `No, …` choice
other than `No, cancel` (the wording of that choice varies between Claude Code
versions). Otherwise it fails without pressing Enter. It then answers only the "Yes, for
this session" choice. Directories mat passes to Claude at launch with
`--add-dir` — the `live` worktree directory and a `live --domain` home — are
trusted the same way before Claude starts. If mat cannot record the trust, the
launch fails before Claude starts, and the self-send fails without typing the
command or pressing Enter.

### Worktree isolation

By default every worktree-creating mode — `adhoc`, `team`, `duo`, `audit`,
`explore`, `caucus` — runs in its own dedicated worktree or read-only snapshot,
isolating it from your main checkout. On a disk-constrained machine you can turn
this off for all of them at once:

```bash
git config --local  mat.enableWorktree false   # this repo
git config --global mat.enableWorktree false   # every repo on this machine
```

Live still starts in the checkout you launched it from, and direct work stays
there. Every patch task is placed automatically. An
issue-backed patch task gets its own managed worktree from the latest verified
default branch; uncommitted changes in the launch checkout move into it, so the
launch checkout is left clean. Issue-free patch
tasks are placed the same way, and a task already running in a linked worktree
stays there. If the default branch or a safe task worktree cannot be resolved,
the task stops instead of using the shared checkout. This live patch boundary
remains in effect when the general worktree setting above is disabled.

With worktrees disabled, the write-capable modes (`adhoc`/`team`/`duo`) share the
one main checkout, so mat refuses a second write-capable session against a repo
that already has a live one. Remove an inactive, clean worktree explicitly with
`mat remove-worktree <path>`; this also accepts a preserved live issue-patch
worktree. It refuses dirty worktrees and any path still used by a live pane.

### The learned archive

What you learn while reviewing code in one repo usually holds in the next. The
learned archive is a private, append-only store for those notes — separate
from your session logs, and never published anywhere.

```bash
learned-archive <body-file> --topic <slug> [--supersedes <entry-id>]
learned-archive --root
```

The first form writes one entry and prints its path. The body file holds the
note itself; the topic is a short slug that becomes the entry's folder. Both
are reduced to safe filename characters automatically, so a topic like
`ef core/migrations` lands in `ef_core_migrations`. The archive is a local Git
repository created on first use, so the very first call works with no network
and no setup.

Entries are never edited in place. When something you learn corrects or deepens
an earlier entry, write a new one and name the entry it replaces:

```bash
learned-archive new-note.md --topic efcore --supersedes til-2026-11-03-101500-mysess.md
```

The older entry stays exactly as written. Readers see it as *superseded* rather
than *active*, and the newer entry carries the forward reference.

To read the archive back, point the `lb` reader at it:

```bash
LB_DIR="$(learned-archive --root)" lb find migrations
```

`lb` prints one tab-separated line per entry: its path, its status (`active` or
`superseded`), its date, the entry it supersedes, and a short excerpt.

By default the archive lives under your framework state directory, at
`~/.local/state/my-ai-team/learned`. Set `MAT_LEARNED_ARCHIVE_DIR` to keep it
somewhere else.

#### Keeping a private copy on a remote

The archive is an ordinary Git repository, so you can keep a private copy
yourself. Write your first entry to create the archive, then point it at a
remote you control — a private repository on your own host, or a path on
another machine:

```bash
root="$(learned-archive --root)"
git -C "$root" remote add origin <your-private-remote-url>
```

From then on every new entry is committed locally and then pushed to that
remote. If the remote is unreachable, the failure is reported on stderr and the
local commit is kept — a network problem never loses a note, and the command
still succeeds.

### `mat secretary init` — a secretary home

A secretary is a live agent that coordinates work across repositories, hosts,
and people rather than implementing it. `mat secretary init` scaffolds the home
such an agent works from: a role constitution, an agenda, the daily-review
prompt, and an inventory of what the home watches.

```bash
mat secretary init ~/secretary --origin owner/secretary-home
mat secretary init ~/secretary --origin owner/secretary-home \
    --backend claude --review-at 08:30
```

| Option | Meaning |
|---|---|
| `--origin <owner/name>` | The GitHub repository the home is published to. Required. |
| `--backend <name>` | The backend the home runs on. Defaults to your `mat.defaultBackend`. |
| `--review-at HH:MM` | The time of day the daily review runs, in 24-hour form. Defaults to `08:30`. |

The command writes five files:

| File | What it holds |
|---|---|
| `AGENTS.md` | The role constitution: what a secretary may and may not do. |
| `CLAUDE.md` | A one-line pointer to `AGENTS.md`, so a Claude home loads the same role. |
| `agenda/todo.md` | The agenda — one line per item, most urgent first, owner named. |
| `agenda/daily-review.md` | The prompt the daily review runs. |
| `inventory.md` | The repositories, hosts, and people the home watches. |

It then commits them, records the backend and the review time in the home's own
Git config, and attaches the origin: an existing repository is adopted and
pushed to, and a repository that does not exist yet is created private with the
home as its source.

`--origin` is required because a mat launch binds a GitHub account to the
repository it works in and refuses to start without one. The account is the one
your owner map names for that owner; failing that, the active logged-in
account, and then the remaining logged-in accounts in turn. An account whose
credential is unavailable is skipped, so a stale map or a revoked account falls
through to the next one. When several logged-in accounts can reach the
repository, one that can also write to it is preferred, so the session does not
run as a read-only identity; when none of them can write, the first readable
account is used.

The command refuses before it writes anything when the target directory is not
empty, when `--origin` is missing or is not a GitHub `owner/name`, or when
`--review-at` is not a 24-hour `HH:MM` time. A Git repository already in the
target directory is adopted rather than refused.

The home is an ordinary repository: edit the agenda, edit the inventory, and
commit. `mat secretary init` scaffolds and publishes the home — it starts no
scheduler and no agent by itself.

### Running and scheduling a secretary

Use `start` to bring the home's headless live session up. Use `review` to start
it when necessary and send the exact daily-review prompt to the live session:

```bash
mat secretary start ~/secretary
mat secretary review ~/secretary
```

After initialization, Linux and macOS users can enable one secretary home per OS
user:

```bash
mat secretary enable ~/secretary
mat secretary status
```

On Linux, `enable` installs a systemd user service that starts the session and a
persistent daily timer that runs the review at the home's configured
`mat.secretary.reviewAt` time. The user systemd manager must be available.
Enable lingering for the user when the machine should continue running the
service after logout; `mat secretary enable` requests this with `loginctl` on a
best-effort basis.

On macOS, `enable` writes and bootstraps two LaunchAgents in
`~/Library/LaunchAgents`: one starts the session when the user logs in, and the
other runs the review at the configured `mat.secretary.reviewAt` hour and
minute. A review missed while the Mac sleeps runs once when the user session
wakes. The launchd user GUI domain must be available. Re-running `enable`
replaces the existing registrations, so a changed review time takes effect.

On Windows, `enable` registers two scheduled tasks. `mat-secretary` starts the
session when you sign in; run `enable` from an elevated shell and it registers
a boot start instead, so the session comes up with no sign-in.
`mat-secretary-review` runs the review every day at the configured time, and a
review missed while the machine was off runs once at the next opportunity. The
scheduled start runs the headless live session through the baton driver, so
`enable` refuses while the resolved `mat.driver` is anything else. A secretary
home path containing a single quote or a percent sign is refused: the Windows
launchers cannot carry either character.

`status` reports the enabled home, service and scheduler state, the next review,
and whether the live session is up. `disable` removes the service and scheduler
registrations but deliberately leaves an existing live session running:

```bash
mat secretary disable
```

`start` and `review` work on every supported mat platform. Scheduling is
available on Linux, macOS, and Windows.

## Modes

Choose a mode that matches the work:

- **Team** and **Duo** — multi-agent issue-backed delivery with an independent
  reviewer gate.
- **Adhoc** — single-agent issue-backed delivery.
- **Explore** and **Audit** — investigation that produces tickets, not code.
- **Caucus** — a two-agent deliberation that converges a decision into tickets.
- **Live** — a hands-on single-agent session with no issue queue.

### Team mode

`team` is the 3-agent relay for issue-backed delivery in the current repo: a
planner, a dev, and an independent reviewer, each in its own pane. Only the
planner starts working on launch; the dev and reviewer panes start idle and wake
as work reaches them.

Each backend combination gets its own stable worktree, preserved when you close
the session and reused when you rerun the same `team …` command.

### Duo mode

`duo` is the 2-agent relay: a dev and an independent reviewer. It is the leaner
delivery loop when you do not need a separate planner — the dev plans and
implements, and the reviewer gates the plan and the implementation. Start it
with a dev and an optional reviewer backend:

```bash
duo                 # both roles on your default backend
duo claude codex    # dev on claude, reviewer on codex
```

Like `team`, `duo` runs issue-backed delivery in the current repo and keeps a
stable worktree per backend combination. See the [baton & duo
quickstart](quickstart-baton-duo.md) for a headless, tmux-free way to run it.

### One-shot team and duo sessions

On the Baton driver, `--once --issue <N>` runs a session for a single issue and
then shuts it down:

```bash
duo --once --issue 42 claude codex
team --once --issue 42
```

The session works only issue `#42` and never picks up another ticket. It
refuses to start if a session for the same repo and backends is already
running. After the turn that merges, parks, or gives up on the issue, it tears
itself down. `mat baton status` shows an idle one-shot session as `standby`. If
the teardown cannot finish, `mat baton logs <session>` says so and names the
`mat baton teardown <session>` command to finish it.

### Adhoc mode

`adhoc` is the single-agent delivery path: one agent claims a ticket, plans,
implements, opens the PR, and merges it. Name an existing `#N` on a direct turn
and adhoc handles only that issue; with auto-start it selects the next ready
ticket itself.

Each adhoc slot keeps a stable worktree, preserved for recovery when you close
the session and reused when you rerun the same repo and slot.

### Explore mode

`explore` is the open-ended investigation mode: it runs with or without a repo,
in its own dedicated home, and hands its findings off as tickets rather than
code. Each explore pass ends a ticket in one of three states: `ready` once problem,
approach, and acceptance criteria are concrete; `blocked`, with the open question
written into the ticket body and one notification to you; or closed as a
duplicate. A ticket never rests on `refining` after the pass, and opening a
ticket ends the explore session instead of launching delivery.

Explore and Audit gather concrete source and runtime evidence, test the leading
conclusion, and report `confirmed`, `not confirmed`, or `insufficient evidence`
with a next action. They report findings; they never open a ticket themselves.

For a resident, repository-scoped explorer that walks every open unready issue
on its own, run `mat explore --auto-refine [backend]` (or `-a`). It selects issues
with `refining` or no workflow label, then launches a
fresh child per ticket, parks on relay wakes when idle, and never implements,
opens PRs, or merges. While parked, the pane shows an explicit
`explore auto-refine [<backend>] parked` status line — the finished child's
last screen is cleared — and the pane border counts down `↻ mm:ss` to the next
poll check, refreshed at tmux's `status-interval`, so a waiting worker is never
mistaken for a dead one. A headless (`mat.driver = local`) session has no pane
border and shows no countdown.

It skips an issue already associated with an open PR, and also leaves the issue
alone when that association cannot be verified; a later pass can reconsider it.
If stale-claim recovery does reclaim a lock, it leaves an issue comment naming
the reclaimed lock and latest heartbeat. A reclaimed delivery issue is `ready`
again, so another session can pick it up, unless it is blocked, being refined,
an umbrella tracker, or still locked by another session. A comment delivery
failure does not undo the recovery. A live session also receives a diagnostic after repeated
heartbeat failures, while its claim remains in place for retry.

The former lean startup profile was removed: the standard startup is now at
least as fast, and an `explore` or `live` launch that still passes its flag is
refused with a one-line reason. Use `--no-worktree` to run Explore in the shared
checkout.

To archive a handover document without starting a fresh agent, use
`context-renewal --archive-only <doc>`: it validates the archived document and
stops there — no respawn, on any session shape.

Auto-refine runs under the baton driver too, and it is the one single-agent mode
that does: instead of a resident child in a pane, each ticket is refined over a
series of headless turns, every turn a whole process that starts and exits.
Continuity across those turns comes from the ticket's own conversation trail —
each turn resumes the previous one — rather than from a living child, so a turn
boundary is already a context boundary. Manual renewal (`/handover`,
`/respawn`) is therefore unavailable there: it refuses rather than restarting
the ticket. A ticket that never reaches an outcome is bounded by a per-ticket
turn budget; when the budget runs out the ticket is marked `blocked` with an
`## Open question` explaining why, you get one notification, and the hold is
released, so it is not retried automatically. Set the budget with
`MAT_EXPLORE_AUTO_REFINE_MAX_TURNS`, and the per-turn time limit with
`MAT_EXPLORE_AUTO_REFINE_TURN_TIMEOUT`. Pick a backend whose CLI supports
headless turns; one that does not is refused at launch.

A headless refine pass can also stop and ask you something. When it does, you
get the usual notification, the worker stops taking turns, and it waits — it
will not carry on without your answer. Reply with:

```bash
mat baton send <session> explore "<your answer>"
```

Your text becomes the next turn, on the same ticket and with the same
conversation, so the pass picks up where it paused. The reply is only accepted
while that worker is running; if it has already exited, the command says so and
sends nothing.

### Audit mode

`audit` starts or reattaches a per-repo session in a dedicated worktree. Each
pass refreshes to the latest merged code and reviews it for quality problems,
filing tickets but never editing code, opening branches, or merging.

Audit runs on a cadence poller: after each pass it calls `start-audit-poll` and
waits, waking on a newly merged PR or on a periodic broad sweep (about every
5h by default; tune it per-repo with
`git config --local mat.auditPollMinutes <minutes>`). After five consecutive
cycles without a new merge, the poller becomes dormant: it stops broad-sweep
wakes but keeps watching the remote tip. A wake can file up to three quality-finding tickets and up to two CI-health tickets
(five total), then the session idles again. The auditor also watches the CI
surface and tickets red runs. Closing the session stops the pollers and
preserves the worktree for reuse.

The supervisor recognizes both direct child completion and non-ancestral
Command Code shell/tool completion. The latter carries the current child PID
and capability; the supervisor validates the generation and process identity,
claims it once, boundedly reaps that child, and clears the handoff record.
Copied, stale, malformed, or duplicate completion signals only re-arm the
poller and cannot end another child.

`mat audit status` reports the poller state, queued-wake depth, current child
elapsed time, and the latest wake kind.

When a foreground (`mat.driver local`) audit's supervised child keeps running
while a wake is queued behind it, the framework escalates with
`notify-user --action`, naming the session, the child's elapsed time, and the
number of queued wakes. It never terminates the child on its own;
`mat audit status` shows the same stall. To recover, run
`mat audit revive <session>` — it re-checks the stall before reaping the
child, so it is a safe no-op when no stall is recorded.

Remote-tip/self-liveness heartbeat runs about every five minutes by default and
is tunable with `MAT_AUDIT_POLL_HEARTBEAT_MINUTES`. It independently checks
that the session is still alive and fetches the repository's remote tip without
waking an agent when nothing changed. When a merge is found, the session
refreshes its worktree and performs checkpoint reconciliation before the next
audit pass.

Between passes, a tmux audit pane's top border shows `standby +HH:MM:SS` since
the last pass ended and `↻ mm:ss` to the next heartbeat, after the unchanged
pane title. tmux refreshes both at its `status-interval`; nothing ticks per
second, and a queued wake still starts the next pass at once. A headless
(`mat.driver = local`) audit has no pane border and shows neither timer. An
audit session started before this release keeps its old border until it is
recreated.

### Caucus mode

`caucus` starts a repo-scoped, 2-agent deliberation: a proposer and a challenger
converge one topic to a concrete conclusion, rendered as GitHub ticket(s) — no
delivery code. Each launch cuts a fresh read-only snapshot from the default
branch's tip and is deleted on session exit.

`caucus` always launches idle. Seed the opening topic by typing it into either
pane, or non-interactively with `caucus --topic-file <path>`. Alternatively,
`caucus --backfill` gives both agents a standing backlog-grooming duty and opens
immediately with no typed topic.

### Live mode

`live` starts a hands-on single-agent session and reattaches on later launches:
rerunning the command reattaches to the worktree's existing tmux live session
when one is usable. A second supervisor is still rejected while a live state owner exists
and no usable tmux session is available.

One backend runs at most one live session per repository, across all of its
worktrees. When the requested backend is busy — live in another worktree, or
held by a running live supervisor — `live` starts the first free backend from
`backends.json` whose settings are identical apart from its name and config
directory, and says so: `mat: live <requested> is busy for <repo>; using
<chosen>`. A backend without an `auth_var` keeps its credentials in its config
directory, so it must share that directory too. The chosen backend is the
session's backend from then on; a later `live` from the same worktree
reattaches to it. When no equivalent backend is free, `live` refuses as before
and suggests registering one.

Each restart of the live agent picks up the environment of the tmux session you
attach from, so re-attaching from another machine — over remote desktop instead
of SSH, say — gives the agent that machine's display and connection settings
rather than the ones left over from the first login.

Unlike the delivery modes it has no issue queue, no reviewer, and no relay — it
is you and one agent working directly.

Live picks its own working posture and escalates it without asking:

- **direct** — hands-on in the current directory and branch: operational
  commands, testing, tracked-document updates, and other requested work,
  including edits on the default branch when the repository enforces no CI.
  It has no automatic branch, commit, PR, CI, or merge requirement.
- **patch** — for product-code delivery: it creates a task branch before tracked
  product-code edits (or any change to a repository that enforces CI), makes
  the change, validates, self-reviews, then makes one coherent commit
  with a clear message, pushes, and opens a PR. It merges only when the PR is
  mergeable and required CI is green. Missing or failing checks remain
  blockers: never merge around CI.

Live escalates to `patch` at the moment a tracked edit becomes necessary and
either the edit changes product code or the repository enforces CI, announcing
the switch rather than asking for it. Before substantial edits it records the
problem, investigation, and proposed solution; this is not an approval gate.

Live's one queue-like carve-out is issue *capture*: when it spots an incidental,
out-of-scope concern, it may open a `gh issue` to record it rather than dropping
it or scope-creeping. Before applying a lifecycle state, Live reviews each
captured ticket for completeness, scope, and size. Capture only — live never
implements the ticket it files.

Use `live --domain <name> claude`, `live --domain <name> codex`,
`live --domain <name> commandcode`, `live --domain <name> agy`, or
`live --domain <name> copilot` to attach a configured domain toolbox home
(its own instructions, skills, and runbooks) while keeping the current
repository as the primary workspace. The attachment is writable and does not
require an extra consent gate. Claude discovers the domain home instructions
natively. Codex and commandcode receive `--add-dir` for access, and mat folds
the domain root's non-empty `AGENTS.override.md`, otherwise `AGENTS.md`
(Codex), or `.commandcode/AGENTS.md` (commandcode) into one managed block in
the role instructions, because neither auto-loads the domain file from
`--add-dir`. Copilot receives `--add-dir` for access, which also loads the
domain home's `.github/skills` and `.github/agents` as trusted configuration,
and mat folds the domain root's non-empty `AGENTS.override.md`, otherwise
`AGENTS.md`, into one managed block in the role instructions, because Copilot
does not auto-load that file from `--add-dir`. agy receives `--add-dir`, loads
the domain's `AGENTS.md` and `GEMINI.md` natively, and records the domain as a
trusted workspace in the role's own agy settings, so no trust prompt appears.

### A live conversation without a terminal

`mat live --headless [backend]` starts an operator-driven live conversation with
no tmux pane and no foreground process: it prints the session name and exits.
It requires the baton driver (with its host service) and a git repository;
launches elsewhere refuse before creating anything. Converse by sending
messages to the session:

```bash
mat baton send <session> live "<your message>"
```

Every message becomes one headless turn running the same live constitution an
interactive session would — a project `.my-ai-team/live.md` override still wins
first — and all turns share one continuous transcript, so the agent remembers
the whole conversation. The turn runs in the checkout you launched from: no
snapshot, no worktree, nothing to clean up afterwards.

End the session with `mat baton stop <session>` or `mat baton teardown
<session>`. `wake`, `pause`, `resume`, and `restart` are refused for a headless
live session, and `--headless` cannot be combined with `--domain`.

### An ad hoc conversation without a terminal

`mat adhoc --headless [backend]` starts an ad hoc conversation with no tmux
pane and no foreground process: it prints the session name and exits. It
requires the baton driver (with its host service) and a git repository;
launches elsewhere refuse before creating anything. Converse by sending
messages to the session:

```bash
mat baton send <session> adhoc "<your message>"
```

Every message becomes one headless turn running the same ad hoc constitution
an interactive session would, and all turns share one continuous transcript, so
the agent remembers the whole conversation. The turn runs in a worktree of its
own, so your own checkout is never touched — remove it with `mat
remove-worktree <path>` once the session is done.

`mat baton status --json` reports the session as an `adhoc` session with a
single role, `adhoc`, and shows where it runs. End the session with `mat baton
stop <session>` or `mat baton teardown <session>`.

The flag belongs to `mat adhoc` alone: `mat team --headless` and `mat duo
--headless` are refused. A plain `mat adhoc` is unchanged — it still opens the
ordinary single interactive session.

### A one-shot ad hoc session

On the Baton driver, `mat adhoc --headless --once --issue <N>` runs the ad hoc
session for a single issue and then shuts it down:

```bash
mat adhoc --headless --once --issue 42
```

The session works only issue `#42` and never picks up another ticket. It
refuses to start if a session for the same repo and backend is already
running. After the turn that merges, parks, or gives up on the issue, it tears
itself down — the session's worktree, mailbox, and temporary files go with it.

The two flags need each other and need `--headless`: `--once` without
`--issue`, `--issue` without a number, and a launch without `--headless` are
all refused before anything is created.

### Running a mode in the foreground

To run `explore`, `live`, or `audit` as a foreground process in the current
terminal without creating a tmux session, set
`git config [--local|--global] mat.driver local`. `mat.driver baton` runs those
same single-agent modes the same way, with two exceptions that keep baton's
headless engine: the resident auto-refine worker (see Explore mode) and
`mat live --headless` (see the previous section), both of which run headless
over the baton transport. Only one foreground `audit`
runs per host at a time, and wakes are delivered into that terminal rather than
into a pane. If a later launch reports the singleton as already running and the
recorded supervisor's liveness is unprovable, `mat local-state clear <state-file>` clears
the state file named in that message; a proven-live supervisor is never
bypassed.

### Windows Git Bash has no tmux driver

On Windows Git Bash the driver enum is `local` and `baton` only — MSYS2 tmux is
an unsupported transport, so the tmux driver is retired there. Leave
`mat.driver` unset and you get **baton**, the Windows default: `team`, `duo` and
seeded `caucus` run as baton serves, while `explore`, `live`, `audit` and
`adhoc` run through the same local headless path `mat.driver local` gives you.

Pinning tmux explicitly — `MAT_DRIVER=tmux` or `git config mat.driver tmux` —
is refused with a migration message before any session is created, so there is
never a half-started session to clean up. tmux is therefore not a Windows
prerequisite: the installer does not ask for it and `mat doctor` reports it as
`n/a`. Linux and macOS are unchanged and still default to tmux.

## Telegram relay

The Telegram relay lets you direct and answer your agents from your phone: every
agent notification arrives as a Telegram message, and your replies route straight
back to the exact agent that spoke.

### Enabling it

Follow your platform quickstart's Telegram step — it takes you from nothing to
an `active` message under a `<host> · tg-relay` header arriving in Telegram. On
Linux, the relay user service is installed and started for you at install time:
systemd is preferred, with OpenRC user services used when no systemd user
manager is reachable. On a reachable systemd host, install also enables the
independent hourly `mat-session-keepalive.timer`; macOS installs the equivalent
`com.my-ai-team.session-keepalive` LaunchAgent. That keepalive refreshes only
existing state for live sessions, so age-based `/tmp` cleanup can still reclaim
dead sessions. The reference below applies once the relay is running.

`mat doctor` reports whether your Telegram credentials are present and whether
the relay service is loaded and active.

### Managing the resident relay

`mat relay status | start | stop | restart` works the same way across every
platform (systemd, OpenRC, launchd, Windows) without needing to know which
service manager is in play:

```bash
mat relay status    # detected manager, verified process, singleton-lock state
mat relay start     # start the registered relay (fails closed if unregistered)
mat relay stop      # stop it; the registration itself stays in place
mat relay restart   # stop then start under one lock
```

`start`/`stop`/`restart` only ever act on a process it has freshly verified is
`tg-relay` — never a stale or recycled PID — and `stop` refuses to report
success while a relay you started by hand is still running outside the
manager's view, rather than silently leaving two pollers on the same bot
token. `start` refuses to launch an unregistered or out-of-date relay; re-run
`./install.sh` first if it does.

**Backend edits need no restart.** The relay checks `backends.json` before it
routes each message, so a nickname you add or whose `kind` you change applies
to the next message. If the file is empty or not valid JSON, the relay keeps
the registry it last loaded and picks up the next valid version.

**One relay per bot token.** Telegram allows only ONE active long-poller per
token; a second relay (another host, a stray checkout, or a configured webhook)
makes both callers get HTTP `409` and your replies arrive late, out of order,
dropped, or duplicated. A same-host duplicate cannot start — it exits cleanly if
another relay already holds the lock — while a cross-host or webhook competitor
is surfaced as a throttled log line plus a one-shot ping. The fix is operator
action: ensure exactly one relay owns the token.

### Replying from Telegram

Every message starts with one header line saying where it came from, and the
message itself follows on the next line:

```
<host> · <project> · <role>/<backend> · <address>[ (<reachability>)]
<message>
```

For example:

```
xps · myproj · audit/cch · #5
hello
```

Fields are always in this order, and a field that is unknown is left out
together with its ` · ` separator. The address says how to reach the sender:

| Sender | Address | Reachability |
|---|---|---|
| An agent in a tmux pane | `#<pane-number>` | — (reply to it) |
| A background task | `#<session> @<role>` (or `#<session>`) | `(no reply)` |
| A Baton or `local` worker you can answer | `#<session> @<role>` | — |
| Any other session with no pane | `<driver>:<session>:<role>` | `(view only)` |
| A session start notice | `#<session>` | — |
| The relay itself | none (`<host> · tg-relay`) | — |
| A framework action | `<driver>:<session>:<component>` (or `<component>`) | `(view only)` |

If a live tmux session backgrounds its agent, its notifications keep the
original pane address, and replies keep routing to that pane, while the pane
is still live. If that pane can no longer be confirmed, the notification uses
the normal pane-less fallback instead.

Framework `--action` pages bind their session and component explicitly, so an
operator can identify the daemon, supervisor, or poller that raised the page
even when it was launched from another pane. If no session, role, or pane can
be resolved, the page remains deliverable but labels its role `unknown-origin`
instead of silently appearing as a host-only action.

`(no reply)` and `(view only)` messages cannot be answered by reply. A reachable
Baton or `local` worker prints a typed `#<session> @<role>` address, so you can
send that address at the start of a new message as well as reply to the message.

To talk back to an agent in a pane, **reply** to its message in Telegram — the
relay routes your reply straight to that pane, regardless of which project was
last active.

After a successful reply, plain unprefixed follow-ups stay on that same pane. If
that pane has exited, the relay refuses the follow-up with recovery guidance
rather than sending it somewhere else. Re-target with `#<session>` or
`#<pane-number>`, or reply to a live agent message.

You can target a session directly with `#<session> @<role> message`. This works
for tmux panes, Baton workers, and replyable `local` workers. `@dev`,
`@planner`, and `@reviewer` address their matching roles; `@adhoc`, `@audit`,
and `@explore` address the corresponding single-role local workers, while
`@proposer` and `@challenger` address caucus roles. A duo/team Baton target
without `@<role>` defaults to its developer (`dev`) role; a single-role Baton
or local target may omit it when exactly one role resolves. Caucus targets and
ambiguous local targets must name the role explicitly. An incompatible role or
dead headless session is refused by session and role rather than falling back
to tmux.

The leading `#<session>` and `@<role>` tokens are consumed only from the start
of the message. After their separator whitespace is removed, everything else,
including later line breaks and indentation, is delivered unchanged.

For a session running under tmux, a refusal tells you what tmux actually
confirmed. (Baton and `local` driver sessions are checked without tmux and keep
their own refusal wording.) "No session named …", "has exited", or "not running" means tmux answered and
that exact session is gone. "Couldn't confirm session … is running" means tmux
could not be asked: the server is unreachable (the reason is named, including a
server whose socket file went missing), tmux did not answer in time, or tmux
returned an error. The session may still be alive, so try again shortly. An
`Available:` list is added only when the session listing itself succeeded; if
it failed, the reply names the cause and has no list, rather than saying none
are running. `send-relay` on tmux makes the same distinction: `no session
named` versus `cannot confirm session` with the cause.

A team session announces its panes when it starts:

```
xps · myproj · session · #myproj_team_ccw
started — dev #5, planner #6, reviewer #7
```

Reply to that start message to hand the team its first task (it lands on the
developer), or address a specific agent with its pane number, e.g. `#6 please
review the API design` to reach the planner.

Send `/agents` or `/idle` as a plain message to get the running-agents listing
back in Telegram without touching a pane.

When you are away and a directive arrives over Telegram, a routable mode (`team`,
`adhoc`, `audit`, `explore`, `live`) answers *over Telegram* — the substantive
reply comes back as a message, per follow-up, not into a pane you cannot see —
until you type into the pane directly or say you are back at the console.

Some messages come from a **background task** rather than a pane — a long merge
or test run an agent submitted to run on its own. Those carry the session
instead of a pane number, e.g.

```
xps · myproj · reviewer/cch · #myproj_duo_ccw_cch @reviewer (no reply)
merge completed
```

The identity is the submitting agent's own, and the project is the checkout the
task ran in — never whichever pane happened to be focused at the time. A
background task has no pane to answer on, so replying to one is refused. To
reach the agent itself, send a new message starting with the address as
printed (`#myproj_duo_ccw_cch @reviewer ...`), or with `#<pane-number>`.

If you reply to a message the relay can't place — a control message, a
background task's message, or one that has scrolled out of the index — it says
so and asks you to re-send with an explicit `#<session>` or `#<pane-number>`
prefix rather than guessing.

A message typed into a Claude or agy pane whose provider refuses the turn — an
exhausted quota, a rate limit, or an overload — would otherwise get no answer.
The relay watches that turn for up to five minutes and, if it ends on such an
error, replies once:

```
delivered to 'myproj_duo_ccw_cch', but its provider refused the turn (claude-rate-limit); its quota resets at 2026-12-29T02:00:00+0000 — nothing will answer before it recovers. Address another session with #<session>. Available: ...
```

The reset time appears only for a quota or rate limit whose reset `mat quota`
can read. Your message is not re-sent anywhere else: send it again with
`#<session>` to reach another session. A turn that answers, keeps working, or
is followed by a newer message to the same pane gets no such reply.

#### Replying to a session with no pane

A session started with `mat.driver = local` has no tmux pane. A replyable local
message carries a typed address instead of a pane number, e.g.

```
xps · myproj · adhoc/cch · #myproj_cch_adhoc @adhoc
needs review
```

Whether you can reply depends on whether that mode has anywhere to receive an
answer. A mode without a reply inbox keeps its diagnostic
`local:<session>:<role> (view only)` address.

- **`adhoc` and `audit`** accept replies. Your reply becomes the input to that
  session's next agent turn, on that exact session and role — never on whichever
  pane happened to be active. Plain unprefixed follow-ups then stay with that
  worker, the way they do after a reply to a pane.
- **`mat explore --auto-refine`** accepts replies too. The resident refinement
  worker asks for a decision and keeps working, so your answer is handed to its
  next agent turn: the next turn on the same ticket while that ticket is still
  open, otherwise the first turn on the ticket it picks up next. Your reply is
  delivered once — and if the worker is restarted before it reads the reply, the
  reply is re-delivered rather than lost.
- **Interactive `explore` and `live`** are display-only. Those modes run the
  agent directly in the terminal you launched them from, with no queue to hand
  an answer to, so a reply is refused rather than delivered somewhere else.
  Answer in the terminal instead.

If the worker has exited — or cannot be confirmed to be still running — the reply
is refused by session and role rather than routed elsewhere, and you re-target
with `#<session>` or reply to a live agent message. Nothing is delivered on a
guess.

### Photos and unsupported messages

You can send an agent a photo, a voice note, an audio file, or a document. The
relay downloads it to `/tmp/tg-<update-id>.<ext>`, and the agent receives the
caption followed by a final line naming that file:

```
look at the error dialog
Image: /tmp/tg-812345.jpg
```

The line prefix names the kind: `Image:` for a photo, `Voice:` for a voice
note, `Audio:` for an audio file, and `File:` for a document. The extension
comes from the file's original name when it has one (`rec.wav` arrives as
`/tmp/tg-<update-id>.wav`), otherwise from Telegram's stored file, otherwise
`.ogg` for voice notes and `.bin` for audio and documents. A document whose name
ends in `.md` arrives as `/tmp/tg-<update-id>-file.md`.

The caption routes exactly like a text message: `#<session>`, `@<role>`, and
replies work the same way. Media without a caption goes to the current (sticky)
target and carries only its path line. An album arrives as one message per
item; only the first carries the caption, and each later item is delivered on
its own with just its path line.

Every other non-text message — stickers, GIFs, video, video notes, locations,
contacts, polls, and so on — is refused with a reply such as `sticker messages
are not supported — not delivered.` Media that cannot be downloaded, including
anything over Telegram's 20 MB bot download limit, is refused with a reply
naming the kind, such as `voice download failed` or `document download failed`.
Nothing is delivered for a refused message.

### notify-user flags

Agents notify you with `notify-user`:

```bash
notify-user [--action|-a] [--file <path>]... [--message <text>] [--message-file <path>] [--] "message"
```

The message body is normally positional (`notify-user "msg"`). Options may come
before or after it; everything after `--` is message text, so
`notify-user -- "see --file x"` sends that text with no attachment. The body is
one argument: a second word is refused, so quote the whole message. `--action` /
`-a` marks a message that needs *you* to act. Every other `--*` token is
rejected with a usage error rather than being sent as text.

A body containing `$`, backticks, or other shell-active characters is safer in a
file: `--message-file <path>` reads the message verbatim from `<path>`, so a
price like `$39/月` reaches you exactly as written instead of arriving with the
`$3` expanded away. It is mutually exclusive with `--message` and with a
positional body; the file must be a readable regular file, and every conflict or
missing file is refused with a usage error before anything is sent. Agents write
the file with a quoted heredoc (`<<'EOF'`) and send in a second command.

`--file <path>` also sends a local file, such as a review build or a log, so you
can open it on your phone. The message goes out first; the file follows as a
Telegram document in reply to it. The file must be a regular, readable file of
at most 50 MB (the Telegram bot upload limit). Repeat `--file` to send several
files; each follows the message in the order given. If any file fails these
checks, nothing is sent. If the message is delivered but an upload fails,
`notify-user` exits 1 and names each file that did not arrive. A headless explore
turn that replies through the operator outbox cannot attach files and refuses
`--file`.

A cron job or plain script that runs outside any agent pane or mat session
can name itself with `MAT_NOTIFY_ORIGIN`:

```bash
MAT_NOTIFY_ORIGIN=nightly-backup notify-user "backup finished"
```

The header then reads `<host> · <repo> · nightly-backup (view only)`, where
`<repo>` is the checkout the script runs in, if any. The label is display-only:
you cannot reply to it. An agent pane or mat session always shows its own
identity, even when `MAT_NOTIFY_ORIGIN` is set. Without the variable, such a
caller's header shows the host only.

### The action-required marker

Most `notify-user` traffic is FYI — a PR opened, a cycle finished, a queue
idling. A few messages need *you*: a decision to make, a blocker to unblock, a
review only you can perform. Those carry a leading **`❗ACTION:`** marker at the
start of the header line, so you can scan a stream of notifications and see at a glance which ones are waiting on
you. Reply to a marked message the same way you reply to any other — the marker
is a signal to you, not a change in routing.

### Forwarding action messages

You can have a second agent, such as an oncall agent, see every action message
too. For an agent on another machine, set an ssh host alias that works without
a password prompt. For an agent on this machine, use the reserved value `local`:

```bash
git config --global mat.devopsHost <ssh-alias>   # or export MAT_DEVOPS_HOST
git config --global mat.devopsHost local         # oncall agent on this machine
```

`MAT_DEVOPS_HOST` overrides the git setting. After every `notify-user --action`
send, mat runs `ssh <ssh-alias> oncall-inbox`, or plain `oncall-inbox` from
this machine's `PATH` when the value is `local`, and passes the message on
standard input, exactly as it went to Telegram plus a final newline: the
`❗ACTION:` marker and header line, then the message on the following lines.
`local` never names an ssh alias; every other value does. Plain `notify-user`
messages are not forwarded. When neither setting is present, nothing changes.

> **Format change.** Earlier releases sent a single line with a pane prefix
> and a trailing `(role - backend - project - host)` group. An `oncall-inbox`
> script that parsed that shape must now read the first line as the header and
> the rest as the message.

- **`oncall-inbox` is yours to provide.** mat does not ship it. For an ssh alias
  it must be on the remote host's `PATH` for non-interactive ssh commands, which
  read neither `~/.profile` nor an interactive `~/.bashrc`. For `local` it must
  be on the `PATH` of the agent that sends the notification. It decides how the
  message reaches the oncall agent.
- **The forward does not change the notification result.** Telegram delivery
  comes first and does not depend on the forward. Once accepted, the forward
  continues after the agent's tool call ends, with a 15-second limit. A missing
  `oncall-inbox` is recorded as a failed forward. If a local session has no
  live owner to accept it, the notification log records a
  `carrier-unavailable` failure. Forward failures do not change the Telegram
  message or `notify-user`'s exit status.
- **Set `MAT_DEVOPS_SELF=1` on the receiving host.** Agents there then never
  forward to themselves, even when a copied configuration also sets the host.

## Advanced and customization

### Prompt overrides

You can replace the shipped prompt for a given mode with your own markdown file.

Resolution order:

1. Project override: `<project-root>/.my-ai-team/<mode>.md`
2. User-global override: `${XDG_CONFIG_HOME:-~/.config}/my-ai-team/<mode>.md` —
   **skipped unless `mat.personalPromptOverride=true`** (opt-in)
3. Shipped default: the `<mode>.md` prompt installed with mat

The project `.my-ai-team` directory may itself be a symlink, for example to a
bundle kept in a shared dotfiles repository. mat reads it through the link and
still reuses the rendered prompt across launches.

Supported mode filenames: `adhoc.md`, `dev.md`, `plan.md`, `review.md`,
`explore.md`, `audit.md`, `live.md`, `duo-dev.md`, `duo-review.md`,
`caucus-proposer.md`, `caucus-challenger.md`.

**Enabling user-global overrides.** The user-global (XDG) tier is off by default.
To activate it — so your hand-maintained copies under
`${XDG_CONFIG_HOME:-~/.config}/my-ai-team/` are used — set:

```bash
git config --global mat.personalPromptOverride true
```

**Drift warning:** a hand-maintained personal copy is not kept in sync
automatically — it drifts as my-ai-team ships prompt changes on upgrade,
producing hard-to-diagnose mismatches. Opt in only while you are actively
maintaining the copies. Project-local overrides (`.my-ai-team/<mode>.md`) are
unaffected by the toggle and always win.

The per-role personality hook (`shared/personality-<role>.md`, or
`shared/personality.md` for explore) is the exception: it stays overridable from
the user-global tier even when the toggle is off, because the built-in
personality files are empty hooks with nothing to drift from.

**One home per project bundle.** A project-local override — a project role
prompt, a project `shared/` fragment, or a project `shared/personality-<role>.md`
— gives that project its own role home under `~/.mat-agent-home/`, so a launch on
one project cannot overwrite the rendered prompt of another. The user-global tier
keeps the shared home: it applies to every project at once.

### Operator extension points

To add shared house rules without replacing a role prompt, create a fragment in
`<project-root>/.my-ai-team/shared/` or
`${XDG_CONFIG_HOME:-~/.config}/my-ai-team/shared/`. The project tier always
applies; the user-global tier requires `mat.personalPromptOverride=true`.
An override fragment may include one more fragment with
`@include shared/<name>.md`; that fragment resolves through the same tiers, and
an `@include` inside it fails the render.

- `local-issue-rules.md` reaches the issue-acting roles.
- `local-devops-rules.md` reaches every standalone role. Its shipped fragment is
  empty; add only the rules your deployment needs.

For a project override, `.my-ai-team` may be a symlink, but its `shared/`
directory and fragment must be real directories and files.

When an override is active, mat names it on the resolved launch line (the
`(personal override)` marker) so you can always tell which prompt is live.

### Skills overlay

Product skills are runtime-owned: the launcher builds each backend's skills
directory from the install on launch. To add personal, environment-specific
skills — internal DB-query or ticketing helpers that reference your own
infrastructure and do not belong in the product repo — drop them into an operator
skills overlay:

- **Source:** `${XDG_CONFIG_HOME:-~/.config}/mat/skills/`, one directory per
  skill. There is no configurable path.
- **Non-colliding skills are always provisioned** into every role home,
  regardless of any toggle — they carry no product-drift risk.
- **`mat.personalSkillsOverride`** — an opt-in git boolean, off by default —
  governs name collisions with a product skill. Off: the overlay skill is
  skipped and the product skill wins (the safe default). On: the overlay skill
  overrides the product one for that role.

  ```bash
  git config --global mat.personalSkillsOverride true
  ```

Adding, editing, or removing an overlay skill re-provisions role homes on the
next launch, and a collision prints one line naming the outcome so the resolution
is visible.

### bg-run — background commands

`bg-run` launches a long-running shell command, returns immediately, and delivers
milestone and completion notifications through the current turn's wake channel —
so an agent never blocks waiting for a slow build, test run, or deploy:

```bash
bg-run --cmd "make integration-tests" --milestones 15m,30m,45m --max 60m
```

`--max` defaults to `60m`. The `--milestones` default depends on the driver:

| Driver | Without `--milestones` | With `--milestones` |
|---|---|---|
| tmux | No milestone wake; only the final one (finished, failed, timed out, or cancelled) | The times you name, then the final wake |
| Baton | No milestone wake; only the final one | The times you name, then the final wake |
| local | `15m,30m,45m`, then a heartbeat every 15 minutes | The times you name, then a heartbeat every 15 minutes |

Durations are whole numbers with an optional `s`, `m`, or `h` suffix, and
`--max` has no 24-hour cap (`--max 26h` is valid). After launching, do useful
work or end the turn and wait for the wake — do not `sleep`, poll, or re-inspect status. The wake carries the
result-file path, and the persisted result JSON (task id, status, exit code,
elapsed time, and stdout/stderr tails) can be read when the completion wake
arrives.

To wait for a future external event, such as a systemd timer's first run, make
the command a probe that exits 0 once the evidence exists and set `--max` to the
deadline plus some slack:

```bash
bg-run --max 26h --cmd 'until systemctl show "<svc>" -P ExecMainExitTimestamp | grep .; do sleep 60; done'
```

In a tmux session, the calling pane's top border shows `bg-run ↻ mm:ss` until
the task's `--max` deadline, after the unchanged pane title. tmux refreshes it at
its `status-interval`, and it disappears when the task ends. Baton and headless
sessions show no countdown.

A timeout wake means the evidence never appeared: report that instead of
silently re-arming. The one exception is a wait longer than a provider or
deadline lets `--max` cover: say so, then re-arm once with `bg-run --retry`
(a plain resubmit of the same command is deduplicated).

On Baton and local sessions, `bg-run` adds an informational heartbeat every
15 minutes after the listed milestones until the task ends or reaches `--max`
(up to a bounded number of heartbeats). On Baton these heartbeats, and the
default `15m,30m,45m` times, only record that the task is still on schedule;
they do not wake the agent. On tmux `bg-run` adds none. Running milestone
wakes identify themselves as heartbeats and say that no action is required; act
only on the completion wake or a failure diagnostic. If an unusually long task exceeds the heartbeat bound, its normal
completion and timeout behavior still apply, but fresh heartbeat evidence is
no longer guaranteed.

**Failure diagnostics.** Wakes and results stay compact — they carry only a
short tail of each stream. When a task ends in any non-success terminal state
(`failed`, `timeout`, `cancelled`, or `aborted`), `bg-run` additionally
preserves the task's *full* stdout and stderr in local `0600` diagnostic files,
so you can read the actionable failure without rerunning the command. The result
and wake report seven extra fields for this:

- `stdout_log` / `stderr_log` — the diagnostic file path for each stream (empty
  unless the bytes were preserved).
- `stdout_log_state` / `stderr_log_state` — one of `closed` (full bytes
  preserved at the path), `absent` (the stream produced no output),
  `unreadable` (the source vanished or was only partially readable — a
  final state: the result still commits once, with an empty log path, and the
  raw provider output is kept until the retention lease), or `skipped` (a
  successful task — no diagnostic is written; success output is not preserved).
- `stdout_log_truncated` / `stderr_log_truncated` — `true` when a stream
  exceeded the per-stream byte cap and was head+tail truncated around an
  explicit marker, `false` otherwise.
- `log_max_bytes` — the per-stream cap in effect (default `10485760`, i.e.
  10 MiB; override with `BG_RUN_LOG_MAX_BYTES`, applied inclusively per stream).

Diagnostic files live under a private, per-user directory and share the result's
lifetime: they are removed only once the result ages past `BG_RUN_DEDUPE_LEASE`,
and `BG_RUN_DEDUPE_LEASE=0` keeps everything indefinitely. If a task is reclaimed
before it managed to publish a result, the diagnostics are materialized *before*
any raw source is deleted and re-anchored to the new result when one is finally
written; if the result write keeps failing, the raw source, diagnostic, and wake
are retained together while the publish is still retryable and removed together
only at the lease boundary. The full bytes always stay on the local host — only
the paths and the state fields above ever travel in a wake, result, or relay
payload.

**Expiry cleanup.** Removing expired records and files is best-effort
maintenance that runs in the background. Each submission starts at most one
cleanup worker and goes straight on to admit its own task; the submission never
waits for cleanup to finish. The worker skips any record another process is
using and leaves it for a later submission's worker. A worker runs for at most
about two minutes before it is stopped.

**Session teardown.** When a session ends while a Baton task is still running,
`bg-run` finalizes it from teardown rather than leaving it orphaned: it stops
the task and commits the durable result (and diagnostics) to the promised result
path. Because the originating turn is already gone, a teardown-finalized Baton
task records only the result — **no** completion wake, envelope, or relay is
sent. A local adhoc supervisor also stops its accepted tasks at teardown and
commits their results with `status: aborted`; it retains their terminal receipts
in the session inbox after clearing the rest of its temporary state. A local
task is not left running after its supervisor exits. Two Baton outcomes are
distinct here:

- *The result commits, diagnostics may be `unreadable`.* If the diagnostic
  source cannot be read back at teardown, the result still commits **once**, with
  `stdout_log_state`/`stderr_log_state` of `unreadable` and an empty log path
  (the raw source is retained until the lease so the failure can still be
  investigated). The result file itself is there to read.
- *The result write itself fails.* If the result cannot be written at all (for
  example its path is briefly unwritable), there is **no** committed result. The
  task's retry state, raw source, and diagnostics — and any compact wake — are
  retained together for a later pass to finish, bounded by the same retention
  lease. Do not expect a result file for this task until that retry succeeds.

`bg-run` admits at most one in-flight task per (caller, command) pair: a second
submission of the same command returns the existing task rather than launching a
duplicate. A milestone or completion wake is evidence of an existing task — do
not resubmit the same command on a wake. A post-terminal duplicate within the
dedupe lease returns the existing task and prints a stderr notice naming its task
id and terminal status; it starts nothing. A duplicate hit on a task that has
already finished re-delivers that task's final wake to the calling pane for the
whole dedupe lease, so the outcome reaches you however old the retained result is.
Use `--retry` to start a new task deliberately after the prior task has delivered
a final wake and its provider cleanup has completed. A terminal result can be
written just before that cleanup finishes; if you just received the final wake,
wait a few seconds before retrying. If the prior task is still live, `--retry`
refuses with a stderr notice naming its `task_id`; wait for its terminal wake.
For a genuinely hung task, run `bg-run --cancel <task_id>` and retry only after
cancellation completes. The duplicate status line keeps the machine-readable
`task_id=... result=... deduplicated=true` prefix and adds
`age=<seconds>s state=<state>`. `age` is the age of the matched admission record;
for a cleared tombstone it starts when that tombstone was written, not when the
original submission began. `state=active` means the classifier still has a live
owner (including a live Baton task); `uncommitted_fresh` identifies the short
reservation grace window before provider liveness is probed.

**Retries, attempt identity, and stale wakes.** `--retry` admits a new attempt
behind the same admission slot only after the prior task is terminal; it never
implicitly replaces a running task. Every admission record carries three
identity fields — a `lineage` (derived from the caller and command, so a changed
command or a different caller is always an independent lineage whose wakes can
never supersede or be superseded by another lineage's), a generation `epoch`
(fresh on first admission, lease reclaim, and post-cancel re-admission; kept by
`--retry`), and a monotonic `attempt` (bumped by `--retry`). Every wake and
result carries these fields plus the event kind, frozen at launch — so each
attempt's notifications name their own attempt.

When a replaced attempt's wake arrives after the replacement took over,
`bg-run` drops it *by identity, not by age*: a wake is rejected only when the
admission record is readable, its lineage and epoch match the sender's, and the
sender's attempt is behind the record's. A dropped wake creates nothing — no
result event, no turn, no notification — and prints one superseded diagnostic
naming the rejected task and attempts; the replaced attempt's wake and result
files stay on disk until their normal retention lease expires. Wall-clock age
never decides a drop: a delayed completion from the *current* attempt is
delivered after any delay. What age can do is quiet the *notification* when
nothing else is known: if the cycle a task was launched under has provably
finished, or a very old completion arrives with no evidence that its workflow is
still running, the result and wake are still written and kept — only the turn
that would have announced them is skipped. A duplicate submission that asks for
a finished task again is not one of those: it re-delivers the final wake for the
whole dedupe lease. Redelivering the same event stays
idempotent — one turn per task/event, however many times it arrives. Records
from before this scheme (no identity fields) always deliver, and a task whose
record is missing or unreadable delivers too — rejection requires a live record
that positively names a replacement. When available, a background task keeps
the invoking Duo role's issue association even when it runs from a worktree
whose branch has no issue number. Duo Baton dev and reviewer tasks resolve that
association from the first available source: an explicitly assigned issue key,
the launch branch, the validated active cycle, then the submitting role's
uniquely verified live issue claim. If the claim cannot be verified as one
issue, the task stays keyless. A late terminal still wakes the role after ten
minutes when the issue is confirmed current; without positive current workflow
evidence, an old notification may be suppressed while its result remains
available.

A milestone that reaches Baton after its task has already ended does not create
another wake; the completion event carries the task's final outcome. A wake for
an issue cycle that has closed is also withheld, while any queued handoff for a
current cycle remains eligible for delivery.

**Cycle close and delivery journal.** Publishing a closed issue-cycle record
also stops committed tmux and Baton tasks whose recorded workflow session and
issue key both match that cycle. The close record is written first, so a late
callback cannot wake the closed turn. The task publishing the boundary is
spared so it can finish; a nested task has its own identity and is stopped with
the other matching tasks. Tasks without an issue key and headless fallback
tasks keep their existing lifetime rules.

Before a tmux wake is sent, `bg-run` checks that the pane still belongs to the
session that launched the task. It leaves the wake file in place and skips the
send if the pane has moved, disappeared, or cannot be resolved. Cycle reaps,
stale and superseded suppression, and wake-delivery failures are recorded in
`${BG_RUN_DEDUPE_DIR}/bg-run.log` (default `/tmp/bg-run.log`). The private log
contains no command output, is limited to 1 MiB, and keeps one rotated file at
`bg-run.log.1`.

`bg-run` is available on tmux and Baton sessions, and from a child running in a
supervised local session — adhoc, live, or dev. The local supervisor owns the
task; milestone and terminal receipts go to the session inbox for an adhoc
session and to the owner-scoped receipt directory the submission prints for a
live or dev session, and the submission returns the durable result-file path.
The local provider rejects direct local invocations and invocations with no
supervised owner. For a local command with no supervised owner, use
`nohup <command> >validation.log 2>&1 & disown` from a foreground call and
confirm from the log instead.

To deliberately stop a task before it finishes, run `bg-run --cancel <task-id>`
(the task id from the original launch or a milestone wake, while the task is
still running). This delivers a `status: cancelled` completion wake (or a local
inbox receipt) instead of waiting for the command to finish or `--max` to
elapse; cancelling an unknown or already-completed task id fails closed with a
diagnostic and changes nothing. On the tmux driver, cancellation stops the
task's whole process tree, including every child the command started, and
reports `status=cancelled` only after the tree is gone. If bg-run cannot prove
the tree is gone, `--cancel` exits nonzero with a `cancel_cleanup_unproven`
diagnostic and publishes no cancelled result or wake; the task stays recorded,
so you can run `--cancel` again. On the local driver, only the session that owns
the task can cancel it: a cancel from another role that shares the session name
fails closed and leaves the running command, its result and its receipt
untouched.

### win-kill-tree — stop a Windows process tree

On Windows Git Bash and MSYS2, `taskkill /T` follows native parent links, which
an MSYS fork/exec can break, so a successful `taskkill /T` does not prove a
Bash-launched tree is gone. `win-kill-tree` stops a tree and then rescans until
no process it owned is left:

```bash
win-kill-tree --msys-pid 4242            # MSYS PID, as shown by ps
win-kill-tree --winpid 13376             # native Windows PID
win-kill-tree --tag run-abc12345         # every process whose command line contains the string
win-kill-tree --winpid 13376 --term-grace 3 --deadline 20 --passes 4
```

A bare number is treated as `--pid`, which is refused when it names both an MSYS
PID and a different native PID. Options:

- `--expect-generation <id:ticks>` kills only if the target still has that
  creation identity, so a reused PID is never touched.
- `--term-grace <seconds>` sends a polite TERM to MSYS processes before the
  forced kill.
- `--passes <n>` (default 3) and `--deadline <seconds>` (default 30) bound the
  work; the command fails rather than loop forever.
- `--detach-if-contained` lets a caller that is itself inside the target tree
  start an independent executor instead of killing itself; `--log <file>`
  receives that executor's output.
- `--detach` always hands the kill to an independent executor, without first
  checking whether the caller is inside the target tree.

Limits: the tree is captured from the target while it is alive, so a process
that has already detached from a dead root cannot be recovered by PID — use
`--tag` for that. `--tag` matches a literal, case-sensitive substring of the
process command line (at least eight non-whitespace characters) and also stops
the matches' descendants. The command never kills itself or its own ancestors.

Exit status: `0` the tree is gone (or was already absent); `1` the stop was
refused, the process table was unavailable or incomplete, a live process's
identity could not be read, or owned processes survived;
`2` usage error or ambiguous PID; `3` the work was handed to an independent
executor and has not been confirmed. On Linux and macOS the command is not
needed — ordinary process groups and signals apply.

#### Blocked cleanup commands

On backends with a shell-command hook, agent sessions refuse the cleanup forms
that this section warns about, before the command runs, and point at
`win-kill-tree`:

On Linux, literal `kill`, `pkill`, `killall`, and `fuser -k` commands are first
checked against session ownership. A target in the session's cgroup subtree is
allowed, including a reparented process that remains in that cgroup. If the
session has no dedicated cgroup, only descendants of the session process tree
are allowed. A foreign target is refused with its pid, command line, and owning
systemd unit; a pattern that matches both owned and foreign processes is
refused, while a pattern with no matches is allowed. This ownership check does
not evaluate shell variables or command substitutions to obtain operands, and
non-Linux hosts keep their existing cleanup behavior.

- `taskkill` with `/T` (or `//T`), in any option order.
- Outside the Linux ownership check (and for unresolvable Linux operands),
  image-name kills: `taskkill /IM` or `/FI "IMAGENAME eq <name>"`,
  `Stop-Process -Name <name>`, `pkill <name>`, and a `Where-Object Name -eq`
  selection piped to `Stop-Process`. These kill every process with that name,
  including a CI watchdog's `sleep` on a shared host.
- Linux `fuser -k` forms whose namespace, variable, or other operands cannot
  be resolved by the ownership check remain refused as broad process cleanup.

Matching ignores case and accepts a path-qualified executable name. PID-targeted
commands such as `taskkill //PID 1234 //F` and `Stop-Process -Id 1234` stay
allowed, as do `win-kill-tree` itself and text that only mentions these commands
(quoted prose, comments, heredoc bodies). Use `win-kill-tree <pid>` for a known
process, or start your own processes with a unique string in their command line
and stop them with `win-kill-tree --tag <your-unique-tag>`. There is no override
variable. The `opencode` and `freebuff` backends expose no hook surface, so
this guard does not cover them; a command typed directly in your own shell is
never filtered.

### Dispatch daemon

For always-on, hands-off delivery, a dispatch daemon can cold-launch or wake a
delivery session whenever a repo has claimable `ready` issues — no manual `duo` /
`team` required.

If you start a duo yourself with `mat duo`, the dispatcher recognizes it when
the repository and backend pair match its configuration, including when the
duo's managed worktree is outside the checkout. Manually started sessions are
never reaped by the dispatcher.

Watch one repo in the foreground:

```bash
dispatch-repo ~/projects/my-repo owner/my-repo --mode duo --interval 5
```

Run this command from your operator shell, outside an active delivery session.

Watch many repos at once by listing them in
`${XDG_CONFIG_HOME:-~/.config}/mat/dispatch.json` and running `dispatch`:

```json
{
  "max_active_repos": 3,
  "repos": [
    { "repo": "owner/repo-a", "repo_root": "/home/user/projects/repo-a", "mode": "duo" },
    { "repo": "org/repo-b",  "repo_root": "/home/user/projects/repo-b",  "mode": "team",
      "backends": ["opus", "sonnet"] }
  ]
}
```

`max_active_repos` caps how many repos run at once (idle sessions are cheap and
do not count); repos over the cap are deferred and retried next tick. `dispatch`
validates the config before starting and exits non-zero on malformed JSON, a
missing `repo_root`, an unknown `mode`, or duplicate `repo`+`mode` pairs.

A `"mode": "smart"` entry launches a one-shot worker per `ready` issue instead
of keeping one session per repo: a `size:S` issue goes to `mat adhoc`, `size:M`
(or no size label) to `mat team`, and `size:L` to the strong `mat duo`. Each
entry names its backends in `profiles`; `adhoc` and `team` are optional and
fall back to `duo`:

```json
{ "repo": "owner/repo-c", "repo_root": "/home/user/projects/repo-c", "mode": "smart",
  "profiles": { "duo": ["opus", "sonnet"], "adhoc": ["codex"] },
  "same_repo_concurrency": 2 }
```

Workers weigh adhoc 1, duo 2, team 3 against a host-wide `worker_budget` (a
top-level field, default 4); `same_repo_concurrency` (default 1) caps one
repo's workers. Smart entries do not count toward `max_active_repos`. With an
agent-quota gateway configured (`MAT_ANTHROPIC_GATEWAY`, or a top-level
`aqg_origin`), a large issue waits while the strong duo's pool is exhausted and
smaller issues keep flowing. `dispatch-repo --mode smart` does the same for one
repo, with `--backend-adhoc`, `--worker-budget`, and `--same-repo-concurrency`.

Smart mode is the recommended hands-off setup for several repositories, and you
can still start `mat adhoc`, `mat duo`, or `mat team` by hand in a smart repo.
The dispatcher counts each such session toward that repo's
`same_repo_concurrency` and the `worker_budget` at its usual weight, launches
nothing into its session name, and never stops or wakes it. If it cannot list
the running sessions, it skips smart launches for that tick and logs why.

For a resident service instead of a foreground loop, register it with
`mat dispatch enable` (opt-in, never auto-enabled by the installer). Its verbs
are `watch`, `enable`, `disable`, `start`, `stop`, `status`, and `logs`.

Sessions the dispatcher owns that stay fully idle past a timeout (12 hours by
default) are archived and torn down automatically; a fresh session cold-launches
on the next tick that finds a `ready` issue. Sessions you started by hand are
never reaped.

## Troubleshooting

Start with the local diagnostic log, `~/.local/state/my-ai-team/mat.log`
(`$MAT_STATE_HOME/my-ai-team/mat.log` when `MAT_STATE_HOME` is set). Set
`MAT_LOG_FILE` to write it somewhere else. A launcher failure, a session temp
directory that cannot be created, or a mode launch that exits non-zero leaves
one line there, and the line outlives the pane:

```text
[2026-09-24T09:15:02+0000] ERROR mode: mat explore exited with status 1 (cwd /home/me/repo)
```

Read the newest lines with `tail -n 50 ~/.local/state/my-ai-team/mat.log`. The
log holds diagnostics only, never credentials. It is capped at 50 MiB, and when
it reaches the cap it keeps the newest half and records a truncation line.

Next, run [`mat doctor`](#mat-doctor); it names tools, `gh` auth, `PATH`/links,
backend token, Telegram credentials, and relay-unit failures in one read-only
pass.

**`mat` exits at once reporting that its launcher runtime is missing.**

- Check `readlink -f ~/.local/bin/mat` — it must resolve inside
  `~/.local/share/my-ai-team`.
- Re-run `./install.sh` from an unpacked release tarball to rebuild the install.

**`mat` starts on Windows Git Bash but a mode session fails immediately.**

- Check that `tmux` itself is installed and on `PATH`.
- Re-run `./install.sh` so `~/.local/bin/mat` points back at the launcher.

**`mat` reports that it cannot create a session temp directory.**

- Symptom: the launch stops with a `mat: cannot create session temp dir ...`
  diagnostic naming the directory and the filesystem reason.
- Cause: the per-user session-temp root is missing and cannot be created, or
  the launching user cannot write there. By default mat uses a private base
  under `${TMPDIR:-/tmp}/mat-sessions-<uid>` for the current user.
- Fix: make that root writable, or set `MAT_SESSION_TMP_DIR` to an absolute
  directory the launching user can create and write before launching again.

**`gh --body-file /tmp/x.md` fails with file-not-found even though `/tmp/x.md`
was just written.**

- Symptom: a Write tool creates `/tmp/x.md`, but `gh` cannot read it. On Windows
  Git Bash the MSYS `/tmp` mount maps to `%TEMP%`, while the Claude Write tool
  (native Node) resolves `/tmp` to `C:\tmp` — two different on-disk dirs for the
  same path. `mat doctor` reports this as a `tmp mount` FAIL on Windows.
- Fix: repoint the MSYS `/tmp` mount to a real NTFS dir so all three resolvers
  agree. Add one line to your per-user `fstab` (`<msys-prefix>/etc/fstab` or
  `%USERPROFILE%\.fstab`):

  ```
  C:/tmp /tmp ntfs binary,noacl,posix=0 0 0
  ```

  Create `C:/tmp` first if it doesn't exist. After this, `cygpath -w /tmp`
  returns `C:\tmp` and the Write/Read tools, bash, and `gh` all land on the same
  file.

### Windows Git Bash: agents get the Bash tool, not PowerShell

- Symptom: a launched agent runs its shell commands through PowerShell instead of
  bash. Prompts and skills that assume POSIX quoting, `$(...)`, and pipes behave
  differently, and the guards mat installs never fire.
- Cause: Claude Code enables its PowerShell tool by default on Windows Git Bash,
  alongside the Bash tool. Its startup probe can also miss a Git installed
  outside the standard locations — most commonly a scoop install under
  `~/scoop/apps/git/<ver>/` — so an agent may serve PowerShell even though Git
  Bash is available.
- What mat does: when a real `bash.exe` path is confirmed, it exports both
  `CLAUDE_CODE_GIT_BASH_PATH` and `CLAUDE_CODE_USE_POWERSHELL_TOOL=0` into every
  launched Claude agent. This selects the Bash tool deterministically, so the
  managed `matcher: "Bash"` hooks fire. If no Git Bash path is available, mat
  leaves the PowerShell setting untouched because disabling it would leave
  Claude without a shell tool. `mat doctor` reports the decision and path.
- Overrides: set `CLAUDE_CODE_USE_POWERSHELL_TOOL=1` to opt into PowerShell
  deliberately; mat then leaves the shell-tool choice alone. To keep Bash with
  a custom install, export `CLAUDE_CODE_GIT_BASH_PATH` yourself to a `bash.exe`
  that exists in Windows form (with a trailing `.exe`).

### Windows: Copilot-backed panes run shell commands through PowerShell

- Symptom: in a Copilot-backed session on Windows, the agent's shell commands
  run through PowerShell — there is no bash option in the Copilot CLI.
- What mat does: it routes Copilot's `powershell` tool calls through the same
  command guards as `bash`, so the delivery-command boundaries and destructive-command
  guards still apply on Windows. The guards scan command text with bash-syntax
  rules, so a delivery command written in PowerShell-only syntax (for example
  `$env:VAR = ...` rather than `export VAR=...`) may not be recognized — write
  shell commands in bash style even though PowerShell executes them.

### Windows: one Git for Git Bash and the MSYS2 shell

- Symptom, in either shell: `fatal: Unsupported SSL backend 'schannel'` on every
  HTTPS fetch, push, or clone — or, from a stale credential, GitHub's
  `remote: Repository not found` for a private repository the account can
  demonstrably read.
- Cause: Git for Windows and an MSYS2-native `git` package can both be installed,
  and Git Bash and the MSYS2 shell then resolve *different* `git.exe` while
  sharing one global `~/.gitconfig`. Git for Windows supports
  `http.sslbackend=schannel`; the MSYS2-native build links OpenSSL only and
  rejects that value. `mat doctor` reports the unsupported combination as a
  `git ssl` FAIL.
- The supported setup is **both shells resolving Git for Windows**, with the
  shared config selecting `schannel` plus exactly one credential helper.

Run in the **MSYS2 shell** only (Git Bash already resolves Git for Windows):

```bash
pacman -R git                                          # drop the MSYS2-native build
echo 'export PATH="/c/Program Files/Git/cmd:$PATH"' >> ~/.bashrc
exec bash -l                                           # reload PATH
```

Verify in **each shell** — both must print the same executable and a version
stamped `.windows.`:

```bash
type -a git
git --version        # expect: git version <x.y.z>.windows.<n>
```

Run once from **either shell** (`~/.gitconfig` is shared, so this configures
both):

```bash
git config --global http.sslbackend schannel
git config --global --unset-all credential.helper || true   # exit 5 = nothing configured
git config --global credential.helper manager
```

Certificate verification stays on throughout. `http.sslVerify=false` is never the
fix for this, and nothing in mat suggests it.

### Windows MSYS2: Telegram relay fails with `curl exit 60`

- Symptom: no Telegram messages arrive, and the relay log
  (`~/.local/state/my-ai-team/tg-relay.log`) repeats
  `getUpdates failed rc=60 (untrusted TLS certificate ...)`, retrying with a
  growing delay of up to 60 seconds.
- Cause: a corporate proxy intercepts TLS and re-signs `api.telegram.org` with
  its own root CA. Windows trusts that root, so Git for Windows' `curl`
  (Schannel) works, but when the relay runs under the MSYS2 shell, MSYS2's
  `curl` uses its own OpenSSL trust store, which does not contain it.
- Fix: add the proxy's root CA to MSYS2's trust anchors. Anchors survive
  `ca-certificates` package upgrades, but edits made directly to the bundle file
  do not. In PowerShell, export the root (replace `<Proxy Root CA>` with the
  issuer name shown by `openssl s_client -connect api.telegram.org:443`):

```powershell
$c = Get-ChildItem Cert:\LocalMachine\Root | Where-Object Subject -match '<Proxy Root CA>'
$c | ForEach-Object { "-----BEGIN CERTIFICATE-----`n" + [Convert]::ToBase64String($_.RawData, 'InsertLineBreaks') + "`n-----END CERTIFICATE-----" } |
    Set-Content C:\msys64\etc\pki\ca-trust\source\anchors\proxy-root.crt
```

Then, in the MSYS2 shell (adjust the path above if MSYS2 is not installed in
`C:\msys64`):

```bash
update-ca-trust
curl -sS -o /dev/null -w '%{http_code}\n' https://api.telegram.org/   # expect 302
```

The running relay picks up the new trust store on its next poll; you do not need
to restart it. Certificate verification stays on, so never disable it as a
workaround.

### Windows Git Bash: `cmp` installer prerequisite

`install.sh` needs `cmp` from the active shell. A Git for Windows `cmp.exe` does
not satisfy an MSYS2 shell if its directory is not on `PATH`; install the MSYS2
`diffutils` package there:

```bash
pacman -S diffutils
```

### tmux socket arbitration (Linux)

If tmux's socket file goes missing while its server keeps running — a crash that
skipped cleanup, or an `rm -rf /tmp` — the next `tmux new-session` can silently
fork a second, unreachable server at the same address, stranding the panes on
the original. On Linux, mat checks the resolved default socket before every
launch and, when it finds this data-loss state, tries to repair the original
server before refusing the launch. A refusal names the stale pid(s) and the
recovery: salvage anything needed from those panes, kill them, then relaunch. A
manually rebuilt session must keep its original name — relay routing keys off the
session name, not the pid. `mat doctor` surfaces the same classification.

### Optional tmux persistence

If a named `mat` server should survive a drop to zero sessions, opt in manually:

```bash
tmux -L mat set-option -g exit-empty off
```

This keeps the server alive without a resident session; run
`tmux -L mat kill-server` to reset it.

### Report a problem

`mat report` files a problem report about mat itself — no GitHub token, no
issue number to look up:

```bash
mat report --title "mat doctor flags jq as missing" --body-file notes.md
```

The title and the body are redacted before anything leaves the machine:

| What | Becomes |
| --- | --- |
| Your home directory as a path prefix | `~` |
| Any other absolute path | `<path>` |
| The host name and the fully qualified domain name | `<host>` |
| Your user name | `<user>` |
| Repository URLs, and the repository names of the checkout's remotes | `<repo>` |

A URL is replaced whole, so the user name and the token of a
credential-bearing remote (`https://user:token@host/owner/name.git`) never
reach the report — neither of them, nor the `.git` suffix. The redaction is
deliberately over-eager: a word that merely contains a path or a repository
name can be replaced too.

A path can hold spaces, and a path in quotes is bounded by its closing
quote. A path that is not in quotes has no end that the text can show, so the
rest of the line is redacted with it: write the path on its own line, or in
quotes, if the rest of the line matters to you.

One limitation: when neither the system nor Python can resolve a fully
qualified domain name for the host, there is no fully qualified name to
replace. The short host name is still redacted.

The body comes from `--body-file <path>`, from `--body-file -` (standard
input), from standard input when it is not a terminal, or from `$EDITOR`
otherwise. An empty body is refused — there would be nothing to report.

mat prints the exact redacted title and body, then asks:

```text
Send this report? [y/N]
```

Only `y` or `yes` files the report. There is no flag that skips the
confirmation, and when no terminal is attached nothing is sent at all. To see
the redacted report without sending it, run `mat report --dry-run`.

The report ends with the installed version and the operating system, so the
person reading it knows which release the problem came from. A licensed
install files the report through the licensed service; an unlicensed install
files it with `gh`, which needs access to the intake repository. Either way
the report is filed as one issue in a private SHUKE LABS repository — it is
not published anywhere else.

## Upgrading

```bash
mat upgrade [--list|--to <version>|--check|--force|--when-idle|--when-idle-unbounded|--override-locked|--no-service-restart|--verbose]
mat upgrade --check       # report installed vs. offered version; change nothing
mat upgrade               # fetch and install the official release for your license
mat upgrade --force       # reinstall even when already current
mat upgrade --list        # list the versions still available to your license
mat upgrade --to <ver>    # install that exact version instead
mat upgrade --verbose     # show the full installation trace
```

`mat upgrade` needs an activated machine (`mat activate <LICENSE_KEY>`, once per
host — `mat activate` takes a Polar key; a legacy LemonSqueezy key that is
already activated on this machine keeps upgrading, and a new activation of a
legacy key goes through support@shukelabs.com). It validates the license,
fetches a signed release tarball, and installs it in place over
`~/.local/share/my-ai-team/`; your configuration and agent homes are
untouched. Plain `mat` and every mode invocation never touch the network.

An upgrade prints very little by default: one line saying the installation
started, and one line naming the version you moved to. If a managed service
still has to be restarted before the new code takes effect, that is the only
other thing you see — one short block with the exact command to run. A service
the installer could not restart right now, because the host was busy, is
reported as deferred: it is applied automatically at the next quiet moment, and
nothing is asked of you. `mat upgrade --verbose` shows the full trace of the
same installation, stage by stage, with the paths it used.

Running agents keep the runtime they launched with, so upgrade between cycles.
After a successful upgrade,
stale managed Baton host services are refreshed and restarted when the host is
quiet. The turn check is strict: only an empty `mat agents --json` array or
rows whose status is exactly `standby` are idle; an unavailable or malformed
status is busy. Windows verifies that every running duo's role sessions and
pollers come back after the node restart, waiting up to two minutes
(`MAT_INSTALL_POLLER_VERIFY_WAIT_SECONDS`) for them; other Baton sessions are
listed in the output but do not fail the upgrade. Windows never rewrites a
running service's launcher in place: the
refreshed launcher is staged beside it while the service runs and replaces it
only after the node reports itself stopped, immediately before the restart. A
service left stale because the host is busy is not abandoned: the installer
arms a deferred converge job for it. The job re-checks the host periodically
for up to two hours (`MAT_INSTALL_DEFERRED_RESTART_WAIT_SECONDS`), and a
service is restarted only at a strictly idle tick. On Linux with systemd the
restart hands off only the Baton supervisor: live role sessions keep running
under the new daemon, and the upgrade verifies that exactly one new
supervisor is running, that its version matches the installed `baton
--version`, that every live session ID is back, and that duo pollers run. If
the old supervisor cannot be identified with certainty, nothing is stopped and
you get the exact manual command instead. A launchd service is restarted only
when it has no live role sessions. If the POSIX wait bound passes, the job re-checks the
endpoint: it leaves the service running and sends you one notification with
its exact manual restart command only when the endpoint remains live and
stale while turns are busy. A service refreshed during the wait, or no longer
running, is treated as fresh and the pending work retires without a notice.
Windows verifies its duo sessions and pollers at the quiet restart and, if the
wait bound passes with the host still busy, restarts
the Windows node service anyway while keeping session IDs intact. (The same
restart is also
available by hand on Windows:
`MAT_BATON_CONTROL_DIR='<control-dir>' mat baton service restart` stops
the service, publishes the staged launcher and starts it again.) If the service
does not report itself stopped, it is left running on its current launcher and
its sessions are untouched. To retire a Baton host service together with its
role sessions, run `mat baton service disable`: it tears the sessions down
first and unregisters the service only once nothing is left running. A plain
`systemctl --user stop` of the Baton unit stops only the supervisor and leaves
the role sessions running. This gate is host-global: an
open `explore`, `live`, or caucus session is also busy even when the stale
service itself has no role turn. Use `--when-idle` to wait for quiet before
that decision. `--no-service-restart` skips only the Baton service restarts —
the Telegram relay is still recovered by the same deferred job. On systemd and
OpenRC hosts also restart the Telegram relay
service so the daemon runs the code you just deployed.

To roll back, pick a version from `mat upgrade --list` and install it with
`mat upgrade --to <version>`; it uses the same verified in-place path, and how
far back the list reaches is bounded by the release store's retention. The list
includes [test builds](versioning.md#official-releases-and-test-builds) newer than
the official release. Plain `mat upgrade` always goes to the official release, so
it moves you off a version you picked by name.
If the installed version is the offered tag, or that tag plus a commit
suffix (`v3.63.0-1-gabc1234`), it already covers the release; `--force` replaces it
with the tarball.
Beyond what the list holds, unpack an earlier release tarball and run its
`./install.sh` again.
Before migrating a license to another machine, release this host's slot with
`mat license deactivate`.

On Windows, an in-place upgrade can hit files a running session still holds open.
`mat upgrade --when-idle` waits for running sessions to go quiet first (up to
five minutes; `--when-idle-unbounded` removes the ceiling). Before deciding,
the installer probes the agent status with a bounded timeout (one minute by
default, `MAT_INSTALL_IDLE_PROBE_TIMEOUT_SECONDS`); a probe that does not
answer in time counts as busy, so a loaded host is never interrupted. When
sessions are
busy, the installer leaves the resident relay running and upgrades files in
place. If the running relay could not be replaced with the installed files
before the install finishes, the same deferred converge job retries the
replacement (three attempts) and notifies you if it still could not. When
sessions are idle, the installer briefly stops the relay and
attempts an atomic directory swap. If the relay starts again during that
attempt, the installer waits briefly and retries; it falls back to the in-place
upgrade only if the swap still cannot complete. The relay is briefly unavailable
during this idle upgrade, which normally completes with the atomic swap. If a
critical file is still held, the install leaves a
resumable journal and reports what it could not replace, together with the
holder process names and PIDs when Windows can identify them (reported for the
held path set as a whole); when it cannot, the report says attribution is
unavailable. The report never stops any process. Retry when the host is idle, or
use `--override-locked` when the failure message suggests it and you deliberately
accept a mixed runtime. In an interactive terminal, the installer asks the
equivalent yes/no question; `--override-locked` accepts that decision without
prompting. The upgrade continues with files it can replace, while held files
remain from the previous release. The new version is recorded even though some
files are still old.

After accepting a mixed runtime, a plain `mat upgrade` reports that the host is
already on the latest version and does nothing. Once every `mat` session on the
host has exited, run `mat upgrade --force` to restore a single-version install
root.

See [Versioning policy](versioning.md) for what a version number means and the
upgrade/rollback contract.
