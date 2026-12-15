# Flash Share

把本地文件或目录分享给任何人。

一条命令启动本地服务，通过 Cloudflare Tunnel 生成公网链接，浏览器端提供目录浏览、在线预览、
整包下载和二维码扫码访问。

![Flash Share](https://img.shields.io/badge/node-%3E%3D22.14.0-8b7cff)
![license](https://img.shields.io/badge/license-MIT-8b7cff)

## 特性

- **一条命令分享**：`flash-share ./docs`
- **公网链接**：复用 [`@flash-nexus/sdk`](https://github.com/flash-nexus/flash-nexus) 与
  [`@flash-tunnel`](https://github.com/flash-nexus/flash-tunnel)，支持 quick tunnel 与自有域名 named tunnel
- **好用的界面**：Vue 3 + Vite 单页应用，目录树、面包屑、全局搜索、文件类型图标
- **在线预览**：图片、代码（语法高亮）、Markdown、PDF、音视频
- **整包下载**：整个目录一键导出 ZIP，流式生成，不占用额外内存
- **可选保护**：`--token` 设置访问口令，接收方需要输入才能打开
- **可选回写**：`--write` 允许接收方把文件上传回共享目录（默认关闭）
- **安全边界**：路径穿越、软链接逃逸全部拦截，只暴露共享根目录内的内容

## 安装

```bash
npm i -g flash-share
# 或者
pnpm add -g flash-share
```

需要 Node.js `>= 22.14.0`。

## 快速开始

```bash
# 分享当前目录，通过临时公网链接访问
flash-share

# 分享指定目录
flash-share ~/Projects/flash-share

# 分享单个文件
flash-share ./report.pdf

# 只在局域网内运行，不暴露公网
flash-share ./docs --no-tunnel

# 设置访问口令
flash-share ./docs --token s3cret

# 允许接收方上传回写
flash-share ./docs --write
```

启动后终端会输出本地地址、公网地址和二维码：

```
Share     C:\Projects\flash-share\.sample-share
Local     http://127.0.0.1:4526
Public    https://random-words-here.trycloudflare.com
```

交互式终端里按 `q` 停止，`c` 复制链接，`o` 打开浏览器，`h` 查看帮助。

## 命令行参数

| 参数 | 说明 |
| --- | --- |
| `[path]` | 要分享的文件或目录，默认当前目录 |
| `--port <port>` | 本地服务端口，默认 `4526` |
| `--host <host>` | 本地服务监听地址，默认 `127.0.0.1` |
| `--no-tunnel` | 只启动本地服务，不创建公网链接 |
| `--mode <mode>` | 隧道模式：`quick`（默认）或 `named` |
| `--subdomain <pattern>` | named tunnel 子域名模板，如 `fs-{rand:4}` |
| `--zone <zone>` | named tunnel 使用的 Cloudflare DNS zone |
| `--token <token>` | 设置访问口令，接收方需要输入 |
| `--write` | 允许接收方上传文件回写到共享目录 |
| `--show-hidden` | 在目录列表中显示以 `.` 开头的文件 |
| `--open` | 启动后用默认浏览器打开分享链接 |
| `--env-file <path>` | 从指定文件加载环境变量 |

## 配置文件

在项目根目录创建 `flash-share.config.ts`：

```ts
import { defineConfig } from 'flash-share/config'

export default defineConfig({
  server: {
    host: '127.0.0.1',
    port: 4526,
  },
  tunnel: {
    mode: 'named',
    zone: 'example.com',
    subdomain: 'share-{rand:4}',
  },
  share: {
    root: './public',
    write: false,
    token: '',
    showHidden: false,
  },
})
```

优先级：**命令行 > 环境变量 > 配置文件 > 默认值**。

## 使用自己的域名

`flash-share` 复用了 flash-debug 底层的 [`@flash-nexus`](https://github.com/flash-nexus/flash-nexus)
与 [`@flash-tunnel`](https://github.com/flash-nexus/flash-tunnel)，因此 **Cloudflare 凭据变量与
flash-debug 完全一致**：

| 变量 | 作用 |
| --- | --- |
| `CLOUDFLARE_API_TOKEN` | Cloudflare API Token，需要 Tunnel 与 DNS 编辑权限 |
| `CLOUDFLARE_ACCOUNT_ID` | Cloudflare 账号 ID |
| `CLOUDFLARE_ZONE_ID` | 目标 zone 的 ID |

只有「隧道指向哪里」这三个变量是应用相关的，flash-share 用 `FLASH_SHARE_*` 前缀：

| 变量 | 作用 | 对应 flash-debug |
| --- | --- | --- |
| `FLASH_SHARE_MODE` | 隧道模式，`named` 即自有域名 | `FLASH_DEBUG_MODE` |
| `FLASH_SHARE_ZONE` | 自有域名，如 `example.com` | `FLASH_DEBUG_ZONE` |
| `FLASH_SHARE_SUBDOMAIN` | 子域名模板，如 `fs-{rand:4}` | `FLASH_DEBUG_SUBDOMAIN` |

如果两个工具共用一份 `.env`，把上面三个改成 **`FLASH_NEXUS_*`** 即可同时生效：

```bash
CLOUDFLARE_API_TOKEN=xxx
CLOUDFLARE_ACCOUNT_ID=xxx
CLOUDFLARE_ZONE_ID=xxx
FLASH_NEXUS_MODE=named
FLASH_NEXUS_ZONE=example.com
FLASH_NEXUS_SUBDOMAIN=fs-{rand:4}
```

启动后会在本地生成一条 CNAME，指向 `fs-xxxx.example.com`，停止时自动清理。

> `FLASH_TUNNEL_ZONE` 从未被支持过 —— zone 只从 `FLASH_SHARE_ZONE`、`FLASH_NEXUS_ZONE`、
> `FLASH_DNS_ZONE` 读取。

## 环境变量

| 变量 | 说明 |
| --- | --- |
| `FLASH_SHARE_HOST` / `FLASH_SHARE_PORT` | 本地服务地址 |
| `FLASH_SHARE_MODE` | 隧道模式 `quick` / `named` |
| `FLASH_SHARE_ZONE` / `FLASH_SHARE_SUBDOMAIN` | named tunnel 配置 |
| `FLASH_SHARE_TOKEN` | 访问口令 |
| `FLASH_SHARE_WRITE` | 是否允许回写 |
| `FLASH_SHARE_SHOW_HIDDEN` | 是否显示隐藏文件 |
| `FLASH_SHARE_ROOT` | 共享根目录 |

也兼容 `FLASH_NEXUS_*` 系列变量。

## 包结构

```text
packages/
├── flash-share/   # 公开入口：bin + config 导出
├── cli/            # @flash-share/cli      命令行
├── core/           # @flash-share/core     运行时编排 + 隧道
├── server/         # @flash-share/server   HTTP API 与静态资源
├── web/            # @flash-share/web      Vue 3 浏览器端
├── types/          # @flash-share/types    协议类型
├── config/         # @flash-share/config   c12 配置加载与校验
└── utils/          # @flash-share/utils    路径安全、MIME、ZIP
```

详细设计见 [`ai-docs/design-docs`](./ai-docs/design-docs)。

## 开发

```bash
pnpm install

# 同时启动 API 服务和前端热更新
pnpm dev

pnpm test        # vitest
pnpm typecheck   # tsc --noEmit
pnpm lint        # eslint
pnpm build       # 构建全部包
```

## 发版

使用 [bumpp](https://github.com/antfu/bumpp) 递归发版：

```bash
pnpm release
```

## License

[MIT](./LICENSE)
