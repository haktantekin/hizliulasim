import { MercatorCoordinate, type CustomLayerInterface, type Map as GLMap } from 'maplibre-gl';
import { program } from './gl-program';
import { treeLimit } from './tree-grid';
import { circle, leafColors, tree, treeModels } from './tree-shapes';

type Grove = { center: [number, number]; points: number[][] };
type RGB = [number, number, number];
type Shape = { vertices: number[]; indices: number[] };

function linear(hex: number): RGB {
  return [16, 8, 0].map(shift => {
    const c = ((hex >> shift) & 255) / 255;
    return c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4;
  }) as RGB;
}

class Mesh {
  private vertices: number[] = [];
  private indices: number[] = [];
  vertex(x: number, y: number, z: number, tint: RGB, light = 1) {
    const id = this.vertices.length / 6;
    this.vertices.push(x, y, z, tint[0] * light, tint[1] * light, tint[2] * light);
    return id;
  }
  triangle(a: number, b: number, c: number) { this.indices.push(a, b, c); }
  quad(a: number, b: number, c: number, d: number) {
    this.triangle(a,b,c);
    this.triangle(a,c,d);
  }
  geometry() { return { vertices: this.vertices, indices: this.indices }; }
}

const palette = leafColors.map(linear);
const { detailed, simple } = treeModels<Shape, RGB>(Mesh, linear);
const shadow: Shape = {
  vertices: circle.flatMap(([x,y]) => [x,y,0,0,0,0]),
  indices: [0,1,2, 0,2,3, 0,3,4, 0,4,5],
};

const vertex = `#version 300 es
layout(location=0) in vec3 point;
layout(location=1) in vec3 tint;
layout(location=2) in vec4 instance;
layout(location=3) in vec3 leaves;
uniform mat4 projection;
uniform bool shade;
out vec3 color;
void main() {
  vec3 p = vec3(instance.xy + point.xy * instance.z, point.z * instance.w);
  if (shade) p += vec3(vec2(.19, .12) * instance.w, .06);
  color = tint * leaves;
  gl_Position = projection * vec4(p, 1.);
}`;
const fragment = `#version 300 es
precision highp float;
uniform bool shade;
in vec3 color;
out vec4 outputColor;
void main() {
  if (shade) {
    outputColor = vec4(91./255.,71./255.,81./255.,.16);
    return;
  }
  vec3 srgb = mix(1.055 * pow(color, vec3(0.41666)) - .055, 12.92 * color, lessThanEqual(color, vec3(.0031308)));
  outputColor = vec4(srgb, 1.);
}`;

// One immutable trunk/crown mesh per detail level and just seven floats
// per visible tree. The illustrated Ortakoy model stays in its own chunk.
export function streetTrees(grove: Grove) {
  const capacity = treeLimit(true);
  const data = new Float32Array(capacity * 7);
  const stream = new Float32Array(data.length);
  const far = new Uint8Array(capacity);
  let origin: MercatorCoordinate;
  let count = 0;
  let activeMap: GLMap;
  let pipeline: WebGLProgram;
  let projection: WebGLUniformLocation | null;
  let shade: WebGLUniformLocation | null;
  let vao: WebGLVertexArrayObject;
  const buffers: WebGLBuffer[] = [];
  const matrix = new Float32Array(16);

  function relocate({center, points}: Grove) {
    if (points.length > capacity) throw new RangeError('Tree budget exceeded');
    origin = MercatorCoordinate.fromLngLat(center);
    count = points.length;
    far.fill(0);
    let i = 0;
    for (const [x, y, seed] of points) {
      const {radius, height, color} = tree(x, y, seed, palette);
      data[i++] = x;
      data[i++] = y;
      data[i++] = radius;
      data[i++] = height;
      data[i++] = color[0];
      data[i++] = color[1];
      data[i++] = color[2];
    }
    activeMap?.triggerRepaint();
  }
  relocate(grove);
  const shapes = [detailed, simple, shadow];
  const offsets = [0, detailed.indices.length * 2, (detailed.indices.length + simple.indices.length) * 2];
  const layer: CustomLayerInterface = {
    id: 'district-grove', type: 'custom', renderingMode: '3d',
    onAdd(map, context) {
      activeMap = map;
      const gl = context as WebGL2RenderingContext;
      pipeline = program(gl, vertex, fragment);
      projection = gl.getUniformLocation(pipeline, 'projection');
      shade = gl.getUniformLocation(pipeline, 'shade');
      const array = gl.createVertexArray();
      if (!array) throw new Error('Missing tree array');
      vao = array;
      gl.bindVertexArray(vao);
      function bind(target: number) {
        const buffer = gl.createBuffer();
        if (!buffer) throw new Error('Missing tree buffer');
        buffers.push(buffer);
        gl.bindBuffer(target, buffer);
      }
      bind(gl.ARRAY_BUFFER);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(shapes.flatMap(s => s.vertices)), gl.STATIC_DRAW);
      for (const i of [0,1]) {
        gl.enableVertexAttribArray(i);
        gl.vertexAttribPointer(i,3,gl.FLOAT,false,24,i * 12);
      }
      bind(gl.ELEMENT_ARRAY_BUFFER);
      let base = 0;
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(shapes.flatMap(s => {
        const indices = s.indices.map(i => base+i);
        base += s.vertices.length/6;
        return indices;
      })), gl.STATIC_DRAW);
      bind(gl.ARRAY_BUFFER);
      gl.bufferData(gl.ARRAY_BUFFER, stream.byteLength, gl.DYNAMIC_DRAW);
      for (const i of [2,3]) {
        gl.enableVertexAttribArray(i);
        gl.vertexAttribDivisor(i,1);
      }
      gl.bindVertexArray(null);
      gl.bindBuffer(gl.ARRAY_BUFFER,null);
    },
    render(context, input) {
      if (!count || activeMap.getPitch() < 4 || activeMap.getZoom() < 14) return;
      const gl = context as WebGL2RenderingContext;
      const p = input.defaultProjectionData.mainMatrix;
      const unit = origin.meterInMercatorCoordinateUnits();
      // Apply the Mercator translation in double precision before uploading.
      for (let i = 0; i < 12; i++) matrix[i] = p[i]*unit;
      for (let i = 0; i < 4; i++) matrix[12+i] = p[i]*origin.x+p[4+i]*origin.y+p[12+i];
      const moving = activeMap.isMoving();
      // In dense parks the cost is dominated by tiny crowns and a second
      // shadow pass. Thin them deterministically while dragging, preserving
      // the foreground, then restore the full grove on the final frame.
      const dense = moving && count > 240;
      const scale = Math.hypot(matrix[0],matrix[4]) * gl.drawingBufferWidth / (2 * activeMap.getPixelRatio());
      let near = 0, distant = 0;
      for (let i = 0; i < count; i++) {
        const j = i*7, x = data[j], y = data[j+1], z = data[j+3]*.5;
        const w = x*matrix[3]+y*matrix[7]+z*matrix[11]+matrix[15];
        const cx = x*matrix[0]+y*matrix[4]+z*matrix[8]+matrix[12];
        const cy = x*matrix[1]+y*matrix[5]+z*matrix[9]+matrix[13];
        // Pad for the full crown and the displaced ground shadow.
        const ext = (data[j+2]+2*z) * (Math.abs(matrix[0])+Math.abs(matrix[4])+Math.abs(matrix[5])+Math.abs(matrix[9]));
        if (w <= 0 || Math.max(Math.abs(cx), Math.abs(cy)) > w+ext) continue;
        const radius = data[j+2] * scale / w;
        if (dense && radius < 11 && (i % (radius < 5 ? 4 : 2)) !== 0) continue;
        const limit = dense ? 2.4 : .68;
        far[i] = moving && scale < w * (limit + (far[i] ? .1 : 0)) ? 1 : 0;
        const dest = (far[i] ? capacity - ++distant : near++) * 7;
        for (let k = 0; k < 7; k++) stream[dest+k] = data[j+k];
      }
      if (!near && !distant) return;
      if (distant) stream.copyWithin(near*7, (capacity-distant)*7);
      gl.useProgram(pipeline);
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffers[2]);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, stream, 0, (near+distant)*7);
      gl.uniformMatrix4fv(projection,false,matrix);
      gl.disable(gl.CULL_FACE);
      gl.disable(gl.BLEND);
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LEQUAL);
      gl.depthMask(true);
      function draw(shape: number, first: number, size: number) {
        if (!size) return;
        gl.vertexAttribPointer(2,4,gl.FLOAT,false,28,first*28);
        gl.vertexAttribPointer(3,3,gl.FLOAT,false,28,first*28+16);
        gl.drawElementsInstanced(gl.TRIANGLES,shapes[shape].indices.length,gl.UNSIGNED_SHORT,offsets[shape],size);
      }
      gl.uniform1i(shade,0);
      draw(0,0,near);
      draw(1,near,distant);
      gl.depthMask(false);
      gl.enable(gl.BLEND);
      gl.blendFuncSeparate(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA,gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
      gl.uniform1i(shade,1);
      if (!dense) draw(2,0,near+distant);
      gl.depthMask(true);
      gl.bindVertexArray(null);
      gl.bindBuffer(gl.ARRAY_BUFFER,null);
    },
    onRemove(_map, context) {
      const gl = context as WebGL2RenderingContext;
      for (const buffer of buffers) gl.deleteBuffer(buffer);
      buffers.length = 0;
      gl.deleteVertexArray(vao);
      gl.deleteProgram(pipeline);
    },
  };
  return Object.assign(layer, {relocate});
}
