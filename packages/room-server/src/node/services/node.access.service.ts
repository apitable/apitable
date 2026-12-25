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
import { Span } from '@metinseylan/nestjs-opentelemetry';
import { Injectable } from '@nestjs/common';
import { PermissionException, ServerException } from 'shared/exception';
import { IAuthHeader } from 'shared/interfaces';
import { getConnection } from 'typeorm';
import { NodeRepository } from '../repositories/node.repository';
import { loadEmbedScope } from './embed.link.access';
import { NodeService } from './node.service';
import { NodeShareSettingService } from './node.share.setting.service';

export interface INodeReadAccessOptions {
  /**
   * Share id or embed link id (`emb...`) of the page the request comes from.
   */
  shareId?: string;
  /**
   * The node the page is actually showing. Used when `nodeId` is a datasheet linked from it,
   * e.g. a share of datasheet A loading records of a linked datasheet B.
   */
  sourceId?: string;
}

/**
 * Read access checks for room-server endpoints that serve node data directly.
 *
 * Access is granted when one of these holds:
 * - the node is a template;
 * - a share id is given, the share is enabled and covers the node (or covers `sourceId`
 *   and `nodeId` is linked from `sourceId`);
 * - an embed link id is given, the link exists and points to the node (or to `sourceId` linked
 *   to the node);
 * - the requester is logged in, belongs to the node's space and can read the node.
 */
@Injectable()
export class NodeAccessService {
  constructor(
    private readonly nodeService: NodeService,
    private readonly nodeShareSettingService: NodeShareSettingService,
    private readonly nodeRepository: NodeRepository,
  ) {}

  @Span()
  async checkNodeReadable(nodeId: string, auth: IAuthHeader, options: INodeReadAccessOptions = {}): Promise<void> {
    if (!nodeId) {
      throw new ServerException(PermissionException.ACCESS_DENIED);
    }
    const { shareId, sourceId } = options;
    if (await this.nodeService.isTemplate(nodeId)) {
      return;
    }
    if (shareId) {
      const entryId = await this.resolveEntryNode(nodeId, sourceId);
      if (shareId.startsWith(IDPrefix.EmbedLink)) {
        await this.checkEmbedLinkCovers(shareId, entryId, auth);
      } else {
        await this.nodeShareSettingService.checkNodeHasOpenShare(shareId, entryId);
      }
      return;
    }
    await this.nodeService.checkUserCanReadNode(nodeId, auth);
  }

  /**
   * Returns the node whose share/embed scope must cover the request.
   * When `sourceId` differs from `nodeId`, `nodeId` must be a datasheet linked from `sourceId`.
   */
  private async resolveEntryNode(nodeId: string, sourceId?: string): Promise<string> {
    if (!sourceId || sourceId === nodeId) {
      return nodeId;
    }
    const sourceDstId = sourceId.startsWith(ResourceIdPrefix.Datasheet) ? sourceId : await this.nodeService.getMainNodeId(sourceId);
    if (sourceDstId !== nodeId && !(await this.isLinked(sourceDstId, nodeId))) {
      throw new ServerException(PermissionException.ACCESS_DENIED);
    }
    return sourceId;
  }

  private async isLinked(dstId: string, foreignDstId: string): Promise<boolean> {
    const metas = await getConnection()
      .createQueryBuilder()
      .select('vdm.dst_id', 'dstId')
      .addSelect('vdm.meta_data', 'metaData')
      .from(`${this.prefix()}datasheet_meta`, 'vdm')
      .where('vdm.dst_id IN (:...ids)', { ids: [dstId, foreignDstId] })
      .andWhere('vdm.is_deleted = 0')
      .getRawMany<{ dstId: string; metaData: IMeta | string }>();
    const hasLinkTo = (meta: IMeta | string | undefined, target: string) => {
      const parsed: IMeta | undefined = typeof meta === 'string' ? JSON.parse(meta) : meta;
      return Object.values(parsed?.fieldMap ?? {}).some(
        (field) => (field.type === FieldType.Link || field.type === FieldType.OneWayLink) && field.property?.foreignDatasheetId === target,
      );
    };
    const metaOf = (id: string) => metas.find((m) => m.dstId === id)?.metaData;
    return hasLinkTo(metaOf(dstId), foreignDstId) || hasLinkTo(metaOf(foreignDstId), dstId);
  }

  // Realtime rooms require an exact target, even for a linked datasheet.
  async checkEmbedLinkCovers(embedLinkId: string, nodeId: string, auth: IAuthHeader): Promise<void> {
    const link = await loadEmbedScope(embedLinkId);
    if (link.nodeId !== nodeId) {
      throw new ServerException(PermissionException.ACCESS_DENIED);
    }
    if (link.permissionType === 'privateEdit') {
      await this.nodeService.checkUserCanReadNode(nodeId, auth);
    }
  }

  private prefix(): string {
    return (this.nodeRepository.manager.connection.options.entityPrefix as string) || '';
  }
}
