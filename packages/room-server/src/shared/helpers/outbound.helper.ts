/**
 * APITable <https://github.com/apitable/apitable>
 * Copyright (C) 2022 APITable Ltd. <https://apitable.com>
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU Affero General Public License for more details.
 *
 * You should have received a copy of the GNU Affero General Public License
 * along with this program.  If not, see <http://www.gnu.org/licenses/>.
 */

/**
 * Guard for server-side requests to user-supplied URLs (automation webhooks, attachment HEAD, etc.).
 *
 * Requests to loopback, private, link-local (cloud metadata), CGNAT and other non-public addresses are rejected.
 * The check runs on the resolved IP inside the socket's DNS lookup, so DNS rebinding and redirects to
 * internal hosts are covered as well.
 *
 * Private deployments that need to call internal hosts can allow specific ranges with
 * OUTBOUND_REQUEST_ALLOWED_CIDRS, e.g. "10.1.0.0/16,192.168.1.10/32".
 */

import dns, { LookupAddress, LookupOptions } from 'dns';
import http from 'http';
import https from 'https';
import net from 'net';
import fetch, { RequestInit, Response } from 'node-fetch';

export class OutboundRequestBlockedError extends Error {
  readonly code = 'OUTBOUND_REQUEST_BLOCKED';

  constructor(target: string) {
    super(`request to ${target} is not allowed`);
    this.name = 'OutboundRequestBlockedError';
  }
}

const BLOCKED_V4: [string, number][] = [
  ['0.0.0.0', 8], // "this" network
  ['10.0.0.0', 8], // private
  ['100.64.0.0', 10], // CGNAT
  ['127.0.0.0', 8], // loopback
  ['169.254.0.0', 16], // link-local, cloud metadata (169.254.169.254, 169.254.170.x)
  ['172.16.0.0', 12], // private
  ['192.0.0.0', 24], // IETF protocol assignments
  ['192.0.2.0', 24], // TEST-NET-1
  ['192.168.0.0', 16], // private
  ['198.18.0.0', 15], // benchmarking
  ['198.51.100.0', 24], // TEST-NET-2
  ['203.0.113.0', 24], // TEST-NET-3
  ['224.0.0.0', 4], // multicast
  ['240.0.0.0', 4], // reserved, broadcast
];

const BLOCKED_V6: [string, number][] = [
  ['::', 128], // unspecified
  ['::1', 128], // loopback
  ['64:ff9b::', 96], // NAT64, can embed any IPv4
  ['100::', 64], // discard
  ['2001:db8::', 32], // documentation
  ['fc00::', 7], // unique local (incl. fd00:ec2::254 AWS IMDS IPv6)
  ['fe80::', 10], // link-local
  ['ff00::', 8], // multicast
];

interface ICidr {
  bytes: number[];
  prefix: number;
}

/** Parses an IPv4 / IPv6 literal into bytes (4 or 16). Returns undefined for invalid input. */
function ipToBytes(ip: string): number[] | undefined {
  const family = net.isIP(ip);
  if (family === 4) {
    return ip.split('.').map(Number);
  }
  if (family !== 6) {
    return undefined;
  }
  let addr = ip.toLowerCase();
  // trailing dotted IPv4, e.g. ::ffff:1.2.3.4
  const v4 = /(\d+\.\d+\.\d+\.\d+)$/.exec(addr);
  if (v4) {
    const b = v4[1]!.split('.').map(Number);
    addr = addr.slice(0, -v4[1]!.length) + ((b[0]! << 8) | b[1]!).toString(16) + ':' + ((b[2]! << 8) | b[3]!).toString(16);
  }
  const [head, tail] = addr.split('::') as [string, string | undefined];
  const h = head ? head.split(':') : [];
  const t = tail ? tail.split(':') : [];
  const groups = tail === undefined ? h : [...h, ...Array(8 - h.length - t.length).fill('0'), ...t];
  const bytes: number[] = [];
  for (const g of groups) {
    const n = parseInt(g, 16);
    bytes.push(n >> 8, n & 0xff);
  }
  return bytes.length === 16 ? bytes : undefined;
}

function parseCidr(cidr: string): ICidr | undefined {
  const [ip, prefixStr] = cidr.trim().split('/');
  const bytes = ip ? ipToBytes(ip) : undefined;
  if (!bytes) {
    return undefined;
  }
  const max = bytes.length * 8;
  const prefix = prefixStr === undefined || prefixStr === '' ? max : Number(prefixStr);
  if (!Number.isInteger(prefix) || prefix < 0 || prefix > max) {
    return undefined;
  }
  return { bytes, prefix };
}

function inCidr(bytes: number[], cidr: ICidr): boolean {
  if (bytes.length !== cidr.bytes.length) {
    return false;
  }
  let bits = cidr.prefix;
  for (let i = 0; i < bytes.length && bits > 0; i++, bits -= 8) {
    const mask = bits >= 8 ? 0xff : (0xff << (8 - bits)) & 0xff;
    if ((bytes[i]! & mask) !== (cidr.bytes[i]! & mask)) {
      return false;
    }
  }
  return true;
}

const blockList: ICidr[] = [...BLOCKED_V4, ...BLOCKED_V6].map(([ip, prefix]) => parseCidr(`${ip}/${prefix}`)!);

let allowList: ICidr[] = [];
let allowListSource: string | undefined;

function getAllowList(): ICidr[] {
  const source = process.env.OUTBOUND_REQUEST_ALLOWED_CIDRS?.trim() || '';
  if (source !== allowListSource) {
    allowListSource = source;
    allowList = source
      .split(',')
      .map(parseCidr)
      .filter((c): c is ICidr => !!c);
  }
  return allowList;
}

/**
 * IPv4-mapped / IPv4-compatible IPv6 (::ffff:a.b.c.d, ::ffff:7f00:1) -> IPv4, so they hit the IPv4 rules.
 */
function toIPv4IfMapped(ip: string): string | undefined {
  const lower = ip.toLowerCase();
  const dotted = /^::(ffff:(0:)?)?(\d+\.\d+\.\d+\.\d+)$/.exec(lower);
  if (dotted) {
    return dotted[3];
  }
  const hex = /^::(ffff:(0:)?)?([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(lower);
  if (hex) {
    const hi = parseInt(hex[3]!, 16);
    const lo = parseInt(hex[4]!, 16);
    return [hi >> 8, hi & 0xff, lo >> 8, lo & 0xff].join('.');
  }
  return undefined;
}

/**
 * Returns true if the IP must not be the target of a user-controlled request.
 * Anything that is not a valid IP is treated as blocked.
 */
export function isBlockedAddress(address: string): boolean {
  const ip = address.replace(/^\[|\]$/g, '').split('%')[0]!;
  const family = net.isIP(ip);
  if (!family) {
    return true;
  }
  const target = (family === 6 ? toIPv4IfMapped(ip) : undefined) ?? ip;
  const bytes = ipToBytes(target);
  if (!bytes) {
    return true;
  }
  if (getAllowList().some((c) => inCidr(bytes, c))) {
    return false;
  }
  return blockList.some((c) => inCidr(bytes, c));
}

type LookupCallback = (err: NodeJS.ErrnoException | null, address: string | LookupAddress[], family?: number) => void;

/**
 * dns.lookup replacement used by the outbound agents. Resolves the host and rejects if any resolved address is blocked.
 */
export function safeLookup(hostname: string, options: LookupOptions | number | LookupCallback, callback?: LookupCallback): void {
  const cb = (typeof options === 'function' ? options : callback) as LookupCallback;
  const opts: LookupOptions = typeof options === 'function' ? {} : typeof options === 'number' ? { family: options } : options || {};
  dns.lookup(hostname, { ...opts, all: true }, (err, addresses) => {
    if (err) {
      return cb(err, opts.all ? [] : '', undefined);
    }
    const list = addresses as LookupAddress[];
    if (!list.length || list.some((a) => isBlockedAddress(a.address))) {
      return cb(new OutboundRequestBlockedError(hostname), opts.all ? [] : '', undefined);
    }
    if (opts.all) {
      return cb(null, list);
    }
    return cb(null, list[0]!.address, list[0]!.family);
  });
}

/**
 * Validates scheme and, for IP-literal hosts (which skip DNS lookup), the address itself.
 */
export function assertOutboundUrl(url: string | URL): URL {
  let parsed: URL;
  try {
    parsed = typeof url === 'string' ? new URL(url) : url;
  } catch {
    throw new OutboundRequestBlockedError(String(url));
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new OutboundRequestBlockedError(parsed.protocol);
  }
  const host = parsed.hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(host) && isBlockedAddress(host)) {
    throw new OutboundRequestBlockedError(host);
  }
  return parsed;
}

// `lookup` is passed through to net.connect / tls.connect (missing from the pinned @types/node).
const httpAgent = new http.Agent({ lookup: safeLookup } as http.AgentOptions);
const httpsAgent = new https.Agent({ lookup: safeLookup } as https.AgentOptions);
// Keeps the existing webhook behavior of not verifying certificates.
const insecureHttpsAgent = new https.Agent({ lookup: safeLookup, rejectUnauthorized: false } as https.AgentOptions);

export interface ISafeFetchOptions extends Omit<RequestInit, 'agent'> {
  /** Skip TLS certificate verification (legacy webhook behavior). */
  insecureTls?: boolean;
}

/**
 * node-fetch with SSRF protection. node-fetch calls the agent function for the initial URL and for every
 * redirect, so each hop is validated.
 */
export function safeFetch(url: string, init: ISafeFetchOptions = {}): Promise<Response> {
  const { insecureTls, ...rest } = init;
  const agent = (parsedURL: URL) => {
    assertOutboundUrl(parsedURL.href);
    if (parsedURL.protocol === 'https:') {
      return insecureTls ? insecureHttpsAgent : httpsAgent;
    }
    return httpAgent;
  };
  try {
    assertOutboundUrl(url);
  } catch (e) {
    return Promise.reject(e);
  }
  return fetch(url, { ...rest, agent: agent as any });
}
