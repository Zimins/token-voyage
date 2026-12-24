// 링크를 클립보드에 넣는다. link 는 주소이거나, 아직 만드는 중이면 주소(실패하면 null)를 줄 Promise 다. 누른 그 자리에서 불러야 한다. → 복사했으면 true
//   1. ClipboardItem 에 Promise 를 그대로 넘긴다: 사파리는 누른 순간에 시작한 복사만 허락하는데, 주소는 서버의 답을 받아야 안다.
//   2. writeText. 3. 보이지 않는 글상자와 execCommand (클립보드 API 가 막힌 문서).
export async function copyLink(link, { nav = globalThis.navigator, scope = globalThis } = {}) {
  const board = nav?.clipboard;
  if (typeof link !== 'string' && typeof scope.ClipboardItem === 'function' && typeof board?.write === 'function') {
    const text = link.then((url) => (url ? new Blob([url], { type: 'text/plain' }) : Promise.reject(new Error('no link'))));
    text.catch(() => {}); // 복사를 시작하지도 못하고 던지면 이 거절을 받을 곳이 없다
    try { await board.write([new scope.ClipboardItem({ 'text/plain': text })]); return true; } catch { /* 다음 방법으로 */ }
  }
  const url = await link;
  if (!url) return false;
  try { await board.writeText(url); return true; } catch { return copyByHand(url); }
}

function copyByHand(url) {
  const before = document.activeElement, box = document.createElement('textarea');
  box.value = url; box.readOnly = true; box.className = 'sr-only'; box.tabIndex = -1;
  document.body.append(box);
  box.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch { ok = false; }
  box.remove();
  before?.focus?.({ preventScroll: true });
  return ok;
}
