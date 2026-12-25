/*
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

package com.apitable.shared.util;

import cn.hutool.core.util.StrUtil;
import java.io.IOException;
import java.net.HttpURLConnection;
import java.net.Inet4Address;
import java.net.Inet6Address;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.URL;
import java.net.UnknownHostException;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import okhttp3.Connection;
import okhttp3.Interceptor;

/**
 * Guard for server-side requests to user-supplied URLs (SSRF).
 *
 * <p>Rejects loopback, private, link-local (cloud metadata), CGNAT and other non-public
 * addresses. Private deployments that need internal targets can allow ranges with the
 * {@code OUTBOUND_REQUEST_ALLOWED_CIDRS} environment variable, e.g.
 * {@code "10.1.0.0/16,192.168.1.10/32"}.</p>
 */
public final class OutboundUrlValidator {

    /**
     * Environment variable with comma separated CIDRs that are allowed even if internal.
     */
    public static final String ALLOWED_CIDRS_ENV = "OUTBOUND_REQUEST_ALLOWED_CIDRS";

    private static final int MAX_REDIRECTS = 5;

    private static final int TIMEOUT_MILLIS = 10_000;

    private static final List<Cidr> BLOCKED = parseAll(Arrays.asList(
        "0.0.0.0/8", "10.0.0.0/8", "100.64.0.0/10", "127.0.0.0/8", "169.254.0.0/16",
        "172.16.0.0/12", "192.0.0.0/24", "192.0.2.0/24", "192.168.0.0/16", "198.18.0.0/15",
        "198.51.100.0/24", "203.0.113.0/24", "224.0.0.0/4", "240.0.0.0/4",
        "::/128", "::1/128", "64:ff9b::/96", "100::/64", "2001:db8::/32", "fc00::/7",
        "fe80::/10", "ff00::/8"));

    /**
     * OkHttp network interceptor that checks the address the connection is actually made to.
     * It runs for every hop (redirects included) and also covers IP-literal hosts and DNS
     * rebinding, because it inspects the connected socket rather than a separate lookup.
     */
    public static final Interceptor NETWORK_GUARD = chain -> {
        Connection connection = chain.connection();
        if (connection != null) {
            InetSocketAddress socketAddress = connection.route().socketAddress();
            InetAddress address = socketAddress.getAddress();
            if (address == null || isBlockedAddress(address)) {
                throw new IOException("request to " + socketAddress + " is not allowed");
            }
        }
        return chain.proceed(chain.request());
    };

    private OutboundUrlValidator() {
    }

    /**
     * Whether the address must not be the target of a user-controlled request.
     *
     * @param address resolved address
     * @return true if blocked
     */
    public static boolean isBlockedAddress(InetAddress address) {
        byte[] bytes = toIpv4IfMapped(address.getAddress());
        for (Cidr cidr : allowed()) {
            if (cidr.contains(bytes)) {
                return false;
            }
        }
        for (Cidr cidr : BLOCKED) {
            if (cidr.contains(bytes)) {
                return true;
            }
        }
        return false;
    }

    /**
     * Check scheme and every resolved address of the URL host.
     *
     * @param url target url
     * @throws IOException if the url is not allowed or cannot be resolved
     */
    public static void assertAllowed(URL url) throws IOException {
        String protocol = url.getProtocol();
        if (!"http".equalsIgnoreCase(protocol) && !"https".equalsIgnoreCase(protocol)) {
            throw new IOException("protocol " + protocol + " is not allowed");
        }
        String host = StrUtil.strip(url.getHost(), "[", "]");
        if (StrUtil.isBlank(host)) {
            throw new IOException("url host is empty");
        }
        InetAddress[] addresses = InetAddress.getAllByName(host);
        for (InetAddress address : addresses) {
            if (isBlockedAddress(address)) {
                throw new IOException("request to " + host + " is not allowed");
            }
        }
    }

    /**
     * Open a GET connection to a user-supplied URL, validating the target and every redirect.
     *
     * @param url target url
     * @return connected HttpURLConnection with a 2xx/4xx/5xx (non-redirect) response
     * @throws IOException if the url or a redirect target is not allowed
     */
    public static HttpURLConnection openConnection(URL url) throws IOException {
        URL current = url;
        for (int i = 0; i <= MAX_REDIRECTS; i++) {
            assertAllowed(current);
            HttpURLConnection connection = (HttpURLConnection) current.openConnection();
            connection.setInstanceFollowRedirects(false);
            connection.setConnectTimeout(TIMEOUT_MILLIS);
            connection.setReadTimeout(TIMEOUT_MILLIS);
            int status = connection.getResponseCode();
            if (status < 300 || status >= 400) {
                return connection;
            }
            String location = connection.getHeaderField("Location");
            connection.disconnect();
            if (StrUtil.isBlank(location)) {
                throw new IOException("redirect without location");
            }
            current = new URL(current, location);
        }
        throw new IOException("too many redirects");
    }

    private static byte[] toIpv4IfMapped(byte[] bytes) {
        if (bytes.length != 16) {
            return bytes;
        }
        // ::ffff:a.b.c.d (mapped) and ::a.b.c.d (compatible)
        for (int i = 0; i < 10; i++) {
            if (bytes[i] != 0) {
                return bytes;
            }
        }
        boolean mapped = (bytes[10] & 0xff) == 0xff && (bytes[11] & 0xff) == 0xff;
        boolean compatible = bytes[10] == 0 && bytes[11] == 0
            && !(bytes[12] == 0 && bytes[13] == 0 && bytes[14] == 0);
        if (mapped || compatible) {
            return Arrays.copyOfRange(bytes, 12, 16);
        }
        return bytes;
    }

    private static List<Cidr> allowed() {
        String value = System.getenv(ALLOWED_CIDRS_ENV);
        if (StrUtil.isBlank(value)) {
            return List.of();
        }
        return parseAll(StrUtil.split(value, ','));
    }

    private static List<Cidr> parseAll(List<String> values) {
        List<Cidr> list = new ArrayList<>();
        for (String value : values) {
            Cidr cidr = Cidr.parse(value.trim());
            if (cidr != null) {
                list.add(cidr);
            }
        }
        return list;
    }

    private record Cidr(byte[] network, int prefix) {

        static Cidr parse(String value) {
            if (StrUtil.isBlank(value)) {
                return null;
            }
            String[] parts = value.split("/", 2);
            String ip = parts[0];
            // only accept IP literals, never trigger DNS here
            if (!ip.contains(":") && !ip.matches("\\d{1,3}(\\.\\d{1,3}){3}")) {
                return null;
            }
            try {
                InetAddress address = InetAddress.getByName(ip);
                byte[] bytes = address instanceof Inet6Address
                    ? address.getAddress() : ((Inet4Address) address).getAddress();
                int prefix = parts.length > 1 ? Integer.parseInt(parts[1].trim()) : bytes.length * 8;
                if (prefix < 0 || prefix > bytes.length * 8) {
                    return null;
                }
                return new Cidr(bytes, prefix);
            } catch (UnknownHostException | NumberFormatException e) {
                return null;
            }
        }

        boolean contains(byte[] address) {
            if (address.length != network.length) {
                return false;
            }
            int bits = prefix;
            for (int i = 0; i < address.length && bits > 0; i++, bits -= 8) {
                int mask = bits >= 8 ? 0xff : (0xff << (8 - bits)) & 0xff;
                if ((address[i] & mask) != (network[i] & mask)) {
                    return false;
                }
            }
            return true;
        }
    }
}
