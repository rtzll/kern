import * as THREE from "three";
import { linearType } from "./bondi.ts";
import type { Inspection } from "./inspection.ts";
import type { Key } from "./types.ts";

interface Flight {
  key: Key;
  enter: boolean;
  stem: boolean;
  from: number;
  progress: number;
  section: Inspection;
  board: THREE.OrthographicCamera;
  macro: THREE.OrthographicCamera;
  start?: number;
  frame?: ReturnType<typeof match>;
}

// Follow one physical point on the cap (or stem) through the change of
// scale. Both scenes project that point to the same pixel during the dissolve.
function framing(camera: THREE.OrthographicCamera, anchor: THREE.Vector3, frame: THREE.Quaternion) {
  camera.updateMatrixWorld();
  return {
    anchor,
    frame,
    screen: anchor.clone().project(camera),
    rotation: frame.clone().invert().multiply(camera.quaternion),
    width: (camera.right - camera.left) / camera.zoom,
  };
}
function match(
  board: THREE.OrthographicCamera,
  macro: THREE.OrthographicCamera,
  key: Key,
  section: Inspection,
  stem: boolean,
) {
  const at = new THREE.Vector3(0, stem ? key.stemTop - 0.09 : key.center, 0);
  const part = stem ? key.socket : key.cap;
  const from = framing(board, part.localToWorld(at), part.parent!.getWorldQuaternion(new THREE.Quaternion()));
  const selected = stem ? section.stem : section.cap;
  const to = framing(
    macro,
    selected.localToWorld(new THREE.Vector3(0, stem ? 0.616 : key.center, 0)),
    new THREE.Quaternion(),
  );
  const lens = board.clone();
  // The projected anchor already includes the space reserved for the controls.
  lens.clearViewOffset();
  lens.zoom = 1;
  const pos = new THREE.Vector3(),
    rotation = new THREE.Quaternion();
  return (t: number, detail: boolean) => {
    const ref = detail ? to : from;
    const width = from.width * (to.width / from.width) ** t;
    lens.right = width / 2;
    lens.left = -lens.right;
    lens.top = (lens.right * board.top) / board.right;
    lens.bottom = -lens.top;
    lens.updateProjectionMatrix();
    pos.lerpVectors(from.screen, to.screen, t);
    rotation.slerpQuaternions(from.rotation, to.rotation, t);
    lens.quaternion.multiplyQuaternions(ref.frame, rotation);
    lens.position
      .set(-pos.x * lens.right, -pos.y * lens.top, 45)
      .applyQuaternion(lens.quaternion)
      .add(ref.anchor);
    lens.updateMatrixWorld();
    return lens;
  };
}

// Small, depth-dependent disc of confusion. The transparent studio sweep
// stays in CSS, so the colour and coverage of edge pixels are filtered together.
function focusPass() {
  const texture = (): { value: THREE.Texture | null } => ({ value: null });
  const uniforms = {
    image: texture(),
    depthImage: texture(),
    overview: texture(),
    blend: { value: 1 },
    focalDepth: { value: 0 },
    range: { value: 0 },
    radius: { value: new THREE.Vector2() },
  };
  const shader = new THREE.ShaderMaterial({
    uniforms,
    depthTest: false,
    depthWrite: false,
    vertexShader: `varying vec2 vUv;
      void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }`,
    fragmentShader: `varying vec2 vUv;
      uniform sampler2D image,depthImage,overview;
      uniform float blend,focalDepth,range;
      uniform vec2 radius;
      void main(){
        float z=texture2D(depthImage,vUv).x;
        float blur=smoothstep(.22,.91,abs(z-focalDepth)*range);
        vec4 c=texture2D(image,vUv);
        if(blur>.04 && z<1.){
          vec2 offset=vec2(1.,0.);
          float weight=1.;
          for(int i=1;i<=12;i++){
            offset=mat2(-.73737,.67549,-.67549,-.73737)*offset;
            vec2 uv=vUv+offset*radius*blur*sqrt(float(i)/12.);
            vec4 tap=texture2D(image,uv);
            float w=smoothstep(.0,.8,tap.a);
            c+=tap*w;
            weight+=w;
          }
          c/=weight;
        }
        if(blend<1.) c=mix(texture2D(overview,vUv),c,blend);
        gl_FragColor=vec4(c.rgb/max(c.a,.0001),c.a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        gl_FragColor.rgb*=c.a;
      }`,
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), shader);
  quad.frustumCulled = false;
  return { quad, uniforms };
}

export function createOptics(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.OrthographicCamera,
  model: THREE.Object3D,
  lighting: { inspect(active: boolean): void },
  requestDraw: () => void,
  renderScene: (renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera) => void,
) {
  let flight: Flight | null = null,
    pass: ReturnType<typeof focusPass>;
  let macro: THREE.WebGLRenderTarget | null = null,
    board: THREE.WebGLRenderTarget | null = null;
  const size = new THREE.Vector2(),
    focus = new THREE.Vector3();
  const type = linearType(renderer);
  // Compile both linear-light variants before the first dissolve. A tiny
  // target selects the right shader configuration without allocating the
  // large colour and depth buffers until someone actually inspects a key.
  function prepare(section: Inspection) {
    const scratch = new THREE.WebGLRenderTarget(1, 1, { type });
    pass = focusPass();
    void renderer.compileAsync(pass.quad, camera);
    renderer.setRenderTarget(scratch);
    void renderer.compileAsync(model, camera, scene);
    void renderer.compileAsync(section.root, camera, scene);
    renderer.setRenderTarget(null);
    scratch.dispose();
  }
  function cancel() {
    if (flight) renderer.shadowMap.needsUpdate = true;
    flight = null;
    if (board) {
      board.dispose();
      board = null;
    }
  }
  function travel(section: Inspection, enter: boolean, previous: THREE.OrthographicCamera, stem: boolean) {
    const key = section.key;
    if (flight?.key === key) {
      flight.enter = enter;
      flight.start = performance.now();
      flight.from = flight.progress;
    } else {
      const current = camera.clone();
      flight = {
        key,
        enter,
        stem,
        from: enter ? 0 : 1,
        progress: enter ? 0 : 1,
        section,
        board: enter ? previous : current,
        macro: enter ? current : previous,
      };
    }
    requestDraw();
  }
  function render(now: number, detail: Inspection | null) {
    let t = detail ? 1 : 0,
      blend = t;
    if (flight && flight.key !== flight.section.key) cancel();
    if (flight) {
      const f = flight;
      f.start ??= now;
      f.frame ??= match(f.board, f.macro, f.key, f.section, f.stem);
      f.progress = THREE.MathUtils.clamp(f.from + ((now - f.start) / 350) * (f.enter ? 1 : -1), 0, 1);
      t = THREE.MathUtils.smoothstep(f.progress, 0, 1);
      blend = THREE.MathUtils.smoothstep(t, 0.26, 0.77);
      if (f.progress === (f.enter ? 1 : 0)) cancel();
      else requestDraw();
    }
    const section = flight?.section || detail;
    if (!section) {
      if (macro) {
        disposeMacro();
        const u = pass.uniforms;
        u.image.value = u.depthImage.value = u.overview.value = null;
      }
      lighting.inspect(false);
      renderScene(renderer, scene, camera);
      return;
    }
    renderer.getDrawingBufferSize(size);
    const scale = Math.min(1, Math.sqrt(2350000 / (size.x * size.y)));
    const w = Math.round(size.x * scale),
      h = Math.round(size.y * scale);
    if (blend < 1) {
      model.visible = true;
      section.root.visible = false;
      lighting.inspect(false);
      if (blend > 0) {
        board ??= new THREE.WebGLRenderTarget(w, h, { type });
        board.setSize(w, h);
        renderer.setRenderTarget(board);
      }
      // Pull the cap free before dissolving the surrounding board. Move the
      // camera with it so the next row can't obscure the matched silhouette.
      const lens = flight!.frame!(t, false),
        cap = flight!.key.cap;
      const lift = flight!.stem ? 0 : 2.15 * THREE.MathUtils.smoothstep(t, 0, 0.69);
      const y = cap.position.y;
      cap.position.y += lift;
      lens.position.y += lift;
      if (lift) renderer.shadowMap.needsUpdate = true;
      renderScene(renderer, scene, lens);
      cap.position.y = y;
      cap.updateWorldMatrix(false, true);
    }
    if (blend > 0) {
      model.visible = false;
      section.root.visible = true;
      lighting.inspect(true);
      const lens = flight ? flight.frame!(t, true) : camera;
      macro ??= new THREE.WebGLRenderTarget(w, h, {
        type,
        samples: 4,
        depthTexture: new THREE.DepthTexture(w, h),
      });
      macro.setSize(w, h);
      renderer.setRenderTarget(macro);
      renderScene(renderer, scene, lens);
      const u = pass.uniforms;
      u.image.value = macro.texture;
      u.overview.value = board?.texture || macro.texture;
      u.depthImage.value = macro.depthTexture;
      u.blend.value = blend;
      // Focus on the spring and both contact points as the board moves.
      focus.set(0, 0.29, 0.03);
      section.base.localToWorld(focus);
      focus.applyMatrix4(lens.matrixWorldInverse);
      u.range.value = lens.far - lens.near;
      u.focalDepth.value = (-focus.z - lens.near) / u.range.value;
      const radius = Math.min(4.5, 2.4 * lens.zoom) * Math.min(1.6, h / 900);
      u.radius.value.set(radius / w, radius / h);
      renderer.setRenderTarget(null);
      renderer.render(pass.quad, lens);
    }
    model.visible = !detail;
    section.root.visible = !!detail;
  }
  function disposeMacro() {
    macro?.depthTexture?.dispose();
    macro?.dispose();
    macro = null;
  }
  // A lost context has already freed the targets. Drop them; don't delete them.
  function restore() {
    flight = null;
    macro = board = null;
  }
  function dispose() {
    cancel();
    disposeMacro();
    pass?.quad.geometry.dispose();
    pass?.quad.material.dispose();
  }
  return { render, travel, cancel, prepare, restore, dispose };
}
