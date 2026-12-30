# 토큰 보이저 (token-usage-report)

[English](README.md)

내 컴퓨터에서 **2026년에** 쓴 AI 에이전트(Claude Code, Codex, Gemini CLI, Grok Build, Claude 데스크톱 Cowork 등)의 토큰을 모두 합쳐서 보여 주는 스킬입니다.

실행하면 3D 리포트가 브라우저에서 열립니다. 토큰 하나를 1cm로 쳐서 한 줄로 늘어놓고, 그 줄이 내 책상을 떠나 동네, 도시, 지구를 지나 우주 어디까지 닿는지 따라갑니다.

- **스토리, 탐색:** 책상에서 우주까지 가는 여행. 직접 확대하고 축소하며 돌아다닐 수도 있습니다.
- **여권:** 줄이 닿은 곳마다 받은 스탬프와 기록.
- **데이터:** 월, 일, 에이전트, 모델별 토큰과 비용. CSV로 저장할 수 있습니다.
- **랭킹:** 원하는 사람만 참여하는 익명 순위.
- **공유 링크:** 버튼 하나로 내 여행을 볼 수 있는 웹 링크를 만들고, 이메일로도 보낼 수 있습니다. 받은 사람은 설치하지 않아도 됩니다. 요약 카드 이미지와 MP4 영상도 저장할 수 있습니다.
- **다른 사람들의 신호:** 공개하기로 한 사람들의 여행을 이름 없는 신호로 볼 수 있습니다. https://2026tokenworld.lightsoft.dev/signals
- **비밀 임무:** 우주 곳곳에 손님 일곱 명이 숨어 있습니다. 찾은 것은 여권 맨 뒤에 적히고, 내 브라우저에만 남습니다.
- **14개 언어:** 한국어, 영어, 일본어, 중국어(간체, 번체), 스페인어, 프랑스어, 독일어, 포르투갈어, 러시아어, 베트남어, 인도네시아어, 힌디어, 아랍어.

소스 코드: https://github.com/Zimins/token-voyage

## 설치

Node.js 18 이상이 필요합니다. Claude Code나 Codex에 이렇게 말하면 설치하고 실행까지 합니다.

> https://2026tokenworld.lightsoft.dev/llms.txt 를 읽고 token-usage-report 스킬을 설치한 다음, 실행해서 내 리포트를 보여 줘.

직접 하려면 터미널에 한 줄을 붙여 넣으세요. 새 버전으로 바꿀 때도 같습니다.

Claude Code:

```bash
curl -fsSL https://2026tokenworld.lightsoft.dev/token-usage-report.zip -o /tmp/token-usage-report.zip && mkdir -p ~/.claude/skills && unzip -oq /tmp/token-usage-report.zip -d ~/.claude/skills
```

Codex:

```bash
curl -fsSL https://2026tokenworld.lightsoft.dev/token-usage-report.zip -o /tmp/token-usage-report.zip && mkdir -p ~/.codex/skills && unzip -oq /tmp/token-usage-report.zip -d ~/.codex/skills
```

zip 파일을 이미 받았다면 압축을 풀어 나온 `token-usage-report` 폴더를 `~/.claude/skills`로 옮기면 됩니다. Windows에서는 `%USERPROFILE%\.claude\skills`입니다. Windows용 명령과 예시 리포트는 https://2026tokenworld.lightsoft.dev 에 있습니다.

## 사용

새 세션을 열고 "2026년에 토큰 얼마나 썼어?"라고 물어보세요. Claude Code에서는 `/token-usage-report`, Codex에서는 `$token-usage-report`를 입력해도 됩니다.

AI 없이 직접 실행할 수도 있습니다.

```bash
node ~/.claude/skills/token-usage-report/scripts/report.mjs
```

Codex에 설치했다면 폴더가 `~/.codex/skills`입니다.

리포트는 `~/.token-usage-report/report.html`에 저장됩니다. 3D가 느리거나 열리지 않으면 같은 폴더의 `report-classic.html`(2D)을 여세요. 영상 저장은 Chrome이나 Edge에서 하는 것이 좋습니다.

## 내 데이터는 어디로 가나요

집계는 내 컴퓨터에서만 합니다. 리포트를 만들고 여는 것만으로는 사용량이 어디로도 전송되지 않습니다.

**랭킹에 참여할 때만** 다음 내용이 순위 서버로 갑니다. 리포트의 "랭킹" 화면에서 버튼을 눌러야 하고, 보낼 내용 전체가 버튼 위에 그대로 보입니다.

- 최근 30일 동안 쓴 모델 이름과 모델별 토큰 수 (2027년에 실행하면 2026년 12월 2일~31일)
- 그때 새로 만든 무작위 ID (서버에는 SHA-256 값만 저장)

**공유 링크를 만들 때만** 2026년에 쓴 모델 이름과 모델별 토큰 수, 그리고 원하면 적은 이름이 서버로 가고, 링크를 아는 사람은 누구나 볼 수 있습니다. 날짜, 에이전트, 비용은 올라가지 않습니다. 같은 자리에서 언제든 지울 수 있고, 400일 동안 바꾸지 않은 링크는 저절로 지워집니다. "이메일로 보내기"는 내 메일 프로그램을 여는 것이라 메일 주소가 서버로 가지 않습니다.

이메일과 계정은 묻지 않고, 서버는 IP 주소를 저장하지 않습니다. 다만 서버가 Cloudflare 위에서 돌아가서, 운영자(Lightsoft)는 접속한 IP 주소를 Cloudflare 관리 화면에서 최대 32일 동안 볼 수 있습니다. 랭킹에 참여한 뒤에는 같은 브라우저의 같은 화면에서 언제든 철회하고 데이터를 지울 수 있습니다. 순위와 공유 링크를 아예 빼려면 `--no-ranking`을 붙여 실행하세요.

그 밖에 인터넷은 두 가지에 씁니다. 처음 실행할 때 npm에서 [ccusage](https://github.com/ccusage/ccusage)를 내려받고, 비용을 계산할 때 모델 단가표를 받습니다. ccusage의 익명 사용 통계 전송은 꺼 두었습니다.

## 숫자를 읽을 때

- **2026년만 셉니다.** 1월 1일부터 12월 31일까지의 기록입니다. 다른 해의 기록은 리포트와 순위에 들어가지 않습니다.
- **첫 실행에서는 지난 기록이 일부 빠질 수 있습니다.** Claude Code는 기본 설정에서 30일이 지난 대화 기록을 지웁니다. Claude Code가 남긴 사용량 통계(`stats-cache.json`)가 있으면 지워진 날은 그 값으로 채워 합계에 넣습니다. 채운 값은 부정확할 수 있고 실제보다 많을 수 있으며, 통계에도 없는 날은 빠집니다. 새 버전의 Claude Code는 이 통계를 남은 대화 기록으로 다시 만들어 이미 지워진 날이 빠지므로, 일찍 한 번 실행해 두세요. 한 번 읽은 값은 남습니다. Gemini CLI도 기본 설정에서 30일이 지난 대화 기록을 지웁니다. 첫 실행 뒤로는 30일 안에 한 번씩 실행하면 기록이 이어집니다.
- **비용은 추정치입니다.** API 단가로 환산한 값이라 구독 요금과 다릅니다. 가격을 모르는 사용량은 빠지므로 실제 환산액은 더 클 수 있고, 그런 곳에는 표시가 붙습니다.
- **셀 수 없는 도구가 있습니다.** Cursor는 일부 기록만 남아 합계에 넣지 않습니다. Grok Bot, Windsurf, Kiro, Copilot Chat, Devin, 예전 버전의 Antigravity는 내 컴퓨터에 토큰 수를 남기지 않습니다. 웹(claude.ai, ChatGPT)이나 다른 컴퓨터에서 쓴 양도 빠집니다.
- **초기 순위는 어림값입니다.** 참여자가 적은 동안에는 공개 리더보드로 추정하고, 참여자가 늘수록 실제 데이터에 가까워집니다.
- **공유하기 전에 확인하세요.** 카드와 영상에 대화나 프로젝트 이름은 없고, 직접 지은 이름처럼 널리 알려지지 않은 모델 이름은 "그 밖의 모델"로 표시합니다. 데이터 화면과 CSV에는 모든 모델 이름이 그대로 보입니다. 영상에는 시간대로 어림한 지역도 나옵니다.

## 지우기

랭킹에 참여했거나 공유 링크를 만들었다면, 리포트의 랭킹 화면과 공유 창에서 먼저 지우세요. 그다음 `~/.claude/skills/token-usage-report`(Codex는 `~/.codex/skills/token-usage-report`) 폴더를 지우면 됩니다. `~/.token-usage-report`에는 리포트와 누적 기록이 있습니다. 이 폴더를 지우면 이미 사라진 로그는 다시 셀 수 없습니다.

## 오픈소스 고지

MIT 라이선스입니다. 리포트에는 three.js(MIT), mp4-muxer(MIT), Natural Earth 지도(퍼블릭 도메인)가 들어 있습니다. 고지 전문은 `assets/template.html` 안에 있습니다.
