export interface SseEvent {
  data: string;
  event?: string;
  id?: string;
}

export async function* parseSse(
  chunks: AsyncIterable<Uint8Array>
): AsyncGenerator<SseEvent> {
  const decoder = new TextDecoder();
  let buffer = "";
  let dataLines: string[] = [];
  let eventType: string | undefined;
  let id: string | undefined;

  const consumeLine = (line: string): SseEvent | null => {
    if (line === "") {
      if (dataLines.length === 0) return null;
      const event: SseEvent = { data: dataLines.join("\n") };
      if (eventType !== undefined) event.event = eventType;
      if (id !== undefined) event.id = id;
      dataLines = [];
      eventType = undefined;
      return event;
    }
    if (line.startsWith(":")) return null;
    const separator = line.indexOf(":");
    const field = separator === -1 ? line : line.slice(0, separator);
    let value = separator === -1 ? "" : line.slice(separator + 1);
    if (value.startsWith(" ")) value = value.slice(1);
    if (field === "data") dataLines.push(value);
    else if (field === "event") eventType = value;
    else if (field === "id" && !value.includes("\0")) id = value;
    return null;
  };

  const nextLine = (flush: boolean): string | null => {
    for (let index = 0; index < buffer.length; index += 1) {
      const char = buffer[index];
      if (char !== "\r" && char !== "\n") continue;
      if (char === "\r" && index === buffer.length - 1 && !flush) return null;
      const line = buffer.slice(0, index);
      const width = char === "\r" && buffer[index + 1] === "\n" ? 2 : 1;
      buffer = buffer.slice(index + width);
      return line;
    }
    if (flush && buffer.length > 0) {
      const line = buffer;
      buffer = "";
      return line;
    }
    return null;
  };

  for await (const chunk of chunks) {
    buffer += decoder.decode(chunk, { stream: true });
    let line: string | null;
    while ((line = nextLine(false)) !== null) {
      const event = consumeLine(line);
      if (event) yield event;
    }
  }

  buffer += decoder.decode();
  let line: string | null;
  while ((line = nextLine(true)) !== null) {
    const event = consumeLine(line);
    if (event) yield event;
  }
}

export async function* readableStreamChunks(
  stream: ReadableStream<Uint8Array>
): AsyncGenerator<Uint8Array> {
  const reader = stream.getReader();
  try {
    while (true) {
      const result = await reader.read();
      if (result.done) return;
      yield result.value;
    }
  } finally {
    reader.releaseLock();
  }
}
