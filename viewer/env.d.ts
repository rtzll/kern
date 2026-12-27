// Constants and asset imports filled in by esbuild. See build.ts.
/** The gzipped GLB as base64 in the offline viewer, empty on the website. */
declare const MODEL_DATA: string;
/** Where the website serves the gzipped GLB, empty in the offline viewer. */
declare const MODEL_URL: string;
declare const HAS_RENDERS: boolean;
declare const DEV_SHORTCUTS: boolean;

/** Embedded bytes in the offline viewer, a URL on the website. */
declare module "*.flac" {
  const data: Uint8Array<ArrayBuffer> | string;
  export default data;
}
