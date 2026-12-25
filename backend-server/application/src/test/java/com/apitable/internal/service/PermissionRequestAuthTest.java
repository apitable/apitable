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

package com.apitable.internal.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.apitable.core.exception.BusinessException;
import com.apitable.internal.controller.InternalFieldPermissionController;
import com.apitable.internal.ro.InternalPermissionRo;
import com.apitable.shared.component.notification.RequestStorage;
import com.apitable.shared.constants.SessionAttrConstants;
import com.apitable.shared.holder.UserHolder;
import com.apitable.user.mapper.DeveloperMapper;
import com.apitable.workspace.service.INodeShareSettingService;
import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.List;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.ValueOperations;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;
import org.springframework.web.util.ContentCachingRequestWrapper;

class PermissionRequestAuthTest {

    private static final List<String> NODES = List.of("dstTest");
    private static final String GRANT = "a".repeat(64);
    private static final String KEY = "apitable:room-permission:" + GRANT;

    @SuppressWarnings("unchecked")
    private final ValueOperations<String, String> grants = mock(ValueOperations.class);
    private final PermissionRequestAuth auth = new PermissionRequestAuth();
    private final MockHttpServletRequest request = new MockHttpServletRequest();
    private final DeveloperMapper developers = mock(DeveloperMapper.class);

    @BeforeEach
    void setUp() {
        UserHolder.remove();
        UserHolder.init();
        RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(request));
        request.setParameter("userId", "999");
        request.addHeader("X-Internal-Request", "yes");
        ReflectionTestUtils.setField(auth, "developerMapper", developers);
        StringRedisTemplate redis = mock(StringRedisTemplate.class);
        when(redis.opsForValue()).thenReturn(grants);
        ReflectionTestUtils.setField(auth, "stringRedisTemplate", redis);
        ReflectionTestUtils.setField(auth, "objectMapper", new ObjectMapper());
    }

    @AfterEach
    void tearDown() {
        UserHolder.remove();
        RequestContextHolder.resetRequestAttributes();
    }

    @Test
    void fieldControllersRejectAnonymousQueryAndBodyBeforeLookingUpNodes() throws Exception {
        InternalFieldPermissionController controller = new InternalFieldPermissionController();
        ReflectionTestUtils.setField(controller, "permissionRequestAuth", auth);
        InternalPermissionRo body = new ObjectMapper()
            .disable(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES)
            .readValue("""
                {"nodeIds":["dstTest"],"userId":"999"}
                """, InternalPermissionRo.class);
        assertThatThrownBy(() -> controller.getFieldPermission("dstTest", null))
            .isInstanceOf(BusinessException.class);
        assertThatThrownBy(() -> controller.getMultiFieldPermissionViews(body))
            .isInstanceOf(BusinessException.class);
    }

    @Test
    void sessionAndApiKeyIdentifyTheCaller() {
        request.addHeader("Authorization", "Bearer uskTest");
        when(developers.selectUserIdByApiKey("uskTest")).thenReturn(21L);
        assertThat(auth.fieldUserId(null, NODES)).isEqualTo(21L);
        request.getSession().setAttribute(SessionAttrConstants.LOGIN_USER_ID, 22L);
        assertThat(auth.fieldUserId(null, NODES)).isEqualTo(22L);
    }

    @Test
    void ordinaryShareUsesServerSideOwner() {
        INodeShareSettingService shares = mock(INodeShareSettingService.class);
        when(shares.getUpdatedByByShareId("shrTest")).thenReturn(23L);
        ReflectionTestUtils.setField(auth, "shareSettings", shares);
        assertThat(auth.fieldUserId("shrTest", NODES)).isEqualTo(23L);
    }

    @Test
    void delegatedOwnerComesOnlyFromTheSingleUseGrant() {
        request.addHeader("X-Room-Permission-Grant", GRANT);
        request.addHeader("X-Embed-User-Id", "999");
        when(grants.getAndDelete(KEY)).thenReturn("""
            {"purpose":"fields","shareId":"embTest","nodeIds":["dstTest"],"owner":"24"}
            """).thenReturn(null);
        assertThat(auth.fieldUserId("embTest", NODES)).isEqualTo(24L);
        assertThat(UserHolder.get()).isNull();
        assertThatThrownBy(() -> auth.fieldUserId("embTest", NODES))
            .isInstanceOf(BusinessException.class);
    }

    @Test
    void grantsCannotChangePurposeLinkOrTarget() {
        request.addHeader("X-Room-Permission-Grant", GRANT);
        when(grants.getAndDelete(KEY)).thenReturn("""
            {"purpose":"fields","shareId":"embTest","nodeIds":["dstTest"],"owner":"24"}
            """);
        assertThatThrownBy(() -> auth.fieldUserId("embOther", NODES))
            .isInstanceOf(BusinessException.class);
        assertThatThrownBy(() -> auth.fieldUserId("embTest", List.of("dstTest", "dstOther")))
            .isInstanceOf(BusinessException.class);
        assertThatThrownBy(() -> auth.requireSubscribers("dstTest", List.of("24")))
            .isInstanceOf(BusinessException.class);
    }

    @Test
    void subscribersMustMatchTheApprovedList() {
        request.addHeader("X-Room-Permission-Grant", GRANT);
        when(grants.getAndDelete(KEY)).thenReturn("""
            {"purpose":"subscribers","nodeIds":["dstTest"],"userIds":["25"]}
            """);
        auth.requireSubscribers("dstTest", List.of("25"));
        assertThatThrownBy(() -> auth.requireSubscribers("dstTest", List.of("26")))
            .isInstanceOf(BusinessException.class);
        assertThatThrownBy(() -> auth.requireSubscribers("dstOther", List.of("25")))
            .isInstanceOf(BusinessException.class);
    }

    @Test
    void notificationsDoNotRetainGrants() {
        request.addHeader("x-room-permission-grant", GRANT);
        RequestStorage storage = RequestStorage.create(new ContentCachingRequestWrapper(request));
        assertThat(storage.getHeaderMap()).doesNotContainValue(GRANT);
    }

    @Test
    void internalMarkerAndInvalidCredentialsCannotDelegate() {
        request.addHeader("X-Embed-User-Id", "24");
        assertThatThrownBy(() -> auth.requireSubscribers("dstTest", List.of("24")))
            .isInstanceOf(BusinessException.class);
        assertThatThrownBy(() -> auth.fieldUserId("embTest", NODES))
            .isInstanceOf(BusinessException.class);
        request.addHeader("X-Room-Permission-Grant", "wrong");
        assertThatThrownBy(() -> auth.fieldUserId("embTest", NODES))
            .isInstanceOf(BusinessException.class);
    }
}
