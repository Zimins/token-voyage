# Token Voyage

[한국어](README.ko.md)

How far do your AI tokens reach? Token Voyage adds up the tokens that AI coding agents (Claude Code, Codex, Gemini CLI, Grok Build, Pi, OpenCode, Claude desktop Cowork and others) used on your computer in 2026, prints them in one line at 1 cm per token, and lets you follow that line from your desk out into space.

![The line passes the Earth](docs/earth.webp)

- Try it with made-up data: https://2026tokenworld.lightsoft.dev/demo/
- Send your own voyage to somebody as a web link, also by email
- See the voyages other people shared: https://2026tokenworld.lightsoft.dev/signals
- Somebody lives out there. If you just pass through, you will not see them. Drift back and forth

## Install

Tell Claude Code or Codex:

> Read https://2026tokenworld.lightsoft.dev/llms.txt, install the token-usage-report skill, then run it and show me my report.

Or do it yourself (Node.js 18 or newer):

```bash
curl -fsSL https://2026tokenworld.lightsoft.dev/token-usage-report.zip -o /tmp/token-usage-report.zip && mkdir -p ~/.claude/skills && unzip -oq /tmp/token-usage-report.zip -d ~/.claude/skills
```

Then ask "How many tokens did I use in 2026?" in a new session. For Codex, use `~/.codex/skills`.

## Privacy

Everything is counted on your computer. Making and opening the report sends no usage data anywhere. Two things work only after you press a button: the anonymous ranking and the share link. [PRIVACY.md](token-usage-ranking/PRIVACY.md) says exactly what is sent and stored.

## What is in here

| Folder | Content |
| --- | --- |
| [`token-usage-report/`](token-usage-report) | The skill: `scripts/` counts the tokens, `assets/template.html` is the built 3D report, `dev/` is its source (three.js, esbuild, 14 languages) |
| [`token-usage-ranking/`](token-usage-ranking) | The server: share links, signals, ranking and the web page (Cloudflare Workers + D1) |

Good places to start reading: [`dev/SPEC.md`](token-usage-report/dev/SPEC.md) for the report, [`SHARE.md`](token-usage-report/dev/SHARE.md) for links and signals, [`SOURCES.md`](token-usage-report/dev/SOURCES.md) for where every number in the scenes comes from.

## Contributing

Pull requests are welcome: a new agent, a better translation, a landmark you miss in the universe. Everyone whose pull request is merged can have a star with their name in the report. See [CONTRIBUTING.md](CONTRIBUTING.md).

## Licence

[MIT](LICENSE). The report contains three.js and mp4-muxer (MIT) and Natural Earth map data (public domain); the full notices are in [`THIRD_PARTY_NOTICES.txt`](token-usage-report/dev/THIRD_PARTY_NOTICES.txt) and inside the built file. The server uses resvg (MPL-2.0) and Pretendard (OFL 1.1) for preview pictures.

Token Voyage is not affiliated with Anthropic, OpenAI or any other maker of the agents it counts.
