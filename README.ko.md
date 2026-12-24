# 토큰 보이저 (Token Voyage)

[English](README.md)

내가 쓴 AI 토큰은 어디까지 닿을까요? 토큰 보이저는 내 컴퓨터의 AI 에이전트(Claude Code, Codex, Gemini CLI, Grok Build, Pi, OpenCode, Claude 데스크톱 Cowork 등)가 2026년에 쓴 토큰을 모두 더합니다. 토큰 하나를 1cm로 쳐서 한 줄로 인쇄하고, 그 줄을 따라 책상에서 우주까지 갑니다.

![지구를 지나는 줄](docs/earth.webp)

- 지어낸 데이터로 먼저 보기: https://2026tokenworld.lightsoft.dev/demo/
- 내 여행을 웹 링크나 이메일로 다른 사람에게 보내기
- 다른 사람들이 공개한 여행 보기: https://2026tokenworld.lightsoft.dev/signals
- 우주 어딘가에 누가 숨어 있습니다. 그냥 지나가면 보이지 않으니 왔다 갔다 해 보세요

## 설치

Claude Code나 Codex에 이렇게 말하세요.

> https://2026tokenworld.lightsoft.dev/llms.txt 를 읽고 token-usage-report 스킬을 설치한 다음, 실행해서 내 리포트를 보여 줘.

직접 하려면 터미널에 한 줄을 붙여 넣으세요. Node.js 18 이상이 필요합니다.

```bash
curl -fsSL https://2026tokenworld.lightsoft.dev/token-usage-report.zip -o /tmp/token-usage-report.zip && mkdir -p ~/.claude/skills && unzip -oq /tmp/token-usage-report.zip -d ~/.claude/skills
```

새 세션에서 "2026년에 토큰 얼마나 썼어?"라고 물어보면 됩니다. Codex에서는 `~/.codex/skills`에 넣으세요. 자세한 사용법은 [스킬 README](token-usage-report/README.ko.md)에 있습니다.

## 개인정보

집계는 내 컴퓨터에서만 합니다. 리포트를 만들고 여는 것만으로는 사용량이 어디로도 전송되지 않습니다. 버튼을 눌러야 작동하는 것은 익명 랭킹과 공유 링크 두 가지입니다. 무엇을 보내고 저장하는지는 [PRIVACY.md](token-usage-ranking/PRIVACY.md)에 있습니다.

## 폴더

| 폴더 | 내용 |
| --- | --- |
| [`token-usage-report/`](token-usage-report) | 스킬. `scripts/`가 토큰을 세고, `assets/template.html`은 빌드된 3D 리포트, `dev/`는 그 소스입니다(three.js, esbuild, 14개 언어) |
| [`token-usage-ranking/`](token-usage-ranking) | 서버. 공유 링크, 신호, 랭킹, 안내 페이지(Cloudflare Workers + D1) |

## 함께 만들기

PR을 환영합니다. 새 에이전트 지원, 더 자연스러운 번역, 우주에 빠진 이정표 모두 좋습니다. PR이 병합된 사람은 리포트의 우주에 자기 이름이 붙은 별을 가질 수 있습니다. [CONTRIBUTING.md](CONTRIBUTING.md)를 보세요.

## 라이선스

[MIT](LICENSE)입니다. 함께 쓰는 오픈소스의 고지는 [`THIRD_PARTY_NOTICES.txt`](token-usage-report/dev/THIRD_PARTY_NOTICES.txt)에 있습니다. 이 프로젝트는 Anthropic, OpenAI 등 집계 대상 에이전트를 만든 회사와 관계가 없습니다.
