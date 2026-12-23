import type { ServerResponse } from 'node:http';

export class ExplorerEventHub {
  private readonly clients = new Set<ServerResponse>();

  constructor(private readonly maxConnections: number) {}

  get size(): number {
    return this.clients.size;
  }

  subscribe(res: ServerResponse): boolean {
    if (this.clients.size >= this.maxConnections) return false;
    this.clients.add(res);
    return true;
  }

  unsubscribe(res: ServerResponse): void {
    this.clients.delete(res);
  }

  broadcastBlock(nodeHeight: number, indexedHeight: number): void {
    if (this.clients.size === 0) return;
    const frame = `data: ${JSON.stringify({ type: 'block', nodeHeight, indexedHeight })}\n\n`;
    for (const res of this.clients) {
      if (!res.writableEnded) res.write(frame);
    }
  }

  broadcastMempool(count: number, bytes: number): void {
    if (this.clients.size === 0) return;
    const frame = `data: ${JSON.stringify({ type: 'mempool', count, bytes })}\n\n`;
    for (const res of this.clients) {
      if (!res.writableEnded) res.write(frame);
    }
  }

  keepAlive(): void {
    for (const res of this.clients) {
      if (!res.writableEnded) res.write(': ping\n\n');
    }
  }

  closeAll(): void {
    for (const res of this.clients) {
      if (!res.writableEnded) res.end();
    }
    this.clients.clear();
  }
}
