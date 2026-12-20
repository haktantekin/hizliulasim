// Run with node scripts/build-analytics-networks.mjs. Only provider lists
// are downloaded. No client addresses are ever sent to these services.
import { rename, writeFile } from 'node:fs/promises';
import { addressKey } from '../src/app/api/analytics/traffic-check/ip.mjs';

async function load(url, csv = false) {
  const response = await fetch(url, { signal: AbortSignal.timeout(10000) });
  if (!response.ok) throw new Error(url + ' HTTP ' + response.status);
  return csv ? response.text() : response.json();
}

const feeds = {
  async ec2() {
    const { prefixes, ipv6_prefixes } = await load('https://ip-ranges.amazonaws.com/ip-ranges.json');
    return [...prefixes, ...ipv6_prefixes].filter(row => row.service === 'EC2').map(row => row.ip_prefix || row.ipv6_prefix);
  },
  async gcp() {
    const { prefixes } = await load('https://www.gstatic.com/ipranges/cloud.json');
    return prefixes.map(row => row.ipv4Prefix || row.ipv6Prefix);
  },
  async digitalocean() {
    const csv = await load('https://digitalocean.com/geo/google.csv', true);
    return csv.trim().split(/\r?\n/).map(row => row.split(',')[0]);
  },
  async oracle() {
    const { regions } = await load('https://docs.oracle.com/en-us/iaas/tools/public_ip_ranges.json');
    return regions.flatMap(region => region.cidrs.map(row => row.cidr));
  },
};

// RIPEstat also lists withdrawn routes. Only use prefixes still announced
// at the end of the observation window, with a minimum visibility of 10 peers.
for (const [name, asn] of Object.entries({ alibaba: 45102, tencent: 132203, hetzner: 24940, ovh: 16276 })) {
  feeds[name] = async () => {
    const { data } = await load('https://stat.ripe.net/data/announced-prefixes/data.json?resource=AS' + asn + '&min_peers_seeing=10');
    return data.prefixes.filter(row => row.timelines.some(t => t.endtime === data.query_endtime)).map(row => row.prefix);
  };
}

function intervals(cidrs) {
  const ranges = cidrs.map(cidr => {
    const [ip, bits, ...rest] = cidr.split('/');
    const key = addressKey(ip);
    const width = key?.length * 4;
    if (!key || rest.length || !/^\d+$/.test(bits) || +bits > width || +bits < (width === 32 ? 8 : 16)) {
      throw new Error('Invalid provider prefix ' + cidr);
    }
    const start = BigInt('0x' + key);
    const size = 1n << BigInt(width - bits);
    if (start % size) throw new Error('Not a network ' + cidr);
    return [start, start + size - 1n];
  });
  ranges.sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
  const merged = [];
  for (const [a, b] of ranges) {
    const last = merged.at(-1);
    if (!last || a > last[1] + 1n) merged.push([a, b]);
    else if (b > last[1]) last[1] = b;
  }
  const digits = cidrs[0].includes(':') ? 32 : 8;
  return merged.map(pair => pair.map(x => x.toString(16).padStart(digits, '0')).join(''));
}

const sets = await Promise.all(Object.entries(feeds).map(async ([name, read]) => {
  const list = await read();
  if (list.length < 10 || list.length > 50000) throw new Error('Incomplete feed ' + name);
  console.log(name, list.length);
  return list;
}));
const all = sets.flat();
const ipv4 = intervals(all.filter(s => !s.includes(':')));
const ipv6 = intervals(all.filter(s => s.includes(':')));
if (ipv4.length < 500 || ipv6.length < 100) throw new Error('Incomplete network list');
const out = new URL('../src/app/api/analytics/traffic-check/networks.json', import.meta.url);
const tmp = new URL(out.href + '.tmp');
await writeFile(tmp, JSON.stringify({ ipv4, ipv6 }, null, 1) + '\n');
await rename(tmp, out);
console.log('Analytics hosting ranges', ipv4.length, ipv6.length);
