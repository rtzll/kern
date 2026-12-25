// Export the live scene to the scratch folder passed as --root.
const nodes = Array.from(D.objects).filter(o => !o.name.startsWith("Studio") &&
  !["LIGHT", "CAMERA"].includes(o.type));
const start = C.scene.frame_current;
const poses = {};
const exports = [];
for (const frame of [1,75]) {
  C.scene.frame_set(frame);
  C.view_layer.update();
  poses[frame] = nodes.filter(o => o.type === "EMPTY").map(o => ({
    name:o.name, position:Array.from(o.location), angle:o.rotation_euler.z
  }));
  exports.push(await ba.export.glb(frame === 1 ?
    {path:"tree.glb", objects:nodes.map(o=>o.name)} :
    {path:"link.glb", objects:["Link  |  flexible cable"]}));
}
fs.write("poses.json", JSON.stringify(poses));
C.scene.frame_set(start);
return exports;
