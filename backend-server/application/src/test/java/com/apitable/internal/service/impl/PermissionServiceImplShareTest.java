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

package com.apitable.internal.service.impl;

import static org.assertj.core.api.Assertions.assertThat;

import com.apitable.control.infrastructure.permission.NodePermission;
import org.junit.jupiter.api.Test;

public class PermissionServiceImplShareTest {

    @Test
    void testSharePermissionOrdering() {
        // edit share satisfies edit / export / read
        assertThat(PermissionServiceImpl.isGrantedByShare(NodePermission.EDIT_NODE,
            NodePermission.EDIT_NODE)).isTrue();
        assertThat(PermissionServiceImpl.isGrantedByShare(NodePermission.EDIT_NODE,
            NodePermission.EXPORT_NODE)).isTrue();
        assertThat(PermissionServiceImpl.isGrantedByShare(NodePermission.EDIT_NODE,
            NodePermission.READ_NODE)).isTrue();
        // save share satisfies export / read only
        assertThat(PermissionServiceImpl.isGrantedByShare(NodePermission.EXPORT_NODE,
            NodePermission.READ_NODE)).isTrue();
        assertThat(PermissionServiceImpl.isGrantedByShare(NodePermission.EXPORT_NODE,
            NodePermission.EDIT_NODE)).isFalse();
        // read share satisfies read only
        assertThat(PermissionServiceImpl.isGrantedByShare(NodePermission.READ_NODE,
            NodePermission.READ_NODE)).isTrue();
        assertThat(PermissionServiceImpl.isGrantedByShare(NodePermission.READ_NODE,
            NodePermission.EDIT_NODE)).isFalse();
    }

    @Test
    void testShareNeverGrantsManage() {
        assertThat(PermissionServiceImpl.isGrantedByShare(NodePermission.EDIT_NODE,
            NodePermission.MANAGE_NODE)).isFalse();
    }

    @Test
    void testShareNotCoveringResourceGrantsNothing() {
        // getPermissionByShareIdAndResourceId returns null when the share does not cover
        assertThat(PermissionServiceImpl.isGrantedByShare(null, NodePermission.READ_NODE))
            .isFalse();
    }
}
