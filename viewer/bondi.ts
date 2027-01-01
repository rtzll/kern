import * as THREE from "three";
import { materialData } from "./types.ts";

// Linear light needs more than 8 bits per channel to stay free of banding.
export function linearType(renderer: THREE.WebGLRenderer) {
  const float = ["EXT_color_buffer_float", "EXT_color_buffer_half_float"].some((name) =>
    renderer.extensions.has(name),
  );
  return float ? THREE.HalfFloatType : THREE.UnsignedByteType;
}

// Draw the electronics once at low resolution. The mip levels give the
// plastic a soft view through to the switches, without blurring the print.
export function scattering(shells: THREE.Object3D[]) {
  const target = new THREE.WebGLRenderTarget(1, 1, {
    generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter,
  });
  const size = new THREE.Vector2(),
    hidden: THREE.Object3D[] = [];
  function render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera) {
    target.texture.type = linearType(renderer);
    const previous = renderer.getRenderTarget();
    renderer.getDrawingBufferSize(size);
    const scale = Math.min(0.5, 1024 / Math.max(size.x, size.y));
    target.setSize(Math.ceil(size.x * scale), Math.ceil(size.y * scale));
    renderer.setRenderTarget(target);
    // Each cap's lettering is a child, so it leaves the pass with its cap.
    for (const mesh of shells)
      if (mesh.visible) {
        hidden.push(mesh);
        mesh.visible = false;
      }
    try {
      renderer.render(scene, camera);
    } finally {
      for (const mesh of hidden) mesh.visible = true;
      hidden.length = 0;
      renderer.setRenderTarget(previous);
    }
  }
  return { texture: target.texture, render, dispose: () => target.dispose() };
}

// Milky ice over the alphas, blue-green resin around the perimeter and
// a clear polished skin over the satin inner moulding.
export function bondi(original: THREE.MeshStandardMaterial, texture: THREE.Texture) {
  const cap = original.name.startsWith("PBT");
  const orange = original.name.endsWith("Vermilion");
  const ice = original.name.endsWith("Chalk") || original.name.endsWith("Plinth");
  const plate = original.name.startsWith("Titanium");
  const m = original.clone();
  m.transparent = true;
  materialData(m).solid = true;
  m.side = THREE.FrontSide;
  m.depthWrite = cap;
  m.metalness = 0;
  m.roughness = cap ? 0.19 : 0.14;
  m.normalScale.setScalar(0.058);
  m.opacity = plate ? 0.31 : orange ? 0.8 : ice && !cap ? 0.69 : 0.55;
  m.color.set(orange ? 0xff5508 : ice ? 0xdeeff1 : cap ? 0x11afc3 : 0x0096ae);
  if (cap) materialData(m).base = m.color.clone();
  m.onBeforeCompile = (shader) => {
    shader.uniforms.interior = { value: texture };
    shader.uniforms.isCap = { value: cap };
    shader.uniforms.fluted = { value: !cap && !ice && !plate };
    const varying = `varying vec3 localPos;
      varying vec4 screen;
      varying float faceY;\n`;
    shader.vertexShader =
      varying +
      shader.vertexShader.replace(
        "#include <project_vertex>",
        `#include <project_vertex>
        localPos = position;
        faceY = normal.y;
        screen = vec4(gl_Position.xy,projectionMatrix[0][0],projectionMatrix[1][1])*.5;
        screen.xy += .5;`,
      );
    shader.fragmentShader =
      varying +
      `uniform sampler2D interior;
      uniform bool isCap, fluted;\n` +
      shader.fragmentShader.replace(
        "#include <opaque_fragment>",
        `
        // The lens is orthographic. Scale the scattering radius in key
        // pitches so the frost doesn't disappear when inspecting one cap.
        float radius = screen.z * (isCap ? .073 : .062);
        float lod = max(0.,log2(radius*float(textureSize(interior,0).x)));
        vec2 uv = screen.xy - normal.xy*screen.zw*.027;
        vec4 through = textureLod(interior,uv,lod);
        float face = abs(faceY);
        float bevel = 4.*face*(1.-face);
        float rim = pow(1.-saturate(dot(normal,geometryViewDir)),3.);
        float top = isCap ? smoothstep(1.02,1.06,localPos.y)*max(faceY,0.) : 0.;
        float density = opacity + top*.045;
        // The fine ribs are on the inside of the blue wall. Fade them
        // below a pixel, leaving the outside highlight uninterrupted.
        if(fluted) {
          float phase = (localPos.x+localPos.z)*74.;
          float ribs = cos(phase)*(1.-smoothstep(1.5,3.8,fwidth(phase)));
          density += .14*ribs*(1.-face);
        }
        vec3 pigment = mix(vec3(1.),diffuseColor.rgb,.78);
        vec3 light = totalDiffuse * mix(.55,1.,face*face);
        outgoingLight = light * (1.-through.a*(1.-density))
                      + through.rgb * pigment * (1.-density)
                      + 3.2*totalSpecular + totalEmissiveRadiance
                      + vec3(.57,.94,1.)*(.62*rim+.68*bevel*bevel);
        diffuseColor.a = saturate(.58 + .24*through.a + .125*top + .58*rim + .58*bevel);
        #include <opaque_fragment>`,
      );
  };
  return m;
}

// The fine twist under the cable jacket follows the arc-length UVs, even
// while the cord bends. The two plug collars are part of the plug mesh.
export function jacket(original: THREE.MeshStandardMaterial, plug: boolean, gilded = false) {
  const m = original.clone();
  if (!gilded) m.color.set(plug ? 0xadd7db : 0x007e98);
  m.roughness = 0.18;
  m.onBeforeCompile = (shader) => {
    const collar = gilded ? [0.41, 0.21, 0.048] : [0.004, 0.25, 0.32];
    const braid = gilded ? [0.95, 0.62, 0.22] : [0.3, 0.72, 0.84];
    shader.uniforms.jacketTint = { value: new THREE.Vector3().fromArray(plug ? collar : braid) };
    shader.fragmentShader = "uniform vec3 jacketTint;\n" + shader.fragmentShader;
    if (plug) {
      shader.vertexShader =
        "varying float along;\n" +
        shader.vertexShader.replace(
          "#include <begin_vertex>",
          `#include <begin_vertex>
          along = position.y;`,
        );
      shader.fragmentShader =
        "varying float along;\n" +
        shader.fragmentShader.replace(
          "#include <color_fragment>",
          `#include <color_fragment>
          if(along < .138 || along > .56) diffuseColor.rgb = jacketTint;`,
        );
    } else {
      shader.fragmentShader = shader.fragmentShader.replace(
        "#include <opaque_fragment>",
        `
          float facing = saturate(dot(normal,geometryViewDir));
          float phase = vMapUv.x*94. + vMapUv.y*25.133;
          float braid = cos(phase)*(1.-smoothstep(1.7,3.8,fwidth(phase)));
          outgoingLight = totalDiffuse*(.92+.19*braid) + 2.7*totalSpecular
                        + jacketTint*(.45*pow(1.-facing,2.)+.19*smoothstep(.72,.93,facing));
          #include <opaque_fragment>`,
      );
    }
  };
  m.customProgramCacheKey = () => (plug ? "braided-plug" : "braided-cord");
  return m;
}
