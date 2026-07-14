import { BadRequestException } from '@nestjs/common';
import { JiraPriority, JiraIssueType } from './dto/jira-enums';
import { CreateJiraIssueParams } from './interfaces/jira-api.interface';

export function validateCreateIssueParams(params: CreateJiraIssueParams): void {
  if (!params.summary || params.summary.trim().length === 0) {
    throw new BadRequestException('Summary is required');
  }
  if (params.summary.length > 255) {
    throw new BadRequestException('Summary cannot exceed 255 characters');
  }

  if (!params.description || params.description.trim().length === 0) {
    throw new BadRequestException('Description is required');
  }
  if (params.description.length > 32767) {
    throw new BadRequestException('Description cannot exceed 32767 characters');
  }

  if (params.priority && !Object.values(JiraPriority).includes(params.priority as JiraPriority)) {
    throw new BadRequestException(
      `Invalid priority. Must be one of: ${Object.values(JiraPriority).join(', ')}`,
    );
  }

  if (
    params.issueType &&
    !Object.values(JiraIssueType).includes(params.issueType as JiraIssueType)
  ) {
    throw new BadRequestException(
      `Invalid issue type. Must be one of: ${Object.values(JiraIssueType).join(', ')}`,
    );
  }

  if (params.projectKey && !/^[A-Z0-9]+$/.test(params.projectKey)) {
    throw new BadRequestException('Project key must contain only uppercase letters and numbers');
  }
}

/**
 * Format a JS Date for a Jira "Date time picker" custom field.
 * The three SLA-milestone fields (customfield_12129/12131/12130) are datetime
 * fields. Vietnam has a fixed UTC+7 offset (no DST), so we render the instant in
 * +0700 explicitly — correct regardless of the server's own timezone, and it
 * avoids the date-off-by-one that a bare toISOString() (UTC 'Z') can produce.
 */
export function formatJiraDateTime(date: Date): string {
  const vn = new Date(date.getTime() + 7 * 3600 * 1000);
  const p = (n: number, len = 2) => String(n).padStart(len, '0');
  return (
    `${vn.getUTCFullYear()}-${p(vn.getUTCMonth() + 1)}-${p(vn.getUTCDate())}` +
    `T${p(vn.getUTCHours())}:${p(vn.getUTCMinutes())}:${p(vn.getUTCSeconds())}.${p(
      vn.getUTCMilliseconds(),
      3,
    )}+0700`
  );
}

export function formatDescription(text: string): any {
  const lines = text.split('\n');
  const content: any[] = [];
  const urlRegex = /(https?:\/\/[^\s]+)/g;

  for (const line of lines) {
    if (line.trim() === '') {
      continue;
    }

    // Parse line for URLs and create inline nodes
    const inlineContent: any[] = [];
    let lastIndex = 0;
    let match: RegExpExecArray | null;

    urlRegex.lastIndex = 0;
    while ((match = urlRegex.exec(line)) !== null) {
      // Text before URL
      if (match.index > lastIndex) {
        inlineContent.push({ type: 'text', text: line.substring(lastIndex, match.index) });
      }
      // URL as clickable link
      inlineContent.push({
        type: 'text',
        text: match[1],
        marks: [{ type: 'link', attrs: { href: match[1] } }],
      });
      lastIndex = match.index + match[1].length;
    }
    // Remaining text after last URL
    if (lastIndex < line.length) {
      inlineContent.push({ type: 'text', text: line.substring(lastIndex) });
    }
    /* istanbul ignore next -- defensive: a non-empty line always yields ≥1 inline node above */
    if (inlineContent.length === 0) {
      inlineContent.push({ type: 'text', text: line });
    }

    // Bold for label lines (e.g. "Khách hàng:", "Hệ thống:")
    const labelMatch = line.match(
      /^(Khách hàng|Hệ thống|Vấn đề|Mã tham chiếu|Chi tiết|Conversation|Issue|Category|Customer):\s*/,
    );
    if (labelMatch && inlineContent.length > 0 && inlineContent[0].type === 'text') {
      const label = labelMatch[0];
      const rest = inlineContent[0].text.substring(label.length);
      inlineContent[0] = { type: 'text', text: label, marks: [{ type: 'strong' }] };
      if (rest) {
        inlineContent.splice(1, 0, { type: 'text', text: rest });
      }
    }

    content.push({ type: 'paragraph', content: inlineContent });
  }

  if (content.length === 0) {
    content.push({
      type: 'paragraph',
      content: [{ type: 'text', text: text || 'No description' }],
    });
  }

  return { type: 'doc', version: 1, content };
}

interface CustomFieldConfig {
  customFieldTimeRaise: string;
  customFieldTimeResponse: string;
  customFieldTimeCompleted: string;
  customFieldTeamPic: string;
  customFieldCategory: string;
  customFieldTicketType: string;
}

export function mapCustomFields(
  params: CreateJiraIssueParams,
  fieldConfig: CustomFieldConfig,
  writeTimeFields = true,
): Record<string, any> {
  const fields: Record<string, any> = {};

  // SLA-milestone datetime fields — mirrored to Jira so the "Add date" fields on the issue
  // are auto-filled (verified datetime type: customfield_12129/12131/12130). Only written when
  // the target project actually has these fields (writeTimeFields), else Jira 400s the create.
  if (writeTimeFields && params.timeRaised) {
    fields[fieldConfig.customFieldTimeRaise] = formatJiraDateTime(params.timeRaised);
  }
  if (writeTimeFields && params.timeResponse) {
    fields[fieldConfig.customFieldTimeResponse] = formatJiraDateTime(params.timeResponse);
  }
  if (writeTimeFields && params.timeCompleted) {
    fields[fieldConfig.customFieldTimeCompleted] = formatJiraDateTime(params.timeCompleted);
  }

  if (params.teamPicId) {
    fields[fieldConfig.customFieldTeamPic] = { id: params.teamPicId };
  }
  if (params.categoryId) {
    fields[fieldConfig.customFieldCategory] = { id: params.categoryId };
  }
  if (params.ticketTypeId) {
    fields[fieldConfig.customFieldTicketType] = { id: params.ticketTypeId };
  }

  if (params.startDate) {
    fields['customfield_10823'] = params.startDate;
  }
  if (params.dueDate) {
    fields['duedate'] = params.dueDate;
  }

  return fields;
}

export function getUserFriendlyMessage(status: number, context: string): string {
  switch (status) {
    case 400:
      return `${context}: Invalid request data. Please check your input.`;
    case 401:
      return `${context}: Authentication failed. Please verify your Jira credentials.`;
    case 403:
      return `${context}: Access denied. Please check your Jira permissions.`;
    case 404:
      return `${context}: Resource not found. Please verify the issue key or project.`;
    case 429:
      return `${context}: Rate limit exceeded. Please try again later.`;
    case 500:
    case 502:
    case 503:
      return `${context}: Jira service is temporarily unavailable. Please try again later.`;
    default:
      return `${context}: An error occurred. Please try again or contact support.`;
  }
}
