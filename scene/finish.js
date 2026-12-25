// Open the .blend in the colored camera view, with the orbit ready to play.
const S=C.scene;
S.frame_set(75);
// The editable scene packs the original TTF. Keep its notice in the file.
const credits=D.texts.new("Kern - Credits and licences.txt");
credits.write(fs.read("assets/credit.txt").trim()+"\n\n"+
    "IBM Plex Sans SemiBold, version 3.006. Copyright 2018 IBM Corp.\n"+
    fs.read("scene/Plex-LICENSE.txt"));
credits.use_fake_user=true;
for(const screen of D.screens) {
    if(screen.name!=="Layout" && screen.name!=="Animation") continue;
    for(const area of screen.areas) {
        if(area.type!=="VIEW_3D") continue;
        const view=area.spaces.active;
        view.shading.type="SOLID";
        view.shading.color_type="MATERIAL";
        view.shading.light="STUDIO";
        view.shading.show_cavity=true;
        view.overlay.show_overlays=false;
        view.region_3d.view_distance=21;
        view.region_3d.view_location=[0,0,7.5];
        view.region_3d.view_perspective="CAMERA";
        view.region_3d.view_camera_zoom=-10;
    }
}
C.view_layer.update();
const health=await ba.scene.validate({});
if (!health.ok) throw Error(JSON.stringify(health.issues));
return await ba.session.save({path:params.root+"/Kern.blend", compress:true});
