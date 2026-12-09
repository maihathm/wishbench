# Contributing

Thanks for helping. Wishbench is a small, experimental project built with AI-assisted development under human direction and review. It has not had an independent security audit yet (see [docs/security.md](docs/security.md)). Contributions of any kind are welcome: bug reports, docs, translations, plugins and code.

## AI-assisted contributions

AI-written pull requests are welcome. The person who opens the PR is responsible for it:

1. **You have read the diff.** Every line, not just the summary your agent wrote.
2. **You have run it.** The e2e suite passes, and you tried the change in a browser.
3. **You say how it was made** in the PR description (e.g. "written with Claude Code, reviewed and tested by me").
4. **Security-relevant changes** (paths, auth, agent permissions, share links, plugin sandbox, secrets) come with an e2e step that proves the protection works.

PRs that look unreviewed (unrelated changes, invented APIs, failing tests) will be closed without much discussion.

## Set up

```bash
git clone https://github.com/maihathm/wishbench
cd wishbench
cd research-hub && npm ci && npx playwright install chromium
```

Node.js 22, Linux. No build step: the browser loads `research-hub/public/app.js` as is.

## Run the end-to-end tests

The suite starts the Hub, the share service and ingest on ports 8796–8798 against a temporary copy of the data, with fake agent CLIs, and drives a real Chromium:

```bash
cd research-hub/tests && node e2e.mjs
```

It prints one line per step and ends with `N/N bước đạt` ("N/N steps passed") plus the screenshot folder. All steps must pass before a change is merged. `E2E_TMP`, `E2E_OUT` and `E2E_KEEP=1` control the temp dir, the screenshot dir and keeping the temp data.

The suite copies a few fixtures (a sample paper, `CLAUDE.md`, a sample artifact) from the workspace around the checkout when it runs from `<workspace>/apps`; in a standalone clone (and on CI) it uses `examples/workspace` and `research-hub/tests/fixtures/` instead. CI runs the same suite on every push and pull request (`.github/workflows/ci.yml`).

## Regenerate the README screenshots

```bash
node docs/screenshots/capture.mjs
```

It builds a throwaway workspace with invented demo data, starts the Hub on port 8801 with fake agents, and writes light and dark WebP images into `docs/screenshots/`. Never take README screenshots from a real workspace. Details: [docs/screenshots/README.md](docs/screenshots/README.md).

## Conventions

- **ES modules, no build step, few dependencies** (`express`, `multer`, `yaml`, `@anthropic-ai/sdk` in the Hub; share-service and ingest use Node built-ins only). Plugins must not add npm packages.
- **Files are the database**: read and write plain files in the workspace, write atomically (temp file + rename), never delete (move to `.trash/`).
- **UI strings are Vietnamese today.** Code comments are short and usually Vietnamese, explaining *why* rather than *what*. English comments are fine.
- Escape every string that comes from data before inserting it into HTML; keep the Hub CSP (`script-src 'self'`) working, so no inline scripts.
- Secrets go in `~/.config/mynas-hub/` (mode 600), never in the workspace, never in the browser.

## Translations

- **Docs**: `README.md` is the source. Translations live in `README.<lang>.md` (`vi`, `zh-CN`, `ja`, `ko`, `es`). Keep the same structure, images and the warning box; do not translate code, commands, file names or env vars. A new language: add the file and add it to the language switcher line in every README.
- **UI**: source strings are the Vietnamese text in `research-hub/public/app.js`, wrapped in `__("…")` (with `{0}`, `{1}` placeholders: `__("Đã thêm {0} tài khoản", [n])`). Dictionaries live in `research-hub/public/i18n/<lang>.json` and map each source string to its translation; a value can also be `{"one": "…", "other": "…"}` for plural forms. Lookup falls back to English, then to the source string. Server error messages are translated in the browser with the same dictionaries, so add them there too.
  - Fix a translation: edit the value in `<lang>.json`. Keep placeholders and HTML tags exactly as in the key.
  - New string in the code: wrap it in `__("…")`, add it to every dictionary, then run `node research-hub/tools/i18n-check.mjs` (missing keys, placeholder or tag mismatches; `--unused` lists keys no longer used).
  - New language: copy `en.json` to `<lang>.json`, translate the values, and add it to `LANGS` in `public/app.js` (code and native name, which feeds the language picker) and in `core/prefs.mjs`. Capture its screenshots with `node docs/screenshots/capture.mjs --lang=<lang>`.

## Features as plugins

Most features should be plugins, not core changes. Scaffold with `mynas plugin new <id>` (created in `<workspace>/plugins/_proposed/<id>/`), check with `mynas plugin check <id>`, and the owner reviews code and permissions and approves it on the Hub's *Tiện ích* (Extensions) page. See [docs/PLUGINS.md](docs/PLUGINS.md). Bundled example plugins live in `research-hub/plugins/`.

## Project layout

```
apps/
├── research-hub/          Hub web app (Express, no build step)
│   ├── server.js          API, auth, agent runner
│   ├── public/            UI (app.js, style.css, plugin-bridge.js)
│   ├── core/              shared by Hub, CLI, MCP: auth, secrets, API agent, search, plugins, usage, GPU, snapshots
│   ├── bin/               mynas.mjs (CLI), mynas-mcp.mjs (one-tool MCP server)
│   ├── plugin-host.mjs    sandboxed plugin process
│   ├── plugins/           bundled plugins (radar, _template)
│   └── tests/e2e.mjs      Playwright end-to-end suite
├── share-service/         public share links (no npm deps)
├── ingest/                pipeline ingest over HTTPS (no npm deps)
├── tools/                 fetch-file, agy-guard, claude-account, hub-user, research/ push/pull scripts
├── docs/                  guides, architecture, plugins, screenshots
├── docker/                Dockerfile + compose.yaml
└── examples/workspace/    minimal sample workspace
```

## License

Wishbench is licensed under [Apache-2.0](LICENSE). By opening a pull request you agree that your contribution is licensed under the same terms (Apache-2.0, section 5). Only submit code you have the right to share; for AI-written code, that means you reviewed it and it does not copy third-party code under an incompatible license.

## Reporting security issues

Privately, please: see [docs/security.md](docs/security.md#reporting-a-vulnerability).
