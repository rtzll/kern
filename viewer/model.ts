// The viewer's copy of the model. Kern.glb stays plain glTF for other tools.
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS, EXTMeshoptCompression, KHRMeshQuantization } from "@gltf-transform/extensions";
import { MeshoptEncoder } from "meshoptimizer";

// Snap vertices to about 5 µm so their float bytes compress. They stay floats
// in the same units: the viewer reads and rewrites positions, and shaders test
// them, so no dequantization transform can move onto the nodes.
const grid = 4096;

export async function packModel(glb: Uint8Array) {
  await MeshoptEncoder.ready;
  const io = new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({ "meshopt.encoder": MeshoptEncoder });
  const doc = await io.readBinary(glb);
  const positions = new Set(
    doc
      .getRoot()
      .listMeshes()
      .flatMap((mesh) => mesh.listPrimitives())
      .flatMap((primitive) => [primitive, ...primitive.listTargets()])
      .map((part) => part.getAttribute("POSITION")),
  );
  for (const accessor of positions) {
    const array = accessor?.getArray();
    if (array) for (let i = 0; i < array.length; i++) array[i] = Math.round(array[i] * grid) / grid;
  }
  // The filter stores normals as bytes, which needs the quantization extension.
  doc.createExtension(KHRMeshQuantization).setRequired(true);
  doc
    .createExtension(EXTMeshoptCompression)
    .setRequired(true)
    .setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.FILTER });
  return io.writeBinary(doc);
}
