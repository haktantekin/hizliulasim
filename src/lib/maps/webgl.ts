// The primary renderer requires WebGL 2 without a major performance caveat.
// Release the probe context before loading the renderer.
export function supportsTransitWebGL(createCanvas = () => document.createElement('canvas')): boolean {
  try {
    const gl = createCanvas().getContext('webgl2', { failIfMajorPerformanceCaveat: true });
    if (!gl) return false;
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return true;
  } catch {
    return false;
  }
}
