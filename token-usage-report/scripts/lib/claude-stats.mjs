// Claude Code의 통계 파일 (<설정 폴더>/stats-cache.json, /usage의 Stats 화면이 만든다).
// Claude Code는 오래된 대화 기록을 지워도 이 파일은 지우지 않으므로, 지워진 날의 사용량이 여기에만 남아 있을 수 있다.
//
// 예전 버전의 통계는 같은 응답을 여러 번 더해 실제보다 클 수 있다. 보정하지 않고 원본 값을 쓰되(사용자의 결정),
// 리포트에 부정확할 수 있다고 적는다.
//
// 날짜별 값(dailyModelTokens)의 뜻은 두 가지다. 기간 전체 값(modelUsage)은 언제나 캐시까지 네 가지를 담는다.
//   예전 형식: 입력+출력만 담는다. 모델마다 기간 전체의 네 가지 토큰을 날짜별 값의 비율대로 나눈다.
//   새 형식(dailyModelTokensVersion 5 이상): 네 가지를 모두 더한 값이다. 그 값을 기간 전체의 종류별 비율로만 나눈다.
//     Claude Code는 예전 형식의 파일을 만나면 남아 있는 대화 기록으로 날짜별 값을 다시 만든다. 그때 지워진 날은 빠지므로,
//     그 전에 읽어 둔 값을 누적 기록에 남기는 것이 그 날들을 지키는 방법이다.
//
// 읽은 값은 { 날짜: [ { m, n, i, o, w, r, whole? } ] } 로 다룬다. n은 파일에 적힌 그 날의 값, i·o·w·r은 위에서 나눈 값,
// whole은 n이 새 형식의 값이라는 표시다. 예전 형식의 나눈 값은 파일의 다른 날이 바뀌면 함께 바뀌므로, 같은 형식끼리는
// n으로 견주고, 형식이 다르면 n의 뜻이 달라 나눈 값의 합으로 견준다.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { addModels, isDate, row } from './core.mjs';
import { claudeConfig, real } from './paths.mjs';

export const STATS_FILE = 'stats-cache.json';
const WHOLE_DAYS_VERSION = 5; // 날짜별 값이 캐시까지 담기 시작한 dailyModelTokensVersion
export const FILL_LABEL = 'claude-stats'; // 통계로 채운 값의 에이전트 이름

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const num = (v) => (Number.isFinite(v) && v > 0 ? v : 0);
const size = (x) => x.i + x.o + x.w + x.r;

// 나눈 값을 정수로 만들 때 쓴다: 누적해서 반올림하므로 여러 값의 합이 원래 합과 어긋나지 않는다.
function rounder() {
  let exact = 0;
  let given = 0;
  return (v) => {
    exact += v;
    const out = Math.round(exact) - given;
    given += out;
    return out;
  };
}

const kind = (x) => x.whole ?? false; // false(예전 형식) · true(새 형식) · 'mixed'(두 형식의 합)

// 같은 모델의 기록은 더한다.
function addRecord(list, record) {
  const at = list.findIndex((x) => x.m === record.m);
  if (at < 0) return list.push({ ...record });
  if (kind(list[at]) !== kind(record)) list[at].whole = 'mixed';
  for (const k of ['n', 'i', 'o', 'w', 'r']) list[at][k] += record[k];
}

// 이 컴퓨터의 통계 파일들 (설정 폴더가 여럿이면 여럿). 링크로 겹친 파일은 한 번만 읽는다.
export function statsFiles(sys) {
  const files = [...claudeConfig(sys).dirs, join(sys.home, '.claude')].map((dir) => join(dir, STATS_FILE)).filter((f) => existsSync(f));
  return [...new Map(files.map((f) => [real(f) ?? f, f])).values()];
}

// 통계 파일의 내용 → { 날짜: [기록] }. 형식이 다른 부분은 건너뛴다.
export function statsRecords(raw) {
  const entries = (isObject(raw) && Array.isArray(raw.dailyModelTokens) ? raw.dailyModelTokens : []).filter((d) => isObject(d) && isDate(d.date) && isObject(d.tokensByModel));
  const usage = isObject(raw?.modelUsage) ? raw.modelUsage : {};
  const whole = num(raw?.dailyModelTokensVersion) >= WHOLE_DAYS_VERSION;
  const daily = new Map(); // 모델 → 날짜별 값의 합
  for (const d of entries) for (const [m, n] of Object.entries(d.tokensByModel)) daily.set(m, (daily.get(m) ?? 0) + num(n));
  const records = {};
  const int = rounder(); // 파일 전체에 하나: 날짜마다 따로 반올림하면 합계가 통계의 전체 값과 어긋난다
  for (const d of entries) {
    for (const [m, value] of Object.entries(d.tokensByModel)) {
      const n = num(value);
      if (!n) continue;
      const u = Object.hasOwn(usage, m) && isObject(usage[m]) ? usage[m] : {};
      const io = num(u.inputTokens) + num(u.outputTokens);
      const all = io + num(u.cacheCreationInputTokens) + num(u.cacheReadInputTokens);
      // 새 형식의 n은 그 날의 네 가지 합이다. 예전 형식의 n은 입력+출력이라 그 몫만큼 네 가지를 나눠 준다.
      const k = all ? n / (whole ? all : Math.max(io, daily.get(m))) : 0;
      const split = all
        ? { i: int(num(u.inputTokens) * k), o: int(num(u.outputTokens) * k), w: int(num(u.cacheCreationInputTokens) * k), r: int(num(u.cacheReadInputTokens) * k) }
        : { i: n, o: 0, w: 0, r: 0 }; // 기간 합계에 없는 모델은 날짜 값을 입력으로 센다
      addRecord((records[d.date] ??= []), { m, n, ...split, ...(whole ? { whole } : {}) });
    }
  }
  return records;
}

// 설정 폴더가 여럿일 때 파일들의 기록을 합친다. 날짜·모델·값(n)이 모두 같으면 폴더를 복사해 둔 것이므로 한 번만 세고,
// 값이 다르면 따로 쓴 기록이므로 더한다. 겹친 것은 앞에 놓인 파일의 나눈 값을 쓴다.
export function joinRecords(list) {
  const out = {};
  const seen = new Set();
  for (const records of list) {
    for (const [date, rows] of Object.entries(records)) {
      for (const x of rows) {
        const key = JSON.stringify([date, x.m, x.n]);
        if (seen.has(key)) continue;
        seen.add(key);
        addRecord((out[date] ??= []), x);
      }
    }
  }
  return out;
}

// 저장해 둔 값과 지금 파일의 값: 날짜·모델마다 지금 값이 줄지 않았으면 지금 값(비율이 가장 새것이다)을 쓰고,
// 줄었거나 없으면(파일이 다시 만들어짐) 저장해 둔 값을 남긴다. 같은 형식의 나눈 값끼리 큰 쪽을 고르면 비율이 바뀔 때마다
// 부풀어 오르므로 n으로 견준다. 형식이 바뀌면 다시 만든 값은 남은 대화 기록만 담을 수 있어, 나눈 값의 합이 큰 쪽을 남긴다.
export function mergeRecords(saved, fresh) {
  const out = {};
  for (const date of [...new Set([...Object.keys(saved ?? {}), ...Object.keys(fresh ?? {})])].sort()) {
    const rows = new Map((saved?.[date] ?? []).map((x) => [x.m, x]));
    for (const x of fresh?.[date] ?? []) {
      const old = rows.get(x.m);
      if (!old || !(kind(old) === kind(x) ? old.n > x.n : size(old) > size(x))) rows.set(x.m, x);
    }
    out[date] = [...rows.values()];
  }
  return out;
}

// 통계로 채울 양: 기록이 지워졌을 수 있는 날에, 통계가 이미 센 것보다 많은 만큼만.
//   known    Map(날짜 → Map(모델 → 이미 센 Claude Code 토큰 수)): 대화 기록, 누적 기록, 장부
//   covered  (날짜) → 그 날의 대화 기록이 지워지기 전에 이 스크립트가 읽었는가. 읽은 날은 하나도 세지 못한 날만 채운다.
//   recent   이 날부터는 대화 기록이 아직 남아 있으므로 채우지 않는다.
export function fillDays(records, { known, covered, recent }) {
  const days = {};
  for (const [date, list] of Object.entries(records ?? {})) {
    const have = known.get(date);
    const counted = have ? [...have.values()].reduce((a, b) => a + b, 0) : 0;
    if (date >= recent || (counted > 0 && covered(date))) continue;
    const missing = list.reduce((n, x) => n + size(x), 0) - counted;
    if (missing <= 0) continue;
    // 모델마다 이미 센 것을 먼저 빼고, 그 날의 합계가 (통계 - 센 것)이 되게 맞춘다.
    const gaps = list.map((x) => Math.max(size(x) - (have?.get(x.m) ?? 0), 0));
    const scale = missing / gaps.reduce((a, b) => a + b, 0);
    const int = rounder();
    addModels(days, date, FILL_LABEL, list.map((x, at) => {
      const k = size(x) ? (gaps[at] * scale) / size(x) : 0;
      return row(x.m, { i: int(x.i * k), o: int(x.o * k), w: int(x.w * k), r: int(x.r * k) });
    }));
  }
  return days;
}
