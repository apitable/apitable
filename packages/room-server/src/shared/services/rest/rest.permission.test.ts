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

import { checkEmbedFieldScope } from 'node/services/embed.link.access';
import { of } from 'rxjs';
import { RestService } from './rest.service';

jest.mock('@apitable/core', () => ({ IDPrefix: { EmbedLink: 'emb' } }));
jest.mock('node/services/embed.link.access', () => ({ checkEmbedFieldScope: jest.fn() }));
jest.mock('app.environment', () => ({}));
jest.mock('shared/common', () => ({}));
jest.mock('shared/helpers', () => ({ HttpHelper: jest.requireActual('shared/helpers/http.helper') }));
jest.mock('shared/exception', () => ({ CommonException: { UNAUTHORIZED: 201 }, ServerException: Error }));
jest.mock('./response.code.handler', () => ({}));
jest.mock('@apitable/core/dist/modules/space/api/url.space', () => ({}));

describe('room-server permission requests', () => {
  const set = jest.fn();
  const http = {
    axiosRef: { interceptors: { request: { use: jest.fn() }, response: { use: jest.fn() } } },
    get: jest.fn().mockReturnValue(of({ data: {} })),
    post: jest.fn().mockReturnValue(of({ data: [] })),
  };
  const service = new RestService(http as any, { getClient: () => ({ set }) } as any);

  beforeEach(() => {
    jest.clearAllMocks();
    (checkEmbedFieldScope as jest.Mock).mockResolvedValue({ permissionType: 'readOnly', updatedBy: '21' });
    set.mockResolvedValue('OK');
  });

  it('does not delegate an arbitrary user ID in session, API or ordinary share requests', async () => {
    await service.getFieldPermission({ cookie: 'session', userId: '999' }, 'dstTest', 'shrTest');
    expect(http.get).toHaveBeenCalledWith('internal/node/dstTest/field/permission', {
      headers: { Cookie: 'session' }, params: { shareId: 'shrTest' }, maxRedirects: 0,
    });
    await service.getNodesFieldPermission({ token: 'Bearer uskTest', userId: '999' }, ['dstTest']);
    expect(http.post).toHaveBeenCalledWith('internal/node/field/permission', { nodeIds: ['dstTest'] }, {
      headers: { Authorization: 'Bearer uskTest' }, maxRedirects: 0,
    });
    expect(set).not.toHaveBeenCalled();
  });

  it('scopes delegation to embed field lookups and disables redirects', async () => {
    const expected = {
      headers: { 'X-Room-Permission-Grant': expect.stringMatching(/^[a-f0-9]{64}$/) }, maxRedirects: 0,
    };
    await service.getFieldPermission({ userId: '21' }, 'dstTest', 'embTest');
    expect(http.get).toHaveBeenCalledWith('internal/node/dstTest/field/permission', {
      ...expected, params: { shareId: 'embTest' },
    });
    await service.getNodesFieldPermission({ userId: '21' }, ['dstTest'], 'embTest');
    expect(http.post).toHaveBeenCalledWith('internal/node/field/permission', {
      nodeIds: ['dstTest'], shareId: 'embTest',
    }, expected);
    const single = http.get.mock.calls[0][1].headers['X-Room-Permission-Grant'];
    const batch = http.post.mock.calls[0][2].headers['X-Room-Permission-Grant'];
    expect(single).not.toEqual(batch);
    for (const id of [single, batch]) {
      expect(set).toHaveBeenCalledWith('apitable:room-permission:' + id,
        JSON.stringify({ purpose: 'fields', shareId: 'embTest', nodeIds: ['dstTest'], owner: '21' }), 'EX', 15, 'NX');
    }
  });

  it('never delegates the caller-supplied ID or a private link owner', async () => {
    await service.getFieldPermission({ cookie: 'session', userId: '999' }, 'dstTest', 'embTest');
    expect(checkEmbedFieldScope).toHaveBeenCalledWith('embTest', ['dstTest']);
    expect(http.get.mock.calls[0][1].headers).toEqual({ Cookie: 'session' });
    (checkEmbedFieldScope as jest.Mock).mockResolvedValueOnce({ permissionType: 'privateEdit', updatedBy: '21' });
    await service.getNodesFieldPermission({ userId: '21', cookie: 'session' }, ['dstTest'], 'embTest');
    expect(http.post.mock.calls[0][2].headers).toEqual({ Cookie: 'session' });
    expect(set).not.toHaveBeenCalled();
  });

  it('authenticates subscription lookups without delegating an identity', async () => {
    await service.getUsersNodePermission({ cookie: 'session' }, 'dstTest', ['22']);
    expect(http.post).toHaveBeenCalledWith('internal/nodes/dstTest/users/permissions', { userIds: ['22'] }, {
      headers: { Cookie: 'session', 'X-Room-Permission-Grant': expect.stringMatching(/^[a-f0-9]{64}$/) }, maxRedirects: 0,
    });
    expect(JSON.parse(set.mock.calls[0][1])).toEqual({ purpose: 'subscribers', nodeIds: ['dstTest'], userIds: ['22'] });
  });

  it('fails closed if the grant cannot be stored', async () => {
    set.mockResolvedValue(null);
    await expect(service.getFieldPermission({ userId: '21' }, 'dstTest', 'embTest')).rejects.toThrow();
    await expect(service.getUsersNodePermission({}, 'dstTest', ['22'])).rejects.toThrow();
    expect(http.get).not.toHaveBeenCalled();
    expect(http.post).not.toHaveBeenCalled();
  });
});
