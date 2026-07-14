import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { IncomingWebhook } from '@slack/webhook';
import * as nodemailer from 'nodemailer';

export interface Alert {
  severity: 'critical' | 'warning' | 'info';
  title: string;
  message: string;
  details?: Record<string, any>;
  timestamp: Date;
}

@Injectable()
export class AlertService {
  private readonly logger = new Logger(AlertService.name);
  private readonly slackWebhook?: IncomingWebhook;
  private readonly emailTransporter?: nodemailer.Transporter;
  private readonly alertCooldowns: Map<string, number> = new Map();

  constructor(private configService: ConfigService) {
    // Initialize Slack webhook
    const slackWebhookUrl = this.configService.get('SLACK_WEBHOOK_URL');
    if (slackWebhookUrl) {
      this.slackWebhook = new IncomingWebhook(slackWebhookUrl);
      this.logger.log('Slack webhook initialized');
    }

    // Initialize email transporter
    const smtpHost = this.configService.get('SMTP_HOST');
    const smtpPort = this.configService.get('SMTP_PORT');
    const smtpUser = this.configService.get('SMTP_USER');
    const smtpPass = this.configService.get('SMTP_PASS');

    if (smtpHost && smtpUser) {
      this.emailTransporter = nodemailer.createTransport({
        host: smtpHost,
        port: parseInt(smtpPort || '587'),
        secure: smtpPort === '465',
        auth: {
          user: smtpUser,
          pass: smtpPass,
        },
      });
      this.logger.log('Email transporter initialized');
    }
  }

  /**
   * Send alert to configured channels
   */
  async sendAlert(alert: Alert): Promise<void> {
    // Check cooldown to prevent spam
    const cooldownKey = `${alert.severity}-${alert.title}`;
    const lastAlertTime = this.alertCooldowns.get(cooldownKey);
    const cooldownPeriod = alert.severity === 'critical' ? 5 * 60 * 1000 : 30 * 60 * 1000; // 5min for critical, 30min for others

    if (lastAlertTime && Date.now() - lastAlertTime < cooldownPeriod) {
      this.logger.debug(`Alert throttled: ${alert.title}`);
      return;
    }

    this.alertCooldowns.set(cooldownKey, Date.now());

    // Prune expired cooldowns to prevent memory leak (keep map bounded)
    if (this.alertCooldowns.size > 100) {
      const now = Date.now();
      const maxCooldown = 30 * 60 * 1000;
      for (const [key, time] of this.alertCooldowns) {
        if (now - time > maxCooldown) {
          this.alertCooldowns.delete(key);
        }
      }
    }

    // Log alert
    this.logger.warn(`[${alert.severity.toUpperCase()}] ${alert.title}: ${alert.message}`);

    // Send to Slack
    if (this.slackWebhook) {
      await this.sendSlackAlert(alert);
    }

    // Send email
    if (this.emailTransporter) {
      await this.sendEmailAlert(alert);
    }
  }

  /**
   * Send alert to Slack
   */
  private async sendSlackAlert(alert: Alert): Promise<void> {
    try {
      const color = {
        critical: '#ff0000',
        warning: '#ffaa00',
        info: '#0099ff',
      }[alert.severity];

      const emoji = {
        critical: ':rotating_light:',
        warning: ':warning:',
        info: ':information_source:',
      }[alert.severity];

      await this.slackWebhook!.send({
        text: `${emoji} *${alert.title}*`,
        attachments: [
          {
            color,
            fields: [
              {
                title: 'Severity',
                value: alert.severity.toUpperCase(),
                short: true,
              },
              {
                title: 'Time',
                value: alert.timestamp.toISOString(),
                short: true,
              },
              {
                title: 'Message',
                value: alert.message,
                short: false,
              },
              ...(alert.details
                ? Object.entries(alert.details).map(([key, value]) => ({
                    title: key,
                    value: String(value),
                    short: true,
                  }))
                : []),
            ],
          },
        ],
      });

      this.logger.log(`Slack alert sent: ${alert.title}`);
    } catch (error) {
      this.logger.error('Failed to send Slack alert:', error);
    }
  }

  /**
   * Send alert via email
   */
  private async sendEmailAlert(alert: Alert): Promise<void> {
    try {
      const emailTo = this.configService.get('ALERT_EMAIL_TO');
      if (!emailTo) {
        return;
      }

      const subject = `[${alert.severity.toUpperCase()}] ${alert.title}`;
      const html = `
        <h2>${alert.title}</h2>
        <p><strong>Severity:</strong> ${alert.severity}</p>
        <p><strong>Time:</strong> ${alert.timestamp.toISOString()}</p>
        <p><strong>Message:</strong> ${alert.message}</p>
        ${
          alert.details
            ? `
          <h3>Details:</h3>
          <ul>
            ${Object.entries(alert.details)
              .map(([key, value]) => `<li><strong>${key}:</strong> ${value}</li>`)
              .join('')}
          </ul>
        `
            : ''
        }
      `;

      await this.emailTransporter!.sendMail({
        from: this.configService.get('SMTP_FROM') || this.configService.get('SMTP_USER'),
        to: emailTo,
        subject,
        html,
      });

      this.logger.log(`Email alert sent: ${alert.title}`);
    } catch (error) {
      this.logger.error('Failed to send email alert:', error);
    }
  }

  /**
   * Queue health alert
   */
  async queueHealthAlert(queueName: string, issue: string, metrics: Record<string, any>) {
    await this.sendAlert({
      severity: 'warning',
      title: `Queue Health Issue: ${queueName}`,
      message: issue,
      details: metrics,
      timestamp: new Date(),
    });
  }

  /**
   * Queue failure alert
   */
  async queueFailureAlert(queueName: string, failureRate: number, details: Record<string, any>) {
    await this.sendAlert({
      severity: 'critical',
      title: `High Failure Rate: ${queueName}`,
      message: `Queue ${queueName} has ${failureRate.toFixed(1)}% failure rate`,
      details,
      timestamp: new Date(),
    });
  }

  /**
   * Queue delay alert
   */
  async queueDelayAlert(queueName: string, avgWaitTime: number) {
    await this.sendAlert({
      severity: 'warning',
      title: `High Queue Delay: ${queueName}`,
      message: `Average wait time is ${avgWaitTime.toFixed(1)}s`,
      details: {
        queue: queueName,
        avgWaitTimeSeconds: avgWaitTime,
      },
      timestamp: new Date(),
    });
  }
}
