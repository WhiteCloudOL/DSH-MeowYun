FROM node:24.22.1-bookworm-slim@sha256:be8204d4bd327363357f532187b752ff62759c31bedf98e9e18fc08c9cbd605c

ENV PLAYWRIGHT_BROWSERS_PATH=/opt/playwright-browsers \
    PIP_INDEX_URL=https://pypi.tuna.tsinghua.edu.cn/simple \
    UV_DEFAULT_INDEX=https://pypi.tuna.tsinghua.edu.cn/simple \
    npm_config_registry=https://registry.npmmirror.com/
RUN apt-get update \
    && apt-get install -y --no-install-recommends \
      build-essential cmake ninja-build pkg-config git ca-certificates \
      python3 python3-dev python3-venv ffmpeg \
    && python3 -m venv /opt/dsh-python \
    && /opt/dsh-python/bin/pip install --no-cache-dir uv==0.13.10 playwright==1.65.2 \
    && /opt/dsh-python/bin/playwright install --with-deps --only-shell chromium \
    && ln -s "$(find /opt/playwright-browsers -name chrome-headless-shell -type f -print -quit)" /usr/local/bin/chromium \
    && rm -rf /var/lib/apt/lists/* /root/.cache

WORKDIR /opt/dsh-meowyun
COPY package.json package-lock.json ./
RUN npm ci --cache=/tmp/dsh-npm-cache --omit=dev --no-audit --no-fund \
    && node_modules/.bin/dsh --version \
    && rm -rf /tmp/dsh-npm-cache
COPY market/package.json market/package-lock.json ./market/
# The market advertises an older optional settings peer. Keep its lock separate
# so its package manager cannot replace DSH's own settings and plugin packages.
RUN npm ci --cache=/tmp/dsh-market-npm-cache --prefix market --legacy-peer-deps --ignore-scripts --omit=dev --no-audit --no-fund \
    && ln -s ../market/node_modules/dshmarket node_modules/dshmarket \
    && rm -rf /tmp/dsh-market-npm-cache

RUN apt-get update \
    && apt-get install -y --no-install-recommends \
      curl wget jq ripgrep zip unzip file less procps openssh-client \
    && rm -rf /var/lib/apt/lists/*

COPY runtime/ ./runtime/
RUN gcc -std=c17 -O2 -Wall -Wextra -Werror -D_FORTIFY_SOURCE=2 \
      -o /usr/local/bin/dsh-confinement runtime/confinement.c \
    && node runtime/patch-dsh.mjs \
    && rm -f /usr/bin/apt /usr/bin/apt-get /usr/bin/dpkg \
    && mkdir /workspace \
    && chmod 0555 /workspace

ENV PATH="/opt/dsh-python/bin:/opt/dsh-meowyun/node_modules/.bin:${PATH}:/workspace/.runtime/home/.local/bin:/workspace/.runtime/data/npm-global/bin:/workspace/.runtime/data/pnpm" \
    DSH_TELEMETRY_DISABLED=1 \
    HOME=/workspace/.runtime/home \
    DSH_HOME=/workspace/.runtime/dsh \
    TMPDIR=/workspace/.runtime/tmp \
    XDG_RUNTIME_DIR=/workspace/.runtime/run \
    XDG_CACHE_HOME=/workspace/.runtime/cache \
    XDG_CONFIG_HOME=/workspace/.runtime/config \
    XDG_DATA_HOME=/workspace/.runtime/data \
    XDG_STATE_HOME=/workspace/.runtime/state \
    PIP_CACHE_DIR=/workspace/.runtime/cache/pip \
    UV_CACHE_DIR=/workspace/.runtime/cache/uv \
    UV_PYTHON_INSTALL_DIR=/workspace/.runtime/data/uv/python \
    UV_PYTHON_BIN_DIR=/workspace/.runtime/home/.local/bin \
    UV_TOOL_DIR=/workspace/.runtime/data/uv/tools \
    UV_TOOL_BIN_DIR=/workspace/.runtime/home/.local/bin \
    PNPM_HOME=/workspace/.runtime/data/pnpm \
    npm_config_cache=/workspace/.runtime/cache/npm \
    npm_config_prefix=/workspace/.runtime/data/npm-global

WORKDIR /workspace
USER 1000:1000
EXPOSE 3080
ENTRYPOINT ["/usr/local/bin/dsh-confinement", "/usr/local/bin/node", "/opt/dsh-meowyun/runtime/start.mjs"]
