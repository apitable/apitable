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

import cn.hutool.core.util.StrUtil;
import com.apitable.auth.enums.AuthException;
import com.apitable.core.exception.BusinessException;
import com.apitable.core.util.HttpContextUtil;
import com.apitable.shared.constants.ParamsConstants;
import com.apitable.shared.util.ApiHelper;
import com.apitable.shared.util.IdUtil;
import com.apitable.user.mapper.DeveloperMapper;
import com.apitable.workspace.service.INodeShareSettingService;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.annotation.Resource;
import jakarta.servlet.http.HttpServletRequest;
import java.util.List;
import java.util.regex.Pattern;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Component;

/**
 * Authenticate permission lookups that support shared pages and room-server operations.
 * Delegation is local to field permissions and never sets the request's login identity.
 */
@Component
public class PermissionRequestAuth {

    @Resource
    private INodeShareSettingService shareSettings;

    @Resource
    private DeveloperMapper developerMapper;

    private static final Pattern GRANT_ID = Pattern.compile("[0-9a-f]{64}");

    @Resource
    private StringRedisTemplate stringRedisTemplate;

    @Resource
    private ObjectMapper objectMapper;

    private record Grant(String purpose, String shareId, List<String> nodeIds, Long owner,
                         List<String> userIds) {
    }

    /**
     * Resolve a field lookup without changing the login identity of the request.
     */
    public Long fieldUserId(String shareId, List<String> nodeIds) {
        HttpServletRequest request = HttpContextUtil.getRequest();
        if (StrUtil.isNotBlank(shareId) && !IdUtil.isEmbed(shareId)) {
            return shareSettings.getUpdatedByByShareId(shareId);
        }
        if (IdUtil.isEmbed(shareId)
            && request.getHeader(ParamsConstants.ROOM_PERMISSION_GRANT) != null) {
            Grant grant = consumeGrant();
            if (!"fields".equals(grant.purpose()) || !shareId.equals(grant.shareId())
                || !nodeIds.equals(grant.nodeIds()) || grant.owner() == null) {
                throw new BusinessException(AuthException.UNAUTHORIZED);
            }
            return grant.owner();
        }
        return ApiHelper.requireUserId(request, developerMapper);
    }

    /**
     * Limit subscription checks to the exact node and subscriber list selected by room-server.
     */
    public void requireSubscribers(String nodeId, List<String> userIds) {
        Grant grant = consumeGrant();
        if (!"subscribers".equals(grant.purpose()) || !List.of(nodeId).equals(grant.nodeIds())
            || userIds == null || !userIds.equals(grant.userIds())) {
            throw new BusinessException(AuthException.UNAUTHORIZED);
        }
    }

    private Grant consumeGrant() {
        String id = HttpContextUtil.getRequest().getHeader(ParamsConstants.ROOM_PERMISSION_GRANT);
        if (id != null && GRANT_ID.matcher(id).matches()) {
            String json = stringRedisTemplate.opsForValue()
                .getAndDelete("apitable:room-permission:" + id);
            if (json != null) {
                try {
                    Grant grant = objectMapper.readValue(json, Grant.class);
                    if (grant != null) {
                        return grant;
                    }
                } catch (JsonProcessingException ignored) {
                    // An invalid entry must never grant access.
                }
            }
        }
        throw new BusinessException(AuthException.UNAUTHORIZED);
    }
}
