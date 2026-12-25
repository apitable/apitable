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

import { Injectable } from '@nestjs/common';
import { NodeService } from 'node/services/node.service';
import { PermissionException, ServerException } from 'shared/exception';
import { IAuthHeader } from 'shared/interfaces';
import { AutomationActionRepository } from '../repositories/automation.action.repository';
import { AutomationRobotRepository } from '../repositories/automation.robot.repository';
import { AutomationRunHistoryRepository } from '../repositories/automation.run.history.repository';
import { AutomationTriggerRepository } from '../repositories/automation.trigger.repository';

export type AutomationPermission = 'readable' | 'editable' | 'manageable';

/**
 * Permission checks for automation (robot / trigger / action / run history) endpoints.
 *
 * Every robot belongs to one resource (automation node or datasheet). Access to a robot, and to
 * its triggers, actions and run history, requires the same permission on that resource.
 */
@Injectable()
export class AutomationAccessService {
  constructor(
    private readonly nodeService: NodeService,
    private readonly automationRobotRepository: AutomationRobotRepository,
    private readonly automationTriggerRepository: AutomationTriggerRepository,
    private readonly automationActionRepository: AutomationActionRepository,
    private readonly automationRunHistoryRepository: AutomationRunHistoryRepository,
  ) {}

  /**
   * Check the user's permission on a resource that robots are attached to.
   *
   * @returns user id
   */
  async checkResource(resourceId: string, auth: IAuthHeader, permission: AutomationPermission): Promise<string> {
    if (!resourceId) {
      throw new ServerException(PermissionException.ACCESS_DENIED);
    }
    return await this.nodeService.checkUserNodePermission(resourceId, auth, permission);
  }

  /**
   * Check the user's permission on the resource the robot belongs to.
   *
   * @returns user id
   */
  async checkRobot(robotId: string, auth: IAuthHeader, permission: AutomationPermission): Promise<string> {
    const resourceId = robotId ? await this.automationRobotRepository.getActiveResourceIdByRobotId(robotId) : undefined;
    if (!resourceId) {
      throw new ServerException(PermissionException.ACCESS_DENIED);
    }
    return await this.checkResource(resourceId, auth, permission);
  }

  /**
   * Check the user's permission on the robot that owns the trigger.
   *
   * @returns user id
   */
  async checkTrigger(triggerId: string, auth: IAuthHeader, permission: AutomationPermission): Promise<string> {
    const trigger = triggerId ? await this.automationTriggerRepository.selectTriggerByTriggerId(triggerId) : undefined;
    if (!trigger?.robotId) {
      throw new ServerException(PermissionException.ACCESS_DENIED);
    }
    return await this.checkRobot(trigger.robotId, auth, permission);
  }

  /**
   * Check the user's permission on the robot that owns the action.
   *
   * @returns user id
   */
  async checkAction(actionId: string, auth: IAuthHeader, permission: AutomationPermission): Promise<string> {
    const robotRel = actionId ? await this.automationActionRepository.selectRobotRelByActionId(actionId).catch(() => undefined) : undefined;
    if (!robotRel?.robotId) {
      throw new ServerException(PermissionException.ACCESS_DENIED);
    }
    return await this.checkRobot(robotRel.robotId, auth, permission);
  }

  /**
   * Check the user's read permission on the robot that produced the run history task.
   */
  async checkRunHistoryTask(taskId: string, auth: IAuthHeader): Promise<void> {
    const robotId = taskId ? await this.automationRunHistoryRepository.selectRobotIdByTaskId(taskId) : undefined;
    if (!robotId) {
      throw new ServerException(PermissionException.ACCESS_DENIED);
    }
    await this.checkRobot(robotId, auth, 'readable');
  }
}
