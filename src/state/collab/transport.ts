import type { TransportMessage } from '../schema';

/** 协同传输抽象：BroadcastChannel / 内存回环 / 未来 WebSocket 共用。 */
export interface Transport {
  send(message: TransportMessage): void;
  onMessage(handler: (message: TransportMessage) => void): void;
  close(): void;
}
