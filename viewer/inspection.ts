import * as THREE from "three";
import {RoundedBoxGeometry} from "three/addons/geometries/RoundedBoxGeometry.js";
import {mergeGeometries} from "three/addons/utils/BufferGeometryUtils.js";
import {finish,projectGrain} from "./finish.ts";
import {contactSensor} from "./stroke.ts";
import {isPart,nodeData,type Key,type Part} from "./types.ts";
import type {Sound} from "./sound.ts";

type Material=THREE.MeshStandardMaterial;
type Palette=Record<"black"|"nylon"|"grey"|"pearl"|"porcelain"|"orange"|"gold"|"steel"|"copper"|"wire",Material>;
type Shadow=(width:number,depth?:number)=>THREE.Mesh<THREE.PlaneGeometry,THREE.MeshBasicMaterial>;
export type Inspection=ReturnType<typeof createInspection>;

// A section through a single switch. The front wall is omitted so that
// the moving leaf and spring can be seen with the housing still in place.
const plastic=(color:number,roughness=.38)=>finish(new THREE.MeshStandardMaterial({color,roughness}),"plastic",.12);
const metal=(color:number,roughness=.24)=>finish(new THREE.MeshStandardMaterial({color,roughness,metalness:.84}),"metal",.23);
const smooth=THREE.MathUtils.smoothstep;
const tau=Math.PI*2;

function group(parent:THREE.Object3D,name:string) {
  const g=new THREE.Group();
  g.name=name;
  parent.add(g);
  return g;
}
function mesh(parent:THREE.Object3D,geometry:THREE.BufferGeometry,material:Material,x:number,y:number,z:number) {
  const o=new THREE.Mesh(geometry,material);
  if(material.normalMap) projectGrain(geometry,material.metalness>.5);
  o.position.set(x,y,z);
  o.castShadow=o.receiveShadow=true;
  parent.add(o);
  return o;
}
function block(g:THREE.Object3D,m:Material,x:number,y:number,z:number,w:number,h:number,d:number,r=.005) {
  return mesh(g,new RoundedBoxGeometry(w,h,d,3,r),m,x,y,z);
}
function cylinder(g:THREE.Object3D,m:Material,x:number,y:number,z:number,r:number,h:number,sides=48) {
  return mesh(g,new THREE.CylinderGeometry(r,r,h,sides),m,x,y,z);
}
function rim(g:THREE.Object3D,m:Material,x:number,y:number,z:number,r:number,wire:number) {
  const o=mesh(g,new THREE.TorusGeometry(r,wire,12,56),m,x,y,z);
  o.rotation.x=Math.PI/2;
  return o;
}

// The parts of a group only move together, so draw each material once. See
// through parts keep their own depth sorting, and animated meshes opt out.
function batch(g:THREE.Object3D) {
  const batches=new Map<Material,Part[]>();
  for(const o of g.children) {
    if(!isPart(o) || o.material.transparent || nodeData(o).moves) continue;
    const parts=batches.get(o.material);
    if(parts) parts.push(o);
    else batches.set(o.material,[o]);
  }
  for(const [material,meshes] of batches) {
    if(meshes.length<2) continue;
    const parts=meshes.map(o=>{
      const geometry=o.geometry;
      // Rounded boxes are unindexed; merging needs every part indexed alike.
      if(!geometry.index) geometry.setIndex(Array.from({length:geometry.attributes.position.count},(_,i)=>i));
      o.updateMatrix();
      // Grain was projected in the part's own coordinates and stays put.
      return geometry.applyMatrix4(o.matrix);
    });
    const merged=new THREE.Mesh(mergeGeometries(parts),material);
    merged.castShadow=merged.receiveShadow=true;
    g.remove(...meshes);
    g.add(merged);
    for(const part of parts) part.dispose();
  }
}

// Silver mask and traces on a small breakout board. The underside and
// edges are separate solids so the copper layers survive a low camera angle.
function board(g:THREE.Object3D,p:Palette) {
  const green=plastic(0x08605b,.31);
  const core=plastic(0x17413b);
  block(g,p.black,0,-.146,0,1.15,.106,1.15,.05);
  block(g,p.steel,0,-.103,0,1.16,.018,1.16,.008);
  block(g,core,0,-.056,0,1.17,.081,1.17,.017);
  for(const y of [-.084,-.026]) block(g,p.copper,0,y,0,1.172,.006,1.172,.003);
  block(g,green,0,-.012,0,1.17,.024,1.17,.011);
  const art=document.createElement("canvas");
  art.width=art.height=1024;
  const ctx=art.getContext("2d")!;
  ctx.lineWidth=4;
  ctx.strokeStyle="#bce9d5";
  ctx.beginPath(); ctx.roundRect(146,146,732,732,43); ctx.stroke();
  ctx.strokeStyle="#59b9a875";
  ctx.lineWidth=5;
  for(let i=0;i<5;i++) {
    const x=43+i*18;
    for(let n=0;n<4;n++) {
      ctx.beginPath();
      ctx.moveTo(x,135); ctx.lineTo(x,300);
      ctx.lineTo(x+115,415); ctx.lineTo(425,415);
      ctx.stroke();
      ctx.translate(1024,0); ctx.rotate(Math.PI/2);
    }
  }
  ctx.fillStyle="#edead5"; ctx.font="bold 44px monospace";
  ctx.fillText("K E R N",280,963);
  ctx.fillStyle="#ff5c21";
  for(let i=0;i<3;i++) {
    const x=170+i*31;
    ctx.beginPath(); ctx.moveTo(x,963); ctx.lineTo(x+20,922);
    ctx.lineTo(x+41,922); ctx.lineTo(x+21,963); ctx.fill();
  }
  const print=new THREE.CanvasTexture(art);
  print.colorSpace=THREE.SRGBColorSpace;
  print.anisotropy=8;
  const silk=mesh(g,new THREE.PlaneGeometry(1.17,1.17),
    new THREE.MeshStandardMaterial({map:print,transparent:true,depthWrite:false}),0,.001,0);
  silk.rotation.x=-Math.PI/2;
  silk.castShadow=false;
  for(const s of [-1,1]) {
    for(const t of [-1,1]) {
      const x=s*.48,z=t*.48;
      cylinder(g,p.black,x,.004,z,.071,.008);
      rim(g,p.gold,x,.009,z,.062,.007);
      cylinder(g,p.steel,x,.014,z,.049,.017);
      rim(g,p.steel,x,.021,z,.043,.005);
      cylinder(g,p.black,x,.023,z,.024,.002,6);
      cylinder(g,p.nylon,x,.024,z,.016,.002,6);
    }
    for(let i=-2;i<=2;i++) {
      const z=i*.078;
      cylinder(g,p.gold,s*.503,.003,z,.018,.006);
      cylinder(g,p.black,s*.503,.006,z,.010,.003);
    }
    for(let i=0;i<4;i++) {
      block(g,p.gold,s*(.061+.11*i),.003,-.517,.072,.006,.107,.003);
    }
    for(let i=0;i<3;i++) {
      const z=s*(.25+i*.06);
      block(g,p.black,s*.481,.022,z,.081,.036,.038);
      for(const dx of [-.035,.035]) block(g,p.steel,s*.481+dx,.023,z,.017,.041,.039);
    }
  }
  for(const [x,z,r] of [[-.25,.048,.036],[-.158,.048,.036],[0,0,.099],[.25,0,.042]]) {
    cylinder(g,p.gold,x,.003,z,r,.006);
    cylinder(g,p.black,x,.007,z,r*.7,.004);
  }
  // Take the two switch pins to the test pads. Show continuity on the copper
  // before the debounced indicator comes on at the front of the board.
  const trace=metal(0x549580,.46);
  trace.emissive.set(0xff740a);
  trace.emissiveIntensity=0;
  function path(points:[number,number][]) {
    for(let i=1;i<points.length;i++) {
      const [x,z]=points[i-1],[u,v]=points[i];
      block(g,trace,(x+u)/2,.003,(z+v)/2,Math.hypot(u-x,v-z)+.005,.002,.012,.001)
        .rotation.y=-Math.atan2(v-z,u-x);
    }
  }
  path([[-.25,.048],[-.25,-.103],[-.303,-.156],[-.503,-.156]]);
  path([[-.158,.048],[-.158,.343],[-.071,.43],[.192,.43],[.245,.483]]);
  const led=new THREE.MeshStandardMaterial({color:0xea883e,emissive:0xff9426,emissiveIntensity:0});
  block(g,p.black,.314,.016,.483,.147,.028,.074);
  block(g,p.pearl,.314,.033,.483,.125,.02,.062);
  block(g,led,.314,.045,.483,.091,.012,.042);
  return {led,trace};
}

function housing(base:THREE.Object3D,cover:THREE.Object3D,p:Palette) {
  block(base,p.black,0,.065,0,.711,.074,.707,.026);
  block(base,p.nylon,0,.102,0,.699,.027,.695,.012);
  block(base,p.black,0,.195,-.315,.706,.221,.081,.016);
  block(base,p.nylon,0,.279,-.314,.802,.061,.17,.019);
  cylinder(base,p.nylon,0,.015,0,.069,.096);
  cylinder(base,p.black,0,.122,0,.142,.021);
  rim(base,p.steel,0,.131,0,.122,.009);
  cylinder(base,p.nylon,0,.18,0,.063,.109);
  cylinder(base,p.black,0,.237,0,.048,.014);
  for(const s of [-1,1]) {
    block(base,p.black,s*.321,.183,0,.076,.212,.707,.018);
    block(base,p.nylon,s*.341,.279,0,.128,.061,.798,.015);
    block(base,p.black,s*.364,.212,0,.057,.089,.224,.013);
    block(base,p.nylon,s*.369,.218,0,.068,.04,.14);
    block(base,p.grey,s*.265,.189,-.144,.041,.15,.13,.01);
    // Two exposed cut faces at the front of the lower housing.
    block(base,p.grey,s*.321,.184,.353,.068,.146,.006,.003);
    block(base,p.nylon,s*.287,.131,.253,.061,.054,.169,.011);
    block(cover,p.pearl,s*.339,.345,0,.111,.075,.711,.021);
    block(cover,p.pearl,s*.292,.418,-.016,.087,.164,.595,.018).rotation.z=s*.24;
    block(cover,p.pearl,s*.227,.505,-.016,.124,.062,.498,.017);
    block(cover,p.porcelain,s*.329,.348,.354,.085,.043,.009,.004);
    // Moulded locking tabs turn down over the seam.
    for(const z of [-.212,.212]) {
      block(cover,p.pearl,s*.39,.292,z,.044,.159,.079,.011);
      block(cover,p.nylon,s*.41,.257,z,.021,.051,.056);
      block(cover,p.porcelain,s*.414,.292,z,.011,.014,.055);
    }
    block(cover,p.black,s*.293,.365,0,.25,.033,.128,.009);
    block(cover,p.nylon,s*.385,.395,0,.047,.044,.182,.009);
    block(cover,p.pearl,s*.143,.495,-.04,.061,.093,.233,.015);
  }
  block(cover,p.pearl,0,.37,-.301,.633,.124,.101,.016);
  block(cover,p.pearl,0,.463,-.246,.58,.122,.126,.012).rotation.x=.39;
  block(cover,p.pearl,0,.505,-.183,.485,.062,.1,.013);
  block(cover,p.black,0,.537,-.155,.347,.022,.071);
  block(cover,p.gold,0,.54,-.208,.19,.012,.033);
}

function internals(base:THREE.Object3D,stem:THREE.Object3D,p:Palette) {
  // The travelling plunger rides on the return spring. A fixed pin in the
  // lower well and a second pin on the slider keep the coil centred.
  block(stem,p.orange,0,.437,0,.251,.086,.238,.015);
  block(stem,p.orange,0,.517,0,.213,.174,.209,.013);
  cylinder(stem,p.orange,0,.373,0,.076,.058);
  block(stem,p.orange,0,.646,0,.224,.119,.067,.009);
  for(const s of [-1,1]) {
    block(stem,p.orange,0,.646,s*.071,.068,.119,.079,.008);
    block(stem,p.orange,s*.14,.428,.02,.039,.083,.167,.008);
    block(stem,p.orange,s*.134,.382,.004,.037,.081,.068,.008);
  }
  block(stem,p.orange,-.168,.371,.048,.044,.109,.081,.007).rotation.z=.28;
  // Stationary and moving copper leaves, with rounded precious-metal points.
  for(const x of [-.25,-.158]) {
    block(base,p.copper,x,.031,.048,.023,.24,.069);
    block(base,p.gold,x,-.061,.048,.022,.091,.05);
  }
  block(base,p.copper,-.25,.214,.048,.022,.212,.115);
  const leaf=group(base,"Moving contact");
  leaf.position.set(-.158,.108,.048);
  block(leaf,p.copper,0,.095,0,.016,.202,.089);
  block(leaf,p.gold,-.017,.196,0,.058,.018,.089).rotation.z=.39;
  const contacts=p.gold.clone();
  contacts.emissive.set(0xff770c);
  for(const [g,x,y,z] of [[base,-.229,.254,.048],[leaf,-.016,.146,0]] as const) {
    cylinder(g,contacts,x,y,z,.03,.021).rotation.z=Math.PI/2;
  }
  const bottom=.139, span=.249;
  class Helix extends THREE.Curve<THREE.Vector3> {
    getPoint(t:number,point=new THREE.Vector3()) {
      const a=tau*(6.5*t-.25);
      return point.set(.101*Math.cos(a),span*t,.101*Math.sin(a));
    }
  }
  const tube=new THREE.TubeGeometry(new Helix(),312,.0082,12,false);
  const spring=mesh(base,tube,p.wire,0,bottom,0);
  const position=tube.attributes.position as THREE.BufferAttribute,uv=tube.attributes.uv;
  const original=position.array.slice();
  position.setUsage(THREE.DynamicDrawUsage);
  spring.frustumCulled=false;
  nodeData(spring).moves=true;
  batch(leaf);
  return (press:number,release:number,closed:boolean,wobble:number)=>{
    contacts.emissiveIntensity=closed ? .86 : 0;
    leaf.rotation.z=closed ? .235 : .177*smooth(press,.32,.61);
    spring.position.y=bottom+release*.26;
    spring.rotation.y=wobble*.125;
    spring.rotation.z=wobble*.022;
    // Move the centre of each winding, keeping the wire gauge constant.
    for(let i=0;i<position.count;i++)
      position.setY(i,original[3*i+1]+uv.getX(i)*(.12*release-.132*press));
    position.needsUpdate=true;
    tube.computeBoundingSphere();
  };
}

export function createInspection(shadow:Shadow,play:Sound,copyCap:(key:Key)=>THREE.Object3D) {
  const root=new THREE.Group();
  root.name="Kern   Switch section";
  const pcb=group(root,"Switch tester"), base=group(root,"Lower housing");
  const cover=group(root,"Upper housing"), stem=group(root,"Cross stem");
  const p={
    black:plastic(0x192129),nylon:plastic(0x35414b),grey:plastic(0x62707a),
    pearl:plastic(0xe4e1d3),porcelain:plastic(0xfffcf4),orange:plastic(0xff5007,.28),
    gold:metal(0xffc465),steel:metal(0xd0d5da),copper:metal(0xe28749,.28),
    wire:new THREE.MeshStandardMaterial({color:0xffca74,metalness:.86,roughness:.19})
  };
  const {led,trace}=board(pcb,p);
  const lamp=new THREE.PointLight(0xff843b,0,1.24);
  lamp.position.set(.314,.106,.483);
  pcb.add(lamp);
  housing(base,cover,p);
  const inside=new THREE.PointLight(0xff8238,0,.84);
  inside.position.set(.085,.254,-.16);
  base.add(inside);
  const leak=new THREE.MeshStandardMaterial({color:0x28251e,emissive:0xff6413});
  for(const s of [-1,1]) {
    block(base,leak,s*.383,.31,0,.018,.009,.63,.003);
    block(base,leak,s*.258,.154,-.219,.02,.026,.13,.005);
  }
  const compress=internals(base,stem,p);
  for(const g of [pcb,base,cover,stem]) batch(g);
  const shade=shadow(1.16,1.16);
  shade.position.y=-.203;
  root.add(shade);
  const occlusion=shadow(.71,.71);
  occlusion.position.y=.002;
  pcb.add(occlusion);
  let cap!:THREE.Object3D,key!:Key,sensor!:ReturnType<typeof contactSensor>;
  let amount=-1,depth=-1,moving=false,landed=false,returning=false;
  const caps=new Map<Key,THREE.Object3D>();
  function choose(next:Key) {
    if(key===next) return;
    if(cap) root.remove(cap);
    key=next;
    if(!caps.has(key)) caps.set(key,copyCap(key));
    cap=caps.get(key)!;
    root.add(cap);
    depth=-1;
    sensor=contactSensor();
    landed=returning=false;
  }
  const lifts=(a:number)=>[.46*smooth(a,.65,1),smooth(a,.43,.92),.55*smooth(a,0,.33)+.83*smooth(a,.33,.91)];
  function height(a:number) {
    const [foot,release,top]=lifts(a);
    return foot+release*.55+top;
  }
  function update(a:number,now:number,reduced:boolean,night:boolean) {
    // After a partial stroke, let the spring return from the actual
    // displacement instead of first snapping to the bottom of its travel.
    const elapsed=now-key.until;
    let travel=key.depth;
    if(reduced) travel=Number(!!key.held || elapsed<0)*(key.pressure??1);
    else if(key.pressure!=null) travel=key.pressure*(key.held?1:1-smooth(elapsed,0,56));
    // Let a deliberately held, bottomed-out stem rebound in slow motion.
    // Light taps and partial strokes retain their short return.
    moving=!reduced && !key.held && key.until-key.since>160 &&
      (key.pressure??1)>.96 && elapsed>=0 && elapsed<365;
    let wobble=0;
    if(moving) {
      const t=elapsed/365;
      wobble=Math.sin(6*Math.PI*t)*Math.sin(Math.PI*t)*(1-t);
      travel=(key.pressure??1)*(1-smooth(t,0,.46))-
        .091*Math.sin(4*Math.PI*(t-.35))*smooth(t,.35,.47)*(1-smooth(t,.47,1));
    }
    const {closed,registered,snapped,pending}=sensor.sample(travel,now,reduced);
    if(snapped) play.snap(closed);
    if(travel>=.97 && !landed) { play(key); landed=returning=true; }
    if(travel<.84) landed=false;
    if(travel<=.025 && returning) { play(key,true); returning=false; }
    lamp.intensity=night ? .012+.18*Number(registered) : .071*Number(registered);
    led.emissiveIntensity=.03+Number(registered)*5.2;
    trace.emissiveIntensity=closed ? 1.3 : 0;
    inside.intensity=night ? .081+.05*Number(closed) : 0;
    leak.emissiveIntensity=night ? 1.24+.52*Number(closed) : 0;
    if(pending || (!reduced && !key.held && key.pressure!=null && elapsed<56)) moving=true;
    if(depth===travel && a===amount) return false;
    amount=a;
    depth=travel;
    const [foot,release,top]=lifts(a);
    base.position.y=foot;
    occlusion.material.opacity=1-smooth(foot,0,.24);
    stem.position.y=foot+release*.55-depth*.132;
    cover.position.y=foot+release*.55+.71*smooth(a,.33,.91);
    // Align the Chalk socket with the exposed stem in the section.
    cap.position.set(0,stem.position.y+top+.7055-key.stemTop,0);
    compress(depth,release,closed,wobble);
    return true;
  }
  return {root,shade,choose,height,update,get depth(){return depth;},get moving(){return moving;},
    get cap(){return cap;},stem,base,
    get key(){return key;},get width(){return key.width;}};
}
