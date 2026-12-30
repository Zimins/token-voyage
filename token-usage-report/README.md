# Token Voyage (token-usage-report)

[한국어](README.ko.md)

A skill for Claude Code and Codex. It adds up the tokens that AI agents (Claude Code, Codex, Gemini CLI, Grok Build, Pi, OpenCode, Claude desktop Cowork and others) used on your computer **in 2026**, and shows them as an interactive 3D report.

Each token becomes one character, 1 cm wide. Printed in one line, your tokens leave your desk, pass your street, your city and the Earth, and reach as far into space as your usage takes them.

- **Story and Explore:** a trip from your desk into space. You can also zoom and look around freely.
- **Passport:** a stamp for every place the line reaches, and your records.
- **Data:** tokens and cost by month, day, agent and model, with CSV export.
- **Share link:** one button makes a web link to your voyage, and you can send it by email. Whoever opens it does not need to install anything. You can also save a summary card as an image and an MP4 video.
- **Signals from others:** the voyages of people who chose to be shown, without names. https://2026tokenworld.lightsoft.dev/signals
- **Rank:** an anonymous ranking, only for people who choose to take part.
- **Secret missions:** seven visitors are hiding in space. What you find is written down at the end of the passport and stays in your browser.
- **14 languages:** Korean, English, Japanese, Chinese (simplified and traditional), Spanish, French, German, Portuguese, Russian, Vietnamese, Indonesian, Hindi and Arabic.

Source code: https://github.com/Zimins/token-voyage

## Install

You need Node.js 18 or newer. Say this to Claude Code or Codex, and it installs the skill and runs it:

> Read https://2026tokenworld.lightsoft.dev/llms.txt, install the token-usage-report skill, then run it and show me my report.

Or paste one line into a terminal. The same line updates an older version.

Claude Code:

```bash
curl -fsSL https://2026tokenworld.lightsoft.dev/token-usage-report.zip -o /tmp/token-usage-report.zip && mkdir -p ~/.claude/skills && unzip -oq /tmp/token-usage-report.zip -d ~/.claude/skills
```

Codex:

```bash
curl -fsSL https://2026tokenworld.lightsoft.dev/token-usage-report.zip -o /tmp/token-usage-report.zip && mkdir -p ~/.codex/skills && unzip -oq /tmp/token-usage-report.zip -d ~/.codex/skills
```

If you already have the zip, unpack it and move the folder `token-usage-report` into `~/.claude/skills` (on Windows: `%USERPROFILE%\.claude\skills`). The command for Windows and a sample report are at https://2026tokenworld.lightsoft.dev/en.

## Use

Open a new session and ask "How many tokens did I use in 2026?" You can also type `/token-usage-report` in Claude Code or `$token-usage-report` in Codex.

It works without an AI, too:

```bash
node ~/.claude/skills/token-usage-report/scripts/report.mjs
```

After a Codex install the folder is `~/.codex/skills`.

The report is saved as `~/.token-usage-report/report.html` and follows the language of your browser. The text in the terminal is Korean. If the 3D report is slow or does not open, use `report-classic.html` in the same folder (2D, in Korean only). To save a video, use Chrome or Edge.

## Where your data goes

Everything is counted on your computer. Making and opening the report sends no usage data anywhere.

**Only if you join the ranking**, by pressing the button on the Rank screen, the following goes to the ranking server. The complete content is shown above the button.

- the names of the models you used in the last 30 days and the tokens per model (if you run it in 2027: 2 to 31 December 2026)
- a new random ID (the server stores only its SHA-256)

**Only if you create a share link**, the model names and tokens per model for 2026 and, if you type one, a name go to the server. Anyone who has the link can see them. Dates, agents and costs are not sent. You can delete the link in the same place at any time. A link that has not been changed for 400 days is deleted automatically. "Send by email" opens your own mail program; no email address reaches the server.

The server asks for no email address or account and does not store IP addresses. It runs on Cloudflare, though, so the operator (Lightsoft) can see the IP addresses of connections in the Cloudflare dashboard for up to 32 days. You can leave the ranking and delete your data on the same screen in the same browser. To make a report without the ranking and share links, add `--no-ranking`.

The internet is used for two more things: downloading [ccusage](https://github.com/ccusage/ccusage) from npm on the first run, and a table of model prices to estimate costs. The anonymous usage statistics of ccusage are turned off.

## Reading the numbers

- **Only 2026 is counted**, from 1 January to 31 December. Other years appear neither in the report nor in the ranking.
- **On the first run, part of the past can be missing.** By default Claude Code deletes conversations after 30 days. If Claude Code has kept its own usage statistics (`stats-cache.json`), deleted days are filled in from them and added to the total. Those filled numbers may be inaccurate and can be higher than what you really used, and days the statistics do not have stay missing. Newer versions of Claude Code rebuild these statistics from the conversations still on disk, which drops days already deleted, so run the report early: what it has read once is kept. Gemini CLI also deletes conversations after 30 days by default. After the first run, running the report at least every 30 days keeps the record complete.
- **Costs are estimates.** They use API prices, so they differ from what a subscription costs. Usage without a known price is left out and marked, so the real amount can be higher.
- **Some tools cannot be counted.** Cursor keeps only part of its records, so it is not in the total. Grok Bot, Windsurf, Kiro, Copilot Chat, Devin and older versions of Antigravity leave no token counts on your computer. Usage on the web (claude.ai, ChatGPT) and on other computers is missing too.
- **Early ranks are rough.** While few people take part, the rank is estimated from public leaderboards. It gets more accurate with more participants.
- **Look before you share.** Pictures and videos contain no conversations or project names, and model names that are not publicly known appear as "Other models". The Data screen and its CSV files show every model name as it is. A video also shows a region guessed from your time zone.

## Remove

If you joined the ranking or created a share link, delete those first: on the Rank screen and in the share panel of the report. Then delete the folder `~/.claude/skills/token-usage-report` (Codex: `~/.codex/skills/token-usage-report`). `~/.token-usage-report` holds your reports and the saved history. If you delete it, usage whose logs are already gone cannot be counted again.

## Open-source notices

MIT licence. The report contains three.js (MIT), mp4-muxer (MIT) and Natural Earth map data (public domain). The full notices are inside `assets/template.html`.
