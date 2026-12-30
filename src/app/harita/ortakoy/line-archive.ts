import { gunzipSync } from 'fflate';
import { Compression } from 'pmtiles';

// These are small, single-member gzip ranges in our own Istanbul archives.
// A pair of Response streams per range retains a large native object graph
// on Android. For a large page, keep the asynchronous native decoder.
export async function unpackPage(data: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  if (data.length < 18) throw Error('Incomplete map page');
  const length = new DataView(data.buffer, data.byteOffset, data.byteLength).getUint32(data.length - 4, true);
  if (length > 128 * 1024) {
    const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }
  const result = new Uint8Array(length);
  const bytes = gunzipSync(data, { out: result });
  if (bytes.byteLength !== length) throw Error('Incomplete map page');
  return result;
}

export async function unpackTile(buffer: ArrayBuffer, compression: Compression) {
  if (compression === Compression.None || compression === Compression.Unknown) return buffer;
  if (compression !== Compression.Gzip) throw Error('Unsupported map compression');
  return (await unpackPage(new Uint8Array(buffer))).buffer;
}
