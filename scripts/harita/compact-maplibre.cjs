// Build-time adapter for the local İstanbul pilot only. MapLibre 5.24.1 ships
// three named Rollup factories in its UMD entry. Reuse its parser, serializers
// and cancellable actor protocol without creating a second JS heap on phones.
// The worker binding below is scoped to that module, never to window.
'use strict';

// Share a frame budget across all in-flight tiles. Yield before calculating
// a layer family, never midway through mutating its shared style properties.
function frameBudget() {
  let deadline = 0;
  let waiting = null;
  let expiry;
  function begin() {
    deadline = performance.now() + 5;
    // A new request after quiet time can start immediately. Only a real
    // event-loop turn can reset the slice, even if one group runs long.
    expiry = setTimeout(() => { deadline = 0; }, 14);
  }
  return function nextSlice() {
    if (waiting) return waiting;
    if (!deadline) begin();
    if (performance.now() < deadline) return null;
    clearTimeout(expiry);
    waiting = new Promise((resolve) => {
      function start() {
        cancelAnimationFrame(frame);
        clearTimeout(timer);
        begin();
        waiting = null;
        resolve();
      }
      const timer = setTimeout(start, 4);
      const frame = requestAnimationFrame(start);
    });
    return waiting;
  };
}

function connectParser(Parser) {
  const { port1: client, port2: tiles } = new MessageChannel();
  try {
    const parser = new Parser(tiles);
    tiles.worker = parser;
    tiles.start();
    client.start();
    let closed = false;
    client.terminate = () => {
      if (closed) return;
      closed = true;
      parser.actor.remove();
      client.close();
      tiles.close();
    };
    return client;
  } catch (error) {
    client.close();
    tiles.close();
    throw error;
  }
}

function compactMapLibre(source) {
  // Never guess at a different release's internal ABI. Leave the original
  // bundle (including the desktop worker fallback) intact if anything drifts.
  const declarations = 'var modules = {};';
  const preamble = 'var workerBundleString = ';
  const shared = 'modules.shared(sharedModule);';
  const blob = "if (typeof window !== 'undefined') {\n        maplibregl.setWorkerUrl(";
  const header = source.slice(0, source.indexOf('define("shared"'));
  const sharedFactory = 'define("shared",["exports"],(function(t){';
  const grow = 'this.capacity=Math.max(t,Math.floor(5*this.capacity),128)';
  const allocate = ',this.arrayBuffer=new ArrayBuffer(this.capacity*this.bytesPerElement);const e=this.uint8;this._refreshViews(),e&&this.uint8.set(e);';
  const release = 'freeBufferAfterUpload(){this.arrayBuffer=new ArrayBuffer(0)';
  const trim = 'this.arrayBuffer=this.arrayBuffer.slice(0,this.length*this.bytesPerElement)';
  const common = source.slice(header.length, source.indexOf('define("worker"'));
  const factory = 'define("worker",["./shared"],(function(e){';
  const parse = 'parse(t,s,o,n,a){return e._(this,void 0,void 0,(function*(){this.status="parsing"';
  const boxes = 'this.collisionBoxArray=new e.ae;';
  const useBoxes = 'collisionBoxArray:this.collisionBoxArray';
  const hitIndex = 'd={featureIndex:c,iconDependencies:';
  const extract = 'const n=l.encode(i),a=[];for(let e=0;e<s.length;e++)';
  const family = 'for(const t of u[i]){const i=t[0];';
  const workerStart = source.indexOf(factory);
  const indexStart = source.indexOf('define("index"');
  const worker = source.slice(workerStart, indexStart);
  if (!source.includes('/v5.24.1/LICENSE.txt') ||
      ![declarations, preamble, shared, blob].every(token => header.split(token).length === 2) ||
      ![sharedFactory, grow, allocate, trim, release].every(token => common.split(token).length === 2) ||
      workerStart < header.length || indexStart <= workerStart ||
      ![factory, parse, boxes, extract, family, hitIndex].every(token => worker.split(token).length === 2) ||
      worker.split(useBoxes).length !== 3 ||
      worker.indexOf(parse) >= worker.indexOf(boxes) || worker.indexOf(boxes) >= worker.indexOf(family) || !source.includes('new Worker(')) return source;

  const binding = `
    var Worker = globalThis.Worker;
    var compact = typeof window !== 'undefined' && typeof MessageChannel === 'function' &&
      typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
  `;
  const connect = `
    if (compact) {
        let Parser;
        const nextSlice = typeof requestAnimationFrame === 'function' ? (${frameBudget.toString()})() : null;
        Worker = function PilotWorker(url) {
            if (url) return new globalThis.Worker(url);
            Parser ??= modules.worker(sharedModule, nextSlice);
            return (${connectParser.toString()})(Parser);
        };
    }
  `;
  const adjusted = header
    .replace(declarations, declarations + binding)
    .replace(preamble, preamble + 'compact ? null : ')
    .replace(shared, () => 'modules.shared(sharedModule, compact);' + connect)
    .replace(blob, blob.replace('if (', 'if (!compact && '));
  // The native worker serializes this factory and passes only sharedModule.
  // An optional second parameter keeps its code independent of the page.
  const scheduled = worker
    .replace(factory, factory.replace('function(e)', 'function(e,huBudget)'))
    // Style reloads (including 2D ↔ 3D) can overlap on one WorkerTile.
    // Never transfer the newer invocation's collision buffer from an old job.
    // These two static tile sources are paint only. Taps go through the DOM
    // stop markers and the separate directory source. Keep ID resolution,
    // symbol placement and the serialized index intact, but skip filling the
    // hit grid with every roof, wall and road on a compact parser.
    .replace(hitIndex, `d={featureIndex:huBudget && (this.source === 'blocks' || this.source === 'istanbul')
      ? {insert(){}} : c,iconDependencies:`)
    .replace(boxes, 'this.collisionBoxArray=new e.ae;const huBoxes=this.collisionBoxArray;')
    .replaceAll(useBoxes, 'collisionBoxArray:huBoxes')
    .replace(parse, parse.replace('this.status=', 'const huFirst=this.status==null;this.status='))
    // Yield before expanding a dense tile. Otherwise every pending tile
    // retains a decoded feature array as it waits for the same frame.
    .replace(extract, `if (huBudget && huFirst && (this.source === 'blocks' || this.source === 'istanbul')) {
      let pause;
      while ((pause = huBudget())) yield pause;
    }
    ` + extract)
    .replace(family, `for(const t of u[i]){
      if (huBudget && huFirst && (this.source === 'blocks' || this.source === 'istanbul')) {
        let pause;
        while ((pause = huBudget())) yield pause;
      }
      const i=t[0];`);
  // Reduce transient allocations for thousands of small feature and paint
  // arrays. A worker response relinquishes the original buffer; trim by
  // ownership transfer when supported. The desktop worker receives no flag.
  const compactArrays = common
    .replace(sharedFactory, sharedFactory.replace('function(t)', 'function(t,huCompact)'))
    .replace(grow, 'this.capacity=huCompact?Math.max(t,2*this.capacity,32):Math.max(t,Math.floor(5*this.capacity),128)')
    // On growth, transfer the old storage instead of retaining every previous
    // generation of the geometry until the next GC. StructArray rebuilds its views.
    .replace(allocate, ';if(huCompact&&this.arrayBuffer&&this.arrayBuffer.transferToFixedLength){' +
      'this.arrayBuffer=this.arrayBuffer.transferToFixedLength(this.capacity*this.bytesPerElement);' +
      'this._refreshViews();}else{' + allocate.slice(1) + '}')
    // MapLibre calls this only after uploading immutable buffers. Release
    // their backing stores here instead of waiting for a future collection.
    .replace(release, release.replace('new ArrayBuffer(0)',
      'huCompact&&this.arrayBuffer&&this.arrayBuffer.byteLength&&this.arrayBuffer.transferToFixedLength?this.arrayBuffer.transferToFixedLength(0):new ArrayBuffer(0)'))
    .replace(trim, 'this.arrayBuffer=huCompact&&this.arrayBuffer.transferToFixedLength?this.arrayBuffer.transferToFixedLength(this.length*this.bytesPerElement):this.arrayBuffer.slice(0,this.length*this.bytesPerElement)');
  return adjusted + compactArrays + scheduled + source.slice(indexStart);
}

module.exports = compactMapLibre;
