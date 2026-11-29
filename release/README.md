# ceulen-dsh — install bundle

A frozen, self-contained build of this checkout for another machine. No clone, no
`npm install`, no build step on the target: `lib/` is already compiled in the
tarball, and the package has **zero runtime dependencies** (every import is
`node:*`).

## One command

Already have this repo on the target? Install straight from the tarball:

```sh
dsh plugin --profile tui add file:/path/to/ceulen-dsh-<version>.tgz
```

Tarball reachable over HTTP(S) (object storage, a release asset, an internal
server)? Same command with the URL:

```sh
dsh plugin --profile tui add https://example.com/ceulen-dsh-<version>.tgz
```

Then restart the profile — plugin code does not hot-reload:

```sh
dsh --profile tui
```

Inside the session: `/ceulen` (bundle version + module status) and
`/ceulen-config` (settings). Both should list the mounted rows.

### Fresh machine

Install Node.js **24.9+** (Node 24 LTS recommended) and the pinned Harness first:

```sh
npm install -g @deepseek-ai/dsh@0.2.2-rc.5
dsh --version
```

`dsh` ships templates for `web`, `headless`, `acp`, and `sdk-minimal` — **not**
`tui`. A profile named `tui` created by `dsh plugin add` therefore gets the base
harness plus this bundle, but no TUI app. If the target has no TUI yet, use the
wrapper from this release folder, which adds `@deepseek-harness-tui/dsh-tui@0.20.2`
in the same command (keep `install.sh` beside the supplied tarball):

```sh
./install.sh --profile tui --with-tui
```

It refuses to run without `dsh` and Node `>=22.19`, and `--dry-run` prints the
exact `dsh plugin` invocation without touching anything.

With only a tarball, no wrapper is required:

```sh
dsh plugin --profile tui add @deepseek-harness-tui/dsh-tui@0.20.2 file:/absolute/path/to/ceulen-dsh-0.2.15.tgz
dsh --profile tui
```

Inside DSH, follow the first-run wizard (or run `/setup`), add your credentials
with `/provider`, and select a model with `/model` before sending prompts.
Then check `/ceulen` and `/ceulen doctor`. No credentials are included.
`ceulen-dsh` is also on npm: with registry access, `ceulen-dsh` in place of the
`file:` path installs the latest release, and no tarball is needed.

The pinned upstream TUI can emit `dsh-working-activity` peer warnings and
`tool-ralph` / `tool-subagent-list-agents` patch-entry warnings. The isolated
installation smoke test still reached the TUI launchpad; this does not verify
an authenticated model request. Use `/ceulen doctor` to check your installation.

## Requirements

| Requirement | Version | Why |
|---|---|---|
| Node.js | `>=24.9.0` for a fresh host | pinned DSH CLI requirement; the bundle alone supports `>=22.19`, dsh-tui `^22.19 \|\| >=24` |
| DSH CLI | `0.2.2-rc.5` | `engines.dsh` (single source in `package.json`); pin it: `npm install -g @deepseek-ai/dsh@0.2.2-rc.5` |
| Profile | any; `tui` is the supported one | bundle rows mount into the base composition |

Optional backends stay fail-open — install them only for the features you use:
`gh` (GitHub tools), `sg`/ast-grep (structural search), `rtk` (command rewriting),
Serena (MCP), Chrome/Chromium (`web_screenshot`, `web_pdf`, `web_interact` and the
browser half of `ux_audit`; set `CHROME_PATH` when it is not on `PATH`), a Munin
server, a Brave Search key (`web_search`), an OpenAI-compatible router, A2A peers.
`/web-status` shows what the web tools found on the machine; the main README
lists what each one does and needs.

## Verify the download

```sh
cd release && sha256sum -c SHA256SUMS
```

## What is inside

`lib/` (compiled modules + 104 themes + vendored Ceulen files), `skills/`
(20 skill packs), `scripts/` (TUI patches, sync/parity tooling),
`cordis.patch.yml` (34 composed rows), `parity.json`, `README.md`,
LICENSE/NOTICE. `devDependencies` are not needed at runtime and are not
installed. `node scripts/check-pack.mjs` asserts that the tarball holds these
and none of what stays on the development machine (`src/`, `test/`, `docs/`,
the personal agent-mode plugin): the list is `scripts/pack-contract.mjs`.

## Upgrade

```sh
dsh plugin --profile tui add file:/path/to/ceulen-dsh-<next>.tgz
dsh --profile tui
```

pnpm replaces the dependency, the plugin manager keeps the bundle registered,
and the profile keeps your settings (`$DSH_HOME/ceulen/settings.json`).

## Optional TUI patches

These preserve advisor notes, the context dashboard, tool names, plan mode
(including question cards that fit the screen under a todo band), per-model
effort, UI styles, the monthly usage countdown and side panels that open without
taking focus. They edit the *installed* dsh-tui copy and are reverted by every
dsh-tui upgrade. Re-apply all eight after upgrading:

```sh
for p in advisor context toolname plan effort style panel usage; do
  node "${DSH_HOME:-$HOME/.dsh}/profiles/tui/node_modules/ceulen-dsh/scripts/tui-$p-patch.mjs" apply || break
done
for p in advisor context toolname plan effort style panel usage; do
  node "${DSH_HOME:-$HOME/.dsh}/profiles/tui/node_modules/ceulen-dsh/scripts/tui-$p-patch.mjs" check || break
done
node "${DSH_HOME:-$HOME/.dsh}/profiles/tui/node_modules/ceulen-dsh/scripts/tui-question-fit-smoke.mjs"
```

The last line renders the plan-review and question cards headless and exits
non-zero when a control falls off screen (`check` only proves the edits exist).

`/ceulen doctor` reports `tui footer: … · advisor-block applied|stock …`, and each
script's `check` exits non-zero when its patch is missing. The footer patch was
deleted — dsh-tui 0.17.0+ renders plugin footer fields natively. Patches target
dsh-tui 0.20.2 (gates also accept 0.20.0/0.20.1); re-apply after every upgrade. Doctor reports the seven UI patches;
check the usage-cap patch separately with the script loop above.

Portable regression checks (Node.js, npm and `tar`; downloads the pinned stock
TUI 0.20.0/0.20.1/0.20.2 tarballs, or reuses npm's cache):

```sh
node --test scripts/tui-*-patch.test.mjs
```

## Uninstall

```sh
dsh plugin --profile tui remove ceulen-dsh
```

Settings and logs stay in `$DSH_HOME/ceulen/`; delete that directory to remove
them too.

## Cutting a new release

```sh
./release/build.sh   # npm run build + check-bundle + npm pack + SHA256SUMS
```

Tarballs are build output and are not committed (`release/.gitignore`); ship the
folder or upload the `.tgz` where the target can reach it.

## Update notice

At session start the bundle checks `https://registry.npmjs.org/ceulen-dsh/latest`
(24 h cache, `upstream.enabled` gates the network call) and adds
`bundle <version> available` to the status line when a newer release exists.
`/ceulen upgrade` prints the exact pair:

```sh
dsh plugin --profile <profile> add ceulen-dsh@<version>
dsh --profile <profile>          # restart — plugin code is not hot-reloaded
```

`/ceulen upgrade --apply` runs the first line for the profile the session booted
with and then asks for the restart. Keep the exact version: for about a day
after a release, pnpm resolves `ceulen-dsh@latest` and `update ceulen-dsh` to the
previous version.

`/ceulen update` reports both upstream Ceulen and this bundle; `/ceulen status`
shows the npm check result even when it is current.

## Publishing to npm

The package declares `publishConfig { access: public, tag: latest }`, so a
prerelease version becomes the default `latest` and `add ceulen-dsh` resolves it.

```sh
npm login            # this machine's token is currently rejected (401)
cd .. && npm publish # from the repo root, after ./release/build.sh
```

Before the publish, check the tarball the way a user will get it; after it,
check what the registry serves. Both exit non-zero on any wrong answer:

```sh
node scripts/smoke-install.mjs <version> --tarball release/ceulen-dsh-<version>.tgz
node scripts/smoke-install.mjs <version>   # once npm shows the version
```

## Publishing options

| Channel | Command for the user | Status |
|---|---|---|
| Local tarball | `dsh plugin add file:…` | works today, verified clean-room |
| HTTPS tarball | `dsh plugin add https://…` | works today, verified against a local HTTP server |
| npm registry | `dsh plugin add ceulen-dsh` | published since 0.2.10; `/ceulen update` and the startup check read its `stable` dist-tag |
| git URL | `dsh plugin add git+https://…` | **not supported**: `lib/` is gitignored and pnpm does not rebuild it on install |
