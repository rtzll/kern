// Verify the moving interfaces, framing and cable at the full shot length.
const S=C.scene, range={frame_start:S.frame_start,frame_end:S.frame_end};
const groups=["L  /  Module","R  /  Module","Link  |  flexible cable"];
const base="Housing  |  Chalk tray",board="PCB  |  FR4",plate="Plate  |  titanium",
      grid="Plate  |  Chalk grid",
      gaskets="Plate  |  gaskets and fasteners",parts="PCB  |  electronics and USB-C";
const pairs=[["L  /  "+base,"R  /  "+base]];
for(const side of ["L  /  ","R  /  "]) {
    const isLeft=side.startsWith("L");
    const space="29";
    for (const [a,b] of [
        [base,board],[base,plate],[base,gaskets],[plate,board],[plate,parts],
        [base,grid],[plate,grid],[grid,"MX  |  01"],[grid,"MX  |  stabilizers"],
        [grid,"Key  |  "+space+"  space"],
        [plate,"MX  |  01"],[plate,"MX  |  stabilizers"],[parts,"MX  |  stabilizers"],
        ["MX  |  01",isLeft?"Key  |  01  Esc":"Key  |  01  7"],
        ["MX  |  "+space,"Key  |  "+space+"  space"],
        ["MX  |  stabilizers","Key  |  "+space+"  space"]
    ]) pairs.push([side+a,side+b]);
}
const test=await ba.spatial.clearance({pairs,...range});
const framing=await ba.camera.project({objects:groups,exact:true,include_children:true,...range});
const view=await ba.camera.project({objects:groups,exact:true,include_children:true,occlusion:true,frame:69});
const clash=await ba.scene.overlaps({frame:1,exact:true,limit:40});
const gap=test.results.filter(row=>row.pair===0).map(row=>row.gap_mm);
const cable=D.objects.get(groups[2]);
const cableCheck=[];
for(const f of [1,28,69,120,144]) {
    S.frame_set(f); C.view_layer.update();
    const spline=cable.data.splines[0];
    const socketDistances=groups.slice(0,2).map((group,i)=>{
        const plug=D.objects.get(group.slice(0,6)+"Link  |  plug");
        const tip=plug.matrix_world.matmul(Vector([0,0,.875]));
        return tip.sub(spline.bezier_points[i*4].co).length;
    });
    cableCheck.push({f,length:spline.calc_length(),socketDistances});
}
S.frame_set(75);
const check=await ba.scene.validate({});
if (!check.ok) throw Error(JSON.stringify(check.issues));
if (test.failing_frames.length)
    throw Error("Moving parts intersect at frames "+test.failing_frames.join(", "));
for (const o of framing.objects) {
    if (o.cropped.length) throw Error(o.name+" cropped at "+o.cropped.join(", "));
}
for (const sample of cableCheck) {
    if (Math.abs(sample.length-cableCheck[0].length)>.001 ||
        sample.socketDistances.some(distance=>distance>.001))
        throw Error("Check cable length and sockets at frame "+sample.f);
}
return {check,worst:test.worst_frame,intersections:test.failing_frames,
    issues:test.results.filter(row=>row.signed_distance_mm<0).slice(0,4),
    modulesGap:[Math.min(...gap),Math.max(...gap)],
    inFrame:framing.objects.map(o=>[o.name,o.cropped,o.pixels]),
    visible:view.objects.map(o=>[o.name,o.occlusion.unoccluded_fraction]),
    contacts:clash.pairs.map(o=>[o.a,o.b]),cableCheck};
