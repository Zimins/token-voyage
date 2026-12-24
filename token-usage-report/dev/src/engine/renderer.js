// WebGL2 렌더러. 컨텍스트를 못 얻으면 ok=false 로 돌려주고, 앱은 DOM UI(데이터 모드)만으로 계속 뜬다.
// 장면에는 조명이 없다(무조명): 레이어는 MeshBasicMaterial 이나 자기 ShaderMaterial 을 쓴다 (scene/kit.js 의 shadedMaterial 참고).
// preserveDrawingBuffer 는 false 다: WebGL 캔버스의 픽셀은 renderFrame 을 부른 그 작업(task) 안에서만 읽을 수 있다.
import { WebGLRenderer, Scene, PerspectiveCamera, Color } from 'three';
import { THEME } from '../util/color.js';

export const DPR_CAP = { high: 2, low: 1.5 };

export function createRenderer({ canvas, quality = 'auto', frozen = false }) {
  const scene = new Scene();
  const camera = new PerspectiveCamera(36, 1, 0.03, 1e7);
  const state = {
    ok: false, gl: null, scene, camera,
    quality: quality === 'low' ? 'low' : 'high', // 'auto' 는 일단 high 로 시작하고 엔진이 벤치마크로 낮춘다
    auto: quality === 'auto' && !frozen,
    gpu: '',
    size: { w: 1, h: 1 }, dpr: 1,       // CSS 픽셀과 (상한을 적용한) 배율
    pixel: { w: 1, h: 1 },            // 그리기 버퍼의 실제 크기 (기기 픽셀)
    reason: null,
  };

  let context = null;
  try {
    // three 가 실패 시 console.error 를 내므로, 컨텍스트를 먼저 직접 얻어 본다.
    context = canvas.getContext('webgl2', { alpha: false, antialias: true, depth: true, stencil: false, powerPreference: 'high-performance', premultipliedAlpha: true, preserveDrawingBuffer: false });
  } catch { context = null; }
  if (!context) { state.reason = 'no-webgl2'; return finish(state); }

  try {
    const gl = new WebGLRenderer({ canvas, context, antialias: true, alpha: false });
    gl.setClearColor(new Color(THEME.bg), 1);
    gl.sortObjects = true;
    state.gl = gl; state.ok = true;
    const dbg = context.getExtension('WEBGL_debug_renderer_info');
    state.gpu = dbg ? String(context.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) : '';
    if (state.auto && /swiftshader|llvmpipe|software|basic render/i.test(state.gpu)) state.quality = 'low';
  } catch (e) { state.reason = String(e?.message ?? e); state.ok = false; }
  return finish(state);

  function finish(s) {
    // 크기 맞추기. w, h 는 CSS 픽셀.
    s.resize = (w, h, deviceDpr = 1) => {
      s.size.w = Math.max(1, Math.round(w)); s.size.h = Math.max(1, Math.round(h));
      s.dpr = Math.min(Math.max(1, deviceDpr), DPR_CAP[s.quality]);
      camera.aspect = s.size.w / s.size.h;
      camera.updateProjectionMatrix();
      if (s.gl) { s.gl.setPixelRatio(s.dpr); s.gl.setSize(s.size.w, s.size.h, false); }
      // three 는 floor(w × dpr) 로 버퍼를 잡는다. 오버레이 캔버스도 이 값을 그대로 쓴다.
      s.pixel.w = s.gl ? s.gl.domElement.width : Math.floor(s.size.w * s.dpr);
      s.pixel.h = s.gl ? s.gl.domElement.height : Math.floor(s.size.h * s.dpr);
    };
    // 지금 조건에서 resize(w, h, deviceDpr) 가 만들 배율 (크기가 그대로인지 미리 볼 때 쓴다)
    s.dprFor = (deviceDpr = 1) => Math.min(Math.max(1, deviceDpr), DPR_CAP[s.quality]);
    s.render = () => { if (s.gl) s.gl.render(scene, camera); };
    s.setQuality = (q) => { s.quality = q === 'low' ? 'low' : 'high'; };
    s.dispose = () => { s.gl?.dispose(); };
    return s;
  }
}
