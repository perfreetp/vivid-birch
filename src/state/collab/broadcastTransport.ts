import type { TransportMessage } from '../schema';
import type { Transport } from './transport';

/** 基于 BroadcastChannel 的同源多标签页传输（零后端双角色协同）。 */
export class BroadcastChannelTransport implements Transport {
  private channel: BroadcastChannel;

  constructor(channelName: string) {
    this.channel = new BroadcastChannel(channelName);
  }

  send(message: TransportMessage): void {
    this.channel.postMessage(message);
  }

  onMessage(handler: (message: TransportMessage) => void): void {
    this.channel.addEventListener('message', (ev: MessageEvent<TransportMessage>) => {
      handler(ev.data);
    });
  }

  close(): void {
    this.channel.close();
  }
}
