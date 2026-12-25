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
import { NodeService } from 'node/services/node.service';
import { ServerException } from 'shared/exception';
import { AutomationActionRepository } from '../repositories/automation.action.repository';
import { AutomationRobotRepository } from '../repositories/automation.robot.repository';
import { AutomationRunHistoryRepository } from '../repositories/automation.run.history.repository';
import { AutomationTriggerRepository } from '../repositories/automation.trigger.repository';
import { AutomationAccessService } from './automation.access.service';

describe('AutomationAccessService', () => {
  let moduleFixture: TestingModule;
  let service: AutomationAccessService;
  let nodeService: NodeService;
  let robotRepo: AutomationRobotRepository;
  let triggerRepo: AutomationTriggerRepository;
  let actionRepo: AutomationActionRepository;
  let historyRepo: AutomationRunHistoryRepository;
  const auth = { cookie: 'c' };

  beforeEach(async () => {
    moduleFixture = await Test.createTestingModule({
      providers: [
        AutomationAccessService,
        { provide: NodeService, useValue: { checkUserNodePermission: jest.fn().mockResolvedValue('user1') } },
        { provide: AutomationRobotRepository, useValue: { getActiveResourceIdByRobotId: jest.fn() } },
        { provide: AutomationTriggerRepository, useValue: { selectTriggerByTriggerId: jest.fn() } },
        { provide: AutomationActionRepository, useValue: { selectRobotRelByActionId: jest.fn() } },
        { provide: AutomationRunHistoryRepository, useValue: { selectRobotIdByTaskId: jest.fn() } },
      ],
    }).compile();
    service = moduleFixture.get(AutomationAccessService);
    nodeService = moduleFixture.get(NodeService);
    robotRepo = moduleFixture.get(AutomationRobotRepository);
    triggerRepo = moduleFixture.get(AutomationTriggerRepository);
    actionRepo = moduleFixture.get(AutomationActionRepository);
    historyRepo = moduleFixture.get(AutomationRunHistoryRepository);
  });

  afterEach(async () => {
    await moduleFixture.close();
  });

  it('checks permission on the resource the robot belongs to', async () => {
    jest.spyOn(robotRepo, 'getActiveResourceIdByRobotId').mockResolvedValue('autOwner');
    await expect(service.checkRobot('arb1', auth, 'editable')).resolves.toBe('user1');
    expect(nodeService.checkUserNodePermission).toHaveBeenCalledWith('autOwner', auth, 'editable');
  });

  it('rejects unknown or deleted robot', async () => {
    jest.spyOn(robotRepo, 'getActiveResourceIdByRobotId').mockResolvedValue(undefined);
    await expect(service.checkRobot('arbGone', auth, 'readable')).rejects.toBeInstanceOf(ServerException);
    expect(nodeService.checkUserNodePermission).not.toHaveBeenCalled();
  });

  it('propagates permission denial from the resource', async () => {
    jest.spyOn(robotRepo, 'getActiveResourceIdByRobotId').mockResolvedValue('autVictim');
    jest.spyOn(nodeService, 'checkUserNodePermission').mockRejectedValue(new Error('denied'));
    await expect(service.checkRobot('arbVictim', auth, 'editable')).rejects.toThrow('denied');
  });

  it('resolves trigger to its robot', async () => {
    jest.spyOn(triggerRepo, 'selectTriggerByTriggerId').mockResolvedValue({ robotId: 'arb1' } as any);
    jest.spyOn(robotRepo, 'getActiveResourceIdByRobotId').mockResolvedValue('autOwner');
    await service.checkTrigger('atr1', auth, 'editable');
    expect(robotRepo.getActiveResourceIdByRobotId).toHaveBeenCalledWith('arb1');
  });

  it('rejects unknown trigger', async () => {
    jest.spyOn(triggerRepo, 'selectTriggerByTriggerId').mockResolvedValue(undefined);
    await expect(service.checkTrigger('atrX', auth, 'editable')).rejects.toBeInstanceOf(ServerException);
  });

  it('resolves action to its robot and rejects unknown action', async () => {
    jest.spyOn(actionRepo, 'selectRobotRelByActionId').mockResolvedValue({ robotId: 'arb1' } as any);
    jest.spyOn(robotRepo, 'getActiveResourceIdByRobotId').mockResolvedValue('autOwner');
    await service.checkAction('aac1', auth, 'editable');
    expect(robotRepo.getActiveResourceIdByRobotId).toHaveBeenCalledWith('arb1');

    jest.spyOn(actionRepo, 'selectRobotRelByActionId').mockRejectedValue(new Error('EntityNotFound'));
    await expect(service.checkAction('aacX', auth, 'editable')).rejects.toBeInstanceOf(ServerException);
  });

  it('requires read permission for run history task', async () => {
    jest.spyOn(historyRepo, 'selectRobotIdByTaskId').mockResolvedValue('arb1');
    jest.spyOn(robotRepo, 'getActiveResourceIdByRobotId').mockResolvedValue('autOwner');
    await service.checkRunHistoryTask('task1', auth);
    expect(nodeService.checkUserNodePermission).toHaveBeenCalledWith('autOwner', auth, 'readable');

    jest.spyOn(historyRepo, 'selectRobotIdByTaskId').mockResolvedValue(undefined);
    await expect(service.checkRunHistoryTask('taskX', auth)).rejects.toBeInstanceOf(ServerException);
  });
});
