/**
 * Lists the NetworkTables topics a running robot program publishes, and
 * optionally what they are worth.
 *
 * This exists to answer one question with data instead of inspection: when a
 * student runs a lesson module, what does the embedded AdvantageScope actually
 * have to show them? AdvantageScope reads NT4, so the topic list is the
 * telemetry, and an almost-empty list means an almost-empty dashboard no
 * matter how well the simulation is wired.
 *
 *   node scripts/nt4-topics.mjs [host] [port] [seconds] [--values]
 *
 * Prints one topic per line, sorted, as `name<TAB>type`. With `--values`,
 * appends `<TAB>first<TAB>last` for numeric topics, which is what separates
 * "telemetry exists" from "telemetry moves": a mechanism with no simulation
 * model reports the same number forever.
 *
 * Exits 0 having printed. Exits 1 if the socket never opens, which is a
 * different failure from "opened and published nothing" and must not be
 * confused with it.
 *
 * Uses the global WebSocket in Node 22+, so it has no dependencies.
 */

const args = process.argv.slice(2);
const flags = new Set(args.filter((a) => a.startsWith("--")));
const positional = args.filter((a) => !a.startsWith("--"));

const host = positional[0] ?? "127.0.0.1";
const port = Number(positional[1] ?? 5810);
const seconds = Number(positional[2] ?? 8);
const withValues = flags.has("--values");

// 4.1 first: a 4.1 server accepts both, a 4.0 server only the second.
const SUBPROTOCOLS = [
  "v4.1.networktables.first.wpi.edu",
  "networktables.first.wpi.edu",
];

/**
 * Just enough MessagePack to read NT4 value frames.
 *
 * A binary frame is a stream of 4-element arrays: [topicId, timestamp,
 * typeId, value]. Only the shapes NT4 actually emits are handled; anything
 * else returns undefined rather than guessing, because a silently wrong
 * decode would be reported as a wrong sensor reading.
 */
function decodeMsgpack(view, state) {
  const byte = view.getUint8(state.i++);

  if (byte <= 0x7f) return byte; // positive fixint
  if (byte >= 0xe0) return byte - 256; // negative fixint

  if (byte >= 0x90 && byte <= 0x9f) {
    // fixarray
    const out = [];
    for (let n = byte & 0x0f; n > 0; n--) out.push(decodeMsgpack(view, state));
    return out;
  }
  if (byte >= 0x80 && byte <= 0x8f) {
    // fixmap
    const out = {};
    for (let n = byte & 0x0f; n > 0; n--) {
      const k = decodeMsgpack(view, state);
      out[k] = decodeMsgpack(view, state);
    }
    return out;
  }
  if (byte >= 0xa0 && byte <= 0xbf) {
    // fixstr
    const len = byte & 0x1f;
    const s = new TextDecoder().decode(
      new Uint8Array(view.buffer, view.byteOffset + state.i, len),
    );
    state.i += len;
    return s;
  }

  switch (byte) {
    case 0xc0:
      return null;
    case 0xc2:
      return false;
    case 0xc3:
      return true;
    case 0xca: {
      const v = view.getFloat32(state.i);
      state.i += 4;
      return v;
    }
    case 0xcb: {
      const v = view.getFloat64(state.i);
      state.i += 8;
      return v;
    }
    case 0xcc:
      return view.getUint8(state.i++);
    case 0xcd: {
      const v = view.getUint16(state.i);
      state.i += 2;
      return v;
    }
    case 0xce: {
      const v = view.getUint32(state.i);
      state.i += 4;
      return v;
    }
    case 0xcf: {
      const v = Number(view.getBigUint64(state.i));
      state.i += 8;
      return v;
    }
    case 0xd0:
      return view.getInt8(state.i++);
    case 0xd1: {
      const v = view.getInt16(state.i);
      state.i += 2;
      return v;
    }
    case 0xd2: {
      const v = view.getInt32(state.i);
      state.i += 4;
      return v;
    }
    case 0xd3: {
      const v = Number(view.getBigInt64(state.i));
      state.i += 8;
      return v;
    }
    // Strings and binary blobs have to be *skipped correctly*, not just
    // recognised. NT4 sends struct-typed topics such as /FMSInfo/ControlWord
    // as a bin blob in the same message as everything else, and a decoder that
    // gives up there loses every frame after it in that message. That is how
    // an earlier version of this script reported values for the int topics and
    // nothing at all for the doubles.
    case 0xd9:
    case 0xc4: {
      const len = view.getUint8(state.i);
      state.i += 1;
      return skip(view, state, len, byte === 0xd9);
    }
    case 0xda:
    case 0xc5: {
      const len = view.getUint16(state.i);
      state.i += 2;
      return skip(view, state, len, byte === 0xda);
    }
    case 0xdb:
    case 0xc6: {
      const len = view.getUint32(state.i);
      state.i += 4;
      return skip(view, state, len, byte === 0xdb);
    }
    case 0xdc: {
      const n = view.getUint16(state.i);
      state.i += 2;
      const out = [];
      for (let k = 0; k < n; k++) out.push(decodeMsgpack(view, state));
      return out;
    }
    case 0xdd: {
      const n = view.getUint32(state.i);
      state.i += 4;
      const out = [];
      for (let k = 0; k < n; k++) out.push(decodeMsgpack(view, state));
      return out;
    }
    default:
      // Genuinely unknown. The stream cannot be resynchronised mid-message, so
      // abandon the rest of it rather than misread a sensor value.
      state.failed = true;
      return undefined;
  }
}

/** Consume `len` bytes, returning them as text when the type says so. */
function skip(view, state, len, asText) {
  const bytes = new Uint8Array(view.buffer, view.byteOffset + state.i, len);
  state.i += len;
  return asText ? new TextDecoder().decode(bytes) : null;
}

const topics = new Map(); // name -> type
const idToName = new Map();
const samples = new Map(); // name -> { first, last }

const socket = new WebSocket(`ws://${host}:${port}/nt/nt4-topics`, SUBPROTOCOLS);
socket.binaryType = "arraybuffer";

let opened = false;

socket.addEventListener("open", () => {
  opened = true;
  socket.send(
    JSON.stringify([
      {
        method: "subscribe",
        params: {
          topics: [""],
          subuid: 1,
          options: { topicsonly: !withValues, prefix: true },
        },
      },
    ]),
  );
});

socket.addEventListener("message", (event) => {
  if (typeof event.data === "string") {
    let messages;
    try {
      messages = JSON.parse(event.data);
    } catch {
      return;
    }
    for (const message of messages) {
      if (message.method === "announce") {
        topics.set(message.params.name, message.params.type);
        idToName.set(message.params.id, message.params.name);
      } else if (message.method === "unannounce") {
        topics.delete(message.params.name);
      }
    }
    return;
  }

  if (!withValues) return;
  const view = new DataView(event.data);
  const state = { i: 0, failed: false };
  while (state.i < view.byteLength && !state.failed) {
    const frame = decodeMsgpack(view, state);
    if (!Array.isArray(frame) || frame.length !== 4) break;
    const [id, , , value] = frame;
    const name = idToName.get(id);
    if (name === undefined || typeof value !== "number") continue;
    const seen = samples.get(name);
    if (seen) seen.last = value;
    else samples.set(name, { first: value, last: value });
  }
});

socket.addEventListener("error", () => {
  /* Reported by the timeout below; the event carries no useful detail. */
});

setTimeout(() => {
  try {
    socket.close();
  } catch {
    /* already closed */
  }

  if (!opened) {
    console.error(`nt4-topics: never connected to ws://${host}:${port}`);
    process.exit(1);
  }

  for (const name of [...topics.keys()].sort()) {
    const row = [name, topics.get(name)];
    if (withValues) {
      const seen = samples.get(name);
      if (seen) row.push(seen.first.toFixed(3), seen.last.toFixed(3));
    }
    console.log(row.join("\t"));
  }
  console.error(`nt4-topics: ${topics.size} topic(s) in ${seconds}s`);
  process.exit(0);
}, seconds * 1000);
