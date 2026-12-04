// Node integration tests use a synthetic loopback HTTP server. Apply this
// policy to the test workers and their Node subprocesses via NODE_OPTIONS.
import { Socket } from 'node:net';

const connect = Socket.prototype.connect;
Socket.prototype.connect = function (...args) {
  const input = Array.isArray(args[0]) ? args[0] : args;
  const target = input[0];
  const host = typeof target === 'object' ? target.host : input[1];
  if (!['127.0.0.1', '::1', 'localhost'].includes(host)) {
    throw new Error('Verification blocked a non-loopback network connection.');
  }
  return connect.apply(this, args);
};
