/**
 * Jira priority levels
 * Based on standard Jira Cloud configuration
 */
export enum JiraPriority {
  HIGHEST = 'Highest',
  HIGH = 'High',
  MEDIUM = 'Medium',
  LOW = 'Low',
  LOWEST = 'Lowest',
}

/**
 * Common Jira issue types
 * Extend based on your Jira project configuration
 */
export enum JiraIssueType {
  TASK = 'Task',
  BUG = 'Bug',
  STORY = 'Story',
  EPIC = 'Epic',
  SUBTASK = 'Sub-task',
}
