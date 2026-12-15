# 02 · 包结构和依赖方向

```text
packages/
├── flash-share/       # 公开入口：bin + config export
├── cli/                # @flash-share/cli
├── core/               # @flash-share/core
├── server/             # @flash-share/server
├── web/                # @flash-share/web
├── types/              # @flash-share/types
├── config/             # @flash-share/config
└── utils/              # @flash-share/utils
```

依赖方向：

```text
types ◄── utils ◄── config
  ▲        ▲          ▲
  │        └──────────┤
  ├── server ◄── core ─┘
  │      ▲        │
  │      └── web  │
  └── cli ────────┘
          │
          └──> @flash-nexus/sdk
```

约束：

- `types` 不依赖任何业务包。
- `utils` 不依赖业务包，但分成两个入口：
  - ```flash-share/utils``` 只包含浏览器可用的格式化与 MIME 逻辑；
  - ```flash-share/utils/node``` 包含依赖 `node:fs` 的路径安全与 ZIP 实现。
- `config` 不依赖 server / core / cli。
- `server` 不启动客户端进程，不解析命令行参数。
- `web` 不导入 Node API。
- `cli` 不直接操作 HTTP 细节或 Tunnel 细节。
- `core` 是唯一编排运行时的地方。
- `flash-share` 根包只做用户入口和配置导出。

## 发布边界

第一阶段的公共 npm 包：

- `flash-share`
- ```flash-share/server```
- ```flash-share/utils```
- ```flash-share/types```

```flash-share/core```、```flash-share/cli```、```flash-share/config```、```flash-share/web``` 可以先作为
内部 workspace 包，等 API 稳定后再决定是否公开发布。
