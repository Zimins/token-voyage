// The example trips that play on the first screen, and where each one is at a given time. No page code here:
// the page (hero.js) and the recorder of the clips (scripts/hero.mjs) use the same numbers, so text and picture agree.
// The travellers are invented. The second one has the numbers of the sample report at /demo/ (dev/fixtures/medium.json).
export const TRIPS = [
  { id: "seoul", tokens: 84_216_530, zone: "Asia/Seoul", flight: 6.4, turn: 0 },
  { id: "berlin", tokens: 2_768_270_190, zone: "Europe/Berlin", flight: 7.6, turn: 0.3 },
  { id: "newyork", tokens: 42_137_905_264, zone: "America/New_York", flight: 8.6, turn: -0.25 },
];
export const METRES_PER_TOKEN = 0.01;
export const FPS = 30;
const FIRST = 1.1; // the line leaves the keyboard and crosses the desk
const REST = 2.6;  // the end of the line stays in the picture
const MARGIN = 0.06; // the ring is at 87% of the radius of the view when the camera rests

const clamp = (x) => Math.min(1, Math.max(0, x));
const smooth = (x) => { const k = clamp(x); return k * k * (3 - 2 * k); };
const end = (trip) => Math.log10(trip.tokens * METRES_PER_TOKEN);

export const seconds = (trip) => FIRST + trip.flight + REST;
/** When the line has arrived. */
export const arrival = (trip) => FIRST + trip.flight;

/** log10 of the radius of the view in metres, `time` seconds into the clip. It starts at the desk. */
export function view(trip, time) {
  const u = clamp((time - FIRST) / trip.flight);
  return (end(trip) + MARGIN) * (u - (0.7 * Math.sin(2 * Math.PI * u)) / (2 * Math.PI));
}

/** How many tokens of the line are printed at that time. */
export function printed(trip, time) {
  if (time >= arrival(trip)) return trip.tokens;
  const u = clamp((time - FIRST) / trip.flight);
  const ahead = -1.75 + (1.75 - MARGIN) * smooth(time / FIRST) + 0.14 * Math.sin(Math.PI * u) ** 2; // in the flight the end runs a little ahead of the camera
  return Math.min(trip.tokens, Math.max(1, Math.round(10 ** (view(trip, time) + ahead) / METRES_PER_TOKEN)));
}
