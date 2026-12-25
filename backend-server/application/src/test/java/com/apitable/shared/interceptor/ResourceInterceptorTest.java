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

package com.apitable.shared.interceptor;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.apitable.auth.enums.AuthException;
import com.apitable.core.exception.BusinessException;
import com.apitable.shared.component.ResourceDefinition;
import com.apitable.shared.component.scanner.ApiResourceFactory;
import com.apitable.shared.constants.SessionAttrConstants;
import com.apitable.shared.context.SessionContext;
import com.apitable.shared.holder.UserHolder;
import com.apitable.user.mapper.DeveloperMapper;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

class ResourceInterceptorTest {

    private final MockHttpServletRequest request = new MockHttpServletRequest();
    private final ResourceInterceptor interceptor = new ResourceInterceptor();
    private final DeveloperMapper developers = mock(DeveloperMapper.class);

    @BeforeEach
    void setUp() {
        UserHolder.remove();
        UserHolder.init();
        RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(request));
        request.setContextPath("/api/v1");
        request.setParameter("userId", "999");
        request.addHeader("X-Internal-Request", "yes");
        ReflectionTestUtils.setField(interceptor, "developerMapper", developers);
    }

    private boolean authorize(String method, String path) {
        request.setMethod(method);
        request.setServletPath(path);
        request.setRequestURI(request.getContextPath() + path);
        ApiResourceFactory resources = mock(ApiResourceFactory.class);
        ResourceDefinition definition = new ResourceDefinition();
        definition.setRequiredLogin(true);
        definition.setRequiredPermission(false);
        when(resources.getResourceByUrl(path, method)).thenReturn(definition);
        ReflectionTestUtils.setField(interceptor, "apiResourceFactory", resources);
        return interceptor.preHandle(request, null, null);
    }

    @AfterEach
    void tearDown() {
        UserHolder.remove();
        RequestContextHolder.resetRequestAttributes();
    }

    @ParameterizedTest
    @CsvSource({"GET,/internal/node/dstTest/permission", "POST,/internal/node/permission",
        "POST,/internal/nodes/dstTest/users/permissions"})
    void anonymousIdentityIsRejected(String method, String path) {
        assertThatThrownBy(() -> authorize(method, path))
            .isInstanceOf(BusinessException.class)
            .hasFieldOrPropertyWithValue("code", AuthException.UNAUTHORIZED.getCode());
        assertThat(UserHolder.get()).isNull();
        assertThatThrownBy(SessionContext::getUserId).isInstanceOf(BusinessException.class);
        assertThat(request.getSession(false)).isNull();
    }

    @Test
    void emptySessionIsNotALogin() {
        request.getSession();
        assertThatThrownBy(() -> authorize("GET", "/internal/node/dstTest/permission"))
            .isInstanceOf(BusinessException.class);
        assertThat(UserHolder.get()).isNull();
    }

    @Test
    void sessionCannotBeOverridden() {
        request.getSession().setAttribute(SessionAttrConstants.LOGIN_USER_ID, 42L);
        assertThat(authorize("POST", "/internal/node/permission")).isTrue();
        assertThat(SessionContext.getUserId()).isEqualTo(42L);
    }

    @Test
    void apiKeyCannotBeOverridden() {
        request.addHeader("Authorization", "Bearer uskTest");
        when(developers.selectUserIdByApiKey("uskTest")).thenReturn(43L);
        assertThat(authorize("GET", "/internal/node/dstTest/permission")).isTrue();
        assertThat(SessionContext.getUserId()).isEqualTo(43L);
    }

    @Test
    void unknownApiKeyIsRejected() {
        request.addHeader("Authorization", "Bearer uskUnknown");
        when(developers.selectUserIdByApiKey("uskUnknown")).thenReturn(null);
        assertThatThrownBy(() -> authorize("GET", "/internal/node/dstTest/permission"))
            .isInstanceOf(BusinessException.class);
        assertThat(UserHolder.get()).isNull();
    }
}
