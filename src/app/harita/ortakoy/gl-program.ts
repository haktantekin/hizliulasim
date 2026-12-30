export function program(gl: WebGL2RenderingContext, vertex: string, fragment: string) {
  const handle = gl.createProgram();
  if (!handle) throw new Error('No district program');
  try {
    for (const [kind, text] of [
      [gl.VERTEX_SHADER, vertex],
      [gl.FRAGMENT_SHADER, fragment],
    ] as const) {
      const shader = gl.createShader(kind);
      if (!shader) throw new Error('No district shader');
      gl.shaderSource(shader, text);
      gl.compileShader(shader);
      gl.attachShader(handle, shader);
      gl.deleteShader(shader);
    }
    gl.linkProgram(handle);
    if (!gl.getProgramParameter(handle, gl.LINK_STATUS))
      throw new Error(gl.getProgramInfoLog(handle) || 'District shader link failed');
    return handle;
  } catch (error) {
    gl.deleteProgram(handle);
    throw error;
  }
}
