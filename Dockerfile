#
# Multi-stage Dockerfile for Pentest Agent
# Uses Alpine Linux with configurable mirrors for reliable builds everywhere
#
# Build with mirrors (recommended for users in China):
#   docker build \
#     --build-arg APK_MIRROR=mirrors.aliyun.com \
#     --build-arg NPM_MIRROR=https://registry.npmmirror.com \
#     -t shannon-worker .
# Or use the shorthand (reads NPM_MIRROR from env):
#   ./shannon build

# Builder stage - Install tools and dependencies
FROM node:22-alpine AS builder

# Optional mirrors for faster downloads
ARG APK_MIRROR=
ARG NPM_MIRROR=

# Configure apk mirror if provided
RUN if [ -n "${APK_MIRROR}" ]; then \
      echo "https://${APK_MIRROR}/alpine/v3.22/main" > /etc/apk/repositories && \
      echo "https://${APK_MIRROR}/alpine/v3.22/community" >> /etc/apk/repositories; \
    fi

# Install system build dependencies
RUN apk update && apk add --no-cache \
    build-base \
    git \
    curl \
    wget \
    ca-certificates \
    bash \
    python3

# Install pnpm
RUN npm install -g pnpm@10.33.0

# Build Node.js application in builder to avoid QEMU emulation failures in CI
WORKDIR /app

# Copy workspace manifests for install layer caching
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml .npmrc ./
COPY apps/worker/package.json ./apps/worker/
COPY apps/cli/package.json ./apps/cli/

# Configure npm mirror if provided
RUN if [ -n "${NPM_MIRROR}" ]; then \
      echo "Using npm mirror: ${NPM_MIRROR}" && \
      pnpm config set registry "${NPM_MIRROR}" && \
      npm config set registry "${NPM_MIRROR}"; \
    fi

RUN pnpm install --frozen-lockfile

COPY . .

# Build worker. CLI not needed in Docker
RUN pnpm --filter @shannon/worker run build

# Production-only deps (pnpm recommends install --prod over prune in monorepos)
RUN rm -rf node_modules apps/*/node_modules && pnpm install --frozen-lockfile --prod

# Runtime stage - Debian Slim (glibc, required by Temporal SDK native modules)
FROM node:22-slim AS runtime

ARG APT_MIRROR=

# Configure apt mirror if provided
RUN if [ -n "${APT_MIRROR}" ]; then \
      sed -i "s|http://deb.debian.org/debian|http://${APT_MIRROR}/debian|g" /etc/apt/sources.list.d/debian.sources; \
    fi

# Install only runtime dependencies
RUN apt-get update && apt-get install -y --no-install-recommends \
    git \
    bash \
    curl \
    ca-certificates \
    passwd \
    python3 \
    # Chromium browser for Playwright
    chromium \
    # Additional libraries Chromium needs
    libnss3 \
    libfreetype6 \
    libharfbuzz0b \
    # X11 libraries for headless browser
    libx11-6 \
    libxcomposite1 \
    libxdamage1 \
    libxext6 \
    libxfixes3 \
    libxrandr2 \
    libgbm1 \
    # Font rendering
    fontconfig \
    && rm -rf /var/lib/apt/lists/*

# Create non-root user
RUN groupadd -g 1001 pentest && \
    useradd -u 1001 -g pentest -s /bin/bash -m pentest

# System-level git config (survives UID remapping in entrypoint)
RUN git config --system user.email "agent@localhost" && \
    git config --system user.name "Pentest Agent" && \
    git config --system --add safe.directory '*'

# Set working directory
WORKDIR /app

# Copy only what the worker needs (skip CLI source, infra, tsdown artifacts)
COPY --from=builder /app/package.json /app/pnpm-workspace.yaml /app/pnpm-lock.yaml /app/.npmrc /app/
COPY --from=builder /app/node_modules /app/node_modules
COPY --from=builder /app/apps/worker /app/apps/worker
COPY --from=builder /app/apps/cli/package.json /app/apps/cli/package.json

RUN npm install -g @anthropic-ai/claude-code@2.1.84 @playwright/cli@0.1.1
# Copy Playwright CLI skills — find the package location first
RUN mkdir -p /tmp/.claude/skills/playwright-cli && \
    PW_CLI=$(npm root -g)/@playwright/cli && \
    if [ -d "$PW_CLI/skills" ]; then cp -r "$PW_CLI/skills"/* /tmp/.claude/skills/playwright-cli/; fi

# Symlink CLI tools onto PATH
RUN ln -s /app/apps/worker/dist/scripts/save-deliverable.js /usr/local/bin/save-deliverable && \
    chmod +x /app/apps/worker/dist/scripts/save-deliverable.js && \
    ln -s /app/apps/worker/dist/scripts/generate-totp.js /usr/local/bin/generate-totp && \
    chmod +x /app/apps/worker/dist/scripts/generate-totp.js

# Create directories for session data and ensure proper permissions
RUN mkdir -p /app/sessions /app/repos /app/workspaces && \
    mkdir -p /tmp/.cache /tmp/.config /tmp/.npm && \
    chmod 777 /app && \
    chmod 777 /tmp/.cache && \
    chmod 777 /tmp/.config && \
    chmod 777 /tmp/.npm && \
    chown -R pentest:pentest /app /tmp/.claude

COPY entrypoint.sh /app/entrypoint.sh
RUN chmod +x /app/entrypoint.sh

# Set environment variables
ENV NODE_ENV=production
ENV PATH="/usr/local/bin:$PATH"
ENV SHANNON_DOCKER=true
ENV PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1
ENV PLAYWRIGHT_MCP_EXECUTABLE_PATH=/usr/bin/chromium
ENV npm_config_cache=/tmp/.npm
ENV HOME=/tmp
ENV XDG_CACHE_HOME=/tmp/.cache
ENV XDG_CONFIG_HOME=/tmp/.config

ENTRYPOINT ["/app/entrypoint.sh"]
CMD ["node", "apps/worker/dist/temporal/worker.js"]
