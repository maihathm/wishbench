# Help test Wishbench

Wishbench is young (0.3), built by one person with AI agents, and has only been used day to day on one Linux machine. The most useful thing you can do is install it somewhere new, use it for half an hour, and tell us what broke or confused you. A report that says "everything on this list worked on Windows 11" is useful too.

> [!IMPORTANT]
> Agents run commands as the user that runs Wishbench. Test in a VM, a spare machine, WSL2 or the Docker container, not on a laptop with your SSH keys or password manager.

## Install (5 minutes)

| System | Command |
|---|---|
| Linux (macOS: experimental) | `curl -fsSL https://raw.githubusercontent.com/maihathm/wishbench/main/install.sh \| bash` |
| Windows (PowerShell) | `irm https://raw.githubusercontent.com/maihathm/wishbench/main/install.ps1 \| iex` |
| Docker | add `-s -- --docker` after `bash` above; on Windows download `install.ps1` and run `./install.ps1 -Docker` |

Open `http://127.0.0.1:8787` and log in with the setup code the installer printed. Then run the installer a second time: it should update and restart without touching your data.

You don't need a paid agent. Without Claude Code, Codex or Antigravity you can still test the library, files, share links and phone layout, or add a local model (Ollama, LM Studio) under **Connections**.

## Checklist (25 minutes, pick what you like)

**Library**
- [ ] Add a paper from an arXiv link, open it, change its status and page, add a note.
- [ ] Search with Ctrl+K; filter by tag.

**Chat**
- [ ] Ask an agent to summarize the paper. Close the tab mid-answer and come back: it should still be running.
- [ ] Attach an image (paste with Ctrl+V) and a file (PDF or CSV, via the paperclip or drag and drop). The agent should see both, and the file should download from the message.
- [ ] Branch from an earlier message; rewind a turn; send a message as **Rehearse** and apply or discard its changes.
- [ ] Queue a second message while the agent is busy.
- [ ] Check the token total next to "Ready" and the cost under each reply.

**Agent tasks**
- [ ] After the agent edits a file, open the diff, undo one hunk, then undo the whole run.

**Quota**
- [ ] On the Overview, look at the quota card. With Claude Code, press **Turn on quota %**, send one message in Claude Code, and check that the 5-hour and 7-day meters appear. With Antigravity, sign in and check that `agy usage --json` numbers show up.

**Sharing**
- [ ] Share a Markdown note with a password and comments on. Open the link in a private window, comment, then resolve the comment in the Hub.

**Everywhere**
- [ ] Toggle light/dark with the button next to the Wishbench name.
- [ ] Switch the interface language (Settings → Appearance) and look for untranslated text or text that overflows.
- [ ] Open the Hub on your phone (through Tailscale or your LAN, see the README) and try the chat.

## Things we especially want to hear about

- Windows (native `install.ps1`) and macOS: anything at all. CI runs a smoke test there, but no one uses it daily yet.
- Agent CLIs installed in unusual ways (Volta, fnm, Scoop, Homebrew, a custom `CLAUDE_CONFIG_DIR`).
- Screens that are confusing on first use, or wording that sounds odd in your language.
- Anything slow with a large library (hundreds of papers) or a long chat.

## How to report

- **Bug**: [open a bug report](https://github.com/maihathm/wishbench/issues/new?template=bug_report.yml). One issue per problem, with a screenshot if it's visual.
- **It worked**: [send a test report](https://github.com/maihathm/wishbench/issues/new?template=test_report.yml) with the boxes you ticked.
- **Security** (reading files outside the workspace, getting around login, leaking a key, a share link showing more than it should): report privately through [GitHub security advisories](https://github.com/maihathm/wishbench/security/advisories/new). Please don't post these publicly.

Before pasting logs, remove tokens, API keys, setup codes and share passwords.

Thank you. Testers who want to be credited will be listed in the changelog of the release that fixes their report.
