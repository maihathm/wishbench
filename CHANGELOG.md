# Changelog

All notable changes to Wishbench are recorded here.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses [Semantic Versioning](https://semver.org/spec/v2.0.0.html). Before 1.0, minor versions may contain breaking changes.

## [Unreleased]

## [0.3.0] - 2026-12-13

### Added
- The Overview now has a first-run checklist and a What's new panel. Background activity shows work in progress and recent outcomes.
- The demo starts a local share service so you can open shared artifacts from the sample workspace.
- Import citations from BibTeX, arXiv and DOI with duplicate previews, export BibTeX, full-text search across files and chats, wiki links, editor drafts and a trash browser.
- Add the `wishbench` CLI with `demo`, `doctor`, `backup` and `restore`, while forwarding workspace commands supported by `mynas`.
- Add chat file attachments, persistent attachment handling through queues, branches and handovers, and inline text for API agents.
- Add plugin pages, commands, localization, market downloads, exact provenance, updates and uninstall with retained data.
- Add daily AI digest schedules that collect ten bilingual items, validate the generated digest and optionally publish it to a GitHub Pages site.
- Add the `ai-pulse` market plugin for collecting papers, open-source projects and AI news.
- Add hunk-level agent undo, memory history with diffs, cost and quota views, scheduled tasks, branch and rewind, share-link comments and rehearsal runs.
- Add one-line Linux and native Windows installers, a light/dark control, command palette, keyboard shortcuts, responsive phone navigation, focus-trapped dialogs, toasts and accessibility improvements.
- Add CI coverage for unit, smoke, localization and native installer checks on Linux, macOS and Windows.

### Changed
- Search and backlinks share an index built in the background. Edits, moves and deletions update results without a Hub restart.
- Chat folds routine Codex CLI notices. Rehearse explains what it will do before you start. Chat fits narrower screens and the Hand over menu stays within reach on phones.
- The READMEs show current screenshots in each supported language. Keyboard users can skip to the main content, and screen readers announce status messages.
- Large BibTeX imports and exports reuse duplicate and citation-key lookups across the library.
- Load Overview, chat, activity and memory data progressively, refresh quota data in the background, and keep the interface responsive while switching pages.
- Cache and batch paper, file and search reads for large workspaces, and replay long chats without repeated scrolling.
- Show quota as the amount remaining, add Claude status-line and Antigravity usage meters, and keep cost and monthly API caps visible between provider calls.
- Make chat runs single-flight and recover interrupted runs after restart, while saving review state before a run stops counting as active.
- Improve the mobile chat layout, touch-keyboard behavior, activity and share-list folding, pagination, and long-list loading.
- Support Windows and macOS process, path, line-ending and case-only rename behavior, and make Docker Compose ports and the internal share URL configurable.
- Rewrite the plugin coding skills around requirements, stable IDs, previews, undo, migrations, boundary tests and explicit verification.
- Compress localization dictionaries and version static asset URLs for faster repeat visits.

### Fixed
- The file browser offers a way back when a folder is missing. Edit and retry, Memory, quota and reader controls follow the selected language.
- Simultaneous paper creation and edits preserve separate records and notes. Search highlights match the original characters in decomposed text.
- Citation import handles quoted fields, escaped delimiters and concatenated values. Replacing a file with one of the same size refreshes cached results.
- Spend totals use the local billing month, and daily usage charts keep their dates across daylight-saving changes.
- Large share-version diffs open in the Hub and on visitor pages. Plugin timeouts follow the selected language, and two-step setup keeps the manual key available when a QR code is too large.
- The Docker image runs the same `wishbench` commands as the native installer.
- Prevent uploads, restores, trash recovery, plugin updates and removals from overwriting existing paths, including duplicate and non-Latin names.
- Keep citation previews and paper creation safe when a lookup fails, returns no result or contains only duplicates, and fold accents consistently in Library search.
- Preserve member chat boundaries in search and backlinks, keep wiki targets inert until created, and make Markdown editor keyboard exit reliable.
- Keep attachments, queues, handovers, rehearsals, run interruption and transcript recovery consistent across reloads and restarts.
- Make share visitors follow their language preference, keep deleted files and plugin changes recoverable, and prevent stale pages from drawing after navigation.
- Fix Windows command lookup and path traversal handling, PDF checks, sparse searches, file listings and large-workspace caching.
- Prevent daily digests from producing a listed-but-missing page when publication crosses a UTC date boundary.

### Security
- Paper links accept HTTP and HTTPS web addresses on import and when opened from the library. The download tool and URL-reading hook use the same checks for private network addresses.
- Share links preserve view limits and revocations when requests overlap. Password checks reserve their slots while verification is in progress. Starting the Hub and share service together preserves the same signing key.
- Add two-step sign-in with one-time recovery codes, signed-in device revocation, a security log and a configuration check-up.
- Require approval of the exact reviewed plugin bytes, disable a plugin when its files or permissions change, and require confirmation before an agent starts without the explicit plugin permission.
- Restrict plugin network access to approved public destinations and reject private, loopback, reserved and Unix-socket destinations.
- Reject symlinks and hidden files in shared artifacts, expire cached ingest logins after password changes, and tighten browser content policies.
- Prevent Hub agents from committing, pushing or reaching the public repository by removing credentials, blocking repository commands and enforcing git hooks.

## [0.2.0] - 2026-12-09

### Quality of life
- **Chat message queue**: keep typing while an agent answers; Send becomes "Add to queue". Up to 20 queued messages per chat, saved with the chat (survive reloads and Hub restarts), editable and removable, sent one at a time after each successful run. Errors, Stop, quota and Hub restarts pause the queue (Resume / Clear bar); a handover moves the queue to the new chat, still paused.
- **Full conversation view**: read a whole chat as one document, with turn timestamps and agent/model labels, collapsed tool calls and file changes, a table of contents, search with next/previous, Copy as Markdown, Download `.md` and Print. Stays fast on long chats and fits phone screens.
- **Better Markdown in chat**: full Markdown rendering (tables, lists, headings), a Raw/MD toggle per message, a reader window with a table of contents, syntax-highlighted code blocks with copy and wrap, and an HTML viewer (sandboxed iframe) for HTML answers and files.
- **Pick agent, model and effort everywhere** AI is used (chat, tasks, handover, "Ask agent about this pipeline", plugin bridge). An empty chat can still switch agent; a chat with messages cannot.
- **Agent tasks board**: Full/Compact density, collapsible columns (remembered per browser), and an automatic layout that widens busy columns and shrinks empty ones.
- **Plugin coding skills**: choose how an agent writes a plugin (Standard, PDCA + contracts, Quick prototype), read the skill first, or customize your own copy in `skills/plugin/`.
- **Plugin market**: browse plugins pinned to exact commits and download one into Pending approval. Every market plugin is labeled **Untrusted** before and after approval, with a risk label for its permissions; nothing is enabled or updated automatically.
- `wishbench` works as an alias of the `mynas` CLI.

### Added
- GitHub Actions CI: `npm ci`, `node --check` on server and CLI scripts, the i18n dictionary check and the Playwright end-to-end suite.
- "Three core workflows" section and new roadmap items in every README.
- This changelog.

### Changed
- Demo and test data use a fictional SSM research topic instead of real research notes (`tools/research/status.example.json`, UI placeholders, e2e fixtures, `RESEARCH-SYNC.md` examples).
- READMEs, CONTRIBUTING and the security guide describe the project as experimental, built with AI-assisted development under human direction and review, with no independent security audit yet.

### Fixed
- Quick start: `git clone … && cd mynas` pointed at the wrong folder; the clone folder is `wishbench`.
- The e2e suite runs from a standalone clone (falls back to `examples/workspace` and a bundled sample artifact).
- Pages no longer throw when you navigate away while a chat or file is still loading.

## [0.1.0] - 2026-12-09

First public version.

### Added
- **Workspace as plain files**: paper library (one folder per paper with `meta.yaml`, `notes.md`, PDF and notebook photos), notes, blog drafts, file browser and Markdown editor with version history, conflict detection and `.trash/` instead of deletes.
- **Multi-agent chats**: Claude Code, Codex and Antigravity CLIs plus API models (Anthropic, any OpenAI-compatible endpoint, Ollama, LM Studio, vLLM) in one chat. Sessions resume, keep running when the browser disconnects, and can be handed over to another agent or account. Model and effort picker per chat, task and handover.
- **Agent task board with diff and undo**: every agent run is snapshotted before and after in a hidden git repo outside the workspace; review the diff per file, undo one file or the whole run, and undo refuses to overwrite later edits.
- **Built-in API agent** with five file tools (`list_dir`, `read_file`, `search`, `write_file`, `append_log`), limited write paths and no shell or network.
- **Shared memory with approval**: `memory/MEMORY.md` is an approved index every agent reads; agents only propose into `memory/_proposed/`, the owner approves in the UI, and approval records live outside the workspace.
- **Research pipelines**: dashboard for a remote pipeline that pushes `status.json`, `papers.json` and docs into `research/<name>/` (lanes, ideas, charts, questions, PDF drafts, paper–idea graph); HTTPS ingest service with scrypt-hashed accounts and push/pull scripts.
- **GPU page and quota ledger**: local GPUs and SSH hosts (utilization, VRAM, free GPUs, running jobs; read-only, fixed commands); Claude Code token use per 5-hour window and Codex rate-limit percentages, read from local logs.
- **Plugin system with sandbox**: agents write plugins into `plugins/_proposed/`, the owner reviews code and permissions; server code runs in a Node `--permission` child process and UI in a sandboxed iframe; changes after approval disable the plugin.
- **`mynas` CLI**: accent-insensitive search, papers, notes, pipeline context, rejected ideas, memory proposals, plugins, usage, GPU.
- **MCP server** with a single tool that calls the CLI, for agents without a shell.
- **Connections page**: installed agent CLIs and sign-in state, extra Claude and Codex accounts (token, `.credentials.json`, `auth.json`, bulk import), API providers with keys kept on the server.
- **Login and roles**: password login with a one-time setup code, owner and member roles, rate-limited sign-in, or Tailscale identity.
- **USER / DEV mode**: DEV lets agents work on the Wishbench code itself, turned on by the owner.
- **Share service**: token links with password, expiry, view limits, revocation, and editable links with version history and diff.
- **Docker** image and Compose file with Claude Code and Codex CLIs, example workspace, systemd and Tailscale recipes.
- **UI in 6 languages**: English, Tiếng Việt, 简体中文, 日本語, 한국어, Español; READMEs and screenshots per language.
- Appearance settings (theme, accent, density, background), command palette, activity log, mobile layout.
- Licensed under **Apache-2.0**.

[Unreleased]: https://github.com/maihathm/wishbench/compare/v0.3.0...HEAD
[0.3.0]: https://github.com/maihathm/wishbench/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/maihathm/wishbench/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/maihathm/wishbench/releases/tag/v0.1.0
