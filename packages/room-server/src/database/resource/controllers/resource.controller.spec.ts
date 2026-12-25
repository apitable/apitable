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

import { ResourceType } from '@apitable/core';
import { ResourceController } from './resource.controller';

describe('Changeset read permissions', () => {
  const user = { getMe: jest.fn() };
  const entries = { checkResourceEntry: jest.fn() };
  const history = { getChangesetList: jest.fn(), getMaxRevision: jest.fn() };
  const node = { checkUserForNode: jest.fn(), checkNodePermission: jest.fn() };
  const shares = { checkNodeHasOpenShare: jest.fn() };
  const roles = { getNodePermission: jest.fn() };
  const meta = { getFieldMapByDstId: jest.fn() };
  const controller = new ResourceController(
    user as any, entries as any, history as any, node as any, shares as any, roles as any, meta as any, {} as any, {} as any,
  );
  const query = { resourceType: ResourceType.Datasheet, sourceId: 'dstSource', startRevision: 1, endRevision: 3 };
  const member = () => controller.getChangesetList('session', 'dstTarget', query);
  const shared = () => controller.getShareChangesetList('shrTest', 'dstTarget', query);

  beforeEach(() => {
    jest.resetAllMocks();
    user.getMe.mockResolvedValue({ userId: 'member' });
    roles.getNodePermission.mockResolvedValue({
      readable: true,
      fieldPermissionMap: {
        fldHidden: { permission: { readable: false } },
        fldVisible: { permission: { readable: true, editable: false } },
      },
    });
    meta.getFieldMapByDstId.mockResolvedValue({ fldHidden: {}, fldVisible: {} });
    history.getMaxRevision.mockResolvedValue(100);
    history.getChangesetList.mockResolvedValue([]);
  });

  it('checks the member against the target before reading linked history', async () => {
    roles.getNodePermission.mockResolvedValue({ readable: false });
    await expect(member()).rejects.toThrow();
    expect(node.checkUserForNode).toHaveBeenCalledWith('member', 'dstTarget');
    expect(roles.getNodePermission).toHaveBeenCalledWith('dstTarget', { cookie: 'session' }, { main: true, internal: true });
    expect(entries.checkResourceEntry).not.toHaveBeenCalled();
    expect(history.getChangesetList).not.toHaveBeenCalled();
  });

  it('requires space membership even when the resource is readable', async () => {
    node.checkUserForNode.mockRejectedValue(new Error('not a member'));
    await expect(member()).rejects.toThrow('not a member');
    expect(roles.getNodePermission).not.toHaveBeenCalled();
    expect(history.getChangesetList).not.toHaveBeenCalled();
  });

  it('requires an active share covering the target before reading even its revision', async () => {
    shares.checkNodeHasOpenShare.mockRejectedValue(new Error('outside share'));
    await expect(shared()).rejects.toThrow('outside share');
    expect(shares.checkNodeHasOpenShare).toHaveBeenCalledWith('shrTest', 'dstTarget');
    expect(roles.getNodePermission).not.toHaveBeenCalled();
    expect(history.getMaxRevision).not.toHaveBeenCalled();
    expect(history.getChangesetList).not.toHaveBeenCalled();
  });

  it('uses the share field permissions for the target without a member identity', async () => {
    await shared();
    expect(roles.getNodePermission).toHaveBeenCalledWith('dstTarget', {}, { main: true, internal: false, shareId: 'shrTest' });
    expect(user.getMe).not.toHaveBeenCalled();
    expect(history.getMaxRevision).toHaveBeenCalledWith('dstTarget', ResourceType.Datasheet);
  });

  it('keeps source authorization as an additional constraint on linked reads', async () => {
    node.checkNodePermission.mockRejectedValue(new Error('denied'));
    await expect(member()).rejects.toThrow('denied');
    expect(node.checkNodePermission).toHaveBeenCalledWith('dstSource', { cookie: 'session' });
    shares.checkNodeHasOpenShare.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('outside share'));
    await expect(shared()).rejects.toThrow('outside share');
    expect(shares.checkNodeHasOpenShare).toHaveBeenNthCalledWith(2, 'shrTest', 'dstSource');
    expect(history.getChangesetList).not.toHaveBeenCalled();
  });

  it('reads the directly authorized target with no other node check when the permission map is absent', async () => {
    roles.getNodePermission.mockResolvedValue({ readable: true });
    const action = { n: 'OI', p: ['recordMap', 'rec', 'data', 'fldVisible'], oi: 'public' };
    const data = [{ revision: 1, operations: [{ cmd: 'SetRecords', actions: [action] }] }];
    history.getChangesetList.mockResolvedValue(data);
    expect(await controller.getChangesetList('session', 'dstTarget', { ...query, sourceId: 'dstTarget' })).toEqual(data);
    expect(node.checkNodePermission).not.toHaveBeenCalled();
    expect(roles.getNodePermission).toHaveBeenCalledTimes(1);
  });

  it.each([member, shared])('retains the relationship check for authorized reads %#', async read => {
    entries.checkResourceEntry.mockRejectedValue(new Error('not linked'));
    await expect(read()).rejects.toThrow('not linked');
    expect(entries.checkResourceEntry).toHaveBeenCalledWith('dstTarget', ResourceType.Datasheet, 'dstSource');
    expect(history.getChangesetList).not.toHaveBeenCalled();
  });

  it.each([member, shared])('keeps revisions and visible edits while removing protected operations %#', async read => {
    const visible = { n: 'OR', p: ['recordMap', 'rec', 'data', 'fldVisible'], oi: 'new', od: 'old' };
    const hidden = { n: 'OR', p: ['recordMap', 'rec', 'data', 'fldHidden'], oi: 'private new', od: 'private old' };
    const removed = { n: 'OI', p: ['recordMap', 'rec', 'data', 'fldRemoved'], oi: 'deleted column' };
    const changesets = [
      { revision: 1, messageId: 'm1', operations: [{ cmd: 'SetRecords', actions: [hidden, removed] }] },
      { revision: 2, messageId: 'm2', operations: [
        { cmd: 'SetRecords', actions: [visible, hidden], fieldTypeMap: { fldVisible: 1, fldHidden: 2 } },
      ] },
    ];
    history.getChangesetList.mockResolvedValue(changesets);
    expect(await read()).toEqual([
      { revision: 1, messageId: 'm1', operations: [] },
      { revision: 2, messageId: 'm2', operations: [{ cmd: 'SetRecords', actions: [visible], fieldTypeMap: { fldVisible: 1 } }] },
    ]);
    expect(meta.getFieldMapByDstId).toHaveBeenCalledWith('dstTarget');
    expect(changesets[0]!.operations[0]!.actions).toEqual([hidden, removed]);
  });

  it('projects both row images, including nested metadata, without modifying JSON stored in visible cells', async () => {
    const data = { fldVisible: { data: { anyKey: 'ok' } }, fldHidden: 'private' };
    const record = { id: 'rec', data, recordMeta: { fieldUpdatedMap: { fldHidden: 1 }, fieldExtraMap: { fldHidden: 2 } },
      changesets: [{ operations: ['private'] }] };
    const action = { n: 'OR', p: ['recordMap', 'rec'], oi: record, od: record };
    history.getChangesetList.mockResolvedValue([{ operations: [{ cmd: 'SetRecords', actions: [action] }] }]);
    const projected = { id: 'rec', data: { fldVisible: data.fldVisible }, recordMeta: { fieldUpdatedMap: {}, fieldExtraMap: {} } };
    expect((await shared())[0]!.operations[0]!.actions).toEqual([{ ...action, oi: projected, od: projected }]);
    expect(record.data.fldHidden).toBe('private');
  });

  it('filters snapshots, column definitions, whole cell maps and nested cell edits', async () => {
    const fields = { fldVisible: 1, fldHidden: 2 };
    const snapshot = { meta: { fieldMap: fields }, recordMap: { rec: { data: fields } } };
    const actions = [
      { n: 'OI', p: [], oi: snapshot },
      { n: 'OD', p: ['recordMap', 'rec', 'data'], od: fields },
      { n: 'OD', p: ['meta', 'fieldMap', 'fldHidden'], od: 'private' },
      { n: 'LD', p: ['recordMap', 'rec', 'data', 'fldHidden', 0], ld: 'private' },
      { n: 'OI', p: ['recordMap', 'rec', 'recordMeta', 'fieldExtraMap', 'fldHidden'], oi: 'private' },
    ];
    history.getChangesetList.mockResolvedValue([{ operations: [{ cmd: 'Init', actions }] }]);
    const allowed = { fldVisible: 1 };
    expect((await member())[0]!.operations[0]!.actions).toEqual([
      { n: 'OI', p: [], oi: { meta: { fieldMap: allowed }, recordMap: { rec: { data: allowed } } } },
      { n: 'OD', p: ['recordMap', 'rec', 'data'], od: allowed },
    ]);
  });

  it('fails closed if field metadata cannot establish a readable field', async () => {
    meta.getFieldMapByDstId.mockResolvedValue({ fldHidden: {} });
    await expect(shared()).rejects.toThrow();
    expect(history.getChangesetList).not.toHaveBeenCalled();
  });

  it('accepts the full 100-revision window as HTTP query strings', async () => {
    await controller.getShareChangesetList('shrTest', 'dstTarget', { resourceType: '0', startRevision: '1', endRevision: '101' });
    expect(history.getMaxRevision).toHaveBeenCalledWith('dstTarget', ResourceType.Datasheet);
    expect(history.getChangesetList).toHaveBeenCalledWith('dstTarget', ResourceType.Datasheet, 1, 101);
  });

  it.each([null, undefined, 101, 1])('rejects a missing or out-of-window share revision %s', async revision => {
    history.getMaxRevision.mockResolvedValue(revision);
    await expect(shared()).rejects.toThrow();
    expect(history.getChangesetList).not.toHaveBeenCalled();
  });

  it.each([{ startRevision: -1 }, { endRevision: 102 }, { startRevision: 3 }, { resourceType: ResourceType.Dashboard }])(
    'rejects invalid requests %j before reading changesets', async invalid => {
      await expect(controller.getChangesetList('session', 'dstTarget', { ...query, ...invalid })).rejects.toThrow();
      expect(history.getChangesetList).not.toHaveBeenCalled();
    },
  );

  it('leaves authorized dashboard revisions intact without querying datasheet fields', async () => {
    const changes = [{ revision: 1, operations: [{ cmd: 'UpdateDashboard', actions: [] }] }];
    history.getChangesetList.mockResolvedValue(changes);
    expect(await controller.getChangesetList('session', 'dsb1', {
      resourceType: ResourceType.Dashboard, startRevision: 1, endRevision: 2,
    })).toEqual(changes);
    expect(meta.getFieldMapByDstId).not.toHaveBeenCalled();
  });
});
