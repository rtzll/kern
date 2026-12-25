import * as THREE from "three";
import {GLTFLoader} from "three/addons/loaders/GLTFLoader.js";
import {OrbitControls} from "three/addons/controls/OrbitControls.js";
import {RoomEnvironment} from "three/addons/environments/RoomEnvironment.js";
import {createKeyboard} from "./play.js";
import {createLayout} from "./layout.js";
import {dress} from "./finish.js";
import {createInspection} from "./inspection.js";
import {switchSound} from "./sound.js";
import {createOptics} from "./optics.js";

const canvas = document.querySelector("canvas");
const status = document.querySelector("#status");
const range = document.querySelector("#explode");
const controls = document.querySelector("footer");
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
const $ = id => document.getElementById(id);
const rad = Math.PI / 180;

async function load() {
  const zipped = Uint8Array.from(atob(MODEL_DATA), c=>c.charCodeAt(0));
  const stream = new Blob([zipped]).stream().pipeThrough(new DecompressionStream("gzip"));
  const bytes = await new Response(stream).arrayBuffer();
  return new GLTFLoader().parseAsync(bytes,"");
}

// A signed distance to the rounded footprint gives a tight contact edge
// and a wider penumbra, including in browsers without Canvas blur filters.
function shadowMap() {
  const w=512,h=432;
  const pixels=new Uint8Array(w*h*4);
  const passes=[[25,.22,11],[11,.29,6],[4,.39,2],[1.3,.3,.6]];
  for(let y=0;y<h;y++) for(let x=0;x<w;x++) {
    let light=1;
    for (const [blur,opacity,offset] of passes) {
      const dx=Math.abs(x-w/2-offset)-142, dy=Math.abs(y-h/2-offset*.38)-102;
      const d=Math.hypot(Math.max(dx,0),Math.max(dy,0))+Math.min(0,Math.max(dx,dy))-18;
      light*=1-opacity*(1-THREE.MathUtils.smoothstep(d,-2*blur,2*blur));
    }
    const i=4*(y*w+x);
    pixels[i]=18; pixels[i+1]=26; pixels[i+2]=34; pixels[i+3]=255*(1-light);
  }
  const map=new THREE.DataTexture(pixels,w,h);
  map.colorSpace=THREE.SRGBColorSpace;
  map.magFilter=map.minFilter=THREE.LinearFilter;
  map.needsUpdate=true;
  return map;
}
let contact;
function shadow(width,depth=5.72) {
  contact??=shadowMap();
  const mesh=new THREE.Mesh(
    new THREE.PlaneGeometry(width*512/320,depth*432/240),
    new THREE.MeshBasicMaterial({map:contact,transparent:true,depthWrite:false,toneMapped:false})
  );
  mesh.rotation.x=-Math.PI/2;
  mesh.position.y=-.01;
  return mesh;
}

function lightStudio(scene,renderer) {
  const room=new RoomEnvironment();
  for(const s of [-1,1]) {
    const strip=new THREE.Mesh(new THREE.BoxGeometry(13,.25,.13),
      new THREE.MeshBasicMaterial({color:new THREE.Color(21,22,24)}));
    strip.position.set(s*1.5,9+s*3,s*10);
    strip.rotation.y=s*.21;
    room.add(strip);
  }
  const pmrem=new THREE.PMREMGenerator(renderer);
  scene.environment=pmrem.fromScene(room,.025).texture;
  room.dispose();
  pmrem.dispose();
  scene.environmentIntensity=.56;
  const key=new THREE.DirectionalLight();
  key.position.set(-14,28,12);
  key.target.position.y=7;
  key.castShadow=true;
  key.shadow.mapSize.set(2048,2048);
  Object.assign(key.shadow.camera,{left:-15,right:15,top:15,bottom:-15,near:.1,far:60});
  key.shadow.normalBias=.018;
  key.shadow.bias=-.0002;
  key.shadow.radius=3;
  const rim=new THREE.DirectionalLight(0xe4f0ff,1.12);
  rim.position.set(6,7,-9);
  const fill=new THREE.HemisphereLight(0xf6f9ff,0xd4d0ca,.44);
  scene.add(key,key.target,rim,fill);
  function lighting(night) {
    scene.environmentIntensity=night ? .26 : .56;
    key.intensity=night ? 1 : 2.08;
    key.color.set(night?0xcad9ff:0xfff8ef);
    rim.intensity=night ? .96 : 1.12;
    rim.color.set(night?0x91bdff:0xe4f0ff);
    fill.intensity=night ? .16 : .44;
    renderer.toneMappingExposure=night ? .75 : .76;
  }
  let close=false;
  lighting.inspect=active=>{
    if(active===close) return;
    close=active;
    const span=active?2.55:15;
    key.target.position.y=active?1:7;
    Object.assign(key.shadow.camera,{left:-span,right:span,top:span,bottom:-span});
    key.shadow.camera.updateProjectionMatrix();
    key.shadow.normalBias=active ? .002 : .018;
    key.shadow.bias=active?-.000025:-.0002;
    key.shadow.radius=active?5:3;
    renderer.shadowMap.needsUpdate=true;
  };
  lighting(false);
  return lighting;
}

// Approximate the occlusion between closely spaced keys without
// a fullscreen postprocessing pass. The original GLB stays unmodified.
function shadeSkirts(layer) {
  const shaded=new Map();
  layer.traverse(mesh=>{
    if(!mesh.isMesh || !mesh.material.name.startsWith("PBT")) return;
    const g=mesh.geometry;
    if(!g.hasAttribute("color")) {
      g.computeBoundingBox();
      const {position,normal}=g.attributes;
      const colors=new Float32Array(position.count*3);
      for (let i=0;i<position.count;i++) {
        const depth=g.boundingBox.max.y-position.getY(i);
        const side=1-THREE.MathUtils.smoothstep(normal.getY(i),.3,1);
        const ao=1-side*(.045+.32*THREE.MathUtils.smoothstep(depth,0,.32));
        colors.fill(ao,i*3,i*3+3);
      }
      g.setAttribute("color",new THREE.BufferAttribute(colors,3));
    }
    // The grey material is shared with the stabilizer sliders.
    if(!shaded.has(mesh.material)) {
      const m=mesh.material.clone();
      m.vertexColors=true;
      shaded.set(mesh.material,m);
    }
    mesh.material=shaded.get(mesh.material);
  });
}

// An offline take advances the same scene one frame at a time. The regular
// viewer uses browser input and requestAnimationFrame exclusively.
export async function start(take) {
  const renderer=new THREE.WebGLRenderer({canvas,alpha:true,antialias:true});
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1,2));
  renderer.shadowMap.enabled=true;
  renderer.shadowMap.type=THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate=false;
  renderer.toneMapping=THREE.NeutralToneMapping;
  const scene=new THREE.Scene();
  const camera=new THREE.OrthographicCamera(-12,12,12,-12,.01,130);
  camera.position.set(0,20,40);
  const orbit=new OrbitControls(camera,canvas);
  orbit.zoomToCursor=true;
  orbit.minZoom=.55;
  orbit.maxZoom=9;
  orbit.rotateSpeed=.72;
  orbit.zoomSpeed=.84;
  orbit.screenSpacePanning=true;
  const {scene:model,animations}=await load();
  // Use one key pitch as one viewer unit, leaving the GLB in metres.
  model.scale.setScalar(1/.01905);
  scene.add(model);
  const lighting=lightStudio(scene,renderer);
  const groups=[],modules=[],shadows=[];
  model.traverse(o=>{
    if(o.userData.layer>0) groups.push(o);
    if(o.userData.layer===0 && o.userData.side) modules.push(o);
    if(o.isMesh) {
      dress(o);
      o.castShadow=o.receiveShadow=true;
      if(o.material.name.startsWith("Ink")) {
        o.castShadow=false;
        o.material.polygonOffset=true;
        o.material.polygonOffsetFactor=-1;
        o.material.polygonOffsetUnits=-1;
      }
    }
  });
  if(groups.length!==11 || modules.length!==2) throw Error("Incomplete keyboard model");
  for(const o of groups) if(o.userData.layer===5) shadeSkirts(o);
  for(const module of modules) {
    const shade=shadow(module.userData.side==="L"?7.96:8.96);
    module.add(shade);
    shadows.push(shade);
  }
  const closed=modules.map(m=>({position:m.position.clone(),rotation:m.quaternion.clone()}));
  const mixer=new THREE.AnimationMixer(model);
  const clip=animations[0], action=mixer.clipAction(clip);
  action.setLoop(THREE.LoopOnce,1).play();
  action.paused=true;

  // Measure the fully open gaps from the GLB. Open the top gap first so
  // the switches can be played while they're still seated in the plates.
  action.time=clip.duration;
  mixer.update(0);
  const play=switchSound($("sound"),camera,take);
  const layout=createLayout(modules,groups,closed,canvas,camera,()=>{
    keyboard.invalidate();
    renderer.shadowMap.needsUpdate=true;
    requestDraw();
  },play,reduced);
  shadows.push(layout.shade);
  const stopMark=range.list.options[0];
  const capsOff=Number(stopMark.value)/100;
  const positions={0:"Assembled",[stopMark.value]:stopMark.label,100:"Fully exploded"};
  range.style.setProperty("--stop",`${stopMark.value}%`);
  const stages=[
    {layer:2,start:.64,end:1},
    {layer:3,start:.48,end:.82},
    {layer:4,start:capsOff,end:.64},
    {layer:5,start:0,end:capsOff}
  ];
  let height=0;
  for(const stage of stages) {
    stage.parts=groups.filter(g=>g.userData.layer===stage.layer);
    stage.gap=stage.parts[0].position.y-height;
    height+=stage.gap;
  }
  let amount=0, motion=0, preview=null, scheduled=0, inset=0, offset=0;
  let detail=null, section=null, saved=null, capWidth=0, sectionAmount=capsOff;
  const middle=new THREE.Vector3();
  const keyboard=createKeyboard({groups,canvas,camera,renderer,requestDraw,snapshot,reduced,lighting,layout,orbit,inspect,play,take});
  const optics=createOptics(renderer,scene,camera,model,lighting,requestDraw,keyboard.renderScene);
  let lastFrame=0;
  function draw(now=performance.now()) {
    scheduled=0;
    if(layout.settle(Math.min(32,now-lastFrame),reduced.matches,now)) resize();
    lastFrame=now;
    keyboard.update(now);
    const above=THREE.MathUtils.clamp((camera.position.y-orbit.target.y)/9,0,1);
    if(detail) {
      if(detail.update(amount,now,reduced.matches,document.body.classList.contains("night")))
        renderer.shadowMap.needsUpdate=true;
      if(detail.moving) requestDraw();
      if(capWidth!==detail.width) {
        capWidth=detail.width;
        resize();
      }
      detail.shade.material.opacity=above;
    }
    for (const shade of shadows) shade.material.opacity=above;
    // Keep reset out of the way until there is a manual adjustment to undo.
    const adjusted=(!detail && layout.moved) || Math.abs(camera.zoom-1)>.001 ||
      orbit.target.distanceToSquared(middle)>.0001 ||
      Math.abs(orbit.getPolarAngle()-(90-elevation())*rad)>.001 ||
      Math.abs(orbit.getAzimuthalAngle()-(detail?19:0)*rad)>.001;
    $("reset").toggleAttribute("hidden",!adjusted);
    optics.render(now,detail);
  }
  function requestDraw() {
    if(!take && !scheduled) scheduled=requestAnimationFrame(draw);
  }
  // Capture the current pose before the finish changes. Copy immediately
  // after drawing so WebGL can still discard its buffer between frames.
  function snapshot() {
    const still=document.createElement("canvas");
    still.width=canvas.width;
    still.height=canvas.height;
    const context=still.getContext("2d");
    if(!context) return null;
    cancelAnimationFrame(scheduled);
    draw();
    context.drawImage(canvas,0,0);
    still.className="imprint";
    still.setAttribute("aria-hidden","true");
    still.style.background=getComputedStyle(document.body).backgroundImage;
    canvas.after(still);
    return still;
  }
  let shelfSpace=0,shelfFrame=0;
  const shelf=$("shelf");
  function fitShelf() {
    const end=shelf.hidden?0:shelf.offsetHeight+28;
    cancelAnimationFrame(shelfFrame);
    if(end===shelfSpace) return;
    const start=shelfSpace,t0=performance.now();
    function tick(now) {
      const t=reduced.matches?1:THREE.MathUtils.clamp((now-t0)/175,0,1);
      shelfSpace=THREE.MathUtils.lerp(start,end,1-(1-t)**3);
      resize();
      if(t<1) shelfFrame=requestAnimationFrame(tick);
    }
    tick(t0);
  }
  function resize() {
    const w=canvas.clientWidth,h=canvas.clientHeight;
    if(!w||!h) return;
    if(w!==renderer.domElement.width/renderer.getPixelRatio() || h!==renderer.domElement.height/renderer.getPixelRatio())
      renderer.setSize(w,h,false);
    const aspect=w/h;
    const vertical=11.6+8.8*THREE.MathUtils.smoothstep(amount,.25,1)+layout.extra;
    const horizontal=22.44+1.66*amount+2*layout.extra;
    let available=h-2*inset,raise=0;
    if(shelfSpace) {
      // Use spare space above the board first. Only zoom out if the
      // raised caps would otherwise be cropped by the top of the canvas.
      const fraction=detail ? .5 : THREE.MathUtils.lerp(.395,.49,THREE.MathUtils.smoothstep(amount,0,.33));
      const extent=fraction*(detail?available:Math.min(available,w*vertical/horizontal));
      const lift=Math.max(0,extent+shelfSpace-available/2);
      const shortfall=Math.max(0,lift-Math.max(0,h/2-offset-extent-12));
      raise=lift-shortfall/2;
      available-=shortfall/(fraction*2);
    }
    available=Math.max(h*(shelfSpace ? .49 : .55),available);
    const size=detail ? Math.max(1.95,detail.width+.55,(1.93+detail.height(amount))*w/available) :
      Math.max(horizontal,vertical*w/available);
    camera.left=-size/2; camera.right=size/2;
    camera.top=size/(aspect*2); camera.bottom=-camera.top;
    // Centre the object above the controls, keeping the full canvas for zoom.
    camera.setViewOffset(w,h,0,offset+raise,w,h);
    requestDraw();
  }
  const capLift=()=>THREE.MathUtils.smoothstep(amount,0,capsOff);
  const elevation=()=>detail?21-8*amount:60-32.2*capLift();
  function arrange() {
    layout.pose(amount);
    // Accumulate vertical gaps from the base up to keep the parts in order.
    let lift=0;
    for(const {start,end,gap,parts} of stages) {
      lift+=gap*THREE.MathUtils.smoothstep(amount,start,end);
      for(const part of parts) part.position.y=lift;
    }
    keyboard.setSeparation(capLift(),amount,stages);
    middle.set(0,.61+lift/2,-1.19*(1-capLift()));
  }
  function pose(value,reset=false) {
    const previous=elevation();
    const pan=orbit.target.clone().sub(middle);
    const aim=new THREE.Spherical().setFromVector3(camera.position.clone().sub(orbit.target));
    amount=THREE.MathUtils.clamp(value,0,1);
    play.pose(amount,!!detail,reset);
    scene.environmentRotation.y=detail ? .14 : .43*THREE.MathUtils.smoothstep(amount,.5,1);
    if(detail) middle.set(0,.46+detail.height(amount)/2,0);
    else arrange();
    const pct=Math.round(amount*100);
    range.value=String(pct);
    range.setAttribute("aria-valuetext",positions[pct]||`${pct}% separated`);
    if(reset) {
      camera.zoom=1;
      pan.set(0,0,0);
      aim.set(45,(90-elevation())*rad,(detail?19:0)*rad);
    } else {
      aim.phi=THREE.MathUtils.clamp(aim.phi+(previous-elevation())*rad,.005,Math.PI-.005);
    }
    orbit.target.copy(middle).add(pan);
    camera.position.setFromSpherical(aim).add(orbit.target);
    orbit.update();
    renderer.shadowMap.needsUpdate=true;
    resize();
  }
  function stopMotion() {
    preview?.abort();
    preview=null;
    cancelAnimationFrame(motion);
    motion=0;
  }
  function stop() {
    optics.cancel();
    stopMotion();
  }
  const boardLabel=canvas.getAttribute("aria-label");
  function prepareSection() {
    if(section) return;
    section=createInspection(shadow,play,keyboard.copyCap);
    section.choose(keyboard.last);
    optics.prepare(section);
    section.root.visible=false;
    scene.add(section.root);
  }
  function inspect(key,stem=false) {
    stopMotion();
    const previous=camera.clone();
    if(!detail) {
      saved={amount,position:camera.position.clone(),target:orbit.target.clone(),zoom:camera.zoom,stem};
      prepareSection();
      detail=section;
      detail.choose(key||keyboard.last);
    } else {
      sectionAmount=amount;
      detail=null;
    }
    model.visible=!detail;
    section.root.visible=!!detail;
    keyboard.setInspection(detail);
    $("inspect").setAttribute("aria-pressed",String(!!detail));
    $("inspect").setAttribute("aria-label",detail?"Back to keyboard":"Inspect switch");
    $("inspect").title=detail?"Back to keyboard (Escape)":"Inspect the last switch (or Alt-click a key)";
    canvas.setAttribute("aria-label",detail?
      "Switch cutaway. Press the switch or drag it vertically to control the spring. Type to inspect another key. Drag the background to rotate. Escape returns to the keyboard.":boardLabel);
    pose(detail?sectionAmount:saved.amount,true);
    if(!detail) {
      camera.position.copy(saved.position);
      camera.zoom=saved.zoom;
      camera.updateProjectionMatrix();
      orbit.target.copy(saved.target);
      orbit.update();
    }
    if(!reduced.matches) optics.travel(section,!!detail,previous,saved.stem);
    else optics.cancel();
    canvas.focus({preventScroll:true});
  }
  $("inspect").onclick=()=>inspect();
  window.addEventListener("keydown",event=>{
    if(detail && event.key==="Escape") {
      event.preventDefault();
      if(!event.repeat) inspect();
    }
  },true);
  function moveTo(target,immediate) {
    stop();
    const start=performance.now(),from=amount;
    const duration=(detail?960:1340)*Math.abs(target-from);
    if(immediate||reduced.matches||duration<1) return pose(target);
    function tick(now) {
      const t=reduced.matches?1:THREE.MathUtils.clamp((now-start)/duration,0,1);
      pose(from+(target-from)*t);
      if(t<1) motion=requestAnimationFrame(tick);
    }
    motion=requestAnimationFrame(tick);
  }
  // Show the first stop once per tab. Use the same positions as a manual
  // scrub, so a press or drag can take over exactly where the parts are.
  function previewSwitches() {
    if(reduced.matches || document.hidden) return;
    try {
      if(sessionStorage.getItem("keyboard.switchesShown")) return;
      sessionStorage.setItem("keyboard.switchesShown","1");
    } catch { /* Local files may have no storage. */ }
    preview=new AbortController();
    const {signal}=preview;
    for(const type of ["pointerdown","wheel","keydown","click"])
      window.addEventListener(type,stopMotion,{capture:true,passive:true,signal});
    const finish=()=>{stopMotion();pose(0);};
    document.addEventListener("visibilitychange",finish,{signal});
    reduced.addEventListener("change",finish,{signal});
    const deadline=performance.now()+3200;
    let last,elapsed=0;
    function tick(now) {
      // Allow a short shader warm-up, but skip a stalled preview on a
      // software renderer instead of moving the board much later.
      if(now>deadline) return finish();
      elapsed+=Math.min(180,now-(last??now));
      last=now;
      // Rest, lift, pause over the exposed stems, then seat the caps.
      const lift=THREE.MathUtils.clamp(Math.min((elapsed-400)/820,(2440-elapsed)/780),0,1);
      if(elapsed>=2440) return finish();
      if(amount!==lift*capsOff) pose(lift*capsOff);
      motion=requestAnimationFrame(tick);
    }
    motion=requestAnimationFrame(tick);
  }
  function zoom(scale) {
    stop();
    camera.zoom=THREE.MathUtils.clamp(camera.zoom*scale,orbit.minZoom,orbit.maxZoom);
    camera.updateProjectionMatrix();
    orbit.update(); requestDraw();
  }
  orbit.addEventListener("change",()=>{
    keyboard.clearHover();
    requestDraw();
  });
  orbit.addEventListener("start",stop);
  range.onpointerdown=stop;
  range.oninput=()=>moveTo(Number(range.value)/100,true);
  $("open").onclick=e=>moveTo(1,!e.detail);
  $("close").onclick=e=>moveTo(0,!e.detail);
  const reset=()=>{
    stop();
    if(!detail) layout.reset();
    pose(amount,true);
    canvas.focus({preventScroll:true});
  };
  $("reset").onclick=reset;
  canvas.addEventListener("keydown",event=>{
    if(event.metaKey||event.ctrlKey||event.altKey) return;
    const step=8*rad;
    switch(event.key.toLowerCase()) {
      case "arrowleft": orbit.rotateLeft(step); break;
      case "arrowright": orbit.rotateLeft(-step); break;
      case "arrowup": orbit.rotateUp(step); break;
      case "arrowdown": orbit.rotateUp(-step); break;
      case "pageup": zoom(1.25); break;
      case "pagedown": zoom(.8); break;
      case "home": reset(); break;
      default: return;
    }
    event.preventDefault();
    stop(); orbit.update();
  });
  function fit() {
    optics.cancel();
    const bounds=controls.getBoundingClientRect();
    offset=bounds.height/2;
    inset=canvas.clientHeight-bounds.top-offset;
    resize();
  }
  if(take) return {canvas,pose,middle,camera,draw};
  new ResizeObserver(fit).observe(canvas);
  new ResizeObserver(fitShelf).observe(shelf);
  fit();
  pose(0,true);
  cancelAnimationFrame(scheduled);
  draw();
  status.hidden=true;
  previewSwitches();
  if(window.requestIdleCallback) requestIdleCallback(prepareSection);
  else requestAnimationFrame(prepareSection);
}
