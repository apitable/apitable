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

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

class OutboundUrlValidatorTest {

    private static HttpServer server;

    private static int port;

    @BeforeAll
    static void startServer() throws IOException {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/", exchange -> {
            byte[] body = ("<html><head><link rel=\"shortcut icon\" href=\"/i.ico\">"
                + "</head></html>").getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().add("Content-Type", "text/html");
            exchange.sendResponseHeaders(200, body.length);
            exchange.getResponseBody().write(body);
            exchange.close();
        });
        server.start();
        port = server.getAddress().getPort();
    }

    @AfterAll
    static void stopServer() {
        server.stop(0);
    }

    @ParameterizedTest
    @ValueSource(strings = {"127.0.0.1", "10.0.2.144", "172.20.0.10", "192.168.1.1",
        "169.254.169.254", "169.254.170.23", "100.64.0.1", "0.0.0.0", "::1", "::",
        "fd00:ec2::254", "fe80::1", "::ffff:127.0.0.1", "::ffff:169.254.169.254"})
    void blocksInternalAddresses(String ip) throws IOException {
        assertThat(OutboundUrlValidator.isBlockedAddress(InetAddress.getByName(ip))).isTrue();
    }

    @ParameterizedTest
    @ValueSource(strings = {"8.8.8.8", "1.1.1.1", "172.67.74.152", "2606:4700::6810:84e5"})
    void allowsPublicAddresses(String ip) throws IOException {
        assertThat(OutboundUrlValidator.isBlockedAddress(InetAddress.getByName(ip))).isFalse();
    }

    @ParameterizedTest
    @ValueSource(strings = {"http://169.254.169.254/latest/meta-data/", "http://localhost/",
        "http://[::1]/", "file:///etc/passwd", "ftp://example.com/"})
    void assertAllowedRejects(String url) {
        assertThatThrownBy(() -> OutboundUrlValidator.assertAllowed(new URL(url)))
            .isInstanceOf(IOException.class);
    }

    @Test
    void openConnectionRejectsLoopback() {
        assertThatThrownBy(() -> OutboundUrlValidator.openConnection(
            new URL("http://127.0.0.1:" + port + "/")))
            .isInstanceOf(IOException.class)
            .hasMessageContaining("not allowed");
    }

    @Test
    void okHttpNetworkGuardRejectsLoopback() {
        OkHttpClient client = new OkHttpClient.Builder()
            .addNetworkInterceptor(OutboundUrlValidator.NETWORK_GUARD)
            .build();
        Request request = new Request.Builder().url("http://localhost:" + port + "/").build();
        assertThatThrownBy(() -> client.newCall(request).execute())
            .isInstanceOf(IOException.class)
            .hasMessageContaining("not allowed");
    }

    @Test
    void htmlParserFaviconDoesNotFetchInternal() throws IOException {
        assertThat(HtmlParser.extractShortcutFaviconFromHeader(
            new URL("http://127.0.0.1:" + port + "/"))).isNull();
    }
}
