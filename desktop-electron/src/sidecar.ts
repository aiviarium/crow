import { type ChildProcess, spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import readline from 'node:readline';
import { SignedOutError } from './oidc';
import type { HubSidecar, HubSidecarInitConfig, LocalHubInfo } from './types';

export type TokenRequestHandler = (linkId: string, force: boolean) => Promise<string>;

export interface SidecarOptions {
  env?: NodeJS.ProcessEnv;
  readyTimeoutMs?: number;
  onTokenRequest?: TokenRequestHandler;
}

interface PendingCall {
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
}

// Sidecar runs the Go local hub and speaks NDJSON over stdin/stdout.
export class Sidecar extends EventEmitter implements HubSidecar {
  private readonly bin: string;
  private readonly env?: NodeJS.ProcessEnv;
  private readonly readyTimeoutMs: number;
  private onTokenRequest?: TokenRequestHandler;
  private nextId = 1;
  private pending = new Map<number, PendingCall>();
  private proc: ChildProcess | null = null;
  public exited = false;

  constructor(bin: string, opts: SidecarOptions = {}) {
    super();
    this.bin = bin;
    this.env = opts.env;
    this.readyTimeoutMs = opts.readyTimeoutMs ?? 30_000;
    this.onTokenRequest = opts.onTokenRequest;
  }

  setTokenHandler(handler: TokenRequestHandler): void {
    this.onTokenRequest = handler;
  }

  init(initCfg: HubSidecarInitConfig): Promise<LocalHubInfo> {
    return this.start(initCfg);
  }

  async start(initCfg: HubSidecarInitConfig): Promise<LocalHubInfo> {
    if (this.proc) {
      throw new Error('sidecar already started');
    }

    const proc = spawn(this.bin, [], {
      env: this.env,
      stdio: ['pipe', 'pipe', 'inherit'],
    });
    this.proc = proc;

    let ready = false;
    let rejectStart!: (err: Error) => void;

    const readyPromise = new Promise<LocalHubInfo>((resolve, reject) => {
      rejectStart = reject;
      const timer = setTimeout(() => {
        if (!ready) {
          reject(new Error(`sidecar was not ready after ${this.readyTimeoutMs} ms`));
          void this.stop();
        }
      }, this.readyTimeoutMs);
      timer.unref?.();

      proc.on('error', (err) => {
        clearTimeout(timer);
        if (!ready) reject(err);
      });

      proc.on('exit', (code, signal) => {
        this.exited = true;
        clearTimeout(timer);
        for (const p of this.pending.values()) {
          p.reject(new Error('the Crow sidecar stopped'));
        }
        this.pending.clear();
        if (!ready) {
          reject(new Error(`sidecar exited before it was ready (code ${code}, signal ${signal})`));
        }
        this.emit('exit', code, signal);
      });

      if (proc.stdout) {
        readline.createInterface({ input: proc.stdout }).on('line', (line) => {
          let msg: Record<string, unknown>;
          try {
            msg = JSON.parse(line) as Record<string, unknown>;
          } catch {
            console.warn('sidecar: not JSON:', line);
            return;
          }
          this.handleMessage(msg);
        });
      }

      this.request<{ local: LocalHubInfo }>({
        type: 'init',
        dataDir: initCfg.dataDir ?? '',
        modulesDir: initCfg.modulesDir ?? '',
        principal: initCfg.principal ?? '',
        rootKeys: initCfg.rootKeys ?? [],
        peers: initCfg.peers ?? [],
        publish: initCfg.publish,
      }).then(
        (res) => {
          ready = true;
          clearTimeout(timer);
          resolve(res.local);
        },
        (err) => {
          clearTimeout(timer);
          if (!ready) rejectStart(err instanceof Error ? err : new Error(String(err)));
        },
      );
    });

    return readyPromise;
  }

  private handleMessage(msg: Record<string, unknown>): void {
    switch (msg.type) {
      case 'result': {
        const id = Number(msg.id);
        const p = this.pending.get(id);
        if (!p) return;
        this.pending.delete(id);
        if (typeof msg.error === 'string' && msg.error.length > 0) {
          p.reject(new Error(msg.error));
        } else {
          p.resolve(msg.result);
        }
        break;
      }
      case 'tokenRequest': {
        const reqId = Number(msg.reqId);
        const linkId = String(msg.linkId ?? '');
        const force = Boolean(msg.force);
        const handler = this.onTokenRequest;
        if (!handler) {
          this.send({ type: 'tokenResponse', reqId, error: 'no token handler registered' });
          return;
        }
        handler(linkId, force).then(
          (token) => this.send({ type: 'tokenResponse', reqId, token }),
          (err) =>
            this.send({
              type: 'tokenResponse',
              reqId,
              error: err instanceof Error ? err.message : String(err),
              // The app says when the sign-in is over; any other failure is retried by the link.
              signedOut: err instanceof SignedOutError,
            }),
        );
        break;
      }
      case 'userLinkState':
        this.emit('userLinkState', {
          linkId: String(msg.linkId ?? ''),
          state: String(msg.state ?? ''),
          transport: typeof msg.transport === 'string' ? msg.transport : undefined,
          error: typeof msg.error === 'string' ? msg.error : undefined,
        });
        break;
    }
  }

  private send(msg: Record<string, unknown>): boolean {
    if (!this.proc || this.exited || !this.proc.stdin || !this.proc.stdin.writable) {
      return false;
    }
    this.proc.stdin.write(`${JSON.stringify(msg)}\n`);
    return true;
  }

  private request<T = unknown>(payload: Record<string, unknown>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const id = this.nextId++;
      this.pending.set(id, {
        resolve: resolve as (v: unknown) => void,
        reject,
      });
      if (!this.send({ ...payload, id })) {
        this.pending.delete(id);
        reject(new Error('the Crow sidecar is not running'));
      }
    });
  }

  async addUserLink(linkId: string, baseUrl: string): Promise<void> {
    await this.request({ type: 'addUserLink', linkId, baseUrl });
  }

  async removeUserLink(linkId: string): Promise<void> {
    await this.request({ type: 'removeUserLink', linkId });
  }

  async reauthorizeUserLink(linkId: string): Promise<void> {
    await this.request({ type: 'reauthorizeUserLink', linkId });
  }

  // checkRelease checks a release's SHA256SUMS against its SHA256SUMS.sig (null: it has none).
  checkRelease(sums: string, sig: string | null): Promise<{ signed: boolean; warning?: string }> {
    return this.request({ type: 'checkRelease', sums, ...(sig === null ? {} : { sig }) });
  }

  async removePeer(peerId: string): Promise<void> {
    await this.request({ type: 'removePeer', peerId });
  }

  // stop asks the sidecar to shut down (stdin EOF) and terminates it if it has not exited after graceMs.
  stop(graceMs = 5000): Promise<void> {
    const proc = this.proc;
    if (!proc || this.exited) return Promise.resolve();
    return new Promise((resolve) => {
      proc.once('exit', () => resolve());
      this.send({ type: 'shutdown' });
      try {
        proc.stdin?.end();
      } catch {}
      setTimeout(() => {
        if (!this.exited) proc.kill('SIGTERM');
      }, graceMs).unref();
      setTimeout(() => {
        if (!this.exited) proc.kill('SIGKILL');
      }, graceMs * 2).unref();
    });
  }
}
