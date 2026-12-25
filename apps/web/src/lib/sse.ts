/** 解析 text/event-stream：按空行切分事件，兼容 \n 与 \r\n。 */
export async function readSse(
  body: ReadableStream<Uint8Array>,
  onEvent: (event: string, data: Record<string, unknown>) => void,
): Promise<void> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  const boundary = /\r?\n\r?\n/;
  let buffer = "";

  const flush = (raw: string) => {
    let event = "message";
    const dataLines: string[] = [];
    for (const line of raw.split(/\r?\n/)) {
      if (line.startsWith("event:")) event = line.slice(6).trim();
      else if (line.startsWith("data:")) dataLines.push(line.slice(5).trim());
    }
    if (!dataLines.length) return;
    try {
      onEvent(event, JSON.parse(dataLines.join("\n")) as Record<string, unknown>);
    } catch {
      // 忽略无法解析的心跳 / 注释行
    }
  };

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let match = boundary.exec(buffer);
      while (match) {
        flush(buffer.slice(0, match.index));
        buffer = buffer.slice(match.index + match[0].length);
        match = boundary.exec(buffer);
      }
    }
    if (buffer.trim()) flush(buffer);
  } finally {
    reader.releaseLock();
  }
}
