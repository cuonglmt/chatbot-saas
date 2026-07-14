import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../common/services/prisma.service';
import { TriggerConfig } from './interfaces/jira-trigger.interface';

@Injectable()
export class JiraTriggerConfigService {
  private readonly logger = new Logger(JiraTriggerConfigService.name);

  constructor(private readonly prisma: PrismaService) {}

  async getTriggerConfig(organizationId: string): Promise<TriggerConfig> {
    const org = await this.prisma.organization.findUnique({
      where: { id: organizationId },
      select: { jiraConfig: true },
    });

    const defaultConfig: TriggerConfig = {
      enabled: true,
      conditions: {
        lowConfidence: { threshold: 0.5, enabled: false },
        escalatedStatus: true,
        manualTrigger: true,
        unresolved: { hoursThreshold: 24, enabled: false },
      },
      ticketDefaults: {
        priority: process.env.JIRA_DEFAULT_PRIORITY || 'Medium',
        issueType: process.env.JIRA_ISSUE_TYPE || 'Task',
        picIdJira: process.env.JIRA_DEFAULT_PIC_ID || '',
        labels: ['chatbot', 'support'],
      },
    };

    if (org?.jiraConfig) {
      return { ...defaultConfig, ...(org.jiraConfig as any) };
    }

    return defaultConfig;
  }

  async updateTriggerConfig(
    organizationId: string,
    config: Partial<TriggerConfig>,
  ): Promise<TriggerConfig> {
    const currentConfig = await this.getTriggerConfig(organizationId);
    const updatedConfig = { ...currentConfig, ...config };

    await this.prisma.organization.update({
      where: { id: organizationId },
      data: { jiraConfig: updatedConfig as any },
    });

    this.logger.log(`Updated Jira trigger config for org ${organizationId}`);

    return updatedConfig;
  }

  async shouldCreateTicket(
    organizationId: string,
    conversation: any,
    config: TriggerConfig,
  ): Promise<boolean> {
    const { conditions } = config;

    if (conditions.escalatedStatus && conversation.status === 'escalated') {
      this.logger.debug('Trigger: conversation escalated');
      return true;
    }

    if (conditions.lowConfidence?.enabled && conversation.aiConfidence !== undefined) {
      if (conversation.aiConfidence < conditions.lowConfidence.threshold) {
        this.logger.debug(`Trigger: low AI confidence (${conversation.aiConfidence})`);
        return true;
      }
    }

    if (conditions.unresolved?.enabled) {
      const hoursThreshold = conditions.unresolved.hoursThreshold;
      const hoursSinceCreated =
        (Date.now() - new Date(conversation.createdAt).getTime()) / (1000 * 60 * 60);

      if (hoursSinceCreated > hoursThreshold && conversation.status !== 'resolved') {
        this.logger.debug(`Trigger: unresolved for ${hoursSinceCreated.toFixed(1)}h`);
        return true;
      }
    }

    return false;
  }
}
