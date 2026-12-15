# 01 · 总体架构

## 定位

一次 `flash-share` 运行包含三个本地部分：

```text
flash-share CLI
  ├─ @flash-share/server      本地 HTTP 服务 + 浏览器端静态资源
  ├─ @flash-share/web         Vue 3 浏览器端
  └─ @flash-nexus/sdk         Cloudflare Tunnel 与 DNS 生命周期
```

公网链路只有一个 origin：

```text
接收方浏览器 ──HTTPS──┐
                      ├── Cloudflare Tunnel ──> 本地服务 :4526
本地浏览器 ───────────┘                          ├── /
                                                 ├── /api/v1/...
                                                 └── /healthz
```

页面、API、下载必须使用同一个 origin。移动端只需配置一个 `baseUrl`，浏览器也不需要跨域请求。

## 组件边界

### ```flash-share/server```

负责 HTTP 层和静态资源托管：

- 路由分发；
- 目录列举、文件元数据、文本预览；
- 文件流式下载，支持 Range 请求；
- ZIP 归档流式生成；
- multipart 上传；
- 会话令牌校验；
- 浏览器端静态资源托管，未知路径回落到 `index.html`。

它不负责启动 Tunnel，也不负责命令行参数解析。

### ```flash-share/web```

负责浏览器端：

- 目录浏览、面包屑导航；
- 全局搜索；
- 预览弹窗；
- 二维码弹窗；
- 上传面板；
- 令牌输入界面。

它不直接依赖 Node API，只通过 `/api/v1` 通信。

### ```flash-nexus/sdk```

负责：

- 接收已启动的本地 origin；
- 创建 quick/named Tunnel；
- 按配置创建和清理 named Tunnel 所需的 DNS 记录；
- 返回公网 URL；
- 停止 cloudflared；
- 清理本次会话创建的 Cloudflare 资源。

它不应该知道目录结构、文件协议或页面细节。

## 为什么不用 Nitro

`flash-debug` 的服务端基于 Nitro。`flash-share` 选择了原生 `node:http`，原因：

1. **启动速度**：`flash-share` 是一次性执行的 CLI，Nitro dev 子进程会带来数秒启动开销；
2. **流式控制**：文件下载需要精确控制 Range、Content-Length 和 ETag，原生实现更直接；
3. **上传**：multipart 落盘、临时文件与原子改名需要在请求层直接控制；
4. **ZIP**：归档是字节流生成，和响应对象在同一层最直接。

浏览器端构建仍然使用 Vite，静态资源由本地服务托管，整体体验与 `flash-debug` 一致。
