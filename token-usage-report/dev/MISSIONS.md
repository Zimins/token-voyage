# Secret missions (easter eggs)

The user's words: "이스터에그 챌린지 같은거도 추가하자. 예를 들어 스크롤 왔다갔다 하면서 외계인 찾기, 몇명과 공유하기, pr 날리기, 등 창의적인."

Hidden, small and funny. Nobody has to notice them; whoever plays around is rewarded. Nothing here is sent anywhere: the state
lives in this browser (`token-voyage:missions:v1`), and the server stores nothing new.

## The seven visitors

Seven shy aliens live at seven distances. A visitor is not shown on the straight way through. **Scrolling back and forth around its
distance** makes it curious: 3 changes of direction within ±0.35 decades of its place and within 6 seconds of movement. Then it peeks out
from behind something, looks at you for 7 seconds, and hides again. Choosing it (click, tap, or its row in the list "in view" of explore
mode, so also by keyboard and screen reader) catches it: it waves, a toast names it, and it is entered in the passport.
Works with the wheel, pinch, + and - keys, the rail and the scrolling of the story: only the course of the view's log10 distance counts.

| id | log10 m (about) | where | character |
| --- | --- | --- | --- |
| lamp | -0.3 | behind the laptop on the desk | the size of a paper clip, reads the terms of service to the end |
| hedge | 1.1 | behind the hedge of the house | has been looking for its way home since spring |
| roof | 3.6 | over the roofs of the city, in a tiny saucer | parks badly |
| farside | 8.7 | peeks out behind the Moon | insists nobody lives there |
| belt | 11.6 | rides a rock in the asteroid belt | collects lost semicolons |
| proxima | 16.6 | near Proxima Centauri | got your first message four years late |
| between | 22.6 | between the galaxies | just wanted some quiet |

- Drawn by us (canvas or SVG path, no emoji, no image files, no likeness of a known character), each clearly different, in the style of the neon
  stamps; readable on dark and bright scenes; at least 44×44 px to touch. Peeking = sliding out from behind an edge; with reduced motion it simply appears.
- Same rules as all scenes: no `Math.random`, no clock in the drawing; nothing appears with `freeze=1`, while recording a video, in pictures, or while a panel is open.
- A first quiet hint after 3 changes of direction anywhere where nobody lives: a short line once per session, e.g. "방금 뭔가 움직인 것 같은데…".
- No joke says that somebody reads the user's prompts or files: the report does not, and a joke must not sound as if it did.
- A visitor missed once can come straight back; one already greeted, or ignored twice, rests for 45 seconds.
- They also live on `/s/<id>` and `/signals` (state per site and browser).

## The missions

A section "비밀 임무" at the end of the passport. Before anything is found it shows only a riddle ("우주에는 천천히 두 번 보는 사람에게만 보이는 것들이 있습니다.") and
0 / 7 outlines. A mission shows its riddle until it is done, then its name, a stamp-like mark and what it was.

1. **First contact / 일곱 손님**: catch 1, 3, 7 visitors.
2. **Send a signal / 신호 보내기**: hand on the share link 1, 3, 10 times (a press of copy, email or send counts once per 20 seconds and only when a link exists). Says "times", not
   "people": we do not know who opened it, and the server does not count.
3. **Pale blue dot / 창백한 푸른 점**: from beyond 6×10¹² m, find the Earth (or the Solar System's label) and choose it.
4. **There and back / 왕복 여행**: from the desk to the edge of the universe and back to the desk in under 20 seconds, by hand.
5. **Polyglot / 열네 개의 인사**: look at the report in 5 languages.
6. **Midnight rover** is NOT made: no time of day is recorded (rule of the badges).
7. **Crew / 승무원**: send a pull request that is merged. Contributors add one line to `src/data/crew.json` (`{ "github": "name", "for": "what it was" }`). Each becomes a small named star in the
   constellation "Crew" in the galaxy scene (order in the file decides the place). The mission card has a field for one's GitHub name; if it is in the list of this version, the mission is done.
   It links to `REPO_URL` with the text how to join. The name typed there stays in the browser. The list starts with `Zimins`.
8. **All of them, Crew being a bonus** (nobody needs a merged pull request to finish; an unfinished Crew is also left out of the count): a golden "여행자 / Voyager" mark, and the line shimmers in all colours for the session (off again in the same place).

Counter in explore mode: a very small antenna icon with "n / 7" appears in the lower row only after the first visitor is caught.
