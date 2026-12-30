import { retainLineFrame } from '@/components/transit/map-device';
import overviewBase64 from './line-overview.json';
import { movingSymbols, type MovingPin } from './line-symbols';
import { program } from './gl-program';
import { routeBounds, type Lens } from './line-camera';
import { stride, type Batch } from './line-mesh';

// Draw the base, extrusions, grove and track in a single WebGL surface.
// Transform the local origin on the CPU. Floats never contain a full world
// coordinate at street zoom, so the camera and the DOM pins stay aligned.
const camera = `
uniform vec4 screen;
uniform vec4 rotation;
uniform vec3 origin;
vec4 project(vec3 position) {
  vec2 p=origin.xy+position.xy*origin.z;
  float z=position.z*origin.z;
  vec2 uv=vec2(rotation.x*p.x-rotation.y*p.y, dot(rotation.yx,p));
  float distance=uv.y*rotation.z+z*rotation.w;
  float w=1.-distance/screen.z;
  return vec4(uv.x*screen.x,-(uv.y*rotation.w-z*rotation.z)*screen.y,-distance/screen.z*.25,w);
}`;
const vertex = `#version 300 es
${camera}
layout(location=0) in vec2 xy;
layout(location=1) in vec2 heightU;
layout(location=2) in vec3 rgb;
out vec3 color;
out vec2 uv;
uniform bool windows;
void main() {
  float z=heightU.x/16.;
  gl_Position=project(vec3(xy,z*screen.w));
  color=rgb;
  uv=vec2(windows ? heightU.y/16. : -1.,z);
}`;
const fragment = `#version 300 es
precision highp float;
in vec3 color;
in vec2 uv;
out vec4 result;
void main(){
  vec3 c=color;
  if(uv.x>=0.){
    vec2 cell=abs(fract(uv/vec2(4.,3.6))-.5);
    vec2 delta=max(fwidth(uv)*.12,vec2(.025));
    vec2 window=1.-smoothstep(vec2(.22,.27)-delta,vec2(.22,.27)+delta,cell);
    c=mix(c,vec3(.44,.56,.69),window.x*window.y);
  }
  result=vec4(c,1.);
}`;

const roadVertex = `#version 300 es
${camera}
layout(location=0) in vec2 start;
layout(location=1) in vec2 finish;
out vec2 local;
flat out float lengthPx;
uniform float radius;
void main(){
  vec4 a=project(vec3(start,0.)), b=project(vec3(finish,0.));
  if(min(a.w,b.w)<=0.) {gl_Position=vec4(2.,2.,2.,1.);return;}
  vec2 p=a.xy/a.w / screen.xy;
  vec2 dir=b.xy/b.w / screen.xy-p;
  lengthPx=length(dir);
  dir/=max(.001,lengthPx);
  local=vec2(gl_VertexID>=2 ? lengthPx+radius : -radius, gl_VertexID%2==1 ? radius : -radius);
  gl_Position=vec4((p+local.x*dir+local.y*vec2(-dir.y,dir.x))*screen.xy,0.,1.);
}`;
const roadPixel = `#version 300 es
precision highp float;
in vec2 local;
flat in float lengthPx;
uniform float radius;
uniform bool approximate;
out vec4 result;
void main(){
  float dist=length(vec2(local.x-clamp(local.x,0.,lengthPx),local.y));
  if(dist>radius || (approximate && mod(local.x,12.)>6.)) discard;
  result=vec4(radius>4.?vec3(1.,.99,.96):vec3(.082,.38,.725),smoothstep(0.,.9,radius-dist));
}`;
const overviewVertex = `#version 300 es
${camera}
out vec2 tex;
void main() {
  tex=vec2(gl_VertexID/2, gl_VertexID%2);
  gl_Position=project(vec3(tex*vec2(3.,2.),0.));
}`;
const overviewPixel = `#version 300 es
precision highp float;
in vec2 tex;
uniform sampler2D overview;
out vec4 result;
void main(){result=texture(overview,tex);}`;

export type Placement = { x: number; y: number; unit: number };
export type Mesh = Placement & { buffer: WebGLBuffer; count: number };

export function lineGL(canvas: HTMLCanvasElement, refresh: () => void, fail: () => void) {
  const gl = canvas.getContext('webgl2', {
    alpha: false,
    antialias: false,
    depth: true,
    stencil: false,
    desynchronized: true,
    preserveDrawingBuffer: retainLineFrame(navigator.userAgent),
  });
  if (!gl) throw Error('No WebGL 2');
  const ctx = gl;
  const resources = new Set<WebGLBuffer>();
  const vaos = new Map<WebGLBuffer, WebGLVertexArrayObject>();
  function pipeline(v: string, f: string) {
    const id = program(ctx, v, f);
    const location = (key: string) => ctx.getUniformLocation(id, key);
    const screen = location('screen'),
      rotation = location('rotation'),
      origin = location('origin');
    // Uniforms belong to a program and survive switches between the city,
    // paper and route passes. Panning and zooming only change the origin.
    let width = 0, height = 0, pitch = NaN, angle = NaN;
    return {
      id,
      location,
      use(view: Lens) {
        ctx.useProgram(id);
        if (width !== view.width || height !== view.height || !!pitch !== !!view.pitch) {
          width = view.width;
          height = view.height;
          ctx.uniform4f(screen, 2 / width, 2 / height, view.focal, view.pitch ? 1 : 0);
        }
        if (angle !== view.angle || pitch !== view.pitch) {
          angle = view.angle;
          pitch = view.pitch;
          ctx.uniform4f(rotation, view.c, view.s, view.sin, view.cos);
        }
      },
      place(view: Lens, x: number, y: number, unit: number) {
        ctx.uniform3f(origin, (x - view.x) * view.scale, (y - view.y) * view.scale, unit * view.scale);
      },
    };
  }
  const city = pipeline(vertex, fragment),
    track = pipeline(roadVertex, roadPixel),
    paper = pipeline(overviewVertex, overviewPixel);
  const windows = city.location('windows'),
    radius = track.location('radius'),
    approx = track.location('approximate');
  let symbols: ReturnType<typeof movingSymbols> | undefined;
  function idle() {
    symbols?.destroy();
    symbols = undefined;
  }
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGB565, 1536, 1024);
  const stop = new AbortController();
  let ready = 0;
  // A small map from the same projection stays visible while the six
  // full tiles arrive. The first stop list no longer waits for those tiles.
  let preview: WebGLTexture | null = null;
  async function seed() {
    const bytes = Uint8Array.from(atob(overviewBase64), (char) => char.charCodeAt(0));
    const image = await createImageBitmap(new Blob([bytes], { type: 'image/webp' }));
    try {
      if (stop.signal.aborted || ready === 6) return;
      preview = ctx.createTexture();
      if (!preview) return;
      ctx.bindTexture(ctx.TEXTURE_2D, preview);
      ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_MIN_FILTER, ctx.LINEAR);
      ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_WRAP_S, ctx.CLAMP_TO_EDGE);
      ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_WRAP_T, ctx.CLAMP_TO_EDGE);
      ctx.texImage2D(ctx.TEXTURE_2D, 0, ctx.RGBA, ctx.RGBA, ctx.UNSIGNED_BYTE, image);
      refresh();
    } finally {
      image.close();
    }
  }
  void seed().catch(() => { /* full tiles are still available */ });
  async function overview(x: number, y: number) {
    const response = await fetch('/map-assets/istanbul-v1/' + x + '-' + y + '.webp', { signal: stop.signal });
    if (!response.ok) throw Error('Overview tile');
    const bitmap = await createImageBitmap(await response.blob());
    try {
      if (stop.signal.aborted) return;
      ctx.bindTexture(ctx.TEXTURE_2D, texture);
      ctx.texSubImage2D(
        ctx.TEXTURE_2D,
        0,
        (x - 147) * 512,
        (y - 95) * 512,
        ctx.RGB,
        ctx.UNSIGNED_SHORT_5_6_5,
        bitmap,
      );
      if (++ready === 6) {
        ctx.deleteTexture(preview);
        preview = null;
        refresh();
      }
    } finally {
      bitmap.close();
    }
  }
  for (let x = 147; x <= 149; x++)
    for (let y = 95; y <= 96; y++)
      void overview(x, y).catch(() => {
        if (!stop.signal.aborted) fail();
      });

  function upload(data: ArrayBufferView<ArrayBuffer>, count: number, p: Placement): Mesh {
    const buffer = ctx.createBuffer();
    if (!buffer) throw Error('No GPU memory');
    resources.add(buffer);
    ctx.bindBuffer(ctx.ARRAY_BUFFER, buffer);
    ctx.bufferData(ctx.ARRAY_BUFFER, data, ctx.STATIC_DRAW);
    ctx.bindBuffer(ctx.ARRAY_BUFFER, null);
    return { ...p, buffer, count };
  }
  function release(mesh?: Mesh) {
    if (mesh && resources.delete(mesh.buffer)) {
      ctx.deleteVertexArray(vaos.get(mesh.buffer) ?? null);
      vaos.delete(mesh.buffer);
      ctx.deleteBuffer(mesh.buffer);
    }
  }
  function mesh(batch: Batch, p: Placement) {
    return packed(batch.view(), p);
  }
  function packed(data: Uint8Array<ArrayBuffer>, p: Placement) {
    const geometry = upload(data, data.length / stride, p);
    const vao = ctx.createVertexArray();
    if (!vao) throw Error('Missing surface array');
    vaos.set(geometry.buffer, vao);
    ctx.bindVertexArray(vao);
    ctx.bindBuffer(ctx.ARRAY_BUFFER, geometry.buffer);
    for (let i = 0; i < 3; i++) ctx.enableVertexAttribArray(i);
    ctx.vertexAttribPointer(0, 2, ctx.FLOAT, false, stride, 0);
    ctx.vertexAttribPointer(1, 2, ctx.SHORT, false, stride, 8);
    ctx.vertexAttribPointer(2, 3, ctx.UNSIGNED_BYTE, true, stride, 12);
    ctx.bindVertexArray(null);
    ctx.bindBuffer(ctx.ARRAY_BUFFER, null);
    return geometry;
  }
  // Long lines can contain thousands of segments. Restrict the two
  // instanced passes to the visible part, keeping bends and loops intact.
  const bounds = { west: 0, east: 0, north: 0, south: 0 };
  const sections: { start: number; end: number; west: number; east: number; north: number; south: number }[] = [];
  let firstSegment = 0;
  function path(points: [number, number][]) {
    sections.length = 0;
    firstSegment = 0;
    for (let start = 0; start < points.length - 1; start += 32) {
      const end = Math.min(start + 32, points.length - 1);
      let west = Infinity, east = -Infinity, north = Infinity, south = -Infinity;
      for (let i = start; i <= end; i++) {
        west = Math.min(west, points[i][0]);
        east = Math.max(east, points[i][0]);
        north = Math.min(north, points[i][1]);
        south = Math.max(south, points[i][1]);
      }
      sections.push({ start, end, west, east, north, south });
    }
    const [x, y] = points[0];
    const data = new Float32Array(points.length * 2);
    for (let i = 0; i < points.length; i++) {
      data[i * 2] = points[i][0] - x;
      data[i * 2 + 1] = points[i][1] - y;
    }
    // The line does not change when the camera moves. Keep both instance
    // attributes on a dedicated VAO instead of redefining them every frame.
    const mesh = upload(data, points.length - 1, { x, y, unit: 1 });
    const vao = ctx.createVertexArray();
    if (!vao) throw Error('Missing route array');
    vaos.set(mesh.buffer, vao);
    ctx.bindVertexArray(vao);
    ctx.bindBuffer(ctx.ARRAY_BUFFER, mesh.buffer);
    for (let i = 0; i < 2; i++) {
      ctx.enableVertexAttribArray(i);
      ctx.vertexAttribPointer(i, 2, ctx.FLOAT, false, 8, i * 8);
      ctx.vertexAttribDivisor(i, 1);
    }
    ctx.bindVertexArray(null);
    ctx.bindBuffer(ctx.ARRAY_BUFFER, null);
    return mesh;
  }
  let viewportWidth = 0, viewportHeight = 0;
  let drawFacades = false, cityReady = false;
  ctx.clearColor(0.973, 0.918, 0.843, 1);
  ctx.depthFunc(ctx.LEQUAL);
  function begin(view: Lens, facades: boolean) {
    if (canvas.width !== viewportWidth || canvas.height !== viewportHeight) {
      viewportWidth = canvas.width;
      viewportHeight = canvas.height;
      ctx.viewport(0, 0, viewportWidth, viewportHeight);
    }
    ctx.clear(ctx.COLOR_BUFFER_BIT | ctx.DEPTH_BUFFER_BIT);
    ctx.disable(ctx.BLEND);
    ctx.disable(ctx.DEPTH_TEST);
    if (ready === 6 || preview) {
      ctx.bindTexture(ctx.TEXTURE_2D, preview ?? texture);
      paper.use(view);
      paper.place(view, 147 / 256, 95 / 256, 1 / 256);
      ctx.drawArrays(ctx.TRIANGLE_STRIP, 0, 4);
    }
    // During a long hop, the raster and line can be the only visible
    // layers. Bind the city program only when there is geometry to draw.
    drawFacades = facades;
    cityReady = false;
  }
  function depth() {
    ctx.enable(ctx.DEPTH_TEST);
  }
  function draw(view: Lens, m: Mesh) {
    if (!m.count) return;
    if (!cityReady) {
      city.use(view);
      ctx.uniform1i(windows, Number(drawFacades));
      cityReady = true;
    }
    city.place(view, m.x, m.y, m.unit);
    ctx.bindVertexArray(vaos.get(m.buffer) ?? null);
    ctx.drawArrays(ctx.TRIANGLES, 0, m.count);
  }
  function finish(view: Lens, line: Mesh | undefined, approximate: boolean) {
    ctx.disable(ctx.DEPTH_TEST);
    if (line && line.count) {
      ctx.enable(ctx.BLEND);
      ctx.blendFunc(ctx.SRC_ALPHA, ctx.ONE_MINUS_SRC_ALPHA);
      track.use(view);
      track.place(view, line.x, line.y, line.unit);
      ctx.bindVertexArray(vaos.get(line.buffer) ?? null);
      let start = 0, end = line.count;
      if (sections.length > 2) {
        start = line.count;
        end = 0;
        // A district hop also crosses intermediate zooms. Submit only the
        // span of line sections intersecting the padded ground footprint.
        routeBounds(view, bounds);
        for (const section of sections) {
          if (section.east < bounds.west || section.west > bounds.east ||
              section.south < bounds.north || section.north > bounds.south) continue;
          start = Math.min(start, section.start);
          end = section.end;
        }
      }
      if (end > start && firstSegment !== start) {
        ctx.bindBuffer(ctx.ARRAY_BUFFER, line.buffer);
        ctx.vertexAttribPointer(0, 2, ctx.FLOAT, false, 8, start * 8);
        ctx.vertexAttribPointer(1, 2, ctx.FLOAT, false, 8, (start + 1) * 8);
        ctx.bindBuffer(ctx.ARRAY_BUFFER, null);
        firstSegment = start;
      }
      ctx.uniform1i(approx, Number(approximate));
      for (const size of [5.8, 3.3]) {
        ctx.uniform1f(radius, size);
        if (end > start) ctx.drawArraysInstanced(ctx.TRIANGLE_STRIP, 0, 4, end - start);
      }
    }
    ctx.bindVertexArray(null);
  }
  return {
    idle,
    prepareSymbols(pins: MovingPin[]) {
      (symbols ??= movingSymbols(ctx)).prepare(pins);
    },
    symbols(...args: Parameters<ReturnType<typeof movingSymbols>['draw']>) {
      (symbols ??= movingSymbols(ctx)).draw(...args);
    },
    begin,
    depth,
    draw,
    finish,
    mesh,
    packed,
    path,
    release,
    destroy() {
      stop.abort();
      idle();
      for (const buffer of resources) ctx.deleteBuffer(buffer);
      resources.clear();
      for (const vao of vaos.values()) ctx.deleteVertexArray(vao);
      vaos.clear();
      ctx.deleteTexture(preview);
      ctx.deleteTexture(texture);
      for (const pipeline of [city, track, paper]) ctx.deleteProgram(pipeline.id);
    },
  };
}
