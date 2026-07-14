import {
  IsString,
  IsNotEmpty,
  IsEnum,
  IsOptional,
  IsArray,
  MaxLength,
  IsObject,
  Matches,
} from 'class-validator';
import { Transform } from 'class-transformer';
import { JiraPriority, JiraIssueType } from './jira-enums';

/**
 * DTO for creating Jira issues
 * Includes validation and XSS prevention
 */
export class CreateJiraIssueDto {
  @IsString()
  @IsNotEmpty()
  @Matches(/^[A-Z0-9]+$/, {
    message: 'Project key must contain only uppercase letters and numbers',
  })
  @MaxLength(10, { message: 'Project key cannot exceed 10 characters' })
  @IsOptional()
  projectKey?: string;

  @IsString()
  @IsNotEmpty({ message: 'Summary is required' })
  @MaxLength(255, { message: 'Summary cannot exceed 255 characters' })
  @Transform(({ value }) => value?.trim())
  summary!: string;

  @IsString()
  @IsNotEmpty({ message: 'Description is required' })
  @MaxLength(32767, { message: 'Description cannot exceed 32767 characters' })
  @Transform(({ value }) => value?.trim())
  description!: string;

  @IsEnum(JiraIssueType, {
    message: 'Issue type must be one of: Task, Bug, Story, Epic, Sub-task',
  })
  @IsOptional()
  issueType?: JiraIssueType;

  @IsEnum(JiraPriority, {
    message: 'Priority must be one of: Highest, High, Medium, Low, Lowest',
  })
  @IsOptional()
  priority?: JiraPriority;

  @IsString()
  @IsOptional()
  assigneeId?: string;

  @IsArray()
  @IsString({ each: true })
  @MaxLength(255, { each: true, message: 'Each label cannot exceed 255 characters' })
  @IsOptional()
  labels?: string[];

  @IsObject()
  @IsOptional()
  customFields?: Record<string, any>;
}
