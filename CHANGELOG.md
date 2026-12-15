# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## v0.1.1

### Added

- Local file and directory sharing over HTTP with a dark glassmorphism web UI.
- Read-only sharing by default, with an opt-in write mode that accepts uploads back.
- Optional access token protection carried by header, Bearer token or query parameter.
- Directory browsing, recursive search, text/code/Markdown/PDF/image/media previews.
- Streaming ZIP download of any directory and drag-and-drop upload.
- pnpm monorepo published to npm: `flash-share` plus `@flash-share/{cli,core,server,web,types,config,utils}`.
- GitHub Actions release workflow that publishes through npm trusted publishing (OIDC).
