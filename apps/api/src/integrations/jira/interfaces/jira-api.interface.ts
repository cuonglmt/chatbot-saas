export interface CreateJiraIssueParams {
  projectKey?: string;
  summary: string;
  description: string;
  issueType?: string;
  priority?: string;
  assigneeId?: string;
  labels?: string[];
  customFields?: Record<string, any>;
  timeRaised?: Date;
  timeResponse?: Date;
  timeCompleted?: Date;
  teamPicId?: string;
  categoryId?: string;
  ticketTypeId?: string;
  startDate?: string;
  dueDate?: string;
}

export interface JiraIssueResponse {
  id: string;
  key: string;
  self: string;
  fields: {
    summary: string;
    description: any;
    status: { name: string };
    assignee: { accountId: string; displayName: string } | null;
    priority: { name: string };
    created: string;
    updated: string;
  };
}

export interface JiraTransition {
  id: string;
  name: string;
  to: { id: string; name: string };
}
