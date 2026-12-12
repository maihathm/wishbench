<div align="center">

<img src="docs/assets/logo.svg" width="88" height="88" alt="Wishbench ロゴ">

# Wishbench

**アイデアと少しのクォータがあれば、エージェントが理想のワークスペースを作ります。**<br>
**エージェントは持ち込み、データは手元に、変更はすべてレビュー。**<br>
Wishbench は、Claude Code、Codex、Antigravity とあらゆる LLM API（Anthropic、OpenAI 互換、Ollama）のためのセルフホスト型 Web ワークスペースです。ノート、論文、下書きは自分のマシン上のプレーンな Markdown ファイルのまま。エージェントがそれを読んで編集し、その変更はすべてレビューして元に戻せます。研究ノートと論文ライブラリ、コーディングエージェントの共同作業場、執筆の下書き場所として使えます。Node.js のプロセス 1 つで動き、ビルドもクラウドアカウントも不要です。

[![License: Apache-2.0](https://img.shields.io/badge/license-Apache--2.0-blue)](LICENSE)
[![CI](https://github.com/maihathm/wishbench/actions/workflows/ci.yml/badge.svg)](https://github.com/maihathm/wishbench/actions/workflows/ci.yml)
[![Node 22](https://img.shields.io/badge/node-22-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![Docker](https://img.shields.io/badge/docker-compose-2496ED?logo=docker&logoColor=white)](docker/README.md)
[![PRs welcome](https://img.shields.io/badge/PRs-welcome-brightgreen)](CONTRIBUTING.md)
[![Status: experimental](https://img.shields.io/badge/status-experimental-orange)](#disclaimer)
[![Security audit: pending](https://img.shields.io/badge/security%20audit-pending-lightgrey)](docs/security.md)
[![GitHub stars](https://img.shields.io/github/stars/maihathm/wishbench?style=social)](https://github.com/maihathm/wishbench/stargazers)

[English](README.md) | [Tiếng Việt](README.vi.md) | [简体中文](README.zh-CN.md) | **日本語** | [한국어](README.ko.md) | [Español](README.es.md)

</div>

<a id="disclaimer"></a>

> [!WARNING]
> **実験的なソフトウェアです。** Wishbench は人間の指示とレビューのもと、AI 支援で開発されています。**独立したセキュリティ監査はまだ受けていません。**
> エージェントのツール制限やガードフックは本物のサンドボックスではありません。CLI エージェントはあなたの OS ユーザーの権限で動きます。Wishbench は機密ファイル（Claude の `.credentials.json`、Codex の `auth.json`、API キー、SSH 経由の GPU ホスト）を扱うため、自分で管理するマシンで動かし、先に [SECURITY](docs/security.md) を読んでください。
> 本ソフトウェアは**「現状のまま」（AS IS）**提供され、いかなる保証も、責任も、サポートの約束もありません。
> データ、API の費用、接続したエージェントの行動については、利用者自身が責任を負います。

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/ja/overview-dark.webp">
    <img src="docs/screenshots/ja/overview-light.webp" alt="Wishbench の概要画面に表示されたエージェントへの依頼の下書き、研究上の質問、レビュー待ちの作業" width="900">
  </picture>
  <br><sub>デモデータでの概要ページ。UI は English、Tiếng Việt、简体中文、日本語、한국어、Español に対応しています。</sub>
</p>

## 3 つの主なワークフロー

**研究。** エージェントが論文とノートを読み、`notes.md` に日付付きのエントリを追記し、結果をプレーンファイルとしてワークスペースに保存します。別のサーバー上のパイプラインは状態、アイデア、ドキュメントを `research/<名前>/` にプッシュし、Hub はそれをダッシュボードとして表示します。`mynas context` / `mynas rejected` は、エージェントが新しい方向を提案する前に、失敗済みのアイデアも含めたパイプラインの要約を渡します。

**エージェントのワークスペース。** Claude Code、Codex、Antigravity、API モデルが 1 つのワークスペースで同じルールに従って作業します。チャットは別のエージェントやアカウントに引き継げます（たとえばクォータが尽きたとき）。実行ごとにスナップショットが取られ、diff をレビューしてファイル単位または実行全体を元に戻せます。

**リモート計算資源。** GPU ページはローカルと SSH ホストの GPU を一覧表示します：使用率、空き VRAM、実行中のジョブ（ユーザー、PID、実行時間）。読み取り専用です。学習パイプラインは HTTPS（ingest）または rsync で結果をワークスペースに戻し、同じ経路で質問へのあなたの回答を受け取ります。

## なぜ Wishbench？

- **ファイルがデータベース。** ノート、論文、メモリ、結果はすべて 1 つのフォルダー内の Markdown、YAML、JSON、PDF です。`git`、`rsync`、`grep`、お使いのエディターがそのまま使えます。DB サーバーは不要です。
- **どのエージェントでも。** Claude Code、Codex、Antigravity の CLI、または任意の API モデル（Anthropic、OpenAI、OpenRouter、Ollama、LM Studio、vLLM など）が、同じファイルに同じルール（`CLAUDE.md` / `AGENTS.md`）で取り組みます。エージェントを替えても何も失いません。
- **レビューしてから残す。** エージェントの実行ごとに前後のスナップショットを取ります。ファイルごとに diff を確認し、1 ファイルまたは実行全体を元に戻せます。
- **エージェントは提案、承認はあなた。** 長く残るもの（メモリ、プラグイン）は `_proposed/` フォルダーに入り、Web UI であなたが承認します。承認記録はワークスペースの外にあり、エージェントは書き込めません。
- **自分のマシンで動く。** Node.js プロセス 1 つ、ビルド不要、クラウドアカウント不要。Tailscale や自前のリバースプロキシ経由でアクセスします。

## 誰のため？

| あなたが… | 得られるもの… |
|---|---|
| **学生・研究者** | 論文ライブラリ（論文ごとのフォルダー、ページ単位のノート、手書きノートの写真、PDF）、リモート実験パイプラインのダッシュボード、回答前にあなたのノートを読むエージェント。 |
| **開発者** | 前後 diff とファイル単位の取り消しができるエージェントのタスクボード、`mynas` CLI、ツール 1 つの MCP サーバー、サンドボックス化されたプラグイン、ビルド不要のコードベース。 |
| **ライター・ブロガー** | `blog/_drafts/` の下書きとプレーンな Markdown のノート。エージェントは下書きや推敲を手伝いますが、何も公開しません。オプションで、毎日の AI ダイジェスト（論文・リポジトリ・ニュース 10 件をベトナム語と英語で要約）を Hub がチェックして GitHub Pages サイトに公開します。 |
| **ホームラボ・セルフホスト派** | Docker Compose、systemd ユニット、Tailscale Serve/Funnel のレシピ、ローカルと SSH ホストの GPU ページ、エージェント契約のクォータ台帳。 |
| **小さなチーム** | オーナー（owner）とメンバー（member）のロールを持つパスワードログイン、共有ワークスペース、外部向けのパスワードと有効期限付きトークン共有リンク。 |

## 機能

<table>
<tr>
<td width="50%" valign="top">

**論文とノートのライブラリ**<br>
論文ごとに 1 フォルダー（`meta.yaml`、`notes.md`、`paper.pdf`、`photos/`）。状態・タグ・テキストで絞り込み、ページ単位のノート、読書の進捗、スター。

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/ja/library-dark.webp"><img src="docs/screenshots/ja/library-light.webp" alt="BibTeX の引用情報を取り込む前のライブラリ画面"></picture>
</td>
<td width="50%" valign="top">

**どのエージェントともチャット**<br>
CLI エージェントと API モデルを同じチャットで。セッションは再開でき、ブラウザーが切断されても実行を続け、クォータが尽きたら別のエージェントやアカウントへ**引き継げ**ます。

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/ja/chat-dark.webp"><img src="docs/screenshots/ja/chat-light.webp" alt="S4 と Mamba を比較したチャットと、使用トークン数・推定費用"></picture>
</td>
</tr>
<tr>
<td valign="top">

**diff と取り消しのあるタスクボード**<br>
各実行はワークスペース外の隠し git リポジトリにスナップショットされます。diff を確認し、1 ファイルまたは実行全体を取り消せます。その後にあなたが編集していれば、取り消しは上書きを拒否します。

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/ja/task-diff-dark.webp"><img src="docs/screenshots/ja/task-diff-light.webp" alt="輪読計画に系列長 4K の比較を追加したタスクの差分"></picture>
</td>
<td valign="top">

**研究パイプラインのダッシュボード**<br>
リモートのパイプライン（GPU サーバーなど）が `status.json`、`papers.json`、ドキュメントを送り、Hub がレーン、アイデア、グラフ、あなたへの質問を表示します。[RESEARCH-SYNC](research-hub/RESEARCH-SYNC.md) を参照。

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/ja/research-dark.webp"><img src="docs/screenshots/ja/research-light.webp" alt="研究ダッシュボード"></picture>
</td>
</tr>
<tr>
<td valign="top">

**ファイル、エディター、履歴**<br>
閲覧、アップロード、名前変更、プレビュー付きの Markdown 編集。旧版を保持し、競合する書き込みを検出し、何も削除しません。不要なファイルは `.trash/` へ。

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/ja/files-dark.webp"><img src="docs/screenshots/ja/files-light.webp" alt="輪読計画の Markdown とプレビューを並べた編集画面"></picture>
</td>
<td valign="top">

**共有メモリ**<br>
`memory/MEMORY.md` は承認済みのインデックスで、すべてのエージェントがセッション開始時に読みます。エージェントは `memory/_proposed/` に提案するだけです。

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/ja/memory-dark.webp"><img src="docs/screenshots/ja/memory-light.webp" alt="メモリ"></picture>
</td>
</tr>
<tr>
<td valign="top">

**GPU ページとクォータ台帳**<br>
ローカル GPU と SSH ホスト：空き GPU、VRAM、実行中のジョブ（読み取り専用、固定コマンド）。エージェントのクォータは残量で表示します：Claude Code の 5 時間ウィンドウごとのトークン量（ステータスラインがあれば残り %）、Codex の 5 時間・週ごとの残り %、Antigravity は `agy usage` から。

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/ja/gpu-dark.webp"><img src="docs/screenshots/ja/gpu-light.webp" alt="GPU ページ"></picture>
</td>
<td valign="top">

**レビューとサンドボックス付きプラグイン**<br>
エージェントは `plugins/_proposed/` にプラグインを書き、あなたがコードと権限を読んで承認します。サーバーコードは Node `--permission` の子プロセス、UI はサンドボックス iframe で動きます。[ガイド](docs/PLUGINS.md)。

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/ja/plugins-dark.webp"><img src="docs/screenshots/ja/plugins-light.webp" alt="輪読リストのプラグインを審査する画面。要求権限、ソースファイル、SHA-256 を表示"></picture>
</td>
</tr>
<tr>
<td valign="top">

**あらゆるエージェント・API に接続**<br>
どの CLI がインストール・ログイン済みかを確認し、Claude と Codex の追加アカウント（`claude setup-token`、または複数の認証ファイルをまとめてドロップ）や API プロバイダー（Anthropic、任意の OpenAI 互換エンドポイント）を追加。チャットごとにモデルを選べます。キーはサーバーに残ります。

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/ja/connections-dark.webp"><img src="docs/screenshots/ja/connections-light.webp" alt="完了した 2 回の実行のトークン数と推定費用を表示する接続画面"></picture>
</td>
<td valign="top">

**ログインとロール**<br>
パスワードログイン（最初のオーナーはワンタイムのセットアップコードが必要）、オーナー/メンバーのロール、ログイン試行の制限。Tailscale の ID も利用できます。

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/ja/login-dark.webp"><img src="docs/screenshots/ja/login-light.webp" alt="Login"></picture>
</td>
</tr>
</table>

<details>
<summary><b>その他の機能</b></summary>

- **接続ページ**：どのエージェント CLI がインストール済みか、バージョン、ログイン状態を表示。Claude の追加アカウント（`claude setup-token` または `.credentials.json`）と Codex アカウント（`auth.json`、それぞれ専用の `CODEX_HOME`）を一括インポートとセットアップガイド付きで追加でき、API プロバイダー（Anthropic、任意の OpenAI 互換エンドポイント）も追加できます。キーはサーバーに残ります。
- **モデル選択**：チャット、タスク、引き継ぎごとにモデル（CLI が対応していれば effort も）を選択。各回答とタスクカードに表示されます。
- **外観**：ユーザーごとのテーマ、アクセントカラー、密度、背景（プリセットのグラデーションまたは自分の画像。文字が読みやすいよう暗さとぼかしを調整）。
- **組み込み API エージェント**：API モデル向けに、Hub が 5 つのツール（`list_dir`、`read_file`、`search`、`write_file`、`append_log`）を持つ独自のエージェントループを実行します。書き込みは `notes/`、`blog/`、`cv/`、`inbox/`、`shares/`、`views/`、`papers/<slug>/`（論文ノートは追記のみ）に限られます。シェルなし、ネットワークなし。CLI エージェントと同じスナップショット、取り消し、レビューがあります。
- **ログイン**：オーナー/メンバーのロールとワンタイムのセットアップコードによるパスワードログイン、または Tailscale の ID。[セキュリティ](#security-model)を参照。
- **共有サービス**：インターネットに面する唯一の部分。`shares/` 内の成果物やワークスペース内のファイルへのトークンリンクで、パスワード、有効期限、閲覧回数制限、失効、バージョン履歴と diff 付きの編集可能リンクに対応。
- **インジェストサービス**：パイプラインサーバーが決められたファイルだけを `research/<名前>/` に書き込み、あなたのフィードバックを取得するための HTTPS エンドポイント（Basic 認証、scrypt ハッシュのパスワード）。
- **`mynas` CLI とツール 1 つの MCP**：アクセント無視の検索、論文、ノート、パイプラインの文脈、却下済みアイデア、メモリ提案、プラグイン、使用量、GPU。MCP サーバーは CLI を呼ぶツールを 1 つだけ公開し、シェルのないエージェント向けです。`wishbench` は `mynas` のコマンドを転送し、`demo`、`doctor`、`backup`、`restore` を追加します。
- **コマンドパレット**（Ctrl+K）、アクティビティログ、「対応が必要」受信箱、モバイルレイアウト。

<p>
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/ja/palette-dark.webp"><img src="docs/screenshots/ja/palette-light.webp" alt="コマンドパレット" width="49%"></picture>
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/ja/shares-dark.webp"><img src="docs/screenshots/ja/shares-light.webp" alt="共有リンク" width="49%"></picture>
</p>
<p align="center">
<img src="docs/screenshots/ja/phone-overview.webp" alt="エージェントへの入力欄とレビュー待ちの作業が並ぶスマートフォンの概要画面" width="200">&nbsp;&nbsp;
<img src="docs/screenshots/ja/phone-paper.webp" alt="スマートフォンのダークモードで開いた Mamba 論文。全36ページ中14ページまでの読書進捗とスキャンの遅延に関するメモ" width="200">
</p>

</details>

## 仕組み

```mermaid
flowchart LR
  U["ブラウザー / スマホ"] -->|"HTTPS（Tailscale Serve<br/>または自前のリバースプロキシ）"| H["Wishbench<br/>(Node.js, :8787)"]
  H <-->|読み書き| W[("ワークスペース<br/>Markdown · YAML · JSON · PDF")]
  H -->|起動| C["CLI エージェント<br/>Claude Code · Codex · Antigravity"]
  H -->|HTTPS| A["API モデル<br/>Anthropic · OpenAI 互換 · Ollama"]
  C <-->|同じファイル、同じルール| W
  H -->|前 / 後| S[("スナップショット<br/>~/.config/mynas-hub/shadow.git")]
  H -->|リンク作成| SH["共有サービス (:8788)"]
  SH -->|読み取り専用| W
  V["閲覧者"] -->|トークンリンク| SH
  P["任意のパイプライン<br/>(GPU サーバー)"] -->|"ingest (:8789) または rsync"| W
  M["mynas CLI / MCP"] <--> W
```

Hub はデータを抱え込みません。あなたやエージェントが編集するのと同じファイルを読み書きするだけです。ワークスペースのルールは [`examples/workspace/CLAUDE.md`](examples/workspace/CLAUDE.md) にあります。コピーして調整してください。アーキテクチャの詳細：[`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)。

## クイックスタート

> [!IMPORTANT]
> **Wishbench には専用のマシンを。** エージェントは Wishbench を実行しているユーザーとしてコマンドを実行します。この用途だけに使うもの（余っている PC、VM、VPS、または下の Docker コンテナ）にインストールしてください。SSH 鍵、パスワードマネージャー、暗号資産ウォレットがあるノート PC には入れないでください。
> VPS では Hub を `127.0.0.1` のままにし、Tailscale かパスワードログイン付きの HTTPS リバースプロキシ経由でアクセスします。ポート 8787 を決してインターネットに開けないでください。

**1 行でインストール**（Linux。Docker があれば Docker、なければ Node.js 22 と systemd のユーザーサービスを使います。もう一度実行すると更新されます）：

```bash
curl -fsSL https://raw.githubusercontent.com/maihathm/wishbench/main/install.sh | bash
```

**Windows**（PowerShell。`git` と Node.js 22、または Docker Desktop が必要）:

```powershell
irm https://raw.githubusercontent.com/maihathm/wishbench/main/install.ps1 | iex
```

`-Docker` で Docker を使います。既定では Hub と共有サービスを非表示の Node プロセスで動かし、サインイン時に自動起動します（スタートアップフォルダーの `Wishbench.cmd`。`-NoAutostart` で省略）。その他のオプション: `-Dir`、`-Port`、`-NoStart`（[`install.ps1`](install.ps1) をダウンロードして `./install.ps1 -Docker` のように実行）。

ワークスペースを `~/wishbench`、コードを `~/wishbench/apps` に置き、`http://127.0.0.1:8787` で Hub を起動して、初回ログイン用のワンタイムのセットアップコードを表示します。オプションは `bash -s --` の後に：`--docker`、`--native`、`--dir DIR`、`--port N`、`--no-start`。sudo は使わず、127.0.0.1 以外にポートを開きません。先に中身を読みたい場合は [`install.sh`](install.sh) をダウンロードして `bash install.sh` を実行してください。手動で行う場合の同じ手順：

**Docker（推奨）。** 最も隔離された構成です。エージェントに見えるのはマウントしたワークスペースとコンテナ自身のホームだけ。イメージには Claude Code と Codex が入っています。`docker compose exec -it research-hub claude` / `codex login --device-auth` でログインするか、**接続**ページから（`claude setup-token` のトークン、Codex の `auth.json`）。詳細、GPU、制限：[docker/README.md](docker/README.md)。

```bash
git clone https://github.com/maihathm/wishbench
cd wishbench
cp -r examples/workspace ~/wishbench
mkdir -p ~/wishbench/apps ~/.config/mynas-hub ~/.config/mynas-ingest ~/.config/mynas-docker/claude ~/.config/mynas-docker/codex
MYNAS_WORKSPACE=~/wishbench docker compose -f docker/compose.yaml up -d --build   # http://127.0.0.1:8787
docker compose -f docker/compose.yaml logs research-hub | grep -A1 "setup code"  # 初回ログイン用のワンタイムコード
```

**手動インストール**（Antigravity、NVIDIA Container Toolkit のないローカル GPU、または Wishbench 自体の開発向け。Linux、Node.js 22、`git`）：

```bash
cp -r examples/workspace ~/wishbench
git clone https://github.com/maihathm/wishbench ~/wishbench/apps      # コードは <ワークスペース>/apps に置く想定
cd ~/wishbench/apps/research-hub && npm ci --omit=dev
HUB_ROOT=~/wishbench node server.js                                # http://127.0.0.1:8787
```

任意：`pdftotext`（poppler-utils）、`nvidia-smi`、Tailscale、使いたいエージェント CLI（`claude`、`codex`、`agy`）をホストにインストールしてログインしておきます。

<details>
<summary><b>systemd ユニット、Tailscale、共有サービス、CLI を PATH に</b></summary>

```bash
HUB_ROOT=~/wishbench node ~/wishbench/apps/share-service/server.js     # :8788、共有リンク
HUB_ROOT=~/wishbench node ~/wishbench/apps/ingest/server.js            # :8789、パイプラインを使う場合のみ
ln -s ~/wishbench/apps/research-hub/bin/mynas.mjs ~/.local/bin/mynas
ln -s ~/wishbench/apps/research-hub/bin/wishbench.mjs ~/.local/bin/wishbench   # 任意：別名
```

`~/.config/systemd/user/research-hub.service`：

```ini
[Unit]
Description=Wishbench
After=network-online.target

[Service]
WorkingDirectory=%h/wishbench/apps/research-hub
ExecStart=/usr/bin/node server.js
Environment=HUB_ROOT=%h/wishbench
Environment=HUB_OWNER_NAME=Alex
Restart=on-failure

[Install]
WantedBy=default.target
```

`share-service.service` と `mynas-ingest.service` も同様に作成してから：

```bash
systemctl --user daemon-reload && systemctl --user enable --now research-hub share-service mynas-ingest
loginctl enable-linger $USER
tailscale serve --bg 8787                                   # Hub：tailnet 内のみ
tailscale funnel --bg --https=10000 http://127.0.0.1:8788   # 共有リンク：公開
```

Hub 自体を公開 Funnel や公開ポートに置かないでください。手順の詳細（英語）：[`docs/getting-started.md`](docs/getting-started.md)。

</details>

### 初回起動：サインイン

1. Hub を起動して開きます。オーナーがまだいない間は、サーバーログに**ワンタイムのセットアップコード**（8 文字）が表示されます。
2. コード、ユーザー名、パスワード（8 文字以上）を入力すると**オーナー**が作成されます。（画面がない環境では `node apps/tools/hub-user.mjs add <名前> --owner`。）
3. **メンバー**は Hub から、または `node apps/tools/hub-user.mjs add|passwd|remove|list` で追加します。メンバーはライブラリ、チャット、エージェント、ファイルを使えます。ユーザー、接続、DEV モードの管理、メモリとプラグインの承認、共有リンクの作成はオーナーだけです。

パスワードは scrypt でハッシュ化され、セッショントークンは SHA-256 ハッシュのみ保存され、ログイン失敗はレート制限されます。既定は `HUB_AUTH=password` です。`HUB_OWNER` を設定し `HUB_AUTH` を設定しない場合は `tailscale` モードになり、Tailscale Serve が付与する ID ヘッダーを信頼します。`HUB_AUTH=none` はローカル開発専用です。

## エージェントを接続する

Hub で **接続** ページを開きます。誰でも閲覧でき、変更できるのはオーナーだけです。

| 種類 | 方法 | 認証情報の保存先 |
|---|---|---|
| **Claude Code** | ホストに `claude` をインストールしてログイン。追加アカウント：`claude setup-token` を実行して接続ページでトークンを追加、または `.credentials.json` をアップロード（`node tools/agent-account.mjs import <ファイル>` でも可）。 | CLI 自身の設定（`~/.claude`）。追加アカウントは `~/.config/mynas-hub/claude-accounts/<名前>/` |
| **Codex** | ホストに `codex` をインストールし `codex login`。追加アカウント：`codex login` で作られた `auth.json` を接続ページでアップロード。それぞれ専用の `CODEX_HOME` で動きます。 | `~/.codex`。追加アカウントは `~/.config/mynas-hub/codex-accounts/<名前>/` |
| **Antigravity** | `agy` をインストールし、デスクトップセッションからログイン。Hub は、その `PreToolUse` ガードフックが `private/` のテスト読み取りを拒否した場合にのみ実行します。 | デスクトップのキーリング |
| **Anthropic API** | 接続ページで API キーを追加。 | `~/.config/mynas-hub/secrets.json`（パーミッション 600） |
| **OpenAI 互換** | ベース URL、キー、モデルを追加：OpenAI、OpenRouter、Ollama（`http://127.0.0.1:11434/v1`）、LM Studio、vLLM など。 | 同じファイル |

**エージェントのセキュリティモデル。** API キーはサーバーにとどまり、ブラウザーには送られません。CLI エージェントはあなたのユーザー権限で、制限されたツールリスト（Claude Code の `--allowedTools`/`--disallowedTools`、Antigravity のガードフック、Codex のワークスペースルール）のもとで動きます。`curl`/`wget`/`rm`/`sudo`/`git push` は不可、`private/` と `.share/` には触れず、`research/` は読み取り専用、ダウンロードはプライベートアドレスをブロックする `tools/fetch-file.mjs` 経由のみ。API モデルは 5 つのファイルツールだけを持ち**シェルのない**組み込みエージェントを使います。どちらの実行もスナップショットされ、取り消せます。これはガードレールであってサンドボックスではありません。[`docs/security.md`](docs/security.md) を参照してください。

## 設定

設定はすべて環境変数で行います。

<details>
<summary><b>環境変数</b></summary>

| 変数 | 利用元 | 意味 | 既定値 |
|---|---|---|---|
| `HUB_ROOT` | hub、share、ingest、`mynas` | ワークスペースのディレクトリ | `apps/` の親 |
| `HOST`、`PORT` | hub、share、ingest | 待ち受けアドレスとポート | `127.0.0.1`；`8787` / `8788` / `8789` |
| `HUB_AUTH` | hub | `password`、`tailscale`、`none`（開発専用） | `HUB_OWNER` があれば `tailscale`、なければ `password` |
| `HUB_OWNER` | hub | 入場を許可する Tailscale ログイン（`HUB_AUTH=tailscale`） | 空 |
| `HUB_OWNER_NAME` | hub | 挨拶と `memory/MEMORY.md` タイトルに使う名前 | 空 |
| `HUB_USERS`、`HUB_SESSIONS` | hub、`tools/hub-user.mjs` | ユーザー（scrypt ハッシュ）とセッション（トークンの SHA-256） | `~/.config/mynas-hub/users.json`、`sessions.json` |
| `HUB_SECRETS` | hub | プロバイダーの API キー（パーミッション 600） | `~/.config/mynas-hub/secrets.json` |
| `HUB_HOSTS` | hub | 追加で許可する `Host` ヘッダー（カンマ区切り） | 空 |
| `SHARE_BASE_URL` | hub | 共有サービスの公開ベース URL | `http://127.0.0.1:8788` |
| `RESEARCH_WATCH_MS` | hub | `research/` を確認する間隔（ミリ秒） | `60000` |
| `CLAUDE_CONFIG_DIR` | hub、`mynas` | メインの Claude Code 設定ディレクトリ（クォータ台帳） | `~/.claude` |
| `CLAUDE_ACCOUNTS_DIR` | hub、`mynas`、`tools/claude-account.mjs` | 追加の Claude アカウント | `~/.config/mynas-hub/claude-accounts` |
| `CODEX_HOME` | hub、`mynas` | Codex のホーム（クォータ台帳） | `~/.codex` |
| `CODEX_ACCOUNTS_DIR` | hub、`tools/agent-account.mjs` | 追加の Codex アカウント（それぞれ 1 つの `CODEX_HOME`） | `~/.config/mynas-hub/codex-accounts` |
| `HUB_MODE`、`HUB_MODE_FILE` | hub | モードを `user` か `dev` に固定。未設定なら設定画面でのオーナーの選択をこのファイルに保存 | 未設定（`user`）、`~/.config/mynas-hub/mode.json` |
| `HUB_PREFS_DIR` | hub | ユーザーごとの外観設定と背景画像 | `~/.config/mynas-hub/prefs` |
| `MEMORY_REGISTRY` | hub | 承認済みメモリの登録簿 | `~/.config/mynas-hub/memory-approved.json` |
| `PLUGIN_REGISTRY` | hub、`mynas` | 承認済みプラグインの登録簿（ファイルハッシュ） | `~/.config/mynas-hub/plugins-approved.json` |
| `HUB_PLUGIN_MARKETS` | hub | プラグインマーケット（カンマ区切りの URL、`off` で無効）。公開元とマーケットのコード審査方針を表示 | Wishbench の `registry/plugins.json` |
| `PLUGIN_SOURCES` | hub | マーケットからダウンロードしたプラグインの出所（リポジトリ、コミット） | `~/.config/mynas-hub/plugin-sources.json` |
| `SHADOW_GIT` | hub | エージェント実行のスナップショットリポジトリ | `~/.config/mynas-hub/shadow.git` |
| `GPU_HOSTS` | hub、`mynas` | SSH GPU ホスト一覧 | `~/.config/mynas-hub/gpu-hosts.json` |
| `INGEST_USERS` | ingest | ingest アカウント（scrypt ハッシュ） | `~/.config/mynas-ingest/users.json` |
| `MYNAS_AGENT` | `mynas`、MCP | `activity.log` に書く名前 | `agent`（MCP 経由は `mcp`） |
| `MYNAS_URL`、`MYNAS_NETRC` | `tools/research/*.sh` | パイプライン送信用の ingest URL と netrc | 必須、`~/.mynas-netrc` |
| `E2E_TMP`、`E2E_OUT`、`E2E_KEEP` | e2e テスト | 一時ディレクトリ、スクリーンショット先、一時データの保持 | OS の一時ディレクトリ |

</details>

<a id="security-model"></a>

## セキュリティモデル

**守られるもの：** Hub は `127.0.0.1` で待ち受け、ログイン（パスワードまたは Tailscale の ID）を要求します。`Host` チェックで DNS リバインディングを防ぎ、すべての書き込みに `x-hub: 1` ヘッダーが必要（CSRF 対策）。UI には厳格な CSP（`script-src 'self'`）、プレビューにはサンドボックス CSP を適用。`private/` と `.share/` は配信もエージェントへの提供もしません。承認記録、スナップショット、ユーザー、セッション、API キーはワークスペース外の `~/.config/mynas-hub/` にあります。プラグインは Node の権限モデルとサンドボックス iframe で動作し、共有リンクはオーナーの操作です。

**モード。** **USER**（既定）はこの README の説明どおりで、エージェントは `apps/` のコードに触れず、`git` や `node` も実行できません。**DEV** は Wishbench 自体を開発する人向けです。オーナーが**設定 → Hub モード**で（確認のうえ）有効にすると、Claude Code は `apps/` の編集と `node`/`npm test` の実行ができ、Antigravity は `apps/` に書き込めます。エージェントはコミットもプッシュもせず、公開リポジトリにもアクセスできません。Hub がエージェントの環境から git/GitHub の認証情報を取り除き、`git commit`/`push` と `gh` をブロックし、`tools/git-hooks/` の git hook も Hub のエージェントからのコミットとプッシュを拒否します。変更を確認してから自分でコミットしてください。`private/`、`.share/`、`site/` は引き続きブロックされます。有効な間はアプリ名の横に **DEV** バッジが出ます。`HUB_MODE=user|dev` でモードを固定できます（共有サーバー向け）。`node`/`npm` の実行は任意コードの実行と同じなので、DEV は自分で管理するマシンでだけ使ってください。

**守られないもの：** CLI エージェントは OS ユーザーとして動くため、ツールリストやルールはリスクを減らしますが、乗っ取られたりプロンプトインジェクションを受けたエージェントを封じ込めはしません。Node 22 はプラグインのネットワークアクセスを遮断できません。コードは独立したセキュリティ監査を受けていません。

**脅威モデルを一段落で：** Wishbench は、自分が管理するマシン上の信頼できるオーナー 1 人、信頼できる数人のメンバー、共有サービス（と任意で ingest）にしか到達できない信頼できないインターネット、そして役に立つが間違いもし、悪意あるコンテンツ（Web ページ、PDF、パイプラインのデータ）を読むかもしれないエージェントを想定します。目標は、エージェントのミスが常に見えて元に戻せること、そして見知らぬ人がワークスペースに到達できないことです。詳細と脆弱性の報告方法：[`docs/security.md`](docs/security.md)。

## 比較

Wishbench の立ち位置の大まかな地図です。2026 年 12 月時点の公開ドキュメントに基づきます。他のプロジェクトは変化が速いので、訂正を歓迎します。

| | Wishbench | Obsidian + プラグイン | Open WebUI | LibreChat | AnythingLLM | Zotero |
|---|---|---|---|---|---|---|
| データがプレーンファイル | ✅ | ✅ | ❌ データベース | ❌ データベース | ❌ データベース + ベクトルストア | ⚠️ ファイル + SQLite |
| セルフホストの Web UI | ✅ | ❌ デスクトップアプリ | ✅ | ✅ | ✅ | ❌ デスクトップアプリ |
| コーディングエージェント CLI を操作（Claude Code、Codex） | ✅ | ⚠️ コミュニティプラグイン | ❌ | ❌ | ❌ | ❌ |
| API とローカルモデル（Ollama など） | ✅ | ⚠️ コミュニティプラグイン | ✅ | ✅ | ✅ | ⚠️ プラグイン |
| AI 編集の diff + ファイル単位の取り消し | ✅ | ⚠️ ファイル復元のスナップショット | ❌ | ❌ | ❌ | ❌ |
| マルチユーザー | ⚠️ オーナー + メンバー | ⚠️ 有料の Sync | ✅ | ✅ | ✅ | ⚠️ グループライブラリ |
| 論文ライブラリ / PDF 閲覧 | ⚠️ 基本的 | ⚠️ プラグイン | ❌ | ❌ | ⚠️ ドキュメントチャット | ✅ 非常に優秀 |
| ドキュメントへの RAG | ❌ エージェントがファイルを検索 | ⚠️ プラグイン | ✅ | ✅ | ✅ | ❌ |
| 成熟度 | 初期・小規模 | 成熟 | 成熟 | 成熟 | 成熟 | 非常に成熟 |

文献管理なら Zotero、モデルとドキュメントに対する洗練されたマルチユーザーチャットなら Open WebUI / LibreChat / AnythingLLM、最高のノートエディターなら Obsidian を。コーディングエージェントや API モデルに自分のファイルを直接扱わせ、レビューと取り消しをしたいなら Wishbench を選んでください。

<a id="roadmap"></a>

## ロードマップ

- [x] 論文ライブラリ、ノート、履歴付きファイルエディター
- [x] CLI エージェントとのチャット、エージェント・アカウント間の引き継ぎ
- [x] スナップショット、diff、ファイル単位の取り消しがあるタスクボード
- [x] 共有メモリ、承認とサンドボックス付きのプラグイン
- [x] GPU ページ、クォータ台帳、研究パイプラインのダッシュボード
- [x] Docker Compose、サンプルワークスペース、英語 README
- [x] ロール付きパスワードログイン、接続ページ、組み込み API エージェント
- [x] **UI を 6 言語に対応**（英語、ベトナム語、中国語、日本語、韓国語、スペイン語）
- [x] **ライセンス：Apache-2.0**
- [ ] Docker イメージからエージェント CLI を使えるようにする
- [ ] macOS と Windows（WSL2）向けの検証済みセットアップガイド
- [ ] パイプラインが記録する実験レシート（コード、データ、パラメーター、マシン）
- [ ] スマホからの取り込み（PWA 共有ターゲット）、必要時の OCR、重複検出
- [ ] Hub 全体なしで使える Agent SDK パッケージ（まずモノレポ内、後で分離）
- [ ] Computer-use アダプター（Playwright、Chrome DevTools）
- [ ] 実際のワークフローのデモ動画
- [ ] 署名付きリリースと変更履歴

## FAQ

<details>
<summary><b>費用はかかりますか？</b></summary>

Wishbench 自体は無料です。費用は接続するエージェント次第です。CLI なら Claude や ChatGPT のサブスクリプション、API ならトークン従量課金。Ollama や LM Studio のローカルモデルは電気代だけです。クォータ台帳でサブスクリプションの使用量を確認できます。
</details>

<details>
<summary><b>どのエージェントを使うべき？</b></summary>

どれでも構いません。同じファイルとルールを共有します。複数ステップの作業は CLI エージェント（Claude Code、Codex）が最も得意です。組み込み API エージェントはシンプルでシェルを持たないため、安価なモデルやローカルモデルと組み合わせるときにより安全です。
</details>

<details>
<summary><b>ローカルモデルで完全オフライン運用できますか？</b></summary>

Hub と組み込み API エージェントなら可能です。OpenAI 互換プロバイダーを Ollama（`http://127.0.0.1:11434/v1`）、LM Studio、vLLM に向けてください。arXiv からの論文追加と Radar プラグインにはインターネットが必要です。小さなローカルモデルはワークスペースのルールを守りにくいので、diff を確認してください。
</details>

<details>
<summary><b>データはどこへ送られますか？</b></summary>

ファイルはあなたのマシンに残ります。テキストがモデル提供者に届くのは、あなた（またはあなたが起動したエージェント）が送ったときだけです。CLI エージェントは読んだ内容を各ベンダーに送り、API プロバイダーは組み込みエージェントが読んだファイルを受け取ります。ローカルモデルなら何もマシンの外に出ません。`private/` がエージェントに渡されることはありません。
</details>

<details>
<summary><b>GPU は必要ですか？</b></summary>

不要です。Hub は小さな Node.js アプリです。GPU ページは任意で、既にある GPU（ローカルまたは SSH 経由）を表示するだけです。GPU が必要なのは、ローカルモデルを自分で動かす場合だけです。
</details>

<details>
<summary><b>Windows や macOS で動きますか？</b></summary>

開発は Linux で行っています。CI は Ubuntu・Windows・macOS でスモークテスト（サーバー起動、ファイル、ファイル添付つきチャット、npm の `.cmd` シム経由のエージェント CLI、パスの検査）とインストーラーを実行します。Windows では `install.ps1`（Node.js または Docker Desktop）で入れてください。WSL2 でも動きます。Windows での違い: GPU ページは SSH 経由のマシンのみ監視し、systemd はありません（インストーラーはスタートアップフォルダーを使います）。報告や修正を歓迎します。[テストへの協力方法](docs/help-test.md)（英語）を参照してください。
</details>

<details>
<summary><b>バックアップはどうすれば？</b></summary>

2 つのフォルダーをバックアップします。ワークスペース（`restic`、`borg`、`rsync`、git リポジトリなど何でも可）と `~/.config/mynas-hub`（承認記録、スナップショット、ユーザー、API キー。機密として扱ってください）です。
</details>

<details>
<summary><b>なぜデータベースではなくプレーンファイル？</b></summary>

あらゆるツールとエージェントがアダプターなしでデータを扱えるように、いつでも離れられるように、そして diff と取り消しを単なるファイル操作にするためです。代わりに Hub はクエリではなくフォルダーを走査しますが、個人や小さなチームのワークスペースには十分です。
</details>

<details>
<summary><b>研究者でなくても役に立ちますか？</b></summary>

論文ライブラリとパイプラインのダッシュボードは研究寄りですが、中核（ファイル + エージェント + レビュー/取り消し + メモリ + プラグイン）はどんなノート、文書、執筆にも使えます。使わない部分は空のままで構いません。
</details>

<details>
<summary><b>UI はどの言語に対応していますか？</b></summary>

English、Tiếng Việt、简体中文、日本語、한국어、Español です。初回はブラウザの言語に従い、ログイン画面か **設定 → 外観** で変更できます（アカウントごとに保存）。エージェントは書いた言語で答えます。言語の追加や不自然な訳の修正は [CONTRIBUTING.md](CONTRIBUTING.md#translations) を参照してください。
</details>

## コントリビュート

issue とプルリクエストを歓迎します。AI が書いたものでも、あなた自身がレビューしてテストしていれば大丈夫です。提出前にエンドツーエンドテストを実行し、スクリーンショットは [`docs/screenshots/capture.mjs`](docs/screenshots/README.md) で再生成してください。詳細：[CONTRIBUTING.md](CONTRIBUTING.md)。

## 謝辞

[Express](https://expressjs.com/)、[Multer](https://github.com/expressjs/multer)、[yaml](https://eemeli.org/yaml/)、[Anthropic SDK](https://github.com/anthropics/anthropic-sdk-typescript)、[Playwright](https://playwright.dev/) で構築。[Claude Code](https://www.anthropic.com/claude-code)、[Codex](https://github.com/openai/codex)、Antigravity、[Ollama](https://ollama.com/)、[Tailscale](https://tailscale.com/) と連携します。人間の指示とレビューのもと、AI コーディングエージェントを使って開発しています。バッジは [shields.io](https://shields.io/) より。

## スター履歴

<a href="https://star-history.com/#maihathm/wishbench&Date">
  <img src="https://api.star-history.com/svg?repos=maihathm/wishbench&type=Date" alt="スター履歴のグラフ" width="600">
</a>

<a id="license"></a>

## ライセンス

Wishbench は [Apache License 2.0](LICENSE) で提供されます。ライセンスと著作権表示（[`NOTICE`](NOTICE)）を残し、変更したファイルを明示すれば、商用やクローズドソースの製品を含めて使用・改変・再配布できます。貢献者からの特許権の許諾も含まれます。**現状のまま**提供され、保証はありません（[免責事項](#disclaimer)を参照）。
