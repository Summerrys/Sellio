// A small SMTP client: one message, one connection, over TLS from the start (port 465:
// Supabase's edge functions can't reach ports 25 and 587). Signs in with AUTH PLAIN (or LOGIN),
// gives the message to every address in the envelope and quits. The envelope's first address is
// the person the message is for: if the server refuses it, nothing is sent (not even the hidden
// copy). The others (the hidden copy) are sent to when the server takes them.

export type SmtpOptions = {
  host: string;
  port: number;
  user: string;
  password: string;
  helo?: string;
  timeoutMs?: number;
  connect?: (host: string, port: number) => Promise<Deno.Conn>;
};

export type SmtpResult = {
  accepted: string[];
  rejected: { address: string; reply: string }[];
  reply: string; // the server's answer to the message
};

// code: the server's reply code, if it answered. 5xx is permanent: trying again won't help.
export class SmtpError extends Error {
  constructor(message: string, readonly code: number | null = null) {
    super(message);
    this.name = 'SmtpError';
  }
  get permanent(): boolean {
    return this.code !== null && this.code >= 500;
  }
}

type Reply = { code: number; lines: string[]; text: string };

const CRLF = '\r\n';
const encoder = new TextEncoder();
const base64 = (text: string) => {
  const bytes = encoder.encode(text);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
};

// A promise that gives up after ms; what it was waiting for is left to fail quietly.
function within<T>(promise: Promise<T>, ms: number, what: string): Promise<T> {
  let timer: number | undefined;
  promise.catch(() => {});
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new SmtpError(`${what}: no answer in ${Math.round(ms / 1000)} s`)), ms);
  });
  return Promise.race([promise, late]).finally(() => clearTimeout(timer));
}

class Session {
  #buffer = '';
  #decoder = new TextDecoder();

  constructor(private conn: Deno.Conn, private timeoutMs: number) {}

  async #line(): Promise<string> {
    while (true) {
      const end = this.#buffer.indexOf(CRLF);
      if (end >= 0) {
        const line = this.#buffer.slice(0, end);
        this.#buffer = this.#buffer.slice(end + 2);
        return line;
      }
      const chunk = new Uint8Array(4096);
      const read = await within(this.conn.read(chunk), this.timeoutMs, 'the mail server');
      if (read === null) throw new SmtpError('the mail server closed the connection');
      this.#buffer += this.#decoder.decode(chunk.subarray(0, read), { stream: true });
    }
  }

  // One reply: "250-..." lines go on, "250 ..." (or a bare "250") ends it.
  async reply(): Promise<Reply> {
    const lines: string[] = [];
    while (true) {
      const line = await this.#line();
      const match = /^(\d{3})([ -]|$)/.exec(line);
      if (!match) throw new SmtpError(`the mail server said something unexpected: ${line.slice(0, 120)}`);
      lines.push(line);
      if (match[2] !== '-') return { code: Number(match[1]), lines, text: lines.join(' ') };
    }
  }

  async write(text: string): Promise<void> {
    const bytes = encoder.encode(text);
    let written = 0;
    while (written < bytes.length) {
      written += await within(this.conn.write(bytes.subarray(written)), this.timeoutMs, 'the mail server');
    }
  }

  async send(line: string): Promise<Reply> {
    await this.write(line + CRLF);
    return await this.reply();
  }

  // label: what to call the step in an error (never the line itself when it holds the password).
  async expect(line: string | null, codes: number[], label: string): Promise<Reply> {
    const reply = line === null ? await this.reply() : await this.send(line);
    if (!codes.includes(reply.code)) throw new SmtpError(`${label}: ${reply.text}`, reply.code);
    return reply;
  }
}

// Lines that start with a dot get another (RFC 5321 4.5.2); the message ends with CRLF.CRLF.
export function dataBlock(message: string): string {
  const body = message.endsWith(CRLF) ? message : message + CRLF;
  return (body.startsWith('.') ? '.' : '') + body.replace(/\r\n\./g, '\r\n..') + '.' + CRLF;
}

export async function sendMail(
  options: SmtpOptions,
  envelope: { from: string; to: string[] },
  message: string,
): Promise<SmtpResult> {
  const timeout = options.timeoutMs ?? 20_000;
  const connect = options.connect ?? ((hostname: string, port: number) => Deno.connectTls({ hostname, port }));
  const opening = connect(options.host, options.port);
  let conn: Deno.Conn;
  try {
    conn = await within(opening, timeout, `connecting to ${options.host}:${options.port}`);
  } catch (error) {
    opening.then((late) => { try { late.close(); } catch { /* closed */ } }, () => {});
    throw error instanceof SmtpError ? error : new SmtpError(`could not connect to ${options.host}:${options.port}: ${error}`);
  }
  const session = new Session(conn, timeout);
  try {
    await session.expect(null, [220], 'greeting');
    const hello = await session.expect(`EHLO ${options.helo ?? 'apptelier.sg'}`, [250], 'EHLO');
    const auth = hello.lines.slice(1).map((line) => line.slice(4).toUpperCase()).find((line) => line.startsWith('AUTH')) ?? '';
    if (/\bPLAIN\b/.test(auth)) {
      await session.expect(`AUTH PLAIN ${base64(`\u0000${options.user}\u0000${options.password}`)}`, [235], 'signing in');
    } else if (/\bLOGIN\b/.test(auth)) {
      await session.expect('AUTH LOGIN', [334], 'signing in');
      await session.expect(base64(options.user), [334], 'signing in');
      await session.expect(base64(options.password), [235], 'signing in');
    } else {
      throw new SmtpError('the mail server offers no way to sign in');
    }
    await session.expect(`MAIL FROM:<${envelope.from}>`, [250], 'MAIL FROM');
    const accepted: string[] = [];
    const rejected: { address: string; reply: string }[] = [];
    for (const [n, address] of envelope.to.entries()) {
      const reply = await session.send(`RCPT TO:<${address}>`);
      if (reply.code === 250 || reply.code === 251) {
        accepted.push(address);
      } else if (n === 0) {
        // The person it's for: nothing goes out without them.
        await session.send('RSET').catch(() => {});
        throw new SmtpError(`the mail server refused the address: ${reply.text}`, reply.code);
      } else {
        rejected.push({ address, reply: reply.text });
      }
    }
    await session.expect('DATA', [354], 'DATA');
    await session.write(dataBlock(message));
    const done = await session.expect(null, [250], 'the message');
    await session.send('QUIT').catch(() => {});
    return { accepted, rejected, reply: done.text };
  } finally {
    try { conn.close(); } catch { /* closed already */ }
  }
}
