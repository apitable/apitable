/**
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

import { FieldType, IDPrefix, IMeta, ResourceIdPrefix } from '@apitable/core';
import { PermissionException, ServerException } from 'shared/exception';
import { getConnection } from 'typeorm';

interface EmbedScope {
  nodeId: string;
  updatedBy: string;
  permissionType: 'readOnly' | 'publicEdit' | 'privateEdit';
}

export async function loadEmbedScope(embedLinkId: string): Promise<EmbedScope> {
  if (!embedLinkId.startsWith(IDPrefix.EmbedLink)) {
    throw new ServerException(PermissionException.ACCESS_DENIED);
  }
  const db = getConnection();
  const link = await db.createQueryBuilder()
    .select('vel.node_id', 'nodeId')
    .addSelect('CAST(vel.updated_by AS CHAR)', 'updatedBy')
    .addSelect("JSON_UNQUOTE(JSON_EXTRACT(vel.props, '$.payload.permissionType'))", 'permissionType')
    .from(`${db.options.entityPrefix || ''}embed_link`, 'vel')
    .where('vel.embed_link_id = :embedLinkId', { embedLinkId })
    .andWhere('vel.is_deleted = 0')
    .getRawOne<EmbedScope>()
    .catch(() => undefined);
  if (!link?.nodeId || !['readOnly', 'publicEdit', 'privateEdit'].includes(link.permissionType)) {
    throw new ServerException(PermissionException.ACCESS_DENIED);
  }
  return link;
}

// An embed may need field metadata for its backing sheet or directly referenced sheets.
// This scope never grants a realtime subscription to those sheets.
export async function checkEmbedFieldScope(embedLinkId: string, nodeIds: string[]): Promise<EmbedScope> {
  const link = await loadEmbedScope(embedLinkId);
  const remaining = new Set(nodeIds);
  remaining.delete(link.nodeId);
  if (!remaining.size) {
    return link;
  }
  const db = getConnection();
  const prefix = db.options.entityPrefix || '';
  const source = link.nodeId.startsWith(ResourceIdPrefix.Datasheet) ? link.nodeId : (await db.createQueryBuilder()
    .select('rel.main_node_id', 'mainNodeId')
    .from(`${prefix}node_rel`, 'rel')
    .where('rel.rel_node_id = :nodeId', { nodeId: link.nodeId })
    .getRawOne<{ mainNodeId: string }>())?.mainNodeId;
  if (!source) {
    throw new ServerException(PermissionException.ACCESS_DENIED);
  }
  remaining.delete(source);
  if (remaining.size) {
    const row = await db.createQueryBuilder()
      .select('meta.meta_data', 'metaData')
      .from(`${prefix}datasheet_meta`, 'meta')
      .where('meta.dst_id = :source', { source })
      .andWhere('meta.is_deleted = 0')
      .getRawOne<{ metaData: IMeta | string }>();
    const meta: IMeta | undefined = typeof row?.metaData === 'string' ? JSON.parse(row.metaData) : row?.metaData;
    for (const field of Object.values(meta?.fieldMap ?? {})) {
      if (field.type === FieldType.Link || field.type === FieldType.OneWayLink) {
        remaining.delete(field.property.foreignDatasheetId);
      }
    }
    if (remaining.size) {
      throw new ServerException(PermissionException.ACCESS_DENIED);
    }
  }
  return link;
}
