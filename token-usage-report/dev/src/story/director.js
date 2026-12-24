// 디렉터: 스토리 시간 → 그릴 상태. state(time, out) 은 순수 함수다(같은 시간·같은 타임라인·같은 설정이면 같은 결과).
// 재생·일시정지·슬라이드 이동과 입력(키보드·탭·휠·쓸어넘기기)도 맡는다.
// 상태의 모양은 SPEC A.8 이다.
import { buildTimeline } from './timeline.js';
import { countAt } from './countup.js';
import { clamp, ease, lerp, smoothstep } from '../util/ease.js';
import { on, isTyping } from '../util/dom.js';

export const EVENT_DURATION = 1.2; // 슬라이드 이벤트의 기본 길이(초)

// 스토리의 휠 입력을 "한 번 밀면 한 장" 으로 바꾼다 (순수 계산, 테스트 대상). gate(timeStampMs, deltaY) → -1 | 0 | 1
//   · 앞 이벤트와 gap ms 넘게 떨어져 있으면 새 손짓이다: 처음으로 floor 를 넘는 이벤트에서 한 장.
//   · 같은 손짓 안에서는(트랙패드의 관성 포함) 다시 넘기지 않는다. 단, 직전에 넘긴 뒤 cooldown ms 가 지났고
//     그 뒤 가장 작았던 크기의 push 배 이상이면서 minPush 이상으로 다시 커지면 관성 중에 새로 민 것으로 본다.
export function createWheelGate({ gap = 180, floor = 12, push = 3, minPush = 40, cooldown = 350 } = {}) {
  let lastEvent = -Infinity, lastStep = -Infinity, low = Infinity, stepped = false;
  return (time, deltaY) => {
    const size = Math.abs(deltaY), fresh = time - lastEvent > gap;
    lastEvent = time;
    if (fresh) { stepped = false; low = Infinity; }
    let step = 0;
    if (size >= floor) {
      if (!stepped) step = Math.sign(deltaY);
      else if (time - lastStep > cooldown && size >= minPush && size >= push * low) step = Math.sign(deltaY);
    }
    // 넘긴 직후(cooldown 안)에는 손짓이 아직 커지는 중일 수 있다: 그동안은 기준을 지금 크기로 둔다.
    low = step || time - lastStep <= cooldown ? size : Math.min(low, size);
    if (step) { lastStep = time; stepped = true; }
    return step;
  };
}

export function createDirector(app) {
  let timeline = buildTimeline(app);
  let lastIndex = -1;
  // 상태 객체. state(time, out) 은 out 을 채워 돌려준다: 엔진은 자기 것(createState)을 넘기고, out 을 주지 않으면 디렉터의 임시 객체를 쓴다.
  // 그래서 다른 모듈이 아무 때나 state(다른 시간) 을 불러도 지금 그리는 프레임의 frame.story 는 바뀌지 않는다.
  const createState = () => ({
    time: 0, index: 0, id: '', slide: null, local: 0, progress: 0, duration: 0,
    camera: { log: 0, poseOverride: null, override: { yaw: null, pitch: null, dist: null, target: null, mix: 1 } },
    lines: [], reachTokens: null, labels: 1, events: [], eventPool: [],
  });
  const scratch = createState();

  function indexAt(time) {
    const s = timeline.slides;
    let i = 0;
    while (i < s.length - 1 && time >= s[i + 1].start) i++;
    return i;
  }

  function state(time, out = scratch) {
    const slides = timeline.slides;
    if (!slides.length) return null;
    const st = out;
    const t = clamp(time, 0, timeline.duration);
    const i = indexAt(t), slide = slides[i], last = i === slides.length - 1;
    const local = t - slide.start;
    st.time = t; st.index = i; st.id = slide.id; st.slide = slide; st.local = local; st.duration = timeline.duration;
    st.progress = slide.duration > 0 ? clamp(local / slide.duration) : 1;
    // 카메라: 움직임 줄이기에서는 날아가지 않고 도착 지점을 바로 보여 준다(컷).
    const cam = slide.camera;
    const k = app.reducedMotion ? 1 : ease(cam.ease)(st.progress);
    st.camera.log = lerp(cam.fromLog, cam.toLog, k);
    // 자세 덮어쓰기: 슬라이드 처음 fadeIn 초 동안 들어오고 마지막 fadeOut 초 동안 풀린다(기본 0.6). 첫 슬라이드의 들어옴과 마지막 슬라이드의 풀림은 없다.
    const po = cam.poseOverride;
    if (po) {
      const o = st.camera.override;
      o.yaw = po.yaw ?? null; o.pitch = po.pitch ?? null; o.dist = po.dist ?? null; o.target = po.target ?? null;
      const fadeIn = po.fadeIn ?? 0.6, fadeOut = po.fadeOut ?? 0.6;
      o.mix = app.reducedMotion ? 1
        : (i === 0 || fadeIn <= 0 ? 1 : smoothstep(0, fadeIn, local)) * (last || fadeOut <= 0 ? 1 : 1 - smoothstep(slide.duration - fadeOut, slide.duration, local));
      st.camera.poseOverride = o;
    } else st.camera.poseOverride = null;
    // 자막: 줄마다 제 시각에 나타나고, 슬라이드가 끝날 때 함께 사라진다(마지막 슬라이드는 남는다).
    const fadeOutAll = last ? 1 : 1 - smoothstep(slide.duration - 0.45, slide.duration - 0.05, local);
    const lines = slide.lines;
    for (let j = 0; j < lines.length; j++) {
      const line = lines[j], target = st.lines[j] ?? (st.lines[j] = { style: '', text: '', alpha: 0, rise: 0 });
      const appear = smoothstep(line.at ?? 0, (line.at ?? 0) + 0.5, local);
      target.style = line.style;
      target.alpha = appear * fadeOutAll * (line.until == null ? 1 : 1 - smoothstep(line.until - 0.4, line.until, local)); // until: 그때까지만 머무는 줄
      target.rise = app.reducedMotion ? 0 : 1 - appear; // 0 = 제자리, 1 = 아래에서 올라오는 중
      if (line.count) {
        const p = (local - (line.at ?? 0)) / line.count.duration;
        target.text = p >= 1 || app.reducedMotion ? line.text : app.fmt.full(countAt(line.count.value, p));
      } else target.text = line.text;
    }
    st.lines.length = lines.length;
    st.labels = slide.labels === false ? (app.reducedMotion ? 0 : 1 - smoothstep(0, 0.7, local)) : 1; // 장면 라벨의 투명도
    st.reachTokens = slide.reachTokens ? slide.reachTokens(st.progress, local) : null;
    // 이벤트: 지금 진행 중인 것만, 시간의 순수 함수로. { type, id, age(초), k(0..1), data }
    let n = 0;
    const events = slide.events;
    for (let j = 0; j < events.length; j++) {
      const e = events[j], dur = e.duration ?? EVENT_DURATION, age = local - e.at;
      if (age < 0 || age >= dur) continue;
      const item = st.eventPool[n] ?? (st.eventPool[n] = { type: '', id: '', age: 0, k: 0, data: null });
      item.type = e.type; item.id = e.id; item.age = age; item.k = dur > 0 ? age / dur : 1; item.data = e.data ?? null;
      st.events[n++] = item;
    }
    st.events.length = n;
    return st;
  }

  function notify() {
    const i = indexAt(director.time);
    if (i !== lastIndex && timeline.slides.length) { lastIndex = i; app.bus.emit('story:slide', { index: i, id: timeline.slides[i].id, slide: timeline.slides[i], count: timeline.slides.length }); }
  }
  const setPlaying = (value) => { if (director.playing !== value) { director.playing = value; app.bus.emit('story:play', value); app.engine?.requestRender(); } };

  const director = {
    time: 0,
    playing: false,
    get timeline() { return timeline; },
    get duration() { return timeline.duration; },
    get index() { return indexAt(director.time); },
    state,
    createState,
    indexAt,
    // 화면 루프가 매 프레임 부른다.
    update(dt) {
      if (!director.playing) return;
      director.time = Math.min(timeline.duration, director.time + dt);
      if (director.time >= timeline.duration) setPlaying(false);
      notify();
    },
    // 스토리 시간을 옮긴다. 화면도 다시 그리게 한다(곧바로 engine.renderFrame 을 부르면 그 예약은 취소된다).
    seek(time) { director.time = clamp(time, 0, timeline.duration); notify(); app.engine?.requestRender(); },
    // 슬라이드로 이동. offset 을 주지 않으면 재생 중에는 처음부터, 멈춰 있으면 자막이 다 나온 시점(settle)으로 간다.
    goto(target, offset = null) {
      const slides = timeline.slides;
      const i = typeof target === 'number' ? clamp(Math.round(target), 0, slides.length - 1) : slides.findIndex((s) => s.id === target);
      if (i < 0 || !slides[i]) return false;
      const at = offset ?? (director.playing ? 0 : slides[i].settle);
      director.seek(slides[i].start + Math.min(at, Math.max(0, slides[i].duration - 0.001)));
      return true;
    },
    next() { const i = indexAt(director.time); if (i < timeline.slides.length - 1) director.goto(i + 1); else director.seek(timeline.duration); },
    prev() {
      const i = indexAt(director.time), slide = timeline.slides[i];
      if (director.playing && director.time - slide.start > 1.2) director.goto(i, 0); else director.goto(Math.max(0, i - 1));
    },
    play() {
      if (!timeline.slides.length) return;
      if (director.time >= timeline.duration - 0.01) director.time = 0;
      setPlaying(true); notify();
    },
    pause() { setPlaying(false); },
    toggle() { if (director.playing) director.pause(); else director.play(); },
    // 언어·기간·랭킹이 바뀌면 타임라인을 다시 만든다. 보던 슬라이드를 유지한다.
    rebuild() {
      const id = timeline.slides[indexAt(director.time)]?.id;
      timeline = buildTimeline(app);
      lastIndex = -1;
      if (!director.goto(id ?? 0)) director.seek(0);
    },
  };
  return director;
}

export function init(app) {
  const director = createDirector(app);
  app.director = director;
  app.bus.on('lang', () => director.rebuild());
  // 기간을 바꾸면 처음부터 다시 들려준다: 틀던 중이면 이어서 틀고, 멈춰 있었으면 첫 슬라이드의 글이 다 나온 상태로 세운다(빈 책상만 남지 않게).
  app.bus.on('period', () => { director.rebuild(); director.goto(0); });
  app.bus.on('rank', () => director.rebuild()); // 랭킹 통계가 생기거나 사라지면 랭킹 슬라이드가 들어오거나 빠진다
  // 아직 한 번도 틀지 않은 이야기에 들어오면 글이 다 나온 첫 슬라이드를 보여 준다. 곧바로 트는 쪽(main.js)은 0초부터 시작한다.
  app.bus.on('mode', ({ mode }) => { if (mode !== 'story') director.pause(); else if (!director.playing && director.time === 0) director.goto(0); });

  // 입력: 스토리 모드이고 패널이 닫혀 있을 때만
  const active = () => app.settings.get('mode') === 'story' && !app.ui.panelOpen();
  on(window, 'keydown', (e) => {
    if (!active() || isTyping(e.target) || e.metaKey || e.ctrlKey || e.altKey) return;
    const rtl = app.lang.dir === 'rtl';
    // 빈칸은 초점이 놓인 단추를 누르는 글쇠다. 이미 고른 모드 탭은 눌러도 할 일이 없으므로 재생에 쓴다 (스토리 탭으로 돌아온 직후). k 는 언제나 재생이다.
    if (e.key === ' ' || e.key === 'k') { if (e.key === ' ' && e.target instanceof HTMLButtonElement && !e.target.matches('[aria-current="page"]')) return; director.toggle(); }
    else if (e.key === (rtl ? 'ArrowLeft' : 'ArrowRight') || e.key === 'ArrowDown' || e.key === 'PageDown') director.next();
    else if (e.key === (rtl ? 'ArrowRight' : 'ArrowLeft') || e.key === 'ArrowUp' || e.key === 'PageUp') director.prev();
    else if (e.key === 'Home') director.goto(0);
    else if (e.key === 'End') director.goto(director.timeline.slides.length - 1);
    else return;
    e.preventDefault();
  });
  const stage = app.dom?.stage;
  if (!stage) return;
  let down = null;
  on(stage, 'pointerdown', (e) => { down = active() && e.button === 0 && e.isPrimary ? { x: e.clientX, y: e.clientY } : null; }); // 왼쪽 단추 · 첫 손가락만
  for (const type of ['pointercancel', 'contextmenu']) on(stage, type, () => { down = null; });
  on(stage, 'pointerup', (e) => {
    if (!down || !active()) { down = null; return; }
    const dx = e.clientX - down.x, dy = e.clientY - down.y;
    down = null;
    const rect = stage.getBoundingClientRect();
    if (Math.abs(dx) < 8 && Math.abs(dy) < 8) { // 탭: 왼쪽 1/4 은 이전, 나머지는 다음
      const left = (e.clientX - rect.left) / rect.width < 0.25;
      if (left !== (app.lang.dir === 'rtl')) director.prev(); else director.next();
    } else if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) { if ((dx < 0) !== (app.lang.dir === 'rtl')) director.next(); else director.prev(); }
    else if (Math.abs(dy) > 40) { if (dy < 0) director.next(); else director.prev(); }
  });
  const gate = createWheelGate();
  on(stage, 'wheel', (e) => {
    if (!active()) return;
    e.preventDefault();
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1; // 줄·쪽 단위 휠을 픽셀로
    const step = gate(e.timeStamp, e.deltaY * unit);
    if (step > 0) director.next(); else if (step < 0) director.prev();
  }, { passive: false });
}
