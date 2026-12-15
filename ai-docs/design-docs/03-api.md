# 03 · HTTP 协议

所有接口位于 `/api/v1`，返回 JSON。错误响应形如：

```json
{ "error": "Not found: a.txt", "code": "not_found" }
```

## 会话

```text
GET /api/v1/session
```

```json
{
  "name": "docs",
  "rootName": "docs",
  "singleFile": false,
  "localUrl": "http://127.0.0.1:4526",
  "publicUrl": "https://example.trycloudflare.com",
  "writeEnabled": false,
  "authRequired": false,
  "hiddenExcluded": true,
  "createdAt": "2026-01-01T00:00:00.000Z",
  "totals": { "files": 12, "directories": 3, "size": 20480, "truncated": false }
}
```

## 目录

```text
GET /api/v1/tree?path=docs
```

`path` 是相对共享根目录的 POSIX 路径，根目录为空字符串。

## 文件元数据与预览

```text
GET /api/v1/file?path=docs/notes.md
GET /api/v1/content?path=docs/notes.md
```

`content` 只返回文本，超过预览预算时截断并标记 `truncated`。二进制文件返回 `unsupported`。

## 下载

```text
GET /api/v1/download?path=docs/report.pdf   # attachment
GET /api/v1/raw?path=docs/photo.png          # inline
GET /api/v1/archive?path=docs                # ZIP
```

`download` 与 `raw` 支持 Range 请求，返回 `206` 和 `Content-Range`。
`archive` 流式生成，不在内存中缓存整个压缩包。

## 上传

```text
POST /api/v1/upload?path=docs
Content-Type: multipart/form-data
```

字段名 `files`。已存在的同名文件返回 `409`，不会被覆盖。
未开启 `write` 时返回 `403`。

## 鉴权

令牌可以通过三种方式携带，优先级从高到低：

1. `x-flash-share-token` 请求头；
2. `Authorization: Bearer <token>`；
3. `?token=<token>` 查询参数，用于无法自定义请求头的场景，例如图片标签和下载链接。
