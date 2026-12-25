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

import { generateRandomString } from '@apitable/core';
import { Body, Controller, Delete, Headers, Param, Patch, Post } from '@nestjs/common';
import { isEmpty } from 'lodash';
import { AutomationActionRepository } from '../repositories/automation.action.repository';
import { ActionCreateRo } from '../ros/action.create.ro';
import { AutomationAccessService } from '../services/automation.access.service';
import { RobotActionService } from '../services/robot.action.service';

@Controller(['nest/v1/robots/actions', 'nest/v1/automation/actions'])
export class RobotActionController {
  constructor(
    private readonly automationActionRepository: AutomationActionRepository,
    private readonly automationActionService: RobotActionService,
    private readonly automationAccessService: AutomationAccessService,
  ) {
  }

  @Post(['/'])
  async createAction(@Body() action: ActionCreateRo, @Headers('cookie') cookie: string) {
    const userId = await this.automationAccessService.checkRobot(action.robotId, { cookie }, 'editable');
    await this.automationActionService.checkCreateActionCount(action.robotId);
    const actionId =`aac${generateRandomString(15)}`;
    if (!isEmpty(action.prevActionId)) {
      const actions = await this.automationActionRepository.selectActionBaseInfosByRobotIds([action.robotId]);
      const oldNextAction = actions.filter(i => i.prevActionId == action.prevActionId)[0];
      if (oldNextAction) {
        await this.automationActionRepository.updateRobotPrevActionIdByOldPrevActionId(userId, action.robotId,
          actionId, oldNextAction.prevActionId!);
      }
    }
    return await this.automationActionRepository.createAction(actionId, action, userId);
  }

  @Patch(['/:actionId'])
  async changeActionTypeId(
    @Param('actionId') actionId: string,
    @Body() data: { actionTypeId?: string, input?: object },
    @Headers('cookie') cookie: string
  ) {
    const userId = await this.automationAccessService.checkAction(actionId, { cookie }, 'editable');
    if (data.actionTypeId) {
      return this.automationActionRepository.changeActionTypeId(actionId, data.actionTypeId, userId);
    }
    if (data.input) {
      return this.automationActionRepository.updateActionInput(actionId, data.input, userId);
    }
    return { ok: false, msg: 'nothing changed' };
  }

  @Delete(['/:actionId'])
  async deleteRobotAction(
    @Param('actionId') actionId: string,
    @Headers('cookie') cookie: string
  ) {
    const userId = await this.automationAccessService.checkAction(actionId, { cookie }, 'editable');
    return this.automationActionService.deleteRobotActionByActionId(userId, actionId);
  }
}
