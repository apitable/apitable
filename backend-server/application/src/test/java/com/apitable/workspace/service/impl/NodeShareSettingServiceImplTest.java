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

package com.apitable.workspace.service.impl;

import static org.assertj.core.api.Assertions.assertThat;

import com.apitable.AbstractIntegrationTest;
import com.apitable.control.infrastructure.permission.NodePermission;
import com.apitable.mock.bean.MockUserSpace;
import com.apitable.workspace.entity.NodeShareSettingEntity;
import com.apitable.workspace.service.INodeShareSettingService;
import com.baomidou.mybatisplus.core.toolkit.IdWorker;
import jakarta.annotation.Resource;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

public class NodeShareSettingServiceImplTest extends AbstractIntegrationTest {

    @Resource
    private INodeShareSettingService iNodeShareSettingService;

    private String spaceId;

    @BeforeEach
    void setUp() {
        MockUserSpace userSpace = createSingleUserAndSpace();
        spaceId = userSpace.getSpaceId();
        // L1 (folder) -> L2-1 ... L2-5 (datasheets)
        initNodeTreeMockData(spaceId, iNodeService.getRootNodeIdBySpaceId(spaceId));
    }

    private String share(String nodeId, boolean enabled, boolean allowEdit) {
        String shareId = "shr" + IdWorker.getIdStr();
        iNodeShareSettingService.save(NodeShareSettingEntity.builder()
            .id(IdWorker.getId())
            .nodeId(nodeId)
            .shareId(shareId)
            .isEnabled(enabled)
            .allowEdit(allowEdit)
            .allowSave(false)
            .build());
        return shareId;
    }

    @Test
    void testShareCoversSharedNodeItself() {
        String shareId = share("L2-1", true, true);
        assertThat(iNodeShareSettingService.getPermissionByShareIdAndResourceId(shareId, "L2-1"))
            .isEqualTo(NodePermission.EDIT_NODE);
    }

    @Test
    void testShareOfFolderCoversChildren() {
        String shareId = share("L1", true, false);
        assertThat(iNodeShareSettingService.getPermissionByShareIdAndResourceId(shareId, "L2-3"))
            .isEqualTo(NodePermission.READ_NODE);
    }

    @Test
    void testShareDoesNotCoverOtherNode() {
        // the reported attack: an editable share of one node used to edit another node
        String shareId = share("L2-1", true, true);
        assertThat(iNodeShareSettingService.getPermissionByShareIdAndResourceId(shareId, "L2-2"))
            .isNull();
        assertThat(iNodeShareSettingService.getPermissionByShareIdAndResourceId(shareId,
            "autNotInThisShare")).isNull();
    }

    @Test
    void testShareDoesNotCoverParent() {
        String shareId = share("L2-1", true, true);
        assertThat(iNodeShareSettingService.getPermissionByShareIdAndResourceId(shareId, "L1"))
            .isNull();
    }

    @Test
    void testDisabledShareGrantsNothing() {
        String shareId = share("L2-1", false, true);
        assertThat(iNodeShareSettingService.getPermissionByShareIdAndResourceId(shareId, "L2-1"))
            .isNull();
    }

    @Test
    void testUnknownShareGrantsNothing() {
        assertThat(iNodeShareSettingService.getPermissionByShareIdAndResourceId("shrNotExist",
            "L2-1")).isNull();
        assertThat(iNodeShareSettingService.getPermissionByShareIdAndResourceId("", "L2-1"))
            .isNull();
        assertThat(iNodeShareSettingService.getPermissionByShareIdAndResourceId("shrX", null))
            .isNull();
    }
}
