// The same section as the Chalk study, with a removable aperture grid,
// a hollow lower tray and room for the ballast and the moving switch stack.
export const stackScale=.70;
export const keyTop=1.06;
const deck=.726, radius=.269, inset=.117, corner=.115;

export function tray(mesh,rect,width,upper,lower,seam) {
    const w=width+.88,h=5.905;
    const section=[
        [w-.137,h-.137,radius-.037,.062,lower],
        [w-.084,h-.084,radius-.011,.073,lower],
        [w-.063,h-.063,radius,.099,lower],
        [w-.063,h-.063,radius,.207,lower],
        [w-.086,h-.086,radius-.012,.218,lower],
        [w-.145,h-.145,radius-.036,.218,lower],
        [w-.145,h-.145,radius-.036,.235,seam],
        [w-.056,h-.056,radius-.028,.235,upper],
        [w,h,radius,.263,upper]
    ];
    for(let i=0;i<=9;i++) {
        const t=i*Math.PI/18,d=.066*(1-Math.cos(t));
        section.push([w-2*d,h-2*d,radius-d,deck-.066+.066*Math.sin(t),upper]);
    }
    // The full board and gasket set lift through the rim.
    section.push([width+.256,5.276,.152,deck,upper],
        [width+.256,5.276,.152,.19,upper],
        [width+.214,5.234,.137,.152,lower],
        [width+.14,5.16,.11,.197*stackScale,lower]);
    let prev;
    for(const [a,b,r,z,m] of section) {
        const ring=mesh.loop(rect(0,0,z,a,b,r,12));
        if(prev) mesh.bridge(prev,ring,m);
        else mesh.face([...ring].reverse(),m);
        prev=ring;
    }
    mesh.face(prev,lower);
}

// The lattice clips to the titanium plate. Its own apertures clear both
// the switch housings and the stabilizers as they lift out from above.
export function grid(mesh,rect,width,keys,gaps,m) {
    const z=deck/stackScale;
    const bottom=z-.132;
    for(const {x,y,w} of keys) {
        const rings=[
            [w,1,.0001,z],[w-.038,.962,.154,z],
            [w-.059,.941,.144,z-.019],
            [w-.059,.941,.144,bottom+.012],
            [w-.044,.956,.152,bottom],[w,1,.0001,bottom]
        ].map(([a,b,r,h])=>mesh.loop(rect(x,y,h,a,b,r,7)));
        for(let i=1;i<rings.length;i++) mesh.bridge(rings[i-1],rings[i],m);
    }
    for(const [x,y,w] of gaps) mesh.box(x,y,bottom,w,1,z-bottom,m);
    mesh.ring(0,0,bottom,width+.25,5.27,.15,width,5,.0001,z-bottom,m,10);
}

export function capProfile(mesh,rect,w,st,m) {
    // A flat writing surface with the small rolled edge of the reference.
    // Underneath, the skirt stays clear of the housing at full travel.
    const section=[
        [.957,.268,.092],[.947,.235,.087],[.915,.209,.080],
        [.751,.184,.076],[.737,.17,.079],[.735,.137,.101],
        [.741,.12,.112],[.749,inset,corner]
    ];
    for(let i=0;i<=10;i++) {
        const t=i*Math.PI/20, d=.068*(1-Math.cos(t));
        section.push([keyTop-.068+.068*Math.sin(t),inset+.034+2*d,corner-d]);
    }
    mesh.stack(section.map(([z,q,r])=>rect(0,0,z,w-q,1-q,r,8)),m);
    for(const x of st?[-st,0,st]:[0]) {
        mesh.ring(x,0,.891,.31,.31,.15,.238,.238,.035,.05,m,6);
        mesh.drum(x,0,.941,.155,.016,m,28,.004);
    }
}
