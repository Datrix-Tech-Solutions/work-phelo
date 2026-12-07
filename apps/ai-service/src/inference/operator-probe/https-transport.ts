import { once } from 'node:events';
import { request as stageHttpRequest } from 'node:http';
import type { Socket, TcpNetConnectOpts } from 'node:net';
import { Duplex, Readable } from 'node:stream';
import { connect, type ConnectionOptions, type TLSSocket } from 'node:tls';
import { OPENAI_RESPONSES_ENDPOINT, OPENAI_RESPONSES_MODEL } from '../openai-responses.adapter';
import { consumeProbeAdmission, type ProbeFrame, type ProbeTransport } from './egress';
import { sha256 } from './grant';

const { hostname: host, pathname: path } = new URL(OPENAI_RESPONSES_ENDPOINT);
const contentType = 'application/json';
const failure = () => new Error('Probe HTTPS unavailable');

type Peer = Readonly<{
  host: string;
  port: number;
  servername: string;
  ca?: Buffer;
  fragment?: number;
}>;

function validateFrame(frame: Readonly<ProbeFrame>, project: string) {
  if (
    frame.endpoint !== OPENAI_RESPONSES_ENDPOINT ||
    frame.model !== OPENAI_RESPONSES_MODEL ||
    frame.project !== project ||
    !/^Bearer [!-~]{1,512}$/.test(frame.authorization) ||
    Buffer.byteLength(frame.body, 'utf8') > 8192 ||
    sha256(frame.body) !== frame.digest
  )
    throw failure();

  const body: unknown = JSON.parse(frame.body);
  if (!body || typeof body !== 'object' || !('model' in body) || body.model !== frame.model) {
    throw failure();
  }
}

function createTransport(project: string, emergencyStop: AbortSignal, peer: Peer): ProbeTransport {
  let socket: TLSSocket | undefined;
  let bridge: Duplex | undefined;
  let prepared: Readonly<ProbeFrame> | undefined;
  let staged: Buffer | undefined;
  let response: Promise<Response> | undefined;
  let state: 'idle' | 'preparing' | 'ready' | 'admitted' | 'closed' = 'idle';
  let cancel: (() => void) | undefined;

  const close = () => {
    if (state === 'closed') return;
    state = 'closed';
    staged = undefined;
    prepared = undefined;
    cancel?.();
    bridge?.destroy(failure());
    socket?.destroy();
  };

  return Object.freeze({
    project,
    emergencyStop,
    close,
    async prepare(frame: Readonly<ProbeFrame>, signal: AbortSignal) {
      if (state !== 'idle' || signal.aborted || emergencyStop.aborted) throw failure();
      state = 'preparing';
      const binding = Object.freeze({ ...frame });
      try {
        validateFrame(binding, project);
        const body = Buffer.from(binding.body, 'utf8');
        const headers = {
          Host: host,
          Authorization: binding.authorization,
          'Content-Type': contentType,
          'Content-Length': String(body.byteLength),
          Connection: 'close',
        };
        const head = [
          'POST ' + path + ' HTTP/1.1',
          ...Object.entries(headers).map(([key, value]) => key + ': ' + value),
          '',
          '',
        ].join('\r\n');
        const expected = Buffer.concat([Buffer.from(head, 'ascii'), body]);
        const abort = AbortSignal.any([signal, emergencyStop]);
        abort.addEventListener('abort', close, { once: true });
        cancel = () => abort.removeEventListener('abort', close);
        if (abort.aborted) throw failure();

        const options: ConnectionOptions & Pick<TcpNetConnectOpts, 'autoSelectFamily'> = {
          host: peer.host,
          port: peer.port,
          servername: peer.servername,
          ca: peer.ca,
          rejectUnauthorized: true,
          minVersion: 'TLSv1.2',
          ALPNProtocols: ['http/1.1'],
          autoSelectFamily: false,
        };
        const connection = connect(options);
        socket = connection;
        connection.on('error', close);
        if (peer.fragment && !connection.setMaxSendFragment(peer.fragment)) throw failure();
        let peerEnded = false;
        connection.once('close', () => {
          // Preserve an ordinary peer EOF for the HTTP parser, including truncation detection.
          if (state !== 'admitted' || !peerEnded) close();
        });
        await once(connection, 'secureConnect', { signal: abort });
        if (
          !connection.authorized ||
          connection.destroyed ||
          abort.aborted ||
          (connection.alpnProtocol && connection.alpnProtocol !== 'http/1.1')
        )
          throw failure();

        const chunks: Buffer[] = [];
        let total = 0;
        // Node's HTTP client only sees this in-memory duplex. Its writable side has no
        // reference to the TLS socket. Only initiate() is allowed to transmit the frame.
        const memory = new Duplex({
          write(chunk: Buffer, _encoding, done) {
            if (
              !Buffer.isBuffer(chunk) ||
              total + chunk.byteLength > expected.byteLength ||
              state !== 'preparing'
            )
              return done(failure());
            chunks.push(Buffer.from(chunk));
            total += chunk.byteLength;
            done();
          },
          read() {
            connection.resume();
          },
          destroy(error, done) {
            connection.destroy();
            done(error);
          },
        });
        bridge = memory;
        memory.on('error', close);
        connection.on('data', (chunk: Buffer) => {
          if (state !== 'admitted') return close();
          if (!memory.push(chunk)) connection.pause();
        });
        connection.once('end', () => {
          peerEnded = true;
          memory.push(null);
        });

        const request = stageHttpRequest({
          method: 'POST',
          path,
          // The HTTP parser uses only createConnection; its fallback address is loopback.
          host: '127.0.0.1',
          port: 1,
          headers,
          maxHeaderSize: 8192,
          createConnection: () => memory as unknown as Socket,
        });
        response = new Promise<Response>((resolve, reject) => {
          request.once('error', () => reject(failure()));
          request.once('upgrade', () => {
            reject(failure());
            close();
          });
          request.once('response', (incoming) => {
            try {
              const status = incoming.statusCode ?? 0;
              if (
                state !== 'admitted' ||
                status < 200 ||
                status > 599 ||
                (incoming.headers['content-encoding'] &&
                  incoming.headers['content-encoding'] !== 'identity')
              ) {
                throw failure();
              }
              const fields = new Headers();
              for (const name of ['content-type', 'content-length', 'x-request-id']) {
                const value = incoming.headers[name];
                if (typeof value === 'string') fields.set(name, value);
              }
              const noBody = [204, 205, 304].includes(status);
              if (noBody) incoming.resume();
              const stream = noBody
                ? null
                : (Readable.toWeb(incoming, {
                    strategy: {
                      highWaterMark: 16_384,
                      size(chunk: unknown) {
                        if (!(chunk instanceof Uint8Array)) throw failure();
                        return chunk.byteLength;
                      },
                    },
                  }) as ReadableStream<Uint8Array>);
              resolve(new Response(stream, { status, headers: fields }));
            } catch {
              reject(failure());
              close();
            }
          });
        });
        // Preparation can fail before any caller starts awaiting the response.
        void response.catch(() => undefined);
        const finished = once(request, 'finish', { signal: abort });
        request.end(body);
        await finished;
        const bytes = Buffer.concat(chunks, total);
        if (
          state !== 'preparing' ||
          abort.aborted ||
          connection.destroyed ||
          !bytes.equals(expected)
        )
          throw failure();
        prepared = binding;
        staged = bytes;
        state = 'ready';
      } catch {
        close();
        throw failure();
      }
    },

    initiate(input: string, request: RequestInit, admission: symbol): Promise<Response> {
      const headers = new Headers(request.headers);
      if (
        !consumeProbeAdmission(admission) ||
        state !== 'ready' ||
        !prepared ||
        !staged ||
        !response ||
        !socket ||
        socket.destroyed ||
        !socket.authorized ||
        !socket.writable ||
        emergencyStop.aborted ||
        !request.signal ||
        request.signal.aborted ||
        input !== prepared.endpoint ||
        request.method !== 'POST' ||
        request.redirect !== 'error' ||
        request.body !== prepared.body ||
        [...headers].length !== 2 ||
        headers.get('authorization') !== prepared.authorization ||
        headers.get('content-type') !== contentType
      ) {
        close();
        return Promise.reject(failure());
      }
      const bytes = staged;
      staged = undefined;
      prepared = undefined;
      state = 'admitted';
      const signal = request.signal;
      signal.addEventListener('abort', close, { once: true });
      const clear = cancel;
      cancel = () => {
        clear?.();
        signal.removeEventListener('abort', close);
      };
      try {
        // The only outbound application-data write. Do not await, queue or retry here.
        socket.write(bytes);
        return response;
      } catch {
        close();
        return Promise.reject(failure());
      }
    },
  });
}

/** Only for an independently authorized, isolated runner. No caller-selected destination. */
export function createOpenAiProbeHttpsTransport(
  project: string,
  stop: AbortSignal,
): ProbeTransport {
  return createTransport(project, stop, { host, port: 443, servername: host });
}

/** Local TLS fixture uses a private CA and an enforced loopback address. */
export function createLoopbackProbeHttpsTransport(
  project: string,
  stop: AbortSignal,
  port: number,
  ca: Buffer,
  fragment: 0 | 512 = 0,
): ProbeTransport {
  if (!Number.isInteger(port) || port < 1 || port > 65535 || !Buffer.isBuffer(ca)) throw failure();
  return createTransport(project, stop, {
    host: '127.0.0.1',
    port,
    servername: 'localhost',
    ca: Buffer.from(ca),
    fragment,
  });
}
