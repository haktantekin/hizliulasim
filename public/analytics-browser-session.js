// The ID and order exist only while the browser keeps this shared worker alive.
const visitorId = crypto.randomUUID();
let sequence = 0;

self.addEventListener('connect', ({ ports: [connection] }) => {
  connection.addEventListener('message', ({ data, ports: [reply] }) => {
    if (data !== 'page' || !reply) return;
    reply.postMessage({ id: visitorId, sequence: ++sequence });
    reply.close();
  });
  connection.start();
});
