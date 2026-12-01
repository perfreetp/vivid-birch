import type { TransportMessage } from '../schema';
import type { Transport } from './transport';

type Handler = (message: TransportMessage) => void;

/**
 * 内存回环传输：把多个端点接入同一总线，Vitest 与「模拟远程」演示共用，
 * 保证演示场景与单测夹具跑的是同一套协调代码。
 */
export class LoopbackTransport implements Transport {
  private static buses = new Map<string, Set<LoopbackTransport>>();
  private handlers = new Set<Handler>();
  private readonly busName: string;
  readonly endpointId: string;

  constructor(busName: string, endpointId: string) {
    this.busName = busName;
    this.endpointId = endpointId;
    const bus = LoopbackTransport.buses.get(busName) ?? new Set<LoopbackTransport>();
    bus.add(this);
    LoopbackTransport.buses.set(busName, bus);
  }

  static reset(busName?: string): void {
    if (busName) LoopbackTransport.buses.delete(busName);
    else LoopbackTransport.buses.clear();
  }

  send(message: TransportMessage): void {
    const bus = LoopbackTransport.buses.get(this.busName);
    if (!bus) return;
    for (const peer of bus) {
      if (peer === this) continue;
      for (const handler of peer.handlers) handler(message);
    }
  }

  onMessage(handler: Handler): void {
    this.handlers.add(handler);
  }

  close(): void {
    this.handlers.clear();
    LoopbackTransport.buses.get(this.busName)?.delete(this);
  }
}
