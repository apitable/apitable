package com.apitable.shared.util;

import cn.hutool.core.util.CharUtil;
import cn.hutool.core.util.StrUtil;
import java.io.IOException;
import java.net.URL;
import lombok.extern.slf4j.Slf4j;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;
import okhttp3.ResponseBody;
import org.jsoup.Jsoup;
import org.jsoup.nodes.Document;
import org.jsoup.nodes.Element;

/**
 * Html parser.
 */
@Slf4j
public class HtmlParser {

    private static final OkHttpClient HTTP_CLIENT = new OkHttpClient.Builder()
        .addNetworkInterceptor(OutboundUrlValidator.NETWORK_GUARD)
        .build();

    /**
     * Extract favicon from header.
     *
     * @param url url
     * @return favicon url
     */
    public static String extractShortcutFaviconFromHeader(URL url) {
        try {
            Request request = new Request.Builder().url(url).build();
            try (Response response = HTTP_CLIENT.newCall(request).execute()) {
                ResponseBody body = response.body();
                if (!response.isSuccessful() || body == null) {
                    return null;
                }
                Document document = Jsoup.parse(body.string(), url.toString());
                return extractShortcutFaviconFromHeader(document);
            }
        } catch (IOException e) {
            log.info("failed to connect url {}", url, e);
            return null;
        }
    }

    /**
     * Extract favicon from the head of an already parsed document.
     *
     * @param document parsed html document
     * @return favicon url
     */
    public static String extractShortcutFaviconFromHeader(Document document) {
        Element head = document.head();
        if (head == null) {
            return null;
        }
        Element iconLink = head.select("link[rel=shortcut icon]").first();
        if (iconLink == null) {
            return null;
        }
        return iconLink.attr("href");
    }

    /**
     * return default favicon url.
     *
     * @param url url
     * @return favicon url
     */
    public static String usingUrlDefaultFaviconUrl(URL url) {
        StringBuilder builder = StrUtil.builder()
            .append(url.getProtocol())
            .append(StrUtil.COLON)
            .append(StrUtil.SLASH)
            .append(StrUtil.SLASH)
            .append(url.getHost());
        if (url.getPort() != -1) {
            builder.append(CharUtil.COLON)
                .append(url.getPort());
        }
        builder.append("/favicon.ico");
        return builder.toString();
    }
}
