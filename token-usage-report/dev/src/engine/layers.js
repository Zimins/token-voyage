// 레이어 관리자 (SPEC §5.2). 레이어는 자기 단위(unitLog)로 한 번 만들어 두고,
// 관리자가 매 프레임 object.scale = 10^(unitLog - view.log) 로 맞추고 range 에 따라 투명도를 준다.
//   unitLog 가 null 이면 보기 단위(반경 = 1) 그대로 둔다 (backdrop, reach).  range 가 null 이면 언제나 보인다.
// 그리는 순서: 재질이 모두 투명이므로 three 가 renderOrder → 카메라에서 먼 것부터 순으로 정렬한다(등록 순서가 아니다).
//   레이어 안에서는 renderOrder -100 … 100 만 쓴다. 그 밖은 엔진 몫이다: backdrop -1000 · -900, reach 1000 … 1002.
import { rangeFade } from '../util/ease.js';

// 객체 아래의 지오메트리·재질·텍스처를 모두 해제한다.
function disposeObject(root) {
  root.traverse((o) => {
    o.geometry?.dispose?.();
    for (const m of Array.isArray(o.material) ? o.material : o.material ? [o.material] : []) {
      for (const v of Object.values(m)) if (v?.isTexture) v.dispose();
      for (const u of Object.values(m.uniforms ?? {})) if (u?.value?.isTexture) u.value.dispose();
      m.dispose?.();
    }
  });
}

export function createLayerManager({ scene, app, rig = null }) {
  const records = []; // { layer, materials, opacity, scale, broken, labelsBroken }
  const orphan = { layer: null, materials: [], opacity: 1, scale: 1 };
  let current = null; // 지금 만들거나 갱신 중인 레이어 (fade 가 어디에 붙일지 알기 위해)
  let warnedOrphan = false;
  const find = (id) => records.find((r) => r.layer.id === id) ?? null;

  function applyOpacity(rec) {
    const list = rec.materials;
    for (let i = 0; i < list.length; i++) {
      const m = list[i];
      const v = (m.userData.fadeBase ?? 1) * rec.opacity;
      if (m.uniforms?.uOpacity) m.uniforms.uOpacity.value = v; else m.opacity = v;
    }
  }

  const api = {
    records,
    // 마지막 update 에서 보이는 레이어 가운데 "시간만 흘러도 그림이 바뀌는" 것이 있었는지 (layer.animated). 엔진이 계속 그릴지 정하는 데 쓴다.
    animated: false,
    // createLayer(app) 를 불러 레이어를 등록한다.
    register(createLayer) {
      const rec = { layer: null, materials: [], opacity: 0, scale: 1, broken: false, labelsBroken: false };
      current = rec;
      try { rec.layer = createLayer(app); } finally { current = null; }
      const layer = rec.layer;
      if (!layer) return null;
      records.push(rec);
      if (layer.object) {
        // 조명 금지: 조명은 장면 전체에 걸리고 레이어 페이드를 따르지 않아, 합친 뒤 이웃 레이어의 모습을 바꾼다.
        const lights = [];
        layer.object.traverse((o) => { if (o.isLight) lights.push(o); });
        for (const light of lights) light.removeFromParent();
        if (lights.length) console.error(`[layer ${layer.id}] three.js lights are not allowed (SPEC A.3): removed ${lights.length}`);
        layer.object.visible = false;
        scene.add(layer.object);
      }
      if (layer.poses && rig) rig.setPoses(layer.id, layer.poses, layer.range);
      return layer;
    },
    // 관리자가 투명도를 몰 재질을 등록한다. createLayer 나 update 안에서 부르면 그 레이어에 붙는다.
    //   그 밖(이벤트 구독 안에서 지오메트리를 다시 만들 때 등)에서는 layerId 를 주거나 within(id, fn) 으로 감싼다.
    //   base: 완전히 보일 때의 투명도 (기본은 지금 material.opacity). 나중에 material.userData.fadeBase 를 바꿔도 된다.
    //   ShaderMaterial 은 uniforms.uOpacity 가 있으면 그 값을, 없으면 material.opacity 를 받는다.
    fade(material, base = material.opacity ?? 1, layerId = null) {
      material.transparent = true;
      material.userData.fadeBase = base;
      let rec = current ?? (layerId ? find(layerId) : null);
      if (!rec) {
        if (!warnedOrphan) { warnedOrphan = true; console.warn('[layers] fade() was called outside createLayer()/update() without a layer id: the material will not fade with its layer. Wrap the code in layers.within(id, fn).'); }
        rec = orphan;
      }
      if (!rec.materials.includes(material)) rec.materials.push(material);
      return material;
    },
    // 버린 재질을 목록에서 뺀다 (지오메트리를 다시 만들며 재질도 새로 만들 때).
    unfade(material) {
      for (const rec of records) { const i = rec.materials.indexOf(material); if (i !== -1) rec.materials.splice(i, 1); }
      const i = orphan.materials.indexOf(material); if (i !== -1) orphan.materials.splice(i, 1);
    },
    // fn 을 "레이어 id 를 만드는 중"인 것처럼 실행한다: 그 안에서 부른 fade()·kit 의 재질 도우미가 그 레이어에 붙는다.
    within(id, fn) {
      const rec = find(id);
      if (!rec) throw new Error(`layers.within: no layer "${id}"`);
      const before = current;
      current = rec;
      try { return fn(); } finally { current = before; }
    },
    get: (id) => find(id)?.layer ?? null,
    opacityOf: (id) => find(id)?.opacity ?? 0,
    update(frame) {
      const log = frame.view.log;
      let animated = false;
      for (let i = 0; i < records.length; i++) {
        const rec = records[i], layer = rec.layer;
        const opacity = rec.broken ? 0 : rangeFade(layer.range, log);
        rec.opacity = opacity;
        const visible = opacity > 0.002;
        if (layer.object) layer.object.visible = visible;
        if (!visible) continue;
        rec.scale = layer.unitLog == null ? 1 : 10 ** (layer.unitLog - log);
        if (layer.object && layer.unitLog != null) layer.object.scale.setScalar(rec.scale);
        frame.opacity = opacity;
        current = rec;
        // 레이어 하나가 깨져도 나머지는 계속 그린다: 한 번만 알리고 그 레이어를 끈다 (revive 때까지).
        try {
          layer.update?.(frame);
          const a = layer.animated;
          if (a === true || (typeof a === 'function' && a(frame))) animated = true;
        } catch (e) { rec.broken = true; if (layer.object) layer.object.visible = false; console.error(`[layer ${layer.id}]`, e); } finally { current = null; }
        applyOpacity(rec);
      }
      applyOpacity(orphan);
      frame.opacity = 1;
      api.animated = animated;
    },
    // 깨져서 꺼 둔 레이어와 라벨을 다시 켠다. 엔진이 mode · period · lang 이 바뀔 때 부른다: 한 번의 나쁜 상태가 레이어를 영영 없애지 않게.
    revive() { for (const rec of records) { rec.broken = false; rec.labelsBroken = false; } },
    dispose() {
      for (const rec of records) {
        const layer = rec.layer;
        try { layer.dispose?.(); } catch (e) { console.error(`[layer ${layer.id}] dispose`, e); }
        if (layer.object) { scene.remove(layer.object); disposeObject(layer.object); }
        for (const m of rec.materials) m.dispose?.();
      }
      for (const m of orphan.materials) m.dispose?.();
      records.length = 0; orphan.materials.length = 0;
    },
  };
  return api;
}
