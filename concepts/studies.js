// Still studies only. Run scene/kern.js with original:true in a fresh session for
// each variant (-1: original, 0: chalk, 1: graphite, 2: aluminium).
// Render frame 1. Never save over the original.
const S=C.scene, style=params.variant, chalk=style===0, calculator=style===1, silver=style===2;
if(![-1,0,1,2].includes(style)) throw Error("Select a study from -1 to 2");
const pick=(a,b,c)=>[a,b,c][style];
S.frame_set(1);
const original=Array.from(S.objects);
const {sin,cos,PI}=Math;
const cam=S.camera;
cam.animation_data_clear();
cam.data.animation_data_clear();
cam.data.ortho_scale=22.44;
const angle=60*PI/180;
cam.location=[0,1.19-65*cos(angle),.61+65*sin(angle)];
cam.rotation_euler=[PI/2-angle,0,0];
S.render.resolution_x=2560;S.render.resolution_y=1440;
S.cycles.samples=48;
const color=hex=>[0,2,4].map(i=>{
  const c=parseInt(hex.slice(i,i+2),16)/255;
  return c<.04045?c/12.92:((c+.055)/1.055)**2.4;
}).concat(1);
function paint(name,hex,roughness=.45,metallic=0) {
  const m=D.materials.new(name);
  m.diffuse_color=color(hex);
  m.use_nodes=true;
  const inputs=m.node_tree.nodes.get("Principled BSDF").inputs;
  inputs.get("Base Color").default_value=color(hex);
  inputs.get("Metallic").default_value=metallic;
  inputs.get("Roughness").default_value=roughness;
  inputs.get("Specular IOR Level").default_value=metallic ? .44 : .25;
  return m;
}
const floor=paint("Studio","cdcdca",.85);
D.objects.get("Studio  |  seamless").data.materials[0]=floor;
if(style===-1) return {total:original.filter(o=>o.name.includes("Key  |")).length};
const deck=paint("Fascia",pick("cdcbbf","28292a","bdc0bd"),silver ? .31 : .49,silver ? .74 : 0);
const bottom=paint("Lower case",pick("b7b6ac","232425","262625"));
const voids=paint("Shadow line","111214",.8);
const alpha=paint("Letters",pick("efece2","373838","232425"),.4);
const control=paint("Modifiers",pick("a9aba6","676864","7e8383"),.4);
const special=paint("Action",calculator?"41a360":"ff5005",.36);
const yellow=paint("Escape","f0b622");
const white=paint("Light print","fffdf7",.72),black=paint("Dark print","101314",.78);
const jacket=paint("Cable",chalk?"9c9b92":"28292a",.55);
const z=pick(.726,.764,.645),rise=pick(.334,.302,.233);
const inset=pick(.117,.163,.124), corner=pick(.115,.326,.065);
const wide=pick(.88,1,.76), high=pick(5.88,6,5.76),radius=pick(.269,.593,.114);
const top=z+rise;
let total=0;
function geometry() {
  const xyz=[],faces=[],sizes=[],indices=[],mats=[];
  function face(list,m) {
    if(!mats.includes(m)) mats.push(m);
    indices.push(mats.indexOf(m));
    sizes.push(list.length);
    faces.push(...list);
  }
  function loft(x,y,profile,mat,cap=true) {
    let prev=null;
    for(const [w,h,r,height,m=mat] of profile) {
      const next=[];
      for(let j=0;j<4;j++) for(let i=0;i<=12;i++) {
        const a=(j+i/12)*PI/2;
        const dx=(w/2-r)*(j===0||j===3?1:-1),dy=(h/2-r)*(j<2?1:-1);
        next.push(xyz.length/3);
        xyz.push(x+dx+r*cos(a),y+dy+r*sin(a),height);
      }
      if(prev) for(let i=0;i<prev.length;i++) {
        const k=(i+1)%prev.length;
        face([prev[i],prev[k],next[k],next[i]],m);
      }
      else if(cap) face([...next].reverse(),m);
      prev=next;
    }
    if(cap) face(prev,mat);
  }
  function slab(x,y,w,h,r,base,end,m,b=.008) {
    loft(x,y,[[w-2*b,h-2*b,r-b,base],[w,h,r,base+b],[w,h,r,end-b],
      [w-b*.58,h-b*.58,r-b*.29,end-b*.29],[w-2*b,h-2*b,r-b,end]],m);
  }
  async function emit(name,parent,existing=null) {
    const data=D.meshes.new(name);
    const o=existing||D.objects.new(name,data);
    if(existing) o.data=data;
    else { S.collection.objects.link(o); if(parent) o.parent=parent; }
    for(const m of mats) data.materials.append(m);
    await bulk.mesh_upload({object:o.name,positions:new Float32Array(xyz),face_vertices:new Int32Array(faces),
      face_sizes:new Int32Array(sizes),material_indices:new Int32Array(indices)});
    return o;
  }
  return {loft,slab,emit};
}
for(const o of original) {
  if(o.name==="Link  |  flexible cable") {
    o.data.bevel_depth=pick(.085,.096,.081);
    o.data.materials[0]=jacket;
  }
  if(!/^[LR]  \//.test(o.name) || o.type==="EMPTY") continue;
  if(o.name.includes("Key  |") || o.parent?.name.includes("Key  |")) continue;
  if(o.name.includes("|  plug")) {
    o.location.y=high/2-.012;
    o.scale=[.77,silver ? .54 : .8,(3.8275-o.location.y)/.875];
    for(let i=0;i<o.data.materials.length;i++) o.data.materials[i]=silver && i===1?deck:jacket;
  } else o.hide_render=true;
}
for(const side of ["L","R"]) {
  const width=side==="L"?7.25:8.25;
  const base=geometry(), W=width+wide;
  const parent=D.objects.get(side+"  /  Module");
  for(const a of [-1,1]) for(const b of [-1,1])
    base.slab(a*(W/2-.82),b*2.15,1.14,.42,.18,0,.074,voids);
  const split=pick(.218,.2,.29),step=silver ? .22 : .063;
  base.slab(0,0,W-step,high-step,radius,.062,split,bottom,.037);
  base.slab(0,0,W-.16,high-.16,radius-.07,split-.008,split+.025,voids);
  base.slab(0,0,width+.1,5.1,.07,split+.08,z-.14,voids);
  const b=pick(.066,.121,.023),outer=[];
  outer.push([W-.056,high-.056,radius-.028,split+.017],[W,high,radius,split+.045]);
  for(let i=0;i<=9;i++) {
    const t=i*PI/18,d=b*(1-cos(t));
    outer.push([W-2*d,high-2*d,radius-d,z-b+b*sin(t)]);
  }
  outer.push([width,5,.0001,z]);
  base.loft(0,0,outer,deck,false);
  const rows=[0,0,0,0,0].map(()=>[]);
  for(const o of original.filter(o=>o.name.startsWith(side+"  /  Key  |"))) {
    const name=o.name.split("  ").at(-1),x=o.location.x,y=o.location.y;
    const w=Math.round((o.bound_box[6][0]*2+.05)*4)/4;
    const height=o.bound_box[6][2];
    rows[2-Math.round(y)].push([x,w]);
    const m=name==="Esc"?(silver?special:calculator?yellow:control):
      name==="return" && !silver?special:
      (w===1 || name==="space"&&!silver || name==="\\")?alpha:control;
    const print=m===yellow || (chalk && m!==special)?black:white;
    const key=geometry(),round=pick(.068,.086,.036),slope=pick(.034,.009,.009);
    const profile=[[w-inset,1-inset,corner,z-.099],[w-inset,1-inset,corner,z+.008]];
    for(let i=0;i<=10;i++) {
      const a=i*PI/20,d=round*(1-cos(a)),q=inset+slope+2*d;
      profile.push([w-q,1-q,corner-d,top-round+round*sin(a)]);
    }
    key.loft(0,0,profile,m);
    await key.emit(o.name,null,o);
    for(const child of o.children) {
      if(child.type==="FONT") {
        child.location.z=top+.001;
        child.data.size*=calculator ? .96 : .92;
        child.data.materials[0]=print;
      } else {
        child.location.z+=top-height+.018;
        child.data.materials[0]=child.name.includes("Homing")?m:print;
      }
    }
    const opening=inset-.058;
    base.loft(x,y,[[w,1,.0001,z],[w-opening+.021,1-opening+.021,corner+.039,z],
      [w-opening,1-opening,corner+.029,z-.014],[w-opening,1-opening,corner+.029,z-.143,voids]],deck,false);
    total++;
  }
  rows.forEach((row,i)=>{
    const sorted=row.sort((a,b)=>a[0]-b[0]);
    let left=-width/2;
    for(const [x,w] of [...sorted,[width/2,0]]) {
      const gap=x-w/2-left;
      if(gap>.01) base.slab(left+gap/2,2-i,gap,1,.0001,z-.06,z,deck,0);
      left=x+w/2;
    }
  });
  await base.emit(side+" / precision deck",parent);
}
if(total!==62) throw Error(`Missing keys: ${total}`);
C.view_layer.update();
const objects=["L / precision deck","R / precision deck","Link  |  flexible cable"];
const projected=await ba.camera.project({objects,exact:true});
const overlaps=await ba.scene.overlaps({objects:objects.slice(0,2),exact:true});
return {total,projected:projected.objects.map(o=>o.pixels),overlaps:overlaps.pairs?.length};
