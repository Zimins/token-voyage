// The first screen: three example trips, one after the other. The clips have no text; the counter below them does the talking.
// Without this script, or where a clip cannot play, the page shows a picture and the figures of the first trip.
import { TRIPS, METRES_PER_TOKEN, arrival, printed, seconds } from "./hero-path.js";

const hero = document.querySelector(".hero"), $ = (name) => hero.querySelector(`[data-hero="${name}"]`);
const stage = $("stage"), tokens = $("tokens"), far = $("far"), place = $("place"), who = $("who"), toggle = $("toggle");
const tabs = [...hero.querySelectorAll("[data-trip]")];
const korean = document.documentElement.lang === "ko";
const texts = JSON.parse(hero.querySelector("script[type='application/json']").textContent);
const picture = stage.querySelector("img");
const calm = matchMedia("(prefers-reduced-motion: reduce)"), tall = matchMedia("(max-aspect-ratio: 4/5)");

const whole = new Intl.NumberFormat(korean ? "ko-KR" : "en-US");
const three = new Intl.NumberFormat(korean ? "ko-KR" : "en-US", { maximumSignificantDigits: 3 });
function distance(metres) {
  if (korean) return metres < 1 ? `${Math.round(metres * 100)}cm` : metres < 1000 ? `${three.format(metres)}m` : `${three.format(metres / 1000)}km`;
  const feet = metres / 0.3048;
  return feet < 1 ? `${Math.round(feet * 12)} in` : feet < 1000 ? `${three.format(feet)} ft` : `${three.format(metres / 1609.344)} mi`;
}

let current = -1, wanted = !calm.matches && !navigator.connection?.saveData, seen = true, frame = 0, replaced = false;
const clips = TRIPS.map(() => null); // { video, ready }, made when they are first needed

function clip(index) {
  if (clips[index]) return clips[index];
  const video = document.createElement("video");
  Object.assign(video, { muted: true, playsInline: true, preload: "auto", disablePictureInPicture: true });
  video.setAttribute("aria-hidden", "true");
  video.addEventListener("ended", () => { if (index === current) show((index + 1) % TRIPS.length, 0); });
  video.addEventListener("playing", () => {
    if (index !== current) return;
    video.classList.add("on");
    tick();
    clip((index + 1) % TRIPS.length).ready.catch(() => {}); // the next one, while this one plays
  });
  video.addEventListener("seeked", () => { if (index === current) { if (video.paused) video.classList.add("on"); write(); } });
  video.addEventListener("error", () => { if (index === current && clips[index]?.video === video) giveUp(); });
  // The whole file at once: Safari only plays an address that serves parts of a file, and this one does not.
  const ready = fetch(`/hero/${TRIPS[index].id}-${tall.matches ? "tall" : "wide"}.mp4`)
    .then((answer) => { if (!answer.ok) throw new Error(`${answer.status}`); return answer.blob(); })
    .then((blob) => { if (clips[index]?.video === video) { video.src = URL.createObjectURL(blob); stage.append(video); } });
  ready.catch(() => { if (clips[index]?.video === video) clips[index] = null; });
  return (clips[index] = { video, ready });
}

function drop(index) {
  const { video } = clips[index] ?? {};
  clips[index] = null;
  if (!video) return;
  video.pause();
  video.remove();
  URL.revokeObjectURL(video.src);
}

/** The picture behind the clips: the desk, or the end of the first trip. As long as the page has the right one, it stays. */
function backdrop(part) {
  if (part === "start" && !replaced) return;
  replaced = true;
  for (const source of stage.querySelectorAll("source")) source.remove();
  const address = `/hero/${TRIPS[0].id}-${tall.matches ? "tall" : "wide"}-${part}.webp`;
  if (picture.getAttribute("src") !== address) picture.src = address;
}

/** The figures at the time of the clip. A clip that is not there yet counts as finished: the figures stand still. */
function write(time = clips[current]?.video.currentTime ?? 0) {
  const trip = TRIPS[current], count = printed(trip, time), metres = count * METRES_PER_TOKEN;
  tokens.textContent = whole.format(count);
  far.textContent = distance(metres);
  const there = time >= arrival(trip);
  place.textContent = there ? texts.trips[trip.id].end : texts.places.findLast(([from]) => metres >= from)?.[1] ?? "";
  hero.classList.toggle("there", there);
  tabs.forEach((tab, i) => tab.style.setProperty("--done", i === current ? Math.min(1, time / seconds(trip)) : i < current ? 1 : 0));
}

function tick() {
  cancelAnimationFrame(frame);
  const { video } = clips[current] ?? {};
  if (!video || video.paused) return;
  write();
  frame = requestAnimationFrame(tick);
}

function controls() {
  toggle.dataset.on = wanted ? "1" : "0";
  toggle.setAttribute("aria-label", wanted ? texts.pause : texts.play);
}

/** Trip `index` from `time` on. When nothing should move it is the end of the trip, or with `hold` the moment itself. */
async function show(index, time, hold = false) {
  const before = clips[current]?.video;
  current = index;
  const trip = TRIPS[index], still = !wanted && !hold, own = still && index === 0 && !clips[0] ? null : clip(index); // the end of the first trip is a picture
  who.textContent = texts.trips[trip.id].who;
  tabs.forEach((tab, i) => tab.setAttribute("aria-pressed", String(i === index)));
  if (before && before !== own?.video) { before.pause(); before.classList.remove("on"); }
  const at = still ? arrival(trip) + 1 : time;
  write(at);
  controls();
  if (!own) return backdrop("end");
  if (!still) backdrop("start");
  try { await own.ready; } catch { if (current === index && !clips[index]) giveUp(); return; }
  if (current !== index || clips[index] !== own) return; // another trip, or the phone was turned
  own.video.currentTime = at;
  if (wanted && seen) start();
}

async function start() {
  const own = clips[current];
  try { await own.video.play(); } catch (error) {
    if (clips[current] !== own || error.name === "AbortError") return; // it was paused or replaced meanwhile
    if (error.name === "NotAllowedError") stop(); else giveUp(); // not allowed: for example the low power mode of iOS
  }
}

/** A clip did not arrive, or this browser cannot show it: the end of the first trip, as in the page without this script. */
function giveUp() {
  wanted = false;
  clips.forEach((_, i) => drop(i));
  show(0, 0);
}

/** It may not play: the end of the trip, as a still. */
function stop() {
  wanted = false;
  const { video } = clips[current] ?? {}, at = arrival(TRIPS[current]) + 1;
  if (video?.src) video.currentTime = at;
  write(at);
  controls();
}

toggle.addEventListener("click", () => {
  const { video } = clips[current] ?? {};
  wanted = !wanted;
  if (!wanted) { video?.pause(); controls(); return; }
  if (!video?.src || video.ended || video.currentTime >= arrival(TRIPS[current])) show(current, 0); else { controls(); start(); }
});
tabs.forEach((tab, i) => tab.addEventListener("click", () => { if (!calm.matches) wanted = true; show(i, 0); }));
tall.addEventListener("change", () => { // the phone was turned: the other shape, at the same moment
  const { video } = clips[current] ?? {}, time = video?.currentTime ?? 0;
  const hold = !wanted && Boolean(video?.src) && time < arrival(TRIPS[current]); // paused on the way
  clips.forEach((_, i) => drop(i));
  show(current, time, hold);
});
// Out of sight, nothing moves.
new IntersectionObserver(([entry]) => {
  seen = entry.isIntersecting;
  const { video } = clips[current] ?? {};
  if (!video?.src) return;
  if (!seen) video.pause(); else if (wanted) start();
}, { threshold: 0.15 }).observe(hero);

hero.classList.add("ready");
show(0, 0);
