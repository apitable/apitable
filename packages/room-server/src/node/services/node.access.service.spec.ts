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

import { Test, TestingModule } from '@nestjs/testing';
import { PermissionException, ServerException } from 'shared/exception';

const mockQueryBuilder: any = {};
jest.mock('typeorm', () => {
  const actual = jest.requireActual('typeorm');
  return { ...actual, getConnection: () => ({ options: { entityPrefix: 'apitable_' }, createQueryBuilder: () => mockQueryBuilder }) };
});
import { NodeRepository } from '../repositories/node.repository';
import { checkEmbedFieldScope } from './embed.link.access';
import { NodeAccessService } from './node.access.service';
import { NodeService } from './node.service';
import { NodeShareSettingService } from './node.share.setting.service';

describe('NodeAccessService', () => {
  let moduleFixture: TestingModule;
  let service: NodeAccessService;
  let nodeService: NodeService;
  let nodeShareSettingService: NodeShareSettingService;
  let rawOne: jest.Mock;
  let rawMany: jest.Mock;

  const denied = new ServerException(PermissionException.ACCESS_DENIED);

  beforeEach(async () => {
    moduleFixture = await Test.createTestingModule({
      providers: [
        NodeAccessService,
        {
          provide: NodeService,
          useValue: {
            isTemplate: jest.fn().mockResolvedValue(false),
            checkUserCanReadNode: jest.fn().mockResolvedValue('user'),
            getMainNodeId: jest.fn(),
          },
        },
        {
          provide: NodeShareSettingService,
          useValue: { checkNodeHasOpenShare: jest.fn().mockResolvedValue(undefined) },
        },
        {
          provide: NodeRepository,
          useValue: { manager: { connection: { options: { entityPrefix: 'apitable_' } } } },
        },
      ],
    }).compile();
    service = moduleFixture.get(NodeAccessService);
    nodeService = moduleFixture.get(NodeService);
    nodeShareSettingService = moduleFixture.get(NodeShareSettingService);

    rawOne = jest.fn();
    rawMany = jest.fn().mockResolvedValue([]);
    Object.assign(mockQueryBuilder, {
      select: () => mockQueryBuilder,
      addSelect: () => mockQueryBuilder,
      from: () => mockQueryBuilder,
      where: () => mockQueryBuilder,
      andWhere: () => mockQueryBuilder,
      getRawOne: rawOne,
      getRawMany: rawMany,
    });
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    await moduleFixture.close();
  });

  it('rejects anonymous request without share id', async () => {
    jest.spyOn(nodeService, 'checkUserCanReadNode').mockRejectedValue(new Error('unauthorized'));
    await expect(service.checkNodeReadable('dst1', {})).rejects.toThrow('unauthorized');
  });

  it('allows logged-in member', async () => {
    await expect(service.checkNodeReadable('dst1', { cookie: 'c' })).resolves.toBeUndefined();
    expect(nodeService.checkUserCanReadNode).toHaveBeenCalledWith('dst1', { cookie: 'c' });
  });

  it('allows template without login', async () => {
    jest.spyOn(nodeService, 'isTemplate').mockResolvedValue(true);
    await expect(service.checkNodeReadable('dst1', {})).resolves.toBeUndefined();
    expect(nodeService.checkUserCanReadNode).not.toHaveBeenCalled();
  });

  it('checks share covers the node', async () => {
    await service.checkNodeReadable('dst1', {}, { shareId: 'shr1' });
    expect(nodeShareSettingService.checkNodeHasOpenShare).toHaveBeenCalledWith('shr1', 'dst1');
    expect(nodeService.checkUserCanReadNode).not.toHaveBeenCalled();
  });

  it('rejects share that does not cover the node', async () => {
    jest.spyOn(nodeShareSettingService, 'checkNodeHasOpenShare').mockRejectedValue(denied);
    await expect(service.checkNodeReadable('dstOther', {}, { shareId: 'shr1' })).rejects.toBe(denied);
  });

  it('accepts linked datasheet of the shared node', async () => {
    rawMany.mockResolvedValue([
      { dstId: 'dstShared', metaData: { fieldMap: { fld1: { type: 7, property: { foreignDatasheetId: 'dstLinked' } } } } },
    ]);
    await service.checkNodeReadable('dstLinked', {}, { shareId: 'shr1', sourceId: 'dstShared' });
    expect(nodeShareSettingService.checkNodeHasOpenShare).toHaveBeenCalledWith('shr1', 'dstShared');
  });

  it('rejects sourceId that is not linked to the node', async () => {
    rawMany.mockResolvedValue([{ dstId: 'dstShared', metaData: { fieldMap: {} } }]);
    await expect(service.checkNodeReadable('dstVictim', {}, { shareId: 'shr1', sourceId: 'dstShared' })).rejects.toBeInstanceOf(
      ServerException,
    );
    expect(nodeShareSettingService.checkNodeHasOpenShare).not.toHaveBeenCalled();
  });

  it('allows only the embed source and its direct links in a field batch', async () => {
    const scope = { nodeId: 'dst1', permissionType: 'readOnly', updatedBy: '42' };
    const meta = { metaData: { fieldMap: { fld: { type: 7, property: { foreignDatasheetId: 'dst2' } } } } };
    rawOne.mockResolvedValueOnce(scope).mockResolvedValueOnce(meta);
    await expect(checkEmbedFieldScope('emb1', ['dst1', 'dst2'])).resolves.toEqual(scope);
    rawOne.mockResolvedValueOnce(scope).mockResolvedValueOnce(meta);
    await expect(checkEmbedFieldScope('emb1', ['dst1', 'dst2', 'dstOther'])).rejects.toBeInstanceOf(ServerException);
  });

  it('requires member access on private embeds', async () => {
    rawOne.mockResolvedValue({ nodeId: 'dst1', permissionType: 'privateEdit' });
    jest.spyOn(nodeService, 'checkUserCanReadNode').mockRejectedValueOnce(denied);
    await expect(service.checkEmbedLinkCovers('emb1', 'dst1', {})).rejects.toBe(denied);
    await service.checkEmbedLinkCovers('emb1', 'dst1', { cookie: 'member' });
    expect(nodeService.checkUserCanReadNode).toHaveBeenLastCalledWith('dst1', { cookie: 'member' });
  });

  it('denies malformed links, unknown modes and lookup failures', async () => {
    rawOne.mockResolvedValue({ nodeId: 'dst1', permissionType: 'invalid' });
    await expect(service.checkEmbedLinkCovers('shr1', 'dst1', {})).rejects.toBeInstanceOf(ServerException);
    await expect(service.checkEmbedLinkCovers('emb1', 'dst1', {})).rejects.toBeInstanceOf(ServerException);
    rawOne.mockRejectedValue(new Error('unavailable'));
    await expect(service.checkEmbedLinkCovers('emb1', 'dst1', {})).rejects.toBeInstanceOf(ServerException);
  });

  it('checks embed link points to the node', async () => {
    rawOne.mockResolvedValue({ nodeId: 'dst1', permissionType: 'readOnly' });
    await expect(service.checkNodeReadable('dst1', {}, { shareId: 'emb1234567890' })).resolves.toBeUndefined();
    rawOne.mockResolvedValue({ nodeId: 'dstOther', permissionType: 'publicEdit' });
    await expect(service.checkNodeReadable('dst1', {}, { shareId: 'emb1234567890' })).rejects.toBeInstanceOf(ServerException);
    rawOne.mockResolvedValue(undefined);
    await expect(service.checkNodeReadable('dst1', {}, { shareId: 'emb1234567890' })).rejects.toBeInstanceOf(ServerException);
  });
});
