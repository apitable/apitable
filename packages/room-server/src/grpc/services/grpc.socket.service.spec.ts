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

import { GrpcSocketService } from './grpc.socket.service';

describe('watchRoom authorization', () => {
  const nodes = {
    isTemplate: jest.fn().mockResolvedValue(false),
    checkUserForNode: jest.fn(),
    checkNodePermission: jest.fn(),
  };
  const users = {
    getMeNullable: jest.fn().mockResolvedValue({}),
    getMe: jest.fn().mockResolvedValue({ userId: 'member', uuid: 'uuid' }),
  };
  const storage = { set: jest.fn(), mget: jest.fn().mockResolvedValue([]) };
  const shares = { checkNodeHasOpenShare: jest.fn() };
  const access = { checkEmbedLinkCovers: jest.fn() };
  const revisions = { getResourceRevisions: jest.fn().mockResolvedValue([]) };
  const service = new GrpcSocketService(
    { getNodeIdByResourceId: jest.fn().mockResolvedValue('dst1') } as any,
    revisions as any, users as any, nodes as any, shares as any, access as any,
    {} as any, storage as any, { info: jest.fn() } as any, {} as any,
  );

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('checks the resolved node before any room state is accessed', async () => {
    access.checkEmbedLinkCovers.mockRejectedValueOnce(new Error('denied'));
    await expect(service.watchRoom({ roomId: 'widget', embedLinkId: 'emb1' }, 'c', [], {})).rejects.toThrow('denied');
    expect(access.checkEmbedLinkCovers).toHaveBeenCalledWith('emb1', 'dst1', { cookie: undefined });
    expect(storage.set).not.toHaveBeenCalled();
    expect(storage.mget).not.toHaveBeenCalled();
    expect(revisions.getResourceRevisions).not.toHaveBeenCalled();
  });

  it('accepts an authorized embed and passes the cookie for private links', async () => {
    await service.watchRoom({ roomId: 'dst1', embedLinkId: 'emb1', cookie: 'session' }, 'c', [], {});
    expect(access.checkEmbedLinkCovers).toHaveBeenCalledWith('emb1', 'dst1', { cookie: 'session' });
    expect(storage.set).toHaveBeenCalledTimes(1);
  });

  it('rejects conflicting credentials and templates', async () => {
    await expect(service.watchRoom({ roomId: 'dst1', shareId: 'shr1', embedLinkId: 'emb1' }, 'c', [], {})).rejects.toThrow();
    nodes.isTemplate.mockResolvedValueOnce(true);
    await expect(service.watchRoom({ roomId: 'dst1', embedLinkId: 'emb1' }, 'c', [], {})).rejects.toThrow();
    expect(storage.set).not.toHaveBeenCalled();
  });

  it('preserves normal share and member checks', async () => {
    await service.watchRoom({ roomId: 'dst1', shareId: 'shr1' }, 'c', [], {});
    expect(shares.checkNodeHasOpenShare).toHaveBeenCalledWith('shr1', 'dst1');
    await service.watchRoom({ roomId: 'dst1', cookie: 'session' }, 'c', [], {});
    expect(nodes.checkUserForNode).toHaveBeenCalledWith('member', 'dst1');
    expect(nodes.checkNodePermission).toHaveBeenCalledWith('dst1', { cookie: 'session' });
    expect(access.checkEmbedLinkCovers).not.toHaveBeenCalled();
  });
});
