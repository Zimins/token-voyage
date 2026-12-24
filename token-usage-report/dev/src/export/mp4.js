// 영상 내보내기의 순수 계산: H.264 코덱 문자열, avcC 검사, 색 정보, MP4 상자 훑기. 브라우저 API 를 쓰지 않는다 (Node 에서 테스트한다).
// 인코더를 실제로 돌리는 쪽은 encode.js, 장면을 한 장씩 그리는 쪽은 video.js 다.

export const even = (n) => n - (n % 2); // H.264 4:2:0 은 짝수 크기만 받는다

// H.264 레벨 한계 (ITU-T H.264 표 A-1): [level_idc, MaxMBPS, MaxFS(매크로블록), MaxBR kbit/s]. High 프로파일은 MaxBR × 1.25.
const AVC_LEVELS = [
  [0x1e, 40500, 1620, 10000],
  [0x1f, 108000, 3600, 14000],
  [0x20, 216000, 5120, 20000],
  [0x28, 245760, 8192, 20000],   // 4.0: 1920×1080 · 1080×1920 @ 30
  [0x29, 245760, 8192, 50000],
  [0x2a, 522240, 8704, 50000],
  [0x32, 589824, 22080, 135000],
  [0x33, 983040, 36864, 240000],
  [0x34, 2073600, 36864, 240000],
];
// 코덱 문자열에 들어가는 profile_idc + 제약 플래그
export const AVC_PROFILES = {
  high: { hex: '6400', brFactor: 1.25 },
  main: { hex: '4d00', brFactor: 1 },
  constrainedBaseline: { hex: '42e0', brFactor: 1 }, // 모든 소프트웨어 인코더와 디코더가 아는 프로파일
};

// 크기 · 프레임률 · 비트레이트가 들어가는 가장 낮은 레벨 (두 자리 16진수, 예: "28" = 4.0)
export function avcLevelHex(width, height, fps, bitrate, brFactor = 1) {
  const mbW = Math.ceil(width / 16), mbH = Math.ceil(height / 16), frameMbs = mbW * mbH;
  const found = AVC_LEVELS.find(([, maxMbps, maxFs, maxKbps]) => {
    const maxSide = Math.sqrt(maxFs * 8); // A.3.1: 어느 변도 sqrt(8 × MaxFS) 매크로블록을 넘지 못한다
    return frameMbs <= maxFs && frameMbs * fps <= maxMbps && mbW <= maxSide && mbH <= maxSide && bitrate <= maxKbps * 1000 * brFactor;
  });
  return (found ?? AVC_LEVELS.at(-1))[0].toString(16).padStart(2, '0');
}
export function avcCodec(profile, width, height, fps, bitrate) {
  const p = AVC_PROFILES[profile];
  return `avc1.${p.hex}${avcLevelHex(width, height, fps, bitrate, p.brFactor)}`;
}

const bytesOf = (data) => (data instanceof ArrayBuffer ? new Uint8Array(data) : new Uint8Array(data.buffer, data.byteOffset, data.byteLength));

// 인코더가 MP4 에 넣을 수 있는 H.264 를 냈는지 본다 (일부 브라우저는 깨진 avcC 나 Annex B 를 낸다). 문제가 없으면 null.
export function validateAvcOutput(firstChunk, description) {
  if (!description) return 'encoder gave no decoderConfig.description (avcC)';
  const d = bytesOf(description);
  if (d.length < 11 || d[0] !== 1) return 'avcC record is malformed';
  if ((d[5] & 0x1f) < 1) return 'avcC record has no SPS';
  const spsLength = (d[6] << 8) | d[7], sps = d.subarray(8, 8 + spsLength);
  if (sps.length < 4 || (sps[0] & 0x1f) !== 7) return 'avcC SPS has the wrong NAL type';
  if (sps[1] !== d[1]) return 'avcC SPS does not match the record header';
  const pps = 8 + spsLength;
  if (d.length < pps + 4 || d[pps] < 1) return 'avcC record has no PPS';
  if ((d[pps + 3] & 0x1f) !== 8) return 'avcC PPS has the wrong NAL type';
  const c = firstChunk;
  if (!c || c.length < 5) return 'first chunk is empty';
  const nalLength = ((c[0] << 24) | (c[1] << 16) | (c[2] << 8) | c[3]) >>> 0;
  if (nalLength === 1 || nalLength > c.length - 4) return 'chunks are Annex B, not length-prefixed AVC';
  return null;
}

const VUI_PRIMARIES = { 1: 'bt709', 5: 'bt470bg', 6: 'smpte170m' };
const VUI_TRANSFER = { 1: 'bt709', 6: 'smpte170m', 13: 'iec61966-2-1' };
const VUI_MATRIX = { 1: 'bt709', 5: 'bt470bg', 6: 'smpte170m' }; // 0(rgb)은 4:2:0 H.264 를 설명하지 못하므로 뺀다

// avcC 안의 SPS VUI 에서 색 정보를 읽는다. video_signal_type 이 없거나 읽지 못하면 null (던지지 않는다).
export function readAvcColorInfo(description) {
  try {
    const d = bytesOf(description);
    const spsLength = (d[6] << 8) | d[7];
    const nal = d.subarray(9, 8 + spsLength); // NAL 머리 1바이트를 건너뛴다
    const rbsp = [];
    for (let i = 0; i < nal.length; i++) { if (i >= 2 && nal[i] === 3 && nal[i - 1] === 0 && nal[i - 2] === 0) continue; rbsp.push(nal[i]); } // 에뮬레이션 방지 바이트 제거
    let bit = 0;
    const u = (n) => {
      let v = 0;
      for (let i = 0; i < n; i++, bit++) {
        if (bit >> 3 >= rbsp.length) throw new RangeError('SPS truncated');
        v = v * 2 + ((rbsp[bit >> 3] >> (7 - (bit & 7))) & 1);
      }
      return v;
    };
    const ue = () => { let zeros = 0; while (u(1) === 0) if (++zeros > 31) throw new RangeError('bad exp-golomb code'); return 2 ** zeros - 1 + u(zeros); };
    const se = () => { const k = ue(); return k & 1 ? (k + 1) / 2 : -k / 2; };

    const profile = u(8);
    u(16); ue(); // 제약 플래그 · level_idc · seq_parameter_set_id
    if ([100, 110, 122, 244, 44, 83, 86, 118, 128, 138, 139, 134, 135].includes(profile)) {
      const chroma = ue();
      if (chroma === 3) u(1);
      ue(); ue(); u(1);
      if (u(1)) {
        for (let i = 0; i < (chroma !== 3 ? 8 : 12); i++) {
          if (!u(1)) continue;
          let last = 8, next = 8;
          for (let j = 0; j < (i < 6 ? 16 : 64); j++) { if (next !== 0) next = (last + se() + 256) % 256; last = next === 0 ? last : next; }
        }
      }
    }
    ue();
    const pocType = ue();
    if (pocType === 0) ue();
    else if (pocType === 1) { u(1); se(); se(); for (let i = ue(); i > 0; i--) se(); }
    ue(); u(1); ue(); ue();
    if (!u(1)) u(1);
    u(1);
    if (u(1)) for (let i = 0; i < 4; i++) ue(); // 잘라내기
    if (!u(1)) return null;                     // vui_parameters_present_flag
    if (u(1) && u(8) === 255) u(32);            // 화면 비율
    if (u(1)) u(1);                             // 오버스캔
    if (!u(1)) return null;                     // video_signal_type_present_flag
    u(3);
    const info = { fullRange: u(1) === 1, primaries: null, transfer: null, matrix: null };
    if (u(1)) { info.primaries = VUI_PRIMARIES[u(8)] ?? null; info.transfer = VUI_TRANSFER[u(8)] ?? null; info.matrix = VUI_MATRIX[u(8)] ?? null; }
    return info;
  } catch { return null; }
}

// MP4 의 colr 상자에 적을 색 공간. 항목마다 가장 믿을 만한 곳에서 가져온다:
//   원색 · 전달 함수 = 캔버스의 것(인코더는 바꾸지 않는다. Chromium 소프트웨어 인코더는 sRGB 픽셀에 SMPTE 170M 이라고 적는다)
//   행렬 · 범위 = 비트스트림(SPS VUI)의 것(WebKit 은 제한 범위로 인코딩하면서 fullRange: true 라고 알린다)
// 셋 다 알 수 없으면 undefined (colr 상자를 쓰지 않는다).
export function resolveColorSpace(decoderConfig, source) {
  const reported = decoderConfig.colorSpace ?? {};
  const vui = decoderConfig.description ? readAvcColorInfo(decoderConfig.description) : null;
  const known = (table, value) => (value && Object.values(table).includes(value) ? value : null);
  const merged = {
    primaries: known(VUI_PRIMARIES, source?.primaries) ?? vui?.primaries ?? known(VUI_PRIMARIES, reported.primaries),
    transfer: known(VUI_TRANSFER, source?.transfer) ?? vui?.transfer ?? known(VUI_TRANSFER, reported.transfer),
    matrix: vui?.matrix ?? known(VUI_MATRIX, reported.matrix),
    fullRange: vui ? vui.fullRange : Boolean(reported.fullRange),
  };
  return merged.primaries && merged.transfer && merged.matrix ? merged : undefined;
}

// ── MP4 상자
// [start, end) 안의 상자들: { type, offset, size, header }
export function mp4Boxes(bytes, start = 0, end = bytes.length) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const list = [];
  let p = start;
  while (p + 8 <= end) {
    let size = view.getUint32(p), header = 8;
    const type = String.fromCharCode(bytes[p + 4], bytes[p + 5], bytes[p + 6], bytes[p + 7]);
    if (size === 1) { if (p + 16 > end) break; size = view.getUint32(p + 8) * 2 ** 32 + view.getUint32(p + 12); header = 16; }
    else if (size === 0) size = end - p;
    if (size < header || p + size > end) break;
    list.push({ type, offset: p, size, header });
    p += size;
  }
  return list;
}
const inside = (bytes, box) => mp4Boxes(bytes, box.offset + box.header, box.offset + box.size);

// 파일 맨 앞의 얼개: moov 가 mdat 보다 먼저면(fast start) 다 받기 전에도 재생이 시작된다.
export function mp4Layout(bytes) {
  const top = mp4Boxes(bytes), order = top.map((b) => b.type);
  const moov = order.indexOf('moov'), mdat = order.indexOf('mdat');
  return { order, fastStart: moov !== -1 && mdat !== -1 && moov < mdat, fragmented: order.includes('moof') };
}

// 만든 시각 · 고친 시각을 0 으로 지운다(mvhd · tkhd · mdhd). 영상 파일에 "언제 만들었는지"가 남지 않고, 같은 입력이면 같은 바이트가 나온다.
// 제자리에서 고치고, 지운 상자 수를 돌려준다.
export function scrubMp4Times(bytes) {
  let cleared = 0;
  const clear = (box) => {
    const at = box.offset + box.header, wide = bytes[at] === 1; // version 1 은 64비트 시각
    bytes.fill(0, at + 4, at + 4 + (wide ? 16 : 8));
    cleared++;
  };
  for (const moov of mp4Boxes(bytes).filter((b) => b.type === 'moov')) {
    for (const box of inside(bytes, moov)) {
      if (box.type === 'mvhd') clear(box);
      if (box.type !== 'trak') continue;
      for (const part of inside(bytes, box)) {
        if (part.type === 'tkhd') clear(part);
        if (part.type === 'mdia') for (const m of inside(bytes, part)) if (m.type === 'mdhd') clear(m);
      }
    }
  }
  return cleared;
}
