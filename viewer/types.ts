import type {
  BufferGeometry,
  Color,
  InstancedMesh,
  Material,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  Vector3,
} from "three";

export type Side = "L" | "R";

/** What the GLB and the viewer keep in Object3D.userData. */
export interface NodeData {
  /** The Blender name. GLTFLoader sanitises Object3D.name but keeps this. */
  name?: string;
  layer?: number;
  side?: Side;
  cable?: boolean;
  /** Keeps a mesh out of the cutaway's static batches. */
  moves?: boolean;
}
export const nodeData = (o: Object3D) => o.userData as NodeData;

/** What the finishes keep in Material.userData. */
export interface MaterialData {
  /** The unlit cap colour in the current finish. */
  base?: Color;
  /** Translucent, but still something a finger can touch. */
  solid?: boolean;
}
export const materialData = (m: Material) => m.userData as MaterialData;

/** Every mesh in the viewer has one material, and the lit ones are standard. */
export type Part = Mesh<BufferGeometry, MeshStandardMaterial>;
export const isPart = (o: Object3D): o is Part => (o as Part).isMesh === true;

export interface Spin {
  angle: number;
  from?: number;
  end?: number;
  time?: number;
  duration?: number;
}

/** The moving state of one keystroke. See stroke.ts. */
export interface Stroke {
  held: number;
  since: number;
  until: number;
  lag: number;
  pace: number;
  debounce: number;
  contactAt: number;
  bottomAt: number;
  depth: number;
  capDepth: number;
  press: number;
  switchPress: number;
  force: number;
  contact: boolean;
  registered: boolean;
  pads: number;
  light: number;
}

export type Legend = (target: Object3D, pressed: boolean, alternate?: boolean) => void;

export interface Key extends Stroke {
  cap: Part;
  side: Side;
  id: number;
  label: string;
  code: string;
  width: number;
  center: number;
  material: MeshStandardMaterial;
  base: Color;
  home: Vector3;
  legend: Legend | undefined;
  socket: Object3D;
  /** Instance index within the half's switch batches. */
  index: number;
  batches: InstancedMesh[];
  stem: InstancedMesh;
  stemTop: number;
  shell: InstancedMesh;
  supports?: ((lift: number, travel: number) => void)[];
  signal: (night: boolean, fit: number) => void;
  offset: number;
  lift: number;
  tilt: number;
  detached?: boolean;
  spin?: Spin | null;
  alternate?: boolean;
  releaseTimer?: ReturnType<typeof setTimeout>;
  /** Manual travel in the cutaway, from 0 to 1. */
  pressure?: number | null;
  strength?: number;
  shellTint?: number;
  night?: boolean;
}

export interface Stage {
  layer: number;
  start: number;
  end: number;
  parts: Object3D[];
  gap: number;
}
