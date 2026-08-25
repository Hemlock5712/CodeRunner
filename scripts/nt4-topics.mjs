/**
 * Lists every NetworkTables topic a running robot program publishes.
 *
 * This exists to answer one question with data instead of inspection: when a
 * student runs a lesson module, what does the embedded AdvantageScope actually
 * have to show them? AdvantageScope reads NT4, so the topic list is the
 * telemetry, and an almost-empty list means an almost-empty dashboard no
 * matter how well the simulation is wired.
 *
 *   node scripts/nt4-topics.mjs [host] [port] [seconds]
 *
 * Exits 0 having printed one topic per line, sorted. Exits 1 if the socket
 * never opens, which is a different failure from "opened and published
 * nothing" and must not be confused with it.
 *
 * Uses the global WebSocket in Node 22+, so it has no dependencies. NT4
 * announces topics unprompted once subscribed, so a prefix subscription on ""
 * with `topicsonly` is the whole protocol surface needed here.
 */

const host = process.argv[2] ?? "127.0.0.1";
const port = Number(process.argv[3] ?? 5810);
const seconds = Number(process.argv[4] ?? 8);

// 4.1 first: a 4.1 server accepts both, a 4.0 server only the second, and the
// browser-style client picks the first the server agrees to.
const SUBPROTOCOLS = [
  "v4.1.networktables.first.wpi.edu",
  "networktables.first.wpi.edu",
];

const topics = new Map();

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
          options: { topicsonly: true, prefix: true },
        },
      },
    ]),
  );
});

socket.addEventListener("message", (event) => {
  // Value updates arrive as MessagePack binary frames. Topic announcements are
  // always text, and announcements are all this needs.
  if (typeof event.data !== "string") return;
  let messages;
  try {
    messages = JSON.parse(event.data);
  } catch {
    return;
  }
  for (const message of messages) {
    if (message.method === "announce") {
      topics.set(message.params.name, message.params.type);
    } else if (message.method === "unannounce") {
      topics.delete(message.params.name);
    }
  }
});

socket.addEventListener("error", () => {
  /* Reported by the timeout below; an error event carries no useful detail. */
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
    console.log(`${name}\t${topics.get(name)}`);
  }
  console.error(`nt4-topics: ${topics.size} topic(s) in ${seconds}s`);
  process.exit(0);
}, seconds * 1000);
