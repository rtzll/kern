// Kern split keyboard — Baku Psychoscript. Start in an empty Blender scene.
// One unit is one 19.05 mm key pitch. All dimensions below are in pitches.
// Run ./rebuild.sh from the project directory to generate the scene and viewer.
// Still frames: 1 (2560 × 1440), 75 (2400 × 2160); loop: 1–144 (1200 × 1080).
import {arrow} from "./arrows.js";
import {stackScale,keyTop,tray,grid,capProfile} from "./chalk.js";
const S = C.scene;
if (S.objects.length) throw Error("Build in a fresh session with an empty scene.");
const root = params.root;
// Only the historical comparison sheet requests the original exterior.
const original=params.original===true;
const pi = Math.PI, rad = pi / 180, {sin, cos, sqrt, abs} = Math;
const typeface = D.fonts.get("IBM Plex Sans SemiBold") ||
    D.fonts.load(root + "/scene/IBMPlexSans-SemiBold.ttf");
if (!typeface.packed_file) typeface.pack();
S.name = "Kern  /  Split assembly";
S.unit_settings.system = "METRIC";
S.unit_settings.scale_length = .01905;
S.unit_settings.length_unit = "MILLIMETERS";

function collection(name) {
    const c = D.collections.new(name);
    S.collection.children.link(c);
    return c;
}
function object(name, data, group, parent = null, loc = [0,0,0]) {
    const o = D.objects.new(name, data);
    group.objects.link(o);
    if (parent) o.parent = parent;
    o.location = loc;
    if (!data) o.empty_display_size = .25;
    return o;
}
const groups = ["01   Housings", "02   Circuit boards", "03   Mounting plates",
    "04   Switches", "05   Keycaps", "06   Studio", "07   Split controls"].map(collection);
const rigs=[];
let pivots=[], prefix="";
const ink = c => [0,2,4].map(i=> {
    const v = parseInt(c.slice(i,i+2),16) / 255;
    return v < .04045 ? v / 12.92 : ((v+.055)/1.055)**2.4;
}).concat(1);
function paint(name, rgb, rough=.42, metal=0, glow=0) {
    const m = D.materials.new(name);
    m.diffuse_color = ink(rgb);
    m.metallic = metal;
    m.roughness = rough;
    m.use_nodes = true;
    const bs = m.node_tree.nodes.get("Principled BSDF");
    const put = (socket,v) => { bs.inputs.get(socket).default_value = v; };
    put("Base Color",ink(rgb)); put("Metallic",metal); put("Roughness",rough);
    if (glow) { put("Emission Color",ink(rgb)); put("Emission Strength",glow); }
    return m;
}
const chalk = paint("PBT  /  Chalk",original?"ede7d7":"efece2",original ? .38 : .4);
const fog = paint("PBT  /  Pebble",original?"9ca4a7":"a9aba6",.4);
const dark = original?paint("PBT  /  Midnight","26303d",.37):fog;
const pop = paint("PBT  /  Vermilion",original?"fa4105":"ff5005",.39);
const legend = paint("Ink  /  Carbon",original?"101720":"101314",.59);
legend.node_tree.nodes.get("Principled BSDF").inputs.get("Specular IOR Level").default_value=.08;
pop.node_tree.nodes.get("Principled BSDF").inputs.get("Specular IOR Level").default_value=.27;
const ivory = paint("Ink  /  Linen",original?"fff7e6":"fffdf7",.45);
const shell = original?paint("Anodized  /  Graphite","353e49",.29,.72):paint("ABS  /  Putty","cdcbbf",.49);
const lower = original?shell:paint("ABS  /  Plinth","b7b6ac",.45);
const jacket=paint("Link  /  Elastomer",original?"333c44":"9c9b92",.55);
if(!original) for(const m of [chalk,fog,shell,lower,jacket])
    m.node_tree.nodes.get("Principled BSDF").inputs.get("Specular IOR Level").default_value=.25;
const metal = paint("Aluminium  /  Satin","bdc8ce",.32,.76);
const titanium = paint("Titanium  /  Smoked","737f8c",.36,.71);
const polish = paint("Aluminium  /  Edge cut","e7edf1",.18,.92);
const brass = paint("Brass  /  Brushed","e2a95b",.3,.74);
const gold = paint("ENIG  /  Contact","ffd078",.24,.75);
const elastic = paint("Poron  /  Black","181d22",.59);
const ebony = paint("Socket  /  Graphite","1c2529",.31);
const board = paint("Solder mask  /  Forest","085451",.31,.29);
const track = paint("PCB  /  Copper relief","339185",.26,.42);
const screen = paint("PCB  /  Silkscreen","c5dbca",.46);
const nylon = paint("Switch  /  Smoke","46535b",.29,.18);
const milk = paint("Switch  /  Pearl","dcdbcc",.26,.08);
const slider = paint("Switch  /  Mandarin","ff5919",.25,.04);
const led = paint("LED  /  Amber","ff651a",.25,0,1.8);
const sweep = paint("Sweep  /  Porcelain",original?"c4cbd0":"cdcdca",.82);

// Cross sections run counterclockwise. Lofting from small Z to large Z
// produces outward normals; reverse the profile for a machined recess.
function rect(x,y,z,w,h,r=0,n=4) {
    const pts=[];
    if (!r) return [[x+w/2,y+h/2,z],[x-w/2,y+h/2,z],[x-w/2,y-h/2,z],[x+w/2,y-h/2,z]];
    r = Math.min(r, w/2, h/2);
    for (let k=0;k<4;k++) {
        const cx=x+(k===0||k===3?1:-1)*(w/2-r);
        const cy=y+(k<2?1:-1)*(h/2-r);
        for(let i=0;i<=n;i++) {
            const a=(k+i/n)*pi/2;
            pts.push([cx+r*cos(a),cy+r*sin(a),z]);
        }
    }
    return pts;
}
function circle(x,y,z,r,n=24,rot=0) {
    return Array.from({length:n},(_,i) => {
        const a=i*2*pi/n+rot;
        return [x+r*cos(a),y+r*sin(a),z];
    });
}
class Mesh {
    constructor() {
        this.xyz=[]; this.v=[]; this.n=[]; this.ids=[]; this.mats=[];
    }
    loop(pts) {
        return pts.map(p=>{ this.xyz.push(...p); return this.xyz.length/3-1; });
    }
    face(indices,m) {
        let id=this.mats.indexOf(m);
        if(id===-1) id=this.mats.push(m)-1;
        this.ids.push(id); this.n.push(indices.length);
        this.v.push(...indices);
    }
    bridge(a,b,m) {
        for(let i=0;i<a.length;i++) {
            const j=(i+1)%a.length;
            this.face([a[i],a[j],b[j],b[i]],m);
        }
    }
    stack(loops,m,cap=true) {
        let b=this.loop(loops[0]);
        if(cap) this.face([...b].reverse(),m);
        for(let i=1;i<loops.length;i++) {
            const t=this.loop(loops[i]);
            this.bridge(b,t,m); b=t;
        }
        if(cap) this.face(b,m);
    }
    box(x,y,z,w,h,d,m,r=0,b=0,n=3) {
        const rings=b ? [[0,b],[b*.3,b*.29],[b,0],[d-b,0],[d-b*.3,b*.29],[d,b]] : [[0,0],[d,0]];
        this.stack(rings.map(([dz,q])=>rect(x,y,z+dz,w-2*q,h-2*q,r?Math.max(.0005,r-q):0,n)),m);
    }
    drum(x,y,z,r,d,m,n=24,b=0) {
        const rings=b?[[0,r-b],[b,r],[d-b,r],[d,r-b]]:[[0,r],[d,r]];
        this.stack(rings.map(([dz,size])=>circle(x,y,z+dz,size,n)),m);
    }
    ring(x,y,z,w,h,r,iw,ih,ir,d,m,n=6) {
        const a=this.loop(rect(x,y,z,w,h,r,n)),b=this.loop(rect(x,y,z+d,w,h,r,n));
        const c=this.loop(rect(x,y,z+d,iw,ih,ir,n)),e=this.loop(rect(x,y,z,iw,ih,ir,n));
        this.bridge(a,b,m); this.bridge(b,c,m); this.bridge(c,e,m); this.bridge(e,a,m);
    }
    stroke(x,y,u,v,z,w,d,m) {
        const a=Math.atan2(v-y,u-x),l=Math.hypot(u-x,v-y);
        this.stack([z,z+d].map(k=>rect(0,0,k,l,w).map(([p,q])=>
            [(x+u)/2+p*cos(a)-q*sin(a),(y+v)/2+p*sin(a)+q*cos(a),k])),m);
    }
    async emit(name,layer,loc=[0,0,0],smooth=false,parent=pivots[layer]) {
        if(!original && layer===3) {
            // Short housing, full 2.51 mm stem travel. Keep the cross tall
            // enough to clear the bearing even when the key bottoms out.
            for(let i=2;i<this.xyz.length;i+=3) {
                const h=this.xyz[i];
                this.xyz[i]=Math.min(h,1.076)*stackScale+Math.max(0,h-1.076)*1.2;
            }
        }
        name=prefix+name;
        const o=object(name,D.meshes.new(name),groups[layer],parent,loc);
        for (const mat of this.mats) o.data.materials.append(mat);
        await bulk.mesh_upload({object:name, positions:new Float32Array(this.xyz),
            face_vertices:new Int32Array(this.v), face_sizes:new Int32Array(this.n),
            material_indices:new Int32Array(this.ids),smooth});
        return o;
    }
}
function text(layer,parent,str,x,y,z,size,m,align="CENTER",front=false) {
    const f=D.curves.new("Type  /  "+str,"FONT");
    f.font=typeface; f.body=str; f.size=layer===4&&!original?size*.92:size; f.align_x=align; f.align_y="CENTER";
    f.resolution_u=5; f.materials.append(m);
    const t=object(prefix+"Print  /  "+str,f,groups[layer],parent,[x,y,z]);
    if(front) t.rotation_euler=[pi/2,0,0];
    return t;
}
// The two chassis use local coordinates. Numbers in a row denote solid
// plate between keys. Each thumb bar has its own switch and stabilizers.
const span=[7.25,8.25], capData=new Map();
let total=0;
for(const side of [-1,1]) {
const L=side<0, half=L?"L":"R", width=span[L?0:1], edge=width/2;
prefix=half+"  /  ";
const control=object(prefix+"Module",null,groups[6]);
pivots=groups.slice(0,5).map(g=>object(prefix+g.name+"  |  lift",null,g,control));
if(!original) for(const i of [1,2]) pivots[i].scale.z=stackScale;
rigs.push({side,control,stages:pivots,edge});
const rows=L?[
    [["Esc",1,original?pop:fog],..."123456",.25],
    [["Tab",1.75,fog],..."QWERT",.5],
    [["Caps",2,fog],..."ASDFG",.25],
    [["shift",2.25,fog],..."ZXCVB"],
    [["Ctrl",1.25,fog],["Opt",1.25,fog],["Cmd",1.25,dark],["space",3.5,chalk]]
]:[
    [.25,..."7890-=",["back",2,fog]],
    [..."YUIOP[]",["\\",1.25,chalk]],
    [.25,..."HJKL;'",["return",2,pop]],
    [.5,..."NM,./",["shift",2.75,fog]],
    [["space",3.25,chalk],["Cmd",1.25,dark],["Opt",1.25,fog],["Fn",1.25,fog],["Ctrl",1.25,fog]]
];
const keys=[],gaps=[];
for(let r=0;r<rows.length;r++) {
    let left=-edge;
    for(const entry of rows[r]) {
        if(typeof entry==="number") {
            gaps.push([left+entry/2,2-r,entry]);
            left+=entry;
            continue;
        }
        const [label,w,mat]=typeof entry==="string" ? [entry,1,chalk] : entry;
        keys.push({x:left+w/2,y:2-r,w,mat,r,label,st:w>3?1.125:w>=2?.625:0,
            id:String(keys.length+1).padStart(2,"0")});
        left+=w;
    }
    if(abs(left-edge)>.001) throw Error("layout row "+r+" ends at "+left);
}
total+=keys.length;
const bolts=[[-edge-.057,-2.585],[edge+.057,-2.585],[-edge-.057,2.585],[edge+.057,2.585]];
const slashes=(mesh,x,y,z,s,m)=>{
    for(let i=-1;i<=1;i++) mesh.stroke(x+(i*.31-.12)*s,y-.27*s,x+(i*.31+.12)*s,y+.27*s,z,.17*s,.004,m);
};
// Both exteriors take the same internal mounting pattern.
{
    const body=new Mesh();
    if(!original) tray(body,rect,width,shell,lower,ebony);
    else {
        const profiles=[
            [16.82,5.61,.39,.066,shell],[16.92,5.71,.42,.077,shell],
            [17.075,5.865,.45,.154,shell],[17.10,5.89,.45,.19,shell],
            [17.10,5.89,.45,.311,shell],[17.07,5.86,.447,.331,shell],
            [17.07,5.86,.447,.352,ebony],[17.115,5.905,.45,.376,metal],
            [17.115,5.905,.45,1.016,shell],[17.102,5.892,.444,1.039,shell],
            [17.047,5.837,.415,1.066,polish],[16.51,5.30,.207,1.066,shell],
            [16.459,5.249,.188,1.039,metal],[16.459,5.249,.188,.786,shell],
            [16.80,5.59,.32,.786,shell],[16.80,5.59,.32,.25,shell],
            [16.76,5.55,.29,.226,shell],[16.69,5.48,.27,.197,shell]
        ];
        let prev=null;
        for(const [w,h,r,z,m] of profiles) {
            const next=body.loop(rect(0,0,z,w-16.25+width,h,r,12));
            if(prev) body.bridge(prev,next,m); else body.face([...next].reverse(),m);
            prev=next;
        }
        body.face(prev,shell);
    }
    await body.emit(original?"Housing  |  CNC unibody":"Housing  |  Chalk tray",0);
    const bed=new Mesh();
    bed.box(0,0,.197,width-.40,4.78,.052,elastic,.31,.009,6);
    bed.box(0,0,.249,width-1.11,1.67,.074,brass,.21,.019,7);
    const etching=original?shell:ebony;
    bed.ring(0,0,.323,width-1.35,1.43,.148,width-1.38,1.40,.134,.003,etching);
    slashes(bed,-1.13,0,.324,1.08,etching);
    text(0,pivots[0],"K E R N    /    "+half,.68,0,.327*(original?1:stackScale),.52,etching);
    for(const s of [-1,1]) {
        for(const x of [-edge+1.01,edge-1.01]) {
            bed.drum(x,.35*s,.323,.119,.012,shell,24);
            bed.drum(x,.35*s,.335,.078,.01,metal,12);
            bed.drum(x,.35*s,.345,.041,.002,ebony,6);
        }
        const y=s*1.69;
        bed.box(0,y,.249,width-.92,.95,.055,ebony,.22,.025,5);
        for(let i=0;i<5;i++) bed.box(0,y+(i-2)*.151,.304,width-1.3,.059,.022,nylon,.026,.008);
        for(const x of [-edge+.81,edge-.81]) {
            if(original) bed.box(x,s*2.15,0,1.41,.46,.066,elastic,.2,.022,6);
            else bed.box(x,s*2.15,0,1.14,.42,.062/stackScale,elastic,.18,.022,6);
        }
        for(let i=-1;i<=1;i++)
            bed.box((edge-1.16)*i,s*2.508,.197,1.68,.125,.129,elastic,.052,.025,4);
    }
    for(const [x,y] of bolts) {
        bed.drum(x,y,.197,.119,.22,brass,24,.01);
        bed.drum(x,y,.417,.074,.002,ebony,20);
        bed.drum(x,y,.419,.049,.001,legend,16);
    }
    if(original) {
        // Narrow front inlay and a row of flush status lamps.
        const badge=side*(edge-1.31);
        bed.box(badge,-2.958,.534,2.75,.028,.287,ebony,.009,.009);
        for(let i=0;i<3;i++) {
            const stripe=rect(0,0,0,.083,.176).map(([x,y])=>[badge-1.06+x+.14*i+.42*y,.676+y]);
            bed.stack([-2.973,-2.978].map(y=>stripe.map(([x,z])=>[x,y,z])),pop);
            bed.box(-side*(edge-.43-i*.23),-2.96,.652,.124,.021,.05,i===0?led:nylon,.009,.007);
        }
        text(0,pivots[0],"K E R N   /   "+half,badge+.271,-2.974,.676,.207,ivory,"CENTER",true);
    }
    const inserts=await bed.emit("Housing  |  ribs, ballast, feet and inserts",0);
    if(!original) inserts.scale.z=stackScale;
    // Cable socket, connector and strain relief.
    const plug=new Mesh(), portX=-side*(edge-.71);
    plug.box(0,0,0,.544,.327,.072,ebony,.106,.019,6);
    plug.box(0,0,.072,.46,.266,.066,metal,.09,.014,5);
    plug.box(0,0,.138,.495,.301,.422,shell,.091,.032,5);
    plug.box(0,0,.56,.451,.262,.048,pop,.089,.009,5);
    plug.drum(0,0,.608,.134,.267,ebony,32,.012);
    for(let i=0;i<4;i++) plug.drum(0,0,.641+.06*i,.145-.006*i,.03,nylon,32,.005);
    if(!original) {
        plug.mats=[jacket];
        plug.ids.fill(0);
    }
    const jack=await plug.emit("Link  |  plug",0,[portX,2.9525,.55]);
    if(!original) jack.scale=[.77,.8,1];
    jack.rotation_euler.x=-pi/2;
}
// Green solder mask, gold lands, centres, LEDs, diodes and driver ICs.
{
    const pcb=new Mesh(),silk=new Mesh(), parts=new Mesh();
    pcb.box(0,0,.441,width+.143,5.172,.083,board,.186,.012,8);
    await pcb.emit("PCB  |  FR4",1);
    const z=.5245;
    for(const k of keys) {
        const {x,y,id,w}=k;
        silk.ring(x,y,z,.804,.812,.062,.784,.792,.052,.002,screen,2);
        silk.drum(x,y,z,.132,.003,gold,20);
        silk.drum(x,y,z+.003,.105,.003,legend,20);
        for(const [dx,dy] of [[-.20,.112],[.156,.237],[-.278,0],[.278,0]]) {
            silk.drum(x+dx,y+dy,z,.059,.003,gold,14);
            silk.drum(x+dx,y+dy,z+.003,.028,.003,ebony,12);
        }
        for(const sign of [-1,1]) {
            for(let j=0;j<3;j++) {
                const dy=y+sign*(.441+j*.023),u=x+sign*(.22-.032*j);
                silk.stroke(x-w/2,dy,x+w/2,dy,z,.012,.002,track);
                silk.stroke(u,dy,u-sign*.196,dy-sign*.196,z,.012,.002,track);
                silk.drum(u-sign*.196,dy-sign*.196,z+.002,.022,.002,brass,8);
            }
            silk.box(x+sign*.136,y-.252,z,.063,.108,.009,gold);
        }
        parts.box(x,y-.252,z,.196,.137,.025,milk,.012,.004,1);
        parts.box(x,y-.252,z+.025,.113,.066,.005,gold);
        parts.box(x-.28,y+.296,z,.165,.062,.023,ebony);
        for(const s of [-1,1]) parts.box(x-.28+.081*s,y+.296,z,.039,.069,.027,metal);
        if(k.st) for (const sign of [-1,1]) {
            const u=x+sign*k.st;
            silk.ring(u,y,z,.302,.734,.041,.28,.712,.03,.002,screen,2);
            for(const b of [-.23,.23]) {
                silk.drum(u,y+b,z,.083,.004,brass,16);
                silk.drum(u,y+b,z+.004,.057,.003,ebony,16);
            }
        }
        if(id%4===0) text(1,pivots[1],"K"+id,x+.216,y+.308,z+.003,.125,screen);
    }
    for(const [x,y] of (L?[[edge-.3,1],[-edge+.322,-1]]:[[-edge+.299,-1],[edge-.328,-1]])) {
        parts.box(x,y,z+.005,.449,.425,.032,ebony,.024,.009);
        parts.drum(x-.156,y-.151,z+.037,.032,.002,fog,10);
        for(let i=-4;i<=4;i++) for(const s of [-1,1])
            parts.box(x+i*.049,y+s*.24,z+.005,.027,.107,.022,metal);
    }
    for(let j=0;j<Math.floor(width/.26);j++) {
        const x=-edge+.19+j*.26;
        silk.drum(x,-2.526,z,.035,.003,gold,10);
        silk.drum(x,-2.526,z+.003,.016,.002,ebony,8);
    }
    text(1,pivots[1],"KERN  /  "+half,-side*(edge-1.12),-2,z+.008,.137,screen);
    const port=-side*(edge-.71);
    parts.box(port,2.486,z+.006,.482,.207,.114,metal,.046,.023);
    parts.box(port,2.593,z+.029,.376,.018,.069,ebony);
    await silk.emit("PCB  |  gold pads and routing",1);
    await parts.emit("PCB  |  electronics and USB-C",1);
}
// One continuous field of apertures with polished cut edges. The outer
// rectangles meet exactly, including where a long key requires stabilizers.
{
    const p=new Mesh(), pads=new Mesh(),bottom=.693,top=.778;
    function opening(x,y,l,r,w,h) {
        const path=(z,b)=>rect(x,y,z,w+b,h+b,.033+b/2,3);
        const outer=z=>rect((l+r)*.5,y,z,r-l,1,.00004,3);
        const rings=[outer(top),path(top,.024),path(top-.012,0),path(bottom+.012,0),path(bottom,.024),outer(bottom)];
        const ls=rings.map(t=>p.loop(t));
        for(let i=0;i<ls.length-1;i++) p.bridge(ls[i],ls[i+1],i%2?polish:titanium);
    }
    for (const {x,y,w,st} of keys) {
        if(st) {
            const offset=(st+.22)/2;
            opening(x-st,y,x-w/2,x-offset,.29,.713);
            opening(x+st,y,x+offset,x+w/2,.29,.713);
            opening(x,y,x-offset,x+offset,.752,.752);
        } else opening(x,y,x-w/2,x+w/2,.752,.752);
    }
    for(const [x,y,w] of gaps) {
        p.box(x,y,bottom,w,1,top-bottom,titanium);
        if(original && w===.5) p.box(x,y,top,.055,.59,.015,pop,.022,.005);
    }
    p.ring(0,0,bottom,width+.16,5.19,.165,width,5,.0001,top-bottom,titanium,8);
    for (const sign of [-1,1]) {
        for(const j of [-1,0,1]) {
            const x=j*(edge-1.16);
            pads.box(x,sign*2.541,.657,1.465,.138,.036,elastic,.049,.009);
            pads.box(x,sign*2.539,.778,1.424,.093,.017,ebony,.042,.006);
        }
    }
    for(const [x,y] of bolts) {
        // fasteners stay with the mounting plate
        const u=Math.sign(x)*(edge-.111);
        pads.drum(u,y*.964,.767,.096,.029,nylon,24,.008);
        pads.drum(u,y*.964,.796,.063,.014,polish,24);
        pads.drum(u,y*.964,.810,.034,.002,ebony,6);
    }
    await p.emit("Plate  |  titanium",2);
    await pads.emit("Plate  |  gaskets and fasteners",2);
    if(!original) {
        const skin=new Mesh();
        grid(skin,rect,width,keys,gaps,shell);
        await skin.emit("Plate  |  Chalk grid",2);
    }
}
// Build one detailed switch mechanism. Instances share its mesh data.
{
    const m=new Mesh();
    m.box(0,0,.572,.706,.706,.216,nylon,.057,.016);
    m.box(0,0,.788,.818,.818,.059,ebony,.064,.013);
    m.stack([[.847,.758,.746,.061],[.892,.73,.697,.065],[1.046,.58,.555,.077],[1.064,.532,.507,.064]]
        .map(([z,w,h,r])=>rect(0,0,z,w,h,r,3)),milk);
    m.box(0,0,1.064,.312,.312,.012,nylon,.045,.005);
    for(const side of [-1,1]) {
        m.box(side*.351,0,.849,.092,.373,.105,nylon,.017,.009);
        m.box(side*.353,0,.954,.083,.228,.027,milk,.01,.004);
        m.box(0,side*.33,.856,.155,.073,.071,ebony,.008,.003);
        m.drum(side*.19,.14*side,.537,.022,.035,gold,10);
    }
    m.box(0,0,1.076,.233,.233,.054,slider,.024,.009);
    m.box(0,0,1.13,.221,.069,.099,slider,.01,.006);
    for(const side of [-1,1]) m.box(0,side*.073,1.13,.069,.077,.099,slider,.009,.006);
    m.box(0,-.214,1.061,.193,.043,.007,brass);
    const first=await m.emit("MX  |  01",3,[keys[0].x,keys[0].y,0]);
    const stabs=new Mesh();
    for(const {x,y,st,id} of keys.slice(1)) {
        object(prefix+"MX  |  "+id,first.data,groups[3],pivots[3],[x,y,0]);
        if(st) {
            stabs.box(x,y-.432,.802,2*st,.032,.032,polish,.012,.008);
            for(const s of [-1,1]) {
                stabs.box(x+s*st,y-.228,.806,.036,.416,.026,polish);
                stabs.box(x+s*st,y,.571,.246,.665,.425,ebony,.037,.015);
                stabs.box(x+s*st,y,.996,.188,.204,.123,fog,.018,.009);
                stabs.box(x+s*st,y,1.119,.191,.063,.103,milk);
                stabs.box(x+s*st,y,1.119,.063,.191,.103,milk);
            }
        }
    }
    await stabs.emit("MX  |  stabilizers",3);
}
// Both profiles have a hollow underside and a radiused skirt.
for(const {x,y,w,mat,r,label,id,st} of keys) {
    const name="Key  |  "+id+"  "+label;
    const z=original?[1.749,1.676,1.628,1.654,1.692][r]:keyTop,space=label==="space";
    const key=[w,z,mat.name].join(":");
    let cap;
    if(capData.has(key)) cap=object(prefix+name,capData.get(key),groups[4],pivots[4],[x,y,0]);
    else {
        const m=new Mesh();
        if(!original) capProfile(m,rect,w,st,mat);
        else {
            const profile=[
                [1.328,.301,.09],[1.315,.266,.11],[1.131,.186,.099],
                [.995,.163,.096],[.977,.15,.097],[.977,.079,.102],
                [.982,.058,.107],[.995,.05,.113],[1.016,.05,.115],[1.036,.054,.116],
                [z-.126,.141,.15],[z-.074,.169,.163],[z-.045,.189,.168],
                [z-.017,.226,.166],[z-.004,.268,.159],[z,.306,.146],
                [z-.002,.336,.131],[z-.013,.389,.12],[z-.018,.442,.105],
                [z-.018,.475,.094]
            ];
            m.stack(profile.map(([height,q,R])=>rect(0,0,height,w-q,1-q,R,7)),mat);
            for(const offset of st?[-st,0,st]:[0]) {
                m.ring(offset,0,1.131,.31,.31,.15,.238,.238,.035,.102,mat,6);
                m.drum(offset,0,1.233,.155,.095,mat,28,.004);
            }
        }
        cap=await m.emit(name,4,[x,y,0],true);
        capData.set(key,cap.data);
    }
    if(space) continue;
    const color=(mat===pop||(original && mat===dark))?ivory:legend,top=original?z-.016:z+.001;
    const icon=new Mesh();
    if(["back","return","shift"].includes(label)) {
        icon.face(icon.loop(arrow(label,w,side,top+.002)),color);
        await icon.emit("Symbol  |  "+id,4,[0,0,0],false,cap);
        if(label==="return") text(4,cap,"Enter",-.654,0,top,.257,color,"LEFT");
    } else if(label.length===1) {
        const alt={"1":"!","2":"@","3":"#","4":"$","5":"%","6":"^","7":"&","8":"*","9":"(","0":")","-":"_","=":"+","[":"{","]":"}",";":":","'":"\"",",":"<",".":">","/":"?","\\":"|"}[label];
        if(alt) {
            text(4,cap,label,-.122,.012,top,.303,color);
            text(4,cap,alt,.129,.072,top,.218,color);
        } else {
            text(4,cap,label,0,.006,top,.407,color);
            if(label==="F"||label==="J") {
                const ridge=new Mesh(); ridge.box(0,-.207,top,.169,.028,.018,mat,.012,.005);
                await ridge.emit("Homing  |  "+label,4,[0,0,0],false,cap);
            }
        }
    } else {
        const align=w>1?"LEFT":"CENTER";
        text(4,cap,label,align==="LEFT"?-w/2+.306:0,.009,top,label.length>3?.213:.256,color,align);
    }
}
}
prefix=""; pivots=[];
// Neutral product sweep and large studio reflection sources.
const ground=new Mesh();
ground.box(0,0,-.05,450,450,.05,sweep);
await ground.emit("Studio  |  seamless",5);
function softbox(name,at,to,sx,sy,watts,tint) {
    const light=D.lights.new(name,"AREA");
    light.shape="RECTANGLE";light.size=sx;light.size_y=sy;
    light.energy=watts;light.color=tint;
    const o=object(name,light,groups[5],null,at);
    o.rotation_euler=Vector(to).sub(Vector(at)).to_track_quat("-Z","Y").to_euler();
}
softbox("01  /  Window",[-14,-12,25],[0,0,6],11,10,4750,[1,.91,.8]);
softbox("02  /  Cold strip",[16,5,19],[0,0,5],4,15,2740,[.82,.92,1]);
softbox("03  /  Skylight",[-6,13,28],[0,0,3],16,8,3680,[1,.97,.94]);
softbox("04  /  Low fill",[3,-17,7],[0,0,4],14,5,1680,[.95,.975,1]);
S.world=D.worlds.new("Soft grey studio");
S.world.use_nodes=true;
const sky=S.world.node_tree.nodes.get("Background");
sky.inputs.get("Color").default_value=[.62,.69,.79,1];
sky.inputs.get("Strength").default_value=.42;
S.view_settings.view_transform="AgX";
S.view_settings.look="AgX - Medium High Contrast";
S.render.engine="CYCLES";
S.cycles.device="GPU";
S.cycles.samples=64;
S.cycles.use_denoising=true;
S.cycles.max_bounces=5;
S.cycles.diffuse_bounces=2;
S.cycles.glossy_bounces=3;
S.cycles.sample_clamp_indirect=4;
S.render.image_settings.file_format="PNG";
S.render.image_settings.color_mode="RGB";
S.render.image_settings.compression=15;
S.render.resolution_x=1600;S.render.resolution_y=1440;
S.render.resolution_percentage=100; S.render.fps=24;
S.render.filepath="//renders/kern_";
const cam=object("Camera  |  Orbit",D.cameras.new("Long lens"),groups[5]);
cam.data.type="ORTHO";cam.data.clip_end=350;
S.camera=cam;
// One soft link is the only bridge. Fit the free length at every pose so
// the bend relaxes as the cases slide apart. Both ends follow their sockets.
const cord=D.curves.new("Link  |  constant-length arch","CURVE");
cord.dimensions="3D";
cord.resolution_u=32; cord.bevel_depth=original ? .107 : .085; cord.bevel_resolution=5;
cord.use_fill_caps=true; cord.materials.append(jacket);
const spline=cord.splines.new("BEZIER");
spline.bezier_points.add(4);
for(const p of spline.bezier_points) {
    p.handle_left_type="FREE"; p.handle_right_type="FREE";
}
object("Link  |  flexible cable",cord,groups[6]);
function tether(sockets,yaw,f) {
    const [left,right]=sockets, mid=(left[0]+right[0])/2, y0=left[1];
    const radius=(right[0]-left[0])/2+.29;
    function path(h) {
        const nodes=[
            [left[0],y0,.55,.46*sin(yaw),.46*cos(yaw),0],
            [mid-radius,y0+.505*h,.113,0,.298*h,0],
            [mid,y0+h,.113,.56*radius,0,0],
            [mid+radius,y0+.505*h,.113,0,-.298*h,0],
            [right[0],y0,.55,.46*sin(yaw),-.46*cos(yaw),0]
        ];
        return nodes.map(([x,y,z,a,b,c])=>[[x-a,y-b,z-c],[x,y,z],[x+a,y+b,z+c]]);
    }
    function length(curve) {
        let last=curve[0][1], arc=0;
        for(let i=1;i<curve.length;i++) {
            const [,a,b]=curve[i-1],[c,d]=curve[i];
            for(let step=1;step<=20;step++) {
                const t=step/20,v=1-t;
                const q=a.map((x,j)=>v**3*x+3*v*v*t*b[j]+3*v*t*t*c[j]+t**3*d[j]);
                arc+=Math.hypot(...q.map((x,j)=>x-last[j])); last=q;
            }
        }
        return arc;
    }
    let lo=.2,hi=5;
    for(let i=0;i<17;i++) {
        const h=(lo+hi)/2;
        if(length(path(h))<8.62) lo=h; else hi=h;
    }
    const points=path((lo+hi)/2);
    for(let i=0;i<5;i++) {
        const p=spline.bezier_points[i];
        p.co=points[i][1]; p.handle_left=points[i][0]; p.handle_right=points[i][2];
        for(const channel of ["co","handle_left","handle_right"])
            p.keyframe_insert(channel,{frame:f});
    }
}
S.frame_start=1;S.frame_end=144;
for(const [f,label] of [[1,"Built"],[14,"Release"],[57,"Layers"],[78,"Exploded"],[103,"Return"],[132,"Seated"]])
    S.timeline_markers.new(label,{frame:f});
// Independent assembly lifts give a quicker return than release. Each upper
// layer owns the movement of the stages below it, so gaps never go negative.
const soft=x=>x*x*x*(x*(x*6-15)+10);
const ramp=(t,a,b)=>soft(Math.min(1,Math.max(0,(t-a)/(b-a))));
for(let f=1;f<=145;f+=2) {
    const u=(f-1)/144;
    const wave=sin(2*pi*u);
    const open=(1-cos(2*pi*u))/2;
    const lifts=[
        3.91*(ramp(f,23,58)-ramp(f,99,118)),
        3.44*(ramp(f,20,55)-ramp(f,102,122)),
        3.76*(ramp(f,17,52)-ramp(f,105,126)),
        3.97*(ramp(f,14,49)-ramp(f,108,130))
    ];
    const spread=ramp(f,7,47)-ramp(f,110,140);
    const yaw=(13+1.5*spread)*rad;
    const separation=(span[0]+span[1]+1.73)/2*cos(yaw)+2.46+1.23*spread;
    const sockets=[];
    for(const {side,control,edge} of rigs) {
        control.rotation_euler.z=side*yaw;
        control.location.x=side*separation/2+(span[0]-span[1])*.25*cos(yaw);
        control.location.y=side*(span[1]-span[0])*.25*sin(yaw);
        sockets.push([control.location.x-side*((edge-.71)*cos(yaw)+3.8275*sin(yaw)),
            control.location.y-(edge-.71)*sin(yaw)+3.8275*cos(yaw)]);
        control.keyframe_insert("location",{index:0,frame:f});
        control.keyframe_insert("location",{index:1,frame:f});
        control.keyframe_insert("rotation_euler",{index:2,frame:f});
    }
    tether(sockets,yaw,f);
    let height=0;
    for(let i=1;i<=4;i++) {
        height+=lifts[i-1];
        for(const rig of rigs) {
            const o=rig.stages[i];
            o.location.z=height;
            o.keyframe_insert("location",{index:2,frame:f});
        }
    }
    const exploded=height/15.08;
    const angle=(4*open+17*wave)*rad;
    const elevation=(60-32.2*exploded+1.2*wave)*rad;
    const target=.61+height/2;
    cam.location=[65*sin(angle)*cos(elevation),1.19*(1-exploded)-65*cos(angle)*cos(elevation),target+65*sin(elevation)];
    cam.rotation_euler=[pi/2-elevation,0,angle];
    cam.data.ortho_scale=22.44+2.74*spread+.32*wave;
    cam.keyframe_insert("location",{frame:f});
    cam.keyframe_insert("rotation_euler",{frame:f});
    cam.data.keyframe_insert("ortho_scale",{frame:f});
}
S.frame_set(69);
C.view_layer.update();
return {keys:total,modules:rigs.length,objects:S.objects.length,frames:S.frame_end,materials:D.materials.length};
