import type { Store } from '../store';
import type { Transport } from './transport';
import type {
  Command,
  PresenceState,
  SessionOrigin,
  TransportMessage,
} from '../schema';
import { Emitter } from '../events';

interface CollabEvents extends Record<string, unknown> {
  presence: PresenceState[];
  remote: { applied: string[]; skipped: string[] };
}

/**
 * 协同协调器：本地命令广播、远端命令入 Store、迟到节点快照交换、presence 维护。
 * 撤销产生的命令同样经此广播，双端按字段时钟收敛。
 */
export class CollabCoordinator {
  readonly emitter = new Emitter<CollabEvents>();
  private readonly peers = new Map<string, PresenceState>();
  private readonly transport: Transport;
  private presence: PresenceState;

  constructor(
    private readonly store: Store,
    transport: Transport,
    private readonly origin: SessionOrigin,
  ) {
    this.transport = transport;
    this.presence = {
      sessionId: origin.sessionId,
      role: origin.role,
      selection: null,
      ts: Date.now(),
    };
    transport.onMessage((msg) => this.handle(msg));
  }

  /** 本地提交并广播（拖拽提交等所有本地写的统一出口）。 */
  commit(command: Command): void {
    this.transport.send({ type: 'delta', command });
  }

  broadcastPresence(selection: string | null): void {
    this.presence = { ...this.presence, selection, ts: Date.now() };
    this.transport.send({ type: 'presence', peer: this.presence });
  }

  requestSnapshot(): void {
    this.transport.send({ type: 'snapshot-req', from: this.origin });
  }

  get peersList(): PresenceState[] {
    return [...this.peers.values()];
  }

  close(): void {
    this.transport.close();
  }

  private handle(msg: TransportMessage): void {
    switch (msg.type) {
      case 'delta':
        if (msg.command.origin.sessionId === this.origin.sessionId) return;
        {
          const result = this.store.applyRemote(msg.command);
          this.emitter.emit('remote', result);
        }
        break;
      case 'snapshot-req':
        this.transport.send({
          type: 'snapshot',
          document: this.store.state,
          clocks: this.store.fieldClocks,
          from: this.origin,
        });
        break;
      case 'snapshot':
        if (msg.from.sessionId === this.origin.sessionId) return;
        this.store.replaceSnapshot(msg.document, msg.clocks);
        break;
      case 'presence':
        if (msg.peer.sessionId === this.origin.sessionId) return;
        this.peers.set(msg.peer.sessionId, msg.peer);
        this.emitter.emit('presence', this.peersList);
        break;
    }
  }
}
