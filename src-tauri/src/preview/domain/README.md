# `preview/domain/`

| File | Responsibility |
|---|---|
| `mod.rs` | Declares the sub-modules. |
| `mode.rs` | How a document is served (viewer, edit, thumb; `draft=1`). |
| `url.rs` | `slide://` URL splitting and `Range` header parsing. |
| `bridge.rs` | The injected scripts (bridge, thumb bridge) and `inject_bridge`; embeds the files from `assets/` with `include_str!`. |
