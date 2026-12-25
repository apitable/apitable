package com.apitable.shared.util;

import static org.assertj.core.api.Assertions.assertThat;

import org.jsoup.Jsoup;
import org.jsoup.nodes.Document;
import org.junit.jupiter.api.Test;

public class HtmlParserTest {

    private static final String HTML_WITH_SHORTCUT_ICON =
        "<html><head><link rel=\"shortcut icon\" "
            + "href=\"https://www.baidu.com/favicon.ico\"></head><body></body></html>";

    @Test
    public void testExtractShortcutFaviconFromHeader() {
        Document document = Jsoup.parse(HTML_WITH_SHORTCUT_ICON);
        String faviconLink = HtmlParser.extractShortcutFaviconFromHeader(document);
        assertThat(faviconLink).isNotNull().isEqualTo("https://www.baidu.com/favicon.ico");
    }

    @Test
    public void testExtractShortcutFaviconFromHeaderWithoutIcon() {
        Document document = Jsoup.parse("<html><head></head><body></body></html>");
        String faviconLink = HtmlParser.extractShortcutFaviconFromHeader(document);
        assertThat(faviconLink).isNull();
    }
}
