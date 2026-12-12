# Wishbench, share service and ingest in one image.
# Build from the repo root:  docker build -f docker/Dockerfile -t mynas-hub .
FROM node:22-slim

# git: snapshots of agent runs (shadow repo). poppler-utils (pdftotext) is optional.
# INSTALL_AGENTS=1 adds the Claude Code and Codex CLIs (sign in after start, see docker/README.md).
ARG INSTALL_POPPLER=1
ARG INSTALL_AGENTS=1
RUN apt-get update \
 && apt-get install -y --no-install-recommends git ca-certificates \
 && if [ "$INSTALL_POPPLER" = "1" ]; then apt-get install -y --no-install-recommends poppler-utils; fi \
 && rm -rf /var/lib/apt/lists/*
RUN if [ "$INSTALL_AGENTS" = "1" ]; then npm install -g @anthropic-ai/claude-code @openai/codex && npm cache clean --force; fi

WORKDIR /opt/mynas/apps

# Only research-hub has npm dependencies; share-service and ingest use Node built-ins.
# Playwright (devDependency, e2e tests) is not installed.
COPY research-hub/package.json research-hub/package-lock.json research-hub/
RUN cd research-hub && npm ci --omit=dev && npm cache clean --force

COPY . .
RUN ln -s /opt/mynas/apps/research-hub/bin/mynas.mjs /usr/local/bin/mynas \
 && ln -s /opt/mynas/apps/research-hub/bin/wishbench.mjs /usr/local/bin/wishbench

ENV NODE_ENV=production \
    HUB_ROOT=/workspace \
    HOME=/home/node \
    CLAUDE_CONFIG_DIR=/home/node/.claude \
    CODEX_HOME=/home/node/.codex
USER node
WORKDIR /opt/mynas/apps/research-hub
EXPOSE 8787 8788 8789
CMD ["node", "server.js"]
