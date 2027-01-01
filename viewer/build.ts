// After ./rebuild.sh, run node viewer/build.ts to refresh just the viewer.
// index.html includes the model and renderer so it can also run from file://.
// The website (--site) downloads the model and recordings as separate files.
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { gzipSync } from "node:zlib";
import { NodeIO, type Accessor, type GLTF, type Node } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { build } from "esbuild";
import { packModel } from "./model.ts";
const here = import.meta.dirname;
const dest = resolve(here, "..");
const scratch = join(dest, ".work");
const dev = process.argv.includes("--dev");
const site = process.argv.includes("--site");
const gallery = ["Kern-assembled.png", "Kern-exploded.png", "Kern.mp4"];
const hasRenders = site || (!dev && gallery.every((file) => existsSync(join(dest, file))));
const text = (path: string) => readFileSync(join(dest, path), "utf8").trim();
const art = text("assets/credit.txt");
const sounds = text("viewer/audio/credits.txt");
const source = sounds.match(/^Source: (https:\/\/[\w./-]+)$/m)?.[1];
if (!source) throw Error("Missing sound pack source in viewer/audio/credits.txt");
const notices = [
  ["Kern code · MIT", text("LICENSE")],
  ["Three.js · MIT", text("viewer/Three-LICENSE.txt")],
  ["meshoptimizer · MIT", text("viewer/Meshoptimizer-LICENSE.txt")],
  ["IBM Plex Sans SemiBold · SIL OFL 1.1", text("scene/Plex-LICENSE.txt")],
  ["Model and media · CC BY 4.0", text("LICENSES/CC-BY-4.0.txt")],
  ["Attribution for sharing the demo", `${art}\n\n${sounds}`],
];
function escape(s: string) {
  return s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

// One frame of scene/export.js: the empties that carry each part.
interface Pose {
  name: string;
  position: [number, number, number];
  angle: number;
}

async function buildModel() {
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
  const [doc, end] = await Promise.all(["tree.glb", "link.glb"].map((file) => io.read(join(scratch, file))));
  const poses: Record<1 | 75, Pose[]> = JSON.parse(readFileSync(join(scratch, "poses.json"), "utf8"));
  const root = doc.getRoot(),
    scene = root.listScenes()[0],
    buffer = root.listBuffers()[0];
  root.getAsset().copyright = art;
  const nodes = new Map(root.listNodes().map((node) => [node.getName(), node]));
  const pitch = 0.01905;
  const parent = doc.createNode("Kern").setScale([pitch, pitch, pitch]);
  for (const child of scene.listChildren()) {
    scene.removeChild(child);
    parent.addChild(child);
  }
  scene.addChild(parent);
  const clip = doc.createAnimation("Explode");
  function accessor(type: GLTF.AccessorType, values: ArrayLike<number>) {
    return doc.createAccessor().setBuffer(buffer).setType(type).setArray(new Float32Array(values));
  }
  const time = accessor("SCALAR", [0, 2.4]);
  function channel(
    node: Node,
    property: GLTF.AnimationChannelTargetPath,
    type: GLTF.AccessorType,
    values: number[],
  ) {
    const sampler = doc
      .createAnimationSampler()
      .setInput(time)
      .setOutput(accessor(type, values))
      .setInterpolation("LINEAR");
    const channel = doc
      .createAnimationChannel()
      .setTargetNode(node)
      .setTargetPath(property)
      .setSampler(sampler);
    clip.addSampler(sampler).addChannel(channel);
  }
  // Baku evaluates the Blender parents in Z-up; the GLB is Y-up.
  for (const start of poses[1]) {
    const node = nodes.get(start.name)!,
      finish = poses[75].find((p) => p.name === start.name)!;
    const layer = start.name.match(/\/\s+0([1-5])\s/);
    node.setExtras({ side: start.name[0], layer: layer ? Number(layer[1]) : 0 });
    const xyz = ({ position: [x, y, z] }: Pose) => [x, z, -y];
    if (xyz(start).some((n, i) => n !== xyz(finish)[i]))
      channel(node, "translation", "VEC3", [...xyz(start), ...xyz(finish)]);
    if (start.angle !== finish.angle) {
      const quat = ({ angle }: Pose) => [0, Math.sin(angle / 2), 0, Math.cos(angle / 2)];
      channel(node, "rotation", "VEC4", [...quat(start), ...quat(finish)]);
    }
  }
  // The actual cable has matching vertex order in both poses. Blend both
  // positions and normals to keep it connected to the moving sockets.
  const cord = nodes.get("Link  |  flexible cable")!.setExtras({ layer: 1, cable: true });
  const mesh = cord.getMesh()!,
    primitive = mesh.listPrimitives()[0];
  const open = end.getRoot().listMeshes()[0].listPrimitives()[0];
  const morph = doc.createPrimitiveTarget();
  for (const semantic of ["POSITION", "NORMAL"]) {
    const values = (from: Accessor | null) => from!.getArray()!;
    const a = values(primitive.getAttribute(semantic)),
      b = values(open.getAttribute(semantic));
    if (a.length !== b.length) throw Error("Incompatible cable topology");
    const delta = Array.from(b, (value, i) => value - a[i]);
    if (semantic === "POSITION" && delta.some((v) => Math.abs(v) > 1))
      throw Error("Cable vertices changed order");
    morph.setAttribute(semantic, accessor("VEC3", delta));
  }
  primitive.addTarget(morph);
  mesh.setWeights([0]);
  channel(cord, "weights", "SCALAR", [0, 1]);
  return io.writeBinary(doc);
}

async function main() {
  if (process.argv.length !== (dev || site ? 3 : 2))
    throw Error("Usage: node viewer/build.ts [--dev|--site]");
  const model = join(dest, "Kern.glb");
  const bytes = dev ? readFileSync(model) : await buildModel();
  const packed = gzipSync(await packModel(bytes), { level: 9 });
  const output = site ? join(dest, "dist") : dest;
  // Content hashes let the site cache the downloads for good.
  const hash = createHash("sha256").update(packed).digest("hex").slice(0, 8);
  const modelUrl = site ? `assets/model.${hash}.bin` : "";
  const js = await build({
    entryPoints: [join(here, "main.ts")],
    bundle: true,
    minify: true,
    format: "iife",
    loader: { ".flac": site ? "file" : "binary" },
    assetNames: "assets/[name].[hash]",
    outdir: output,
    platform: "browser",
    target: "es2022",
    legalComments: "inline",
    write: false,
    define: {
      MODEL_DATA: JSON.stringify(site ? "" : packed.toString("base64")),
      MODEL_URL: JSON.stringify(modelUrl),
      HAS_RENDERS: String(hasRenders),
      DEV_SHORTCUTS: String(dev),
    },
  });
  const code = js.outputFiles.find((file) => file.path.endsWith(".js"))!;
  const script = code.text;
  if (!dev && /["']RESET["']|kern\.finishes\.dev|localStorage\.removeItem\(/.test(script))
    throw Error("Development controls in release bundle");
  const favicon = "assets/favicon.svg";
  // Keep the complete texts in the document even if the script fails to load.
  let html = readFileSync(join(here, "page.html"), "utf8")
    .replace(
      "FAVICON_URL",
      site ? favicon : "data:image/svg+xml;base64," + readFileSync(join(dest, favicon), "base64"),
    )
    .replace("SOUND_PACK_URL", () => source!)
    .replace("<!-- LICENCES -->", () =>
      notices
        .map(([title, body]) => `<details><summary>${title}</summary><pre>${escape(body)}</pre></details>`)
        .join("\n"),
    );
  if (site) {
    html = html.replace(
      "</head>",
      `  <link rel="preload" href="${modelUrl}" as="fetch" crossorigin="anonymous">\n</head>`,
    );
    // Only the viewer, social preview and WebGL fallback go live.
    rmSync(output, { recursive: true, force: true });
    mkdirSync(join(output, "assets"), { recursive: true });
    for (const name of ["assets/kern.png", favicon, "renders.html"])
      copyFileSync(join(dest, name), join(output, name));
    for (const name of gallery) copyFileSync(join(dest, "assets/renders", name), join(output, name));
    writeFileSync(join(output, modelUrl), packed);
    const assets = js.outputFiles.filter((file) => file !== code);
    for (const file of assets) {
      mkdirSync(dirname(file.path), { recursive: true });
      writeFileSync(file.path, file.contents);
    }
    const hashed = [modelUrl, ...assets.map((file) => relative(output, file.path))];
    writeFileSync(
      join(output, "_headers"),
      hashed.map((path) => `/${path}\n  Cache-Control: public, max-age=31536000, immutable\n`).join(""),
    );
  }
  const file = join(output, dev ? "dev.html" : "index.html");
  if (!dev) writeFileSync(model, bytes);
  writeFileSync(
    file,
    html.replace("/* SCRIPT */", () => script.replace(/<\/script/gi, "<\\/script")),
  );
  console.log({ file, glb: bytes.length, packedModel: packed.length, pageScript: code.contents.length });
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
