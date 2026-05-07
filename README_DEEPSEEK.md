# Shannon + DeepSeek V4 使用指南

## 概述

本项目在 Shannon 基础上新增了 DeepSeek V4 支持。通过自研的 OpenAI 兼容 Agent 执行器，Shannon 可以直接使用 DeepSeek API 进行自主渗透测试，无需代理。

```
Shannon (自研 OpenAI Agent Loop) → DeepSeek API (直连)
```

## 前置条件

- **Docker** — Worker 和 Temporal 引擎运行在容器中
- **Node.js 18+** + **pnpm** — 安装依赖和编译
- DeepSeek API Key（从 [DeepSeek 平台](https://platform.deepseek.com/) 获取）

## 快速开始

### 第一步：配置 Docker（国内用户必做）

#### 1.1 Docker 镜像加速

Docker Desktop → Settings → Docker Engine，添加 registry-mirrors：

```json
{
  "registry-mirrors": [
    "https://docker.m.daocloud.io",
    "https://dockerproxy.com",
    "https://hub.rat.dev"
  ]
}
```

Apply & Restart。

#### 1.2 配置 DeepSeek API Key

```bash
echo 'DEEPSEEK_API_KEY=你的API-Key' > .env
```

### 第二步：编译并构建

```bash
cd /path/to/shannon

# 安装依赖
pnpm install

# 编译 TypeScript
pnpm build

# 国内用户设置镜像加速
export NPM_MIRROR=https://registry.npmmirror.com
export APK_MIRROR=mirrors.aliyun.com
export APT_MIRROR=mirrors.aliyun.com

# 构建 Worker Docker 镜像（首次约 10-15 分钟）
./shannon build
```

### 第三步：运行扫描

```bash
# 启动目标应用（示例）
cd /path/to/your-web-app && python main.py &

# 运行 Shannon 渗透测试
./shannon start --debug \
  -u http://host.docker.internal:8001 \
  -r /path/to/your-web-app
```

> Docker 容器内 `localhost` 指向容器自身，访问宿主机用 `host.docker.internal`。

### 第四步：查看结果

```bash
# Web UI（推荐）
open http://localhost:8233

# 命令行日志
./shannon logs <workspace名>

# 报告路径
ls workspaces/<workspace名>/deliverables/
```

## 架构说明

```
┌─────────────┐                         ┌──────────────┐
│   Shannon    │   OpenAI 协议            │  DeepSeek    │
│  (自研 Agent │ ──────────────────────→ │  API         │
│   Executor)  │ ←────────────────────── │              │
└─────────────┘                         └──────────────┘
```

**改造要点：**

| 组件 | 说明 |
|------|------|
| `apps/worker/src/ai/executor-interface.ts` | 执行器抽象接口 |
| `apps/worker/src/ai/openai-executor.ts` | OpenAI/DeepSeek Agent 循环引擎（自研） |
| `apps/worker/src/ai/executor-factory.ts` | 自动选择：有 `DEEPSEEK_API_KEY` → OpenAI 执行器，否则 → Claude SDK |
| `apps/worker/src/ai/claude-executor-wrapper.ts` | Claude SDK 适配层（保留向后兼容） |

## 模型层级

DeepSeek V4 提供两个模型，映射到 Shannon 的三层模型体系：

| 层级 | 模型 | 用途 |
|------|------|------|
| Small | `deepseek-v4-flash` | 摘要/快速分析 |
| Medium | `deepseek-v4-flash` | 侦察/漏洞分析/利用/报告 |
| Large | `deepseek-v4-pro` | Pre-Recon 源码深度分析 |

在 `.env` 中可覆盖：

```bash
DEEPSEEK_SMALL_MODEL=deepseek-v4-flash
DEEPSEEK_MEDIUM_MODEL=deepseek-v4-flash
DEEPSEEK_LARGE_MODEL=deepseek-v4-pro
```

## 完整步骤速查

```bash
# ─── 一次性初始化 ───
echo 'DEEPSEEK_API_KEY=你的Key' > .env
pnpm install
pnpm build
export NPM_MIRROR=https://registry.npmmirror.com
export APK_MIRROR=mirrors.aliyun.com
export APT_MIRROR=mirrors.aliyun.com
./shannon build

# ─── 每次扫描 ───
./shannon start --debug -u http://host.docker.internal:8001 -r 代码仓库路径
```

## 参考链接

- [Shannon 项目主页](https://github.com/KeygraphHQ/shannon)
- [DeepSeek 平台](https://platform.deepseek.com/)
