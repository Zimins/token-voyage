# 개인정보 안내 / Privacy

버전 11 · 2026-12-24 / Version 11 · 2026-12-24<br>
운영자 / Operator: **Lightsoft** (https://lightsoft.dev), contact@lightsoft.dev<br>
서비스 주소 / Service address: https://2026tokenworld.lightsoft.dev

## 한국어

리포트를 만들고 여는 것만으로는 사용량을 어디로도 보내지 않습니다. 만들 때는 집계 도구 ccusage(npm)와 모델
가격표를 내려받으므로, 그 서버들은 접속 사실을 압니다. 리포트에서 버튼을 눌러 고르는 기능이 두 가지 있습니다.
**랭킹**(익명 순위)과 **공유 링크**(내 여행을 웹에서 보여 주기)입니다. 둘 다 이메일과 계정을 묻지 않습니다.

### 랭킹: 받는 것

무작위 ID 하나, 그리고 최근 30일 동안 쓴 AI 모델의 이름과 모델별 토큰 수입니다. 제출 내용에 다른 항목이
하나라도 있으면 서버가 거부합니다. 대화 내용, 코드, 프로젝트 이름, 비용을 보내는 항목은 없습니다. 직접 지은
모델 이름을 쓰고 있다면 그 이름도 서버에 도착할 수 있지만, 아래처럼 바꾼 뒤에만 저장합니다. 인터넷 접속이라서
IP 주소와 브라우저 정보도 함께 도착합니다(아래 "IP 주소" 참고).

### 랭킹: 저장하는 것

모델마다 한 줄씩, 아래 네 칸이 전부입니다.

| 칸 | 내용 |
| --- | --- |
| ID | 이 컴퓨터에서 만든 무작위 ID를 SHA-256으로 바꾼 값. 원래 ID는 저장하지 않습니다 |
| 모델 이름 | 널리 알려진 모델 이름과 그 뒤의 짧은 숫자·버전 표시만. 모르는 부분은 잘라 내고, 모르는 이름은 `other`로 바꿉니다 |
| 토큰 수 | 최근 30일 합계 |
| 날짜 | 마지막으로 보낸 날(서버 기준, UTC). 시각은 저장하지 않습니다 |

- **ID가 필요한 이유:** 다시 보낼 때 이전 숫자를 바꾸고, 참여한 사람에게만 순위를 보여 주고,
  본인이 지울 수 있게 하기 위해서입니다. 이름이나 기기 정보로 만든 값이 아닙니다.
- **날짜가 필요한 이유:** 오래된 자료를 자동으로 지우기 위해서입니다.

이와 별도로 하루에 한 번, 모두를 합친 통계를 계산해 저장합니다. 여기에는 ID가 없습니다.

### 공유 링크

리포트에서 링크를 만들면 아래 내용이 웹페이지로 **공개됩니다.** 링크를 아는 사람은 누구나 볼 수 있습니다.

| 칸 | 내용 |
| --- | --- |
| 링크 ID | 공유용으로 따로 만든 무작위 키를 SHA-256으로 바꾼 값의 일부. 랭킹의 ID와 다른 키라서 ID로 둘을 이을 수 없습니다 |
| 이름 | 직접 적었을 때만. 20자까지이고, 비워 두면 저장하지 않습니다 |
| 모델 이름과 토큰 수 | 2026년 합계. 모델 이름은 랭킹과 같은 방법으로 바꾼 뒤 저장합니다 |
| 신호로 표시할지 | 직접 골랐을 때만 켜집니다 |
| 날짜 | 마지막으로 바꾼 날(UTC). 오래된 링크를 자동으로 지우는 데만 쓰고 보여 주지 않습니다 |

- 날짜별 사용량, 에이전트 이름, 비용, 대화 내용은 받지 않습니다.
- 랭킹에도 참여했다면 운영자는 두 자료의 숫자를 견주어 같은 사람의 것이라고 짐작할 수 있습니다. 쓴 기록이 모두 최근
  30일 안에 있을 때 특히 그렇습니다. 운영자는 그렇게 맞춰 보지 않습니다.
- **다른 사람들의 신호**(`/signals`)에는 표시하기로 고른 사람만 나옵니다. 어림한 토큰 수와 많이 쓴 모델 세 개까지만
  보이고, 이름과 링크는 없습니다. 다만 어떤 사람의 링크를 이미 본 사람은 숫자를 견주어 그 신호가 누구 것인지 짐작할
  수 있습니다.
- 검색 엔진에는 링크를 등록하지 말라고 알립니다. 링크를 붙여 넣은 메신저나 SNS는 제목과 미리보기 그림을 가져가서
  따로 보관할 수 있습니다. 링크를 지워도 그쪽에 남은 것은 지울 수 없습니다.
- Cloudflare의 임시 저장소에는 미리보기 그림이 최대 하루, 신호 목록이 1분 남습니다. 그림에는 토큰 수와 거리만 있고
  이름과 링크 ID는 없습니다.
- **이메일로 보내기**는 보는 사람의 메일 프로그램을 열어 줄 뿐입니다. 메일 주소와 메일 내용은 이 서비스로 오지 않습니다.
- 몇 명이 링크를 열었는지 세지 않습니다.
- 다른 사람의 이름을 쓰거나 문제가 있는 링크는 위의 이메일로 알려 주세요. 운영자가 지우면 같은 주소로 다시 올릴 수 없습니다.
  이를 위해 지운 링크의 ID만 따로 남깁니다.

### IP 주소

- 이 서비스는 IP 주소를 저장하지 않습니다. 요청이 한꺼번에 몰리는 것을 막으려고 접속한 네트워크별로
  1분 동안의 요청 수를 세는데, 주소 대신 주소를 알아볼 수 없게 바꾼 값(매일 바뀌는 해시)을 씁니다. 이 값은
  데이터베이스에 넣지 않습니다. Cloudflare가 이 횟수를 얼마 동안 들고 있는지는 확인하지 못했습니다.
- 하지만 요청을 전달하는 **Cloudflare의 접속 기록에는 IP 주소, 시각, 요청 경로, 브라우저 정보가 들어
  있습니다.** 랭킹의 무작위 ID와 공유용 키는 요청 경로에 들어가지 않습니다.
  공유 페이지를 열면 그 링크 ID가 경로에 남습니다. 운영자는 이 기록을 32일 동안 볼 수 있습니다. 끄는
  설정은 찾지 못했습니다. 운영자는 공격을 막는 데만 이 기록을 쓰고, 제출된 사용량과 맞춰 보지 않습니다.
- 이 주소의 안내 페이지를 열거나 스킬을 내려받을 때도 같은 접속 기록이 남습니다. 페이지에는 쿠키와 방문자 분석이
  없습니다.

### 랭킹에서 누가 무엇을 보나요

- 참여한 사람은 자기 합계와 대략적인 순위, 참여자 수, 모델별 통계를 봅니다. 순위는 추정치이고,
  참여자가 많아질수록 정확해집니다.
- 모델은 참여자 5명 이상이 보낸 것만 나오고, 숫자는 반올림합니다. 한 사람이 거의 다 쓴 모델의 숫자는 그 사람의
  숫자와 비슷할 수 있습니다. 여러 번 참여한 사람은 이런 식으로 다른 참여자의 반올림한 숫자를 알아낼 수도
  있습니다. 누구의 숫자인지는 나오지 않습니다.
- 계정이 없어서 누구나 참여할 수 있습니다. 그러니 통계는 공개된 것이나 마찬가지입니다.
- 운영자는 저장된 줄을 볼 수 있지만, 거기에는 누구인지 알려 주는 내용이 없습니다.

### 브라우저에만 남는 것

리포트와 웹페이지는 고른 언어와 설정, 비밀 임무에서 찾은 것을 브라우저의 저장 공간에 적어 둡니다. 비밀 임무에 GitHub 이름을
적었다면 그 이름도 여기에 있습니다. 이 기록은 이 서비스로 보내지 않습니다. 랭킹 ID와 공유용 키도 같은 곳에 있고, 버튼을 눌러
제출하거나 링크를 만들고 바꾸고 지울 때만 서버로 갑니다.

### 지우기

- **공유 링크:** 리포트의 공유 창에서 링크 지우기를 누르면(`DELETE /v1/shares`) 바로 지워지고 링크가 열리지 않습니다.
- **랭킹:** 리포트의 랭킹 화면에서 "철회하고 내 데이터 지우기"를 누르면(`DELETE /v1/submissions`) 내 줄이 바로 모두 지워집니다. 합친 통계에서는
  하루에 한 번 하는 다음 계산 때 빠집니다.
- 400일 넘게 다시 보내지 않으면 자동으로 지워집니다.
- 지우거나 새로 보내서 바뀐 이전 내용은 데이터베이스의 복구 기록에 최대 30일 동안 남습니다. 끌 수 없는 기능이고,
  장애를 복구할 때만 씁니다.
- 랭킹 ID를 잃어버리면(브라우저 기록을 지운 경우 등) 내 자료임을 확인할 방법이 없어 지울 수 없습니다. 400일 뒤 자동으로
  지워집니다. 공유용 키를 잃어버렸다면 링크 주소를 위의 이메일로 보내 주세요. 운영자가 지웁니다.
- 랭킹 ID나 공유용 키를 아는 사람은 내 자료를 바꾸고 지울 수 있습니다. 남에게 알려 주지 마세요. 공유 링크에는 키가
  들어 있지 않으므로 링크는 보내도 됩니다.

## English

Making and opening the report sends no usage data. To make it, the script downloads the counting tool ccusage (from
npm) and a table of model prices, and those servers see the connection. The report has two features that work only after you press a button: the
**ranking** (an anonymous rank) and the **share link** (your voyage on a web page). Neither asks for an email address
or an account.

### Ranking: what it receives

One random ID, and the names of the AI models used in the last 30 days with the number of tokens for each.
If the submission has any other field, the server refuses it. There is no field for conversations, code, project
names or costs. If you use a model name of your own, that name can reach the server too, but it is stored only
after the change described below. As with every internet connection, your IP address and browser details arrive
too (see "IP addresses").

### Ranking: what it stores

One row per model, with these four columns and nothing more.

| Column | Content |
| --- | --- |
| ID | SHA-256 of a random ID made on this computer. The ID itself is not stored |
| Model name | Widely known model names, with short numbers and version marks after them. Unknown parts are cut off, and an unknown name becomes `other` |
| Tokens | Total of the last 30 days |
| Day | The day of the last submission (server clock, UTC). The time is not stored |

- **Why the ID:** to replace your earlier numbers when you send again, to show the ranking only to people who
  take part, and to let you delete your data. It is not made from your name or device.
- **Why the day:** to delete old data automatically.

Once a day the service also computes and stores statistics over everybody. They contain no IDs.

### Share links

When you create a link in the report, the following becomes **public** on a web page. Anyone who has the link can see it.

| Column | Content |
| --- | --- |
| Link ID | Part of the SHA-256 of a random key made only for sharing. It is not the ID of the ranking, so the two cannot be connected by an ID |
| Name | Only if you type one. Up to 20 characters; nothing is stored when it is empty |
| Model names and tokens | Totals for 2026. Model names are changed in the same way as for the ranking before they are stored |
| Show as a signal | On only if you choose it |
| Day | The day of the last change (UTC). Used only to delete old links automatically, never shown |

- It does not receive usage per day, agent names, costs or conversations.
- If you also take part in the ranking, the operator could guess from the numbers that both belong to one person, above all
  when all your usage is from the last 30 days. The operator does not match them.
- **Signals from others** (`/signals`) shows only people who chose it, with a rounded token count and up to three of their
  top models, without name or link. Somebody who has already seen a person's link may guess from the numbers which signal
  is theirs.
- Search engines are asked not to list the links. Chat apps and social networks where a link is pasted fetch its title and
  preview picture and may keep them. Deleting the link does not delete those copies.
- Cloudflare's cache keeps the preview picture for up to a day and the list of signals for a minute. The picture shows only
  the amount of tokens and the distance, no name and no link ID.
- **Send by email** only opens your own mail program. No email address and no message reaches this service.
- Nobody counts how many people open a link.
- If a link uses somebody else's name or is harmful, write to the address above. When the operator deletes it, it cannot be
  published again under the same address. For this, the ID of the deleted link is kept.

### IP addresses

- The service itself does not store IP addresses. To stop floods it counts requests per network and minute, and
  uses a scrambled value (a hash that changes every day) instead of the address. This value is not put into the
  database. We could not find out how long Cloudflare holds these counts.
- But **the traffic records of Cloudflare, which delivers the requests, contain the IP address, the time, the
  request path and browser details.** The random ID of the ranking and the key for sharing are
  not part of the request path. When a shared page is opened, its link ID is. The operator can read these
  records for 32 days. We found no switch to turn them off. The operator uses them only against attacks and does
  not match them with submitted usage.
- The same records are made when somebody opens the page at this address or downloads the skill. The page has no
  cookies and no visitor analytics.

### Who sees what in the ranking

- Participants see their own total and approximate rank, the number of participants, and statistics per model.
  The rank is an estimate and gets more accurate with more participants.
- A model is shown only when at least 5 installs sent it, and numbers are rounded. If one install has most of a
  model's tokens, the number can be close to that install's own. Somebody who creates several installs may work
  out another participant's rounded number in this way. It is not shown whose number it is.
- There are no accounts, so anyone can take part. Treat the statistics as public.
- The operator can see the stored rows, but nothing in them says who you are.

### What stays in the browser

The report and the web pages keep the language and settings you chose and what you found in the secret missions in the
storage of your browser. If you typed your GitHub name for the secret missions, it is there too. None of this is sent to
this service. The ID of the ranking and the key for sharing are kept in the same place, and go to the server only when you press a button to
submit, or to make, change or delete a link.

### Deleting

- **Share link:** "Delete link" in the share panel of the report (`DELETE /v1/shares`) deletes it at once, and the link no
  longer opens.
- **Ranking:** "Withdraw and delete my data" on the Rank screen of the report (`DELETE /v1/submissions`) removes all your rows at once. The statistics over
  everybody follow at the next daily computation.
- Data that is not sent again for more than 400 days is deleted automatically.
- The recovery history of the database keeps deleted or replaced rows for up to 30 days. It cannot be turned off
  and is used only to recover from a failure.
- If you lose the ID of the ranking (for example by clearing the browser's data), there is no way to show which rows are
  yours, so they cannot be deleted. They are deleted automatically after 400 days. If you lost the key for sharing, send
  the link to the address above and the operator deletes it.
- Anyone who knows your ranking ID or your key for sharing can replace and delete your data. Do not give them away. The
  share link does not contain the key, so the link is safe to send.
