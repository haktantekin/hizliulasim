// A plain JSON response is also valid when a previous deployment is still serving the API.
export async function readDepartureBoard(result: Response, onPreview: (data: unknown) => void) {
  if (result.headers.get('content-type')?.split(';')[0].trim() !== 'application/x-ndjson') {
    return await result.json() as unknown;
  }
  const reader = result.body?.getReader();
  if (!reader) throw new Error('Durak yanıtı boş.');
  const decoder = new TextDecoder();
  let tail = '';
  let preview = false;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      tail += decoder.decode(value, { stream: !done });
      if (tail.length > 512 * 1024) throw new Error('Durak yanıtı çok uzun.');
      const lines = tail.split('\n');
      tail = done ? '' : (lines.pop() ?? '');
      for (const line of lines) {
        if (!line.trim()) continue;
        const data = JSON.parse(line);
        if (!data || data.error || !Array.isArray(data.stops)) throw new Error('Durak yanıtı geçersiz.');
        if (data.pending !== true) return data as unknown;
        if (preview) throw new Error('Yinelenen durak yanıtı.');
        preview = true;
        onPreview(data);
      }
      if (done) throw new Error('İptal kontrolü tamamlanamadı.');
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}
