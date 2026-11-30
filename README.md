# AlphaAI (AAi)

<p align="center">An AI coding agent for the terminal, desktop, and web — built on <a href="https://opencode.ai">OpenCode</a>.</p>

AAi keeps OpenCode's model catalog, **OpenCode Zen**, and **OpenCode Go** connectivity as its default provider
story. AvernicAi is an additional, optional OpenAI-compatible provider: it stays hidden until you give it a key,
so existing OpenCode accounts and models keep working exactly as before.

> This repository is a rebrand of OpenCode. Package names (`@opencode/*`), config files (`opencode.json`),
> config directories, and `OPENCODE_*` environment variables are intentionally unchanged so existing sessions,
> credentials, plugins, and updates keep working.

## Quick start (Windows)

Every workflow has a double-clickable batch file at the repository root:

| Script                | What it does                                                       |
| --------------------- | ------------------------------------------------------------------ |
| `install.bat`         | Install Bun dependencies for the workspace.                        |
| `dev.bat`             | Run the AAi CLI/TUI from source. Pass extra args, e.g. `dev.bat .` |
| `build.bat`           | Build a matching CLI, desktop app, and Windows installer.          |
| `run.bat`             | Launch the built AAi desktop app.                                  |
| `build-desktop.bat`   | Run the complete desktop and installer build.                      |
| `package-desktop.bat` | Rebuild everything and package a fresh Windows installer.          |
| `build-cli.bat`       | Build the portable CLI/TUI and its Windows setup executable.        |
| `run-cli.bat`         | Run the built CLI/TUI. Pass a directory or CLI arguments.          |
| `desktop.bat`         | Run the desktop app in development mode.                           |
| `web.bat`             | Run the web app in development mode.                               |
| `check.bat`           | Run lint and type checking across the workspace.                   |
| `sync.bat`            | Merge upstream OpenCode and verify the AAi rebrand.                |

Install the Bun version listed in `package.json` (currently 1.4.4), Node.js 24 or newer, and Git, then double-click `build.bat`.
The scripts find both native and npm-installed Bun. They install the locked dependencies, build the CLI
and its embedded web UI from this checkout, bundle the desktop renderer and all built-in extensions,
and create the Windows installer. They never substitute a downloaded OpenCode server for your AAi build.

Both AAi Dev and AAi Windows x64 installers require the Jarvis Prime voice files. On a clean build machine, set
`AAI_JARVIS_VOICE_ASSETS` to a directory containing `jarvis-voice.exe`, `kokoro-v1.0.int8.onnx`,
`voices-v1.0.bin`, `jarvis-prime.npy`, `LICENSE`, and `NOTICE`. Use the portable x64 sidecar from
the Jarvis worktree and the weights and notices from the pinned [Jarvis LVM model package](https://huggingface.co/broduer/Jarvis/tree/9f93cee11e4b2420b13f80858be1ebb14274490c).
The build verifies these files and stages them under `packages/desktop/resources/jarvis-voice` for later builds.
Packaging fails if the voice files are missing or invalid.
`desktop.bat` also stages them when `AAI_JARVIS_VOICE_ASSETS` is set.
The installed app synthesizes speech locally. The sphere in the session header toggles voice playback.
On other platforms, Jarvis chat and delegation work without local speech.

Jarvis is the default Build agent. It delegates to Explore, General, and configured subagents the current session
can access. Each worker runs in its own session and returns its findings to Jarvis. Configure additional workers
as `mode: "subagent"` in `opencode.json`; their tools and permissions remain under your control.

Outputs:

- Run `artifacts\AAi-Setup-x64.exe` (or `-arm64.exe`) to install the desktop app.
- Run `artifacts\AAi-CLI-<version>-Setup-x64.exe` (or `-arm64.exe`) to install the CLI for your account. After setup, open a new terminal and run `aai --version`.
- `packages\desktop\dist\win-unpacked\AAi Dev.exe`: runnable desktop app; keep its adjacent files together.
- `artifacts\aai.exe`: standalone CLI/TUI, including the embedded web app.

`run.bat` launches the desktop. `run-cli.bat` launches the terminal UI. The default channel is `dev`,
with AAi Dev branding and automatic updates disabled. Set `OPENCODE_CHANNEL=prod` before building for
the existing AAi production identity, or `beta` for AAi Beta. Themes, providers, credentials, protocols,
and OpenCode integrations retain their existing behavior. The IDE is under **View → Open IDE** or
**Ctrl/Cmd+Shift+I**; backgrounds are under **Settings → AAi backgrounds**.

Fresh profiles start in **dark mode with Avernic Ember**. Existing saved appearance choices remain available;
**Restore Avernic Ember** resets the background, and **No artwork** removes it.

Use **`/browse <task>`** for web research and website interaction. The built-in browser skill is available to
tool-capable models whenever a desktop browser is attached, including during tasks started without a slash command.
Use **`/control-mouse <task>`** for Windows applications and games. Its bundled skill and `computer` tool provide
window discovery, screenshots, mouse movement/clicks/drags, scrolling, literal Unicode typing, and short key holds.
Input targets the server machine's interactive desktop and follows AAi's existing permissions. AAi Stop, physical
Escape, or moving the pointer to the primary screen's top-left corner stops input. Keys and buttons are released
after bounded actions. Vision is needed to interpret screenshots; protected/elevated apps and some games reject
synthetic input. Browser accessibility tools remain available to text-only models.

**Settings → Providers → Vyce Code** includes **Sign in with Vyce Code** as its first login method, with API-key
and environment-variable alternatives. Browser approval creates a separate AAi device identity; device keys stay
in the existing credential store, and signed requests go only to `www.vyce-code.com`. Models are discovered after
connection. Existing providers and accounts are unchanged.

If Vyce's model-list route is unavailable, AAi uses the model IDs advertised by its public status endpoint.
Listing a model does not guarantee that Vyce currently serves it. Vyce can accept browser sign-in while rejecting
inference from an unsupported client build (`unsupported_build`); that restriction requires supported API access
or approval from Vyce and is not fixed by reconnecting the same account.

**Settings → Appearance** includes AAi Obsidian, AAi Tidal and AAi Nebula, each with dark and light variants.
Matching SVG artwork is available in **AAi backgrounds**, alongside refreshed Aurora, Ember and Blueprint designs.
Artwork and interface colors can be chosen independently. New profiles still start with Avernic Ember and dark mode.

**Settings → Appearance → Theme editor** lets you edit eleven palette colors independently for light and dark
mode, preview changes, save personal themes, and import or export palette JSON. Cancel restores your saved theme;
built-in themes remain available when you delete a personal theme.

**Settings → Providers → OpenAI API Compatibility** connects additional endpoints with independent names,
credentials and model lists. Choose Chat Completions or Responses API, enter the API base URL (including `/v1`
when required), and add exact model IDs. Local endpoints can use **no authentication**. API keys are stored
separately from endpoint configuration. Editing or removing an endpoint preserves other providers.

**Settings → Developer tools** brings provider/model counts, MCP readiness and discovered skills together.
Refresh the selected server's catalogs, retry failed MCP connections, or jump directly to their settings.
**Copy diagnostic summary** copies counts and statuses with the AAi version; it excludes credentials, endpoints,
file paths, connection names and conversation content.

**Settings → Extensions → MCPs** adds, edits and removes global MCP server configurations through a form.
Choose a local executable with one argument per line, or a remote HTTP/SSE URL. Environment variables, headers,
startup timeout, OAuth and Code Mode are configurable. Existing status, sign-in and connection controls remain.
For quick setup, choose **Paste configuration**, paste a standard `mcpServers` block or AAi `mcp.servers` block,
review the entries and add them together. A single server entry can use the optional name field. Imported
servers stay disabled until enabled. Project overrides and other servers' settings remain intact.

**Settings → AAi Library → Plugins** searches community extensions from npm. Review the exact version, publisher,
license, dependencies and declared server/desktop/terminal entry points before installation. Explicit trust approval
is required, and installations are pinned to the reviewed version on the desktop's own local server. Save packages
for later, enable/disable or remove library-managed entries, and open Extensions to inspect real activation/errors.
The library preserves JSONC comments, unrelated configuration and other plugins' options. Community listings are
not a compatibility or publisher-trust guarantee. Removing an entry does not purge the shared package cache.

**AAi Library → Developer prompts** includes six starter workflows for review, debugging, regression tests, releases,
onboarding and feature planning. Create/edit/delete personal prompts, search the collection, and import/export
versioned prompt JSON. In a session, use **/prompts** or **Open developer prompt library** in the command palette
to insert a prompt alongside the existing draft. Nothing is submitted automatically. Prompt exports contain only
your personal templates, not provider credentials, configuration or chat history.

**Settings → AAi Library → Skills** searches SkillMD out of the box. Preview instructions and bundled file names before
installing; licenses, scripts and reference files are preserved, and downloading never runs those scripts. The
Installed tab enables or disables library-managed skills without deleting their files; confirmed uninstall removes
only that skill's managed files. Installation targets the
local server's global `skills` directory; remote-server installation is not offered by this desktop explorer.
Add more sources under Catalogs: either a SkillMD-compatible API base URL or a JSON index such as:

```json
{
  "items": [
    {
      "slug": "my-team/review",
      "title": "Team review",
      "description": "Review with our team's conventions",
      "raw_url": "https://example.com/review/SKILL.md",
      "bundle_url": "https://example.com/review.zip",
      "files": [{ "path": "references/checklist.md" }]
    }
  ]
}
```

`bundle_url` and `files` are optional; bundles use ZIP and contain a `SKILL.md` plus their resources in one skill
directory. HTTPS catalogs and local HTTP catalogs are supported. Removing a catalog keeps its installed skills.

**Settings → Context configuration** saves custom instructions and project background. Enable them beside
the prompt with the **Context** switch, or open the same controls with the **Context** button. Saved context
is added to normal prompts as a user note; shell commands, slash commands, and project rules keep their
existing behavior. The page also configures automatic compaction, reserved context tokens, and recent-history
tokens for the selected server. Blank budgets and **Restore compaction defaults** use OpenCode's defaults.
The selected model still determines the maximum context window.

Build errors return a nonzero exit code and remain visible for double-click launches. Set `AAI_NO_PAUSE=1`
when running the scripts in automation. Arguments to dev/run scripts are forwarded unchanged.
Set `OPENCODE_DESKTOP_DISABLE_PROTOCOL_REGISTRATION=1` when launching an isolated verification instance
to leave the installed OpenCode URL handler untouched. Normal launches keep the existing registration behavior.

Manual equivalents:

```bash
bun install
bun run dev                # CLI/TUI from source
bun run script/windows.ts build
bun run script/windows.ts run
bun run dev:desktop
bun run dev:web
bun run check
```

## Connecting to OpenCode

AAi loads the models.dev catalog used by OpenCode. Public OpenCode free models appear without an API key when available.
Sign in to use paid Console models or connect OpenCode Go with an active subscription.

```bash
aai auth login   # choose OpenCode / OpenCode Go
aai models       # list what is available
```

The `aai` command is an alias for the built-in `opencode` binary command, so either name works.

For other providers, open **Settings → Providers** and look for **LLM API presets**. Use the setup method shown for the provider:
some accept anonymous requests, while others require a free account or API key. Model access, region limits, and quotas
are set by each provider. If OpenCode free models are missing, check that `OPENCODE_DISABLE_FREE_MODELS` is not set to
`1` or `true` on the server and that your organization allows free models.

## OmniRoute gateway

Start or deploy [OmniRoute](https://github.com/cheaper-inference/OmniRoute#quick-start) and configure its provider accounts and routing combos in its dashboard. In AAi, open **Settings → Providers**, find **OmniRoute** under **Popular**, and click **Connect**. Enter the gateway URL and API key. The default is `http://127.0.0.1:20128/v1` on the AAi server's machine. For a remote gateway, use HTTPS.

Chat and coding models, including any `auto` route and custom combos visible to the key, appear in the model picker. Image and embedding models are exposed through the existing model APIs. OmniRoute handles quotas, fallback, and upstream provider credentials on its side. Manage those settings in the OmniRoute dashboard.

For CLI or unattended use, set `OMNIROUTE_API_KEY` on the AAi server process and optionally set `OMNIROUTE_BASE_URL`. Run `aai models` to list models. OmniRoute's entries start with `omniroute/`.

## Devin cloud workspace

Open **AI workspaces → Devin → Bots** or **Settings → Devin → Bots** to use Devin's cloud dashboard. Sign in with your Devin account to create and manage Bots, schedules, and connected tools available under your plan and organization permissions.

**Automations**, **Security**, and **Wiki** open the corresponding official Devin pages. They share the Devin sign-in inside AAi. If your identity provider does not support signing in from an embedded browser, choose **Open in browser** on the tab to use it there instead.

**Sign in to Devin CLI** opens the installed CLI's official browser login. **API & CLI** still supports the separate Devin v3 personal access token or service user key for API requests.

Use **Plans & usage** to check your account's allowance. For Free-only work, choose **Copy prompt and open Devin**, paste the task and select **Free** in Devin's agent picker if your account offers it. The API supports a per-session ACU cap and uses your organization's billing. Its documented session modes do not include a Free-only switch. [Devin plans and limits](https://docs.devin.ai/admin/billing/self-serve)

**API & CLI → Cloud VM** can resume a session, open its SSH shell, or forward a VM port through the official Devin CLI. Models with tool calling can use `devin_cloud` to delegate development tasks with an explicit ACU cap and follow the resulting session. Use the signed-in Bots dashboard to create and manage Bots. [Devin VM access](https://docs.devin.ai/cli/ssh)

From a terminal, use `aai devin bots` to open the dashboard, `aai devin login` to launch the official login, or `aai devin session devin-…` to resume a Cloud session ID from a Bot's activity using the installed Devin CLI.

## Optional: AvernicAi provider

AvernicAi is registered as an OpenAI-compatible provider at `https://api.avernic.ai/v1`. It is **disabled by
default** and only appears once a credential exists.

### Enable with an environment variable

```powershell
setx AVERNICAI_API_KEY "your-key"
```

```bash
export AVERNICAI_API_KEY="your-key"
```

Restart AAi. AAi discovers the account's models from `GET /v1/models` and adds them to the model picker.

Optional overrides:

| Variable             | Purpose                                                          |
| -------------------- | ---------------------------------------------------------------- |
| `AVERNICAI_API_KEY`  | API key (also accepts `AVERNIC_AI_API_KEY`).                     |
| `AVERNICAI_BASE_URL` | Override the API base URL (default `https://api.avernic.ai/v1`). |

### Enable interactively

```bash
aai auth login   # choose AvernicAi, then paste the key
```

### Configure manually

If model discovery is unavailable, or you want explicit model metadata, add the provider to `opencode.json`:

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "providers": {
    "avernicai": {
      "name": "AvernicAi",
      "env": ["AVERNICAI_API_KEY"],
      "package": "@opencode/ai/providers/openai-compatible",
      "settings": {
        "baseURL": "https://api.avernic.ai/v1",
        "provider": "avernicai",
      },
      "models": {
        "avernic-1": {
          "name": "Avernic 1",
          "capabilities": { "tools": true, "input": ["text"], "output": ["text"] },
          "limit": { "context": 128000, "output": 16384 },
        },
      },
    },
  },
}
```

Per-model `capabilities`, `limit`, and `options` follow the normal OpenCode provider configuration rules.

## Repository layout

| Path               | Contents                                          |
| ------------------ | ------------------------------------------------- |
| `packages/cli`     | CLI entrypoint, commands, and standalone builds.  |
| `packages/tui`     | Terminal UI.                                      |
| `packages/core`    | Sessions, providers, tools, and runtime services. |
| `packages/desktop` | Electron desktop application.                     |
| `packages/app`     | Shared web/desktop renderer.                      |
| `packages/server`  | HTTP API and background service.                  |
| `packages/schema`  | Shared wire and storage contracts.                |

## Staying up to date with OpenCode

Fork-level history, brand rules, and environment notes live in [AAI_CHANGELOG.md](AAI_CHANGELOG.md).

AlphaAI tracks OpenCode's `dev` and `production` branches. `sync.bat` (or `bun run sync:upstream`) defaults to `dev`:

```bash
bun run sync:upstream               # fetch, merge, install changed dependencies, run checks
bun run sync:upstream --dry-run     # show what would come in; change nothing
bun run sync:upstream --audit-only  # verify AAi customizations in the current checkout; change nothing
bun run sync:upstream --no-check    # merge, audit, and install, but skip the checks
bun run sync:upstream --no-install  # merge without installing
bun run sync:upstream --branch=production # merge upstream/production from the local production branch
```

The script:

- refuses to run on a dirty worktree or a branch other than the selected target;
- records the starting commit in `pre-upstream-dev` or `pre-upstream-production`;
- merges with `--no-ff`, so published history is never rewritten;
- verifies the AAi brand surface (desktop app names, renderer title, `aai` alias, AvernicAi provider registration) and fails when a merge drops any of it;
- lists `OpenCode` names that upstream adds to client code. Product names and identifiers such as `OpenCode Go`, `OpenCode Console`, `opencode pair` and `OPENCODE_*` variables are kept on purpose so OpenCode keeps working out of the box;
- reinstalls changed dependencies, regenerates the client when the API changes, then runs `bun run check`.

When upstream and the fork touch the same file, the merge stops before committing: resolve the files it lists and
commit, or run `git merge --abort`. The script never pushes. Promote fork changes from `dev` separately when
preparing a production release; an upstream sync does not promote them.

## Contributing

- Use conventional commit messages: `type(scope): summary` (for example `feat(core): add AvernicAi provider`).
- Run `check.bat` (or `bun run check`) before opening a pull request.
- See `AGENTS.md` for repository-specific engineering rules and `.opencode/skills` for testing guides.

## License

MIT. AAi is based on OpenCode; see [LICENSE](LICENSE).
