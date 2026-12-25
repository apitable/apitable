package com.apitable.automation.service.impl;


import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.apitable.AbstractIntegrationTest;
import com.apitable.automation.entity.AutomationRobotEntity;
import com.apitable.automation.entity.AutomationTriggerEntity;
import com.apitable.automation.model.AutomationTriggerDto;
import com.apitable.core.exception.BusinessException;
import com.apitable.mock.bean.MockUserSpace;
import com.apitable.shared.util.IdUtil;
import com.baomidou.mybatisplus.core.toolkit.IdWorker;
import java.math.BigInteger;
import java.util.Collections;
import java.util.List;
import org.junit.jupiter.api.Test;

public class AutomationTriggerServiceImplTest extends AbstractIntegrationTest {
    @Test
    public void testDeleteAutomationTrigger() {
        MockUserSpace userSpace = createSingleUserAndSpace();
        AutomationTriggerEntity trigger = AutomationTriggerEntity.builder()
            .id(BigInteger.valueOf(IdWorker.getId()))
            .robotId(IdUtil.createAutomationRobotId())
            .triggerId(IdUtil.createAutomationTriggerId())
            .triggerTypeId(IdUtil.createAutomationTriggerTypeId())
            .build();
        iAutomationTriggerService.create(trigger);
        iAutomationTriggerService.deleteByTriggerId(trigger.getRobotId(), trigger.getTriggerId(),
            userSpace.getUserId());
        List<AutomationTriggerDto> triggers = iAutomationTriggerService.getTriggersByRobotIds(
            Collections.singletonList(trigger.getRobotId()));
        assertThat(triggers).isEmpty();
    }

    @Test
    public void testRobotMustBelongToResource() {
        String robotId = IdUtil.createAutomationRobotId();
        iAutomationRobotService.create(AutomationRobotEntity.builder()
            .id(BigInteger.valueOf(IdWorker.getId()))
            .robotId(robotId)
            .resourceId("autOwner")
            .name("robot")
            .build());
        assertThatCode(() -> iAutomationRobotService.checkRobotBelongToResource(robotId,
            "autOwner")).doesNotThrowAnyException();
        // a robot can not be reached through another resource the user can edit
        assertThatThrownBy(() -> iAutomationRobotService.checkRobotBelongToResource(robotId,
            "autAttacker")).isInstanceOf(BusinessException.class);
        assertThatThrownBy(() -> iAutomationRobotService.checkRobotBelongToResource(robotId,
            null)).isInstanceOf(BusinessException.class);
        assertThat(iAutomationRobotService.getResourceIdByRobotId(robotId)).isEqualTo("autOwner");
    }

    @Test
    public void testTriggerMustBelongToRobot() {
        AutomationTriggerEntity trigger = AutomationTriggerEntity.builder()
            .id(BigInteger.valueOf(IdWorker.getId()))
            .robotId(IdUtil.createAutomationRobotId())
            .triggerId(IdUtil.createAutomationTriggerId())
            .triggerTypeId(IdUtil.createAutomationTriggerTypeId())
            .build();
        iAutomationTriggerService.create(trigger);
        assertThatCode(() -> iAutomationTriggerService.checkTriggerBelongToRobot(
            trigger.getRobotId(), trigger.getTriggerId())).doesNotThrowAnyException();
        assertThatThrownBy(() -> iAutomationTriggerService.checkTriggerBelongToRobot(
            IdUtil.createAutomationRobotId(), trigger.getTriggerId()))
            .isInstanceOf(BusinessException.class);
    }
}
