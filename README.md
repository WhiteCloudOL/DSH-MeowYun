<div align="center">

# 🐾 DSH MeowYun

**开箱即用的 DeepSeek Harness Docker 工作台**

[![Docker Compose](https://img.shields.io/badge/Docker-Compose-2496ED?style=flat-square&logo=docker&logoColor=white)](./compose.yaml)
[![DeepSeek Harness](https://img.shields.io/badge/DeepSeek_Harness-WebUI-4D6BFE?style=flat-square)](./package.json)
[![Node.js](https://img.shields.io/badge/Node.js-24-339933?style=flat-square&logo=nodedotjs&logoColor=white)](./Dockerfile)
[![Python](https://img.shields.io/badge/Python-uv_%2B_pip-3776AB?style=flat-square&logo=python&logoColor=white)](./Dockerfile)
[![Playwright](https://img.shields.io/badge/Playwright-Chromium-2EAD33?style=flat-square&logo=playwright&logoColor=white)](./Dockerfile)
[![Plugin Market](https://img.shields.io/badge/Plugin-Market_Built--in-FF6F61?style=flat-square)](./market/package.json)

把 **DeepSeek Harness (DSH)** 与常用研发工具打包进同一个轻量容器。<br>
打开浏览器即可让 Agent 读写项目代码、运行测试、处理媒体文件或安装插件，所有数据持久化保存在本地目录。

</div>

---

## ✨ 特性一览

| 场景 | 内置能力 |
| :--- | :--- |
| 🌐 **浏览器协作** | 完整的 DSH WebUI，支持多会话、工作区切换、Agent 预设、内置终端与定时任务 |
| 🛠️ **常用研发环境** | 预装 Python（`pip` / `uv`）、Node.js（`npm` / `pnpm`）、Git、GCC/G++、CMake、Ninja |
| 🎭 **网页与多媒体** | 自带 Playwright、无头 Chromium 与 FFmpeg，方便跑自动化脚本与音视频处理 |
| 🧰 **日常效率工具** | 集成 `rg`、`jq`、`curl`、`wget`、`zip`、`unzip`、`file`、`ssh`、`scp`、`sftp` |
| 🧩 **插件与配置** | 内置插件市场，支持一键安装扩展；可在 WebUI 中直接编辑 YAML 配置并生效 |
| ⚡ **国内源预设** | 默认配置 npmmirror（`npm`/`pnpm`）与清华 PyPI 镜像（`pip`/`uv`），安装依赖更顺畅 |

---

## 🚀 快速开始

开始前请确保已安装 **Docker** 与 **Docker Compose**（Linux 内核需支持 Landlock；Windows 用户建议在启用了 Docker 集成的 WSL 中操作，并将目录放在 WSL 文件系统内）。

在包含 [`compose.yaml`](./compose.yaml) 的目录中依次运行：

```sh
# 1. 创建本地数据目录
mkdir -p -m 0700 dsh-data/mnt

# 2. 构建并启动服务
docker compose up -d --build --wait

# 3. 查看 WebUI 登录链接
docker compose exec -T dsh cat /workspace/.runtime/dsh/launch-url
```

在浏览器中打开最后一步输出的完整链接即可进入 WebUI（默认入口为 `127.0.0.1:3080`，链接中已附带本地登录凭据）。如果更换了浏览器或需要重新登录，再次执行第三条命令获取链接即可。

> 💡 **小提示**
> - 容器以 UID/GID `1000:1000` 运行。如果宿主机当前用户不是 `1000`，首次创建空目录后可先执行 `sudo chown 1000:1000 dsh-data/mnt`。
> - 如果本地已有 `dsh-meowyun:local` 镜像，准备好 `compose.yaml` 和 `dsh-data/mnt` 后，直接运行 `docker compose up -d --no-build --wait` 即可启动。

---

## 🧭 上手使用

1. **连接模型**：打开 WebUI 后，登录 DeepSeek 账号或添加模型 API Key，选好模型就可以发起新会话。
2. **接入项目**：把项目放到宿主机的 `dsh-data/mnt/` 下，然后在 WebUI 中把工作区切换到 `/workspace/<项目目录>`（默认工作区为 `/workspace`）。
3. **安装依赖与插件**：
   - 在内置终端中可直接使用 `uv sync`、`uv pip install`、`npm install`、`pnpm install` 等命令管理项目依赖。
   - 在 **「插件市场」** 浏览并安装扩展；如需调整详细参数，可在 **「设置 → 打开配置文件」** 中直接编辑并保存 YAML 配置。

---

## 📁 数据目录与持久化

```text
./dsh-data/mnt/             # 挂载为容器内的 /workspace
├── <项目目录>/             # 你的项目代码、构建产物与虚拟环境
└── .runtime/               # DSH 会话记录、配置、已安装插件与工具缓存
```

项目文件、会话历史、插件配置以及包管理缓存统一存放在本地的 `./dsh-data/mnt/` 目录中，重建或升级容器后原有环境依然保留。

需要备份或迁移时，将整个 `dsh-data/mnt/`（连同 `.runtime/`）一起保留即可完整还原工作区与 DSH 状态。由于 `.runtime/` 中存有登录凭据和配置，日常注意仅向信任的用户开放目录权限。

---

## ⚙️ 配置与常用管理

在 `compose.yaml` 同级目录创建 `.env` 文件，即可按需调整默认配置：

| 环境变量 | 默认值 | 说明 |
| :--- | :--- | :--- |
| `DSH_PORT` | `3080` | 宿主机监听端口（默认仅绑定 `127.0.0.1`） |
| `DSH_CPUS` | `2` | 容器 CPU 核数上限 |
| `DSH_MEMORY` | `2g` | 容器内存上限 |
| `DSH_PUBLIC_URL` | `http://127.0.0.1:<DSH_PORT>` | 自定义公网或反代入口，例如 `https://dsh.example.com` |

如需通过独立域名访问，请在 `.env` 中配置好 `DSH_PUBLIC_URL`，并在反向代理中将请求转发至容器的 `3080` 端口，同时保持透传 `Host` 请求头并开启 WebSocket 支持。

日常运维常用命令：

```sh
docker compose ps                       # 查看容器运行状态
docker compose down                     # 停止并移除容器（本地数据会保留）
docker compose up -d --build --wait     # 重新构建镜像并更新启动
```

<details>
<summary>🧪 附：运行内置自检脚本</summary>

如需在独立的测试实例中验证 WebUI、插件安装与基础环境，可执行：

```sh
for test in smoke web-smoke plugin-install; do
  docker compose exec -T dsh \
    /usr/local/bin/dsh-confinement /opt/dsh-python/bin/python - < "tests/$test.py"
done
```

</details>
