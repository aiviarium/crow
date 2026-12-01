// Starts the Go sidecar and speaks its line protocol (see sidecar/main.go): waits for the ready line, sends calls,
// and hands events and shell requests to the main process.
'use strict';

const { spawn } = require('node:child_process');
const { EventEmitter } = require('node:events');
const readline = require('node:readline');

class Sidecar extends EventEmitter {
  constructor(bin, args, { env, readyTimeoutMs = 30000 } = {}) {
    super();
    this.bin = bin;
    this.args = args;
    this.env = env;
    this.readyTimeoutMs = readyTimeoutMs;
    this.nextId = 1;
    this.pending = new Map();
    this.proc = null;
    this.exited = false;
  }

  // start resolves with the ready message ({ url, methods }) or rejects when the sidecar exits or times out first.
  start() {
    return new Promise((resolve, reject) => {
      const proc = spawn(this.bin, this.args, { env: this.env, stdio: ['pipe', 'pipe', 'inherit'] });
      this.proc = proc;
      let ready = false;
      const timer = setTimeout(() => {
        if (!ready) {
          reject(new Error(`sidecar was not ready after ${this.readyTimeoutMs} ms`));
          this.stop();
        }
      }, this.readyTimeoutMs);
      proc.on('error', (err) => { clearTimeout(timer); if (!ready) reject(err); });
      proc.on('exit', (code, signal) => {
        this.exited = true;
        clearTimeout(timer);
        for (const { resolve: res } of this.pending.values()) res({ error: 'the Sparrow sidecar stopped' });
        this.pending.clear();
        if (!ready) reject(new Error(`sidecar exited before it was ready (code ${code}, signal ${signal})`));
        this.emit('exit', code, signal);
      });
      readline.createInterface({ input: proc.stdout }).on('line', (line) => {
        let msg;
        try { msg = JSON.parse(line); } catch { console.warn('sidecar: not JSON:', line); return; }
        switch (msg.type) {
          case 'ready':
            ready = true;
            clearTimeout(timer);
            resolve(msg);
            break;
          case 'result': {
            const p = this.pending.get(msg.id);
            if (!p) return;
            this.pending.delete(msg.id);
            p.resolve(typeof msg.error === 'string' ? { error: msg.error } : { result: msg.result ?? null });
            break;
          }
          case 'event':
            this.emit('event', msg.name, msg.data);
            break;
          case 'shell':
            this.emit('shell', msg);
            break;
        }
      });
    });
  }

  send(msg) {
    if (!this.proc || this.exited || !this.proc.stdin.writable) return false;
    this.proc.stdin.write(JSON.stringify(msg) + '\n');
    return true;
  }

  // call resolves with { result } or { error }: it never rejects, so the page sees the Go error text unchanged.
  call(method, args) {
    return new Promise((resolve) => {
      const id = this.nextId++;
      this.pending.set(id, { resolve });
      if (!this.send({ type: 'call', id, method, args: Array.isArray(args) ? args : [] })) {
        this.pending.delete(id);
        resolve({ error: 'the Sparrow sidecar is not running' });
      }
    });
  }

  link(uri) { this.send({ type: 'link', uri }); }

  // stop asks the sidecar to shut down (stdin EOF) and terminates it if it has not exited after graceMs.
  stop(graceMs = 5000) {
    const proc = this.proc;
    if (!proc || this.exited) return Promise.resolve();
    return new Promise((resolve) => {
      proc.once('exit', () => resolve());
      this.send({ type: 'shutdown' });
      try { proc.stdin.end(); } catch {}
      setTimeout(() => { if (!this.exited) proc.kill('SIGTERM'); }, graceMs).unref();
      setTimeout(() => { if (!this.exited) proc.kill('SIGKILL'); }, graceMs * 2).unref();
    });
  }
}

module.exports = { Sidecar };
