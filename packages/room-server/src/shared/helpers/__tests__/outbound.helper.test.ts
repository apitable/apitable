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

import http from 'http';
import { AddressInfo } from 'net';
import { assertOutboundUrl, isBlockedAddress, OutboundRequestBlockedError, safeFetch, safeLookup } from '../outbound.helper';

describe('outbound.helper', () => {
  afterEach(() => {
    delete process.env.OUTBOUND_REQUEST_ALLOWED_CIDRS;
  });

  it.each([
    '127.0.0.1',
    '10.0.2.144',
    '172.20.0.10',
    '192.168.1.1',
    '169.254.169.254',
    '169.254.170.23',
    '100.64.0.1',
    '0.0.0.0',
    '::1',
    '::',
    'fd00:ec2::254',
    'fe80::1',
    '::ffff:127.0.0.1',
    '::ffff:a9fe:a9fe',
    '[::ffff:169.254.169.254]',
    'not-an-ip',
  ])('blocks %s', (ip) => {
    expect(isBlockedAddress(ip)).toBe(true);
  });

  it.each(['8.8.8.8', '1.1.1.1', '172.67.74.152', '2606:4700::6810:84e5'])('allows %s', (ip) => {
    expect(isBlockedAddress(ip)).toBe(false);
  });

  it('honors OUTBOUND_REQUEST_ALLOWED_CIDRS', () => {
    process.env.OUTBOUND_REQUEST_ALLOWED_CIDRS = '10.1.0.0/16, 192.168.1.10';
    expect(isBlockedAddress('10.1.2.3')).toBe(false);
    expect(isBlockedAddress('192.168.1.10')).toBe(false);
    expect(isBlockedAddress('192.168.1.11')).toBe(true);
    expect(isBlockedAddress('169.254.169.254')).toBe(true);
  });

  it.each([
    'http://169.254.169.254/latest/meta-data/',
    'http://[::1]:3333/',
    'http://[::ffff:7f00:1]/',
    'file:///etc/passwd',
    'gopher://127.0.0.1:6379/',
    'not a url',
  ])('assertOutboundUrl rejects %s', (url) => {
    expect(() => assertOutboundUrl(url)).toThrow(OutboundRequestBlockedError);
  });

  it('assertOutboundUrl accepts public URLs', () => {
    expect(assertOutboundUrl('https://hooks.slack.com/services/x').hostname).toBe('hooks.slack.com');
  });

  it('safeLookup rejects hostnames that resolve to internal addresses', (done) => {
    safeLookup('localhost', {}, (err) => {
      expect(err).toBeInstanceOf(OutboundRequestBlockedError);
      done();
    });
  });

  describe('safeFetch against a local server', () => {
    let server: http.Server;
    let port: number;

    beforeAll((done) => {
      server = http.createServer((req, res) => {
        if (req.url === '/redirect') {
          res.writeHead(302, { location: 'http://169.254.169.254/latest/meta-data/' });
          res.end();
          return;
        }
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end('{"ok":true}');
      });
      server.listen(0, '127.0.0.1', () => {
        port = (server.address() as AddressInfo).port;
        done();
      });
    });

    afterAll((done) => {
      server.close(() => done());
    });

    it('blocks loopback IP literal', async () => {
      await expect(safeFetch(`http://127.0.0.1:${port}/`)).rejects.toThrow(/not allowed/);
    });

    it('blocks hostname resolving to loopback', async () => {
      await expect(safeFetch(`http://localhost:${port}/`)).rejects.toThrow(/not allowed/);
    });

    it('blocks redirects to metadata address', async () => {
      process.env.OUTBOUND_REQUEST_ALLOWED_CIDRS = '127.0.0.1/32';
      await expect(safeFetch(`http://127.0.0.1:${port}/redirect`)).rejects.toThrow(/not allowed/);
    });

    it('works when the target is allow-listed', async () => {
      process.env.OUTBOUND_REQUEST_ALLOWED_CIDRS = '127.0.0.1/32';
      const res = await safeFetch(`http://127.0.0.1:${port}/`);
      expect(await res.json()).toEqual({ ok: true });
    });
  });
});
