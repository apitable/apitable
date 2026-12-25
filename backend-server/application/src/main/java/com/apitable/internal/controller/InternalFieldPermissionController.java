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

package com.apitable.internal.controller;

import com.apitable.control.infrastructure.ControlIdBuilder;
import com.apitable.control.infrastructure.ControlIdBuilder.ControlId;
import com.apitable.control.service.IControlService;
import com.apitable.core.support.ResponseData;
import com.apitable.internal.ro.InternalPermissionRo;
import com.apitable.internal.service.PermissionRequestAuth;
import com.apitable.organization.service.IMemberService;
import com.apitable.shared.component.SocketBroadcastFactory;
import com.apitable.shared.component.TaskManager;
import com.apitable.shared.component.scanner.annotation.ApiResource;
import com.apitable.shared.component.scanner.annotation.GetResource;
import com.apitable.shared.component.scanner.annotation.PostResource;
import com.apitable.shared.context.LoginContext;
import com.apitable.shared.context.SessionContext;
import com.apitable.shared.validator.NodeMatch;
import com.apitable.workspace.service.IFieldRoleService;
import com.apitable.workspace.service.INodeService;
import com.apitable.workspace.vo.FieldPermissionView;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.Parameters;
import io.swagger.v3.oas.annotations.enums.ParameterIn;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.annotation.Resource;
import jakarta.validation.Valid;
import java.util.ArrayList;
import java.util.List;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * field permission interface.
 */
@RestController
@ApiResource(path = "/internal")
@Tag(name = "Internal")
public class InternalFieldPermissionController {

    @Resource
    private IMemberService iMemberService;

    @Resource
    private IControlService iControlService;

    @Resource
    private IFieldRoleService iFieldRoleService;

    @Resource
    private INodeService iNodeService;

    @Resource
    private PermissionRequestAuth permissionRequestAuth;

    /**
     * turn off multiple field permissions.
     */
    @PostResource(path = "/datasheet/{dstId}/field/permission/disable", requiredPermission = false)
    @Operation(summary = "Disable Field Permissions", description = "Batch disable file permission of a specific datasheet"
        + "delete field operation call")
    @Parameters({
        @Parameter(name = "dstId", description = "table id", required = true,
            schema = @Schema(type = "string"), in = ParameterIn.PATH, example = "dstGxznHFXf9pvF1LZ"),
        @Parameter(name = "fieldIds", description = "list of field ids", required = true,
            schema = @Schema(type = "string"), in = ParameterIn.QUERY, example = "fldB7uWmwYrQf,"
            + "fldB7uWmwYrQf")
    })
    public ResponseData<Void> disableRoles(@PathVariable("dstId") @NodeMatch String dstId,
                                           @RequestParam("fieldIds") List<String> fieldIds) {
        ControlId controlId = ControlIdBuilder.fieldIds(dstId, fieldIds);
        // get the existing control unit id
        List<String> existedControlIds =
            iControlService.getExistedControlId(controlId.getControlIds());
        if (!existedControlIds.isEmpty()) {
            // turn off field permissions
            iControlService.removeControl(SessionContext.getUserId(), existedControlIds, true);
            // publish events call socket broadcast remotely
            String spaceId = iNodeService.getSpaceIdByNodeId(dstId);
            String memberName = LoginContext.me().getUserSpaceDto(spaceId).getMemberName();
            TaskManager.me().execute(
                () -> SocketBroadcastFactory.me().fieldBroadcast(memberName, existedControlIds));
        }
        return ResponseData.success();
    }

    /**
     * get field permissions.
     */
    @GetResource(path = "/node/{nodeId}/field/permission", requiredLogin = false)
    @Operation(summary = "Retrieve Single Node Field Permissions")
    @Parameters({
        @Parameter(name = "nodeId", description = "node id", required = true, schema = @Schema
            (type = "string"), in = ParameterIn.PATH, example = "dstCgcfixAKyeeNsaP"),
        @Parameter(name = "shareId", description = "share id", schema = @Schema(type = "string"),
            in = ParameterIn.QUERY, example = "shrFPXT8qnyFJglX6elJi")
    })
    public ResponseData<FieldPermissionView> getFieldPermission(
        @PathVariable("nodeId") String nodeId,
        @RequestParam(value = "shareId", required = false) String shareId) {
        Long userId = permissionRequestAuth.fieldUserId(shareId, List.of(nodeId));
        String spaceId = iNodeService.getSpaceIdByNodeId(nodeId);
        Long memberId = iMemberService.getMemberIdByUserIdAndSpaceId(userId, spaceId);
        // permission to get all fields of the data table
        return ResponseData.success(
            iFieldRoleService.getFieldPermissionView(memberId, nodeId, shareId));
    }

    /**
     * get field permission set for multiple nodes.
     */
    @PostResource(path = "/node/field/permission", requiredLogin = false)
    @Operation(summary = "Retrieve Multi Node Field Permission")
    public ResponseData<List<FieldPermissionView>> getMultiFieldPermissionViews(
        @RequestBody @Valid InternalPermissionRo data) {
        String shareId = data.getShareId();
        Long userId = permissionRequestAuth.fieldUserId(shareId, data.getNodeIds());
        // Filter non-existing nodes to prevent subsequent exceptions from being thrown
        List<String> existNodeIds = iNodeService.getExistNodeIdsBySelf(data.getNodeIds());
        if (existNodeIds.isEmpty()) {
            return ResponseData.success(new ArrayList<>());
        }
        String spaceId = iNodeService.getSpaceIdByNodeIds(existNodeIds);
        Long memberId = iMemberService.getMemberIdByUserIdAndSpaceId(userId, spaceId);
        // get field permissions for all nodes
        List<FieldPermissionView> views = new ArrayList<>();
        for (String nodeId : existNodeIds) {
            FieldPermissionView view =
                iFieldRoleService.getFieldPermissionView(memberId, nodeId, shareId);
            if (view != null) {
                views.add(view);
            }
        }
        return ResponseData.success(views);
    }
}
