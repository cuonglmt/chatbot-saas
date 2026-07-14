import { IsString, IsNumber, IsObject, IsOptional, IsArray, IsBoolean } from 'class-validator';

export enum ChatwootEventType {
  MESSAGE_CREATED = 'message_created',
  CONVERSATION_STATUS_CHANGED = 'conversation_status_changed',
  CONVERSATION_UPDATED = 'conversation_updated',
  CONVERSATION_CREATED = 'conversation_created',
}

export class ChatwootContactDto {
  @IsNumber()
  id!: number;

  @IsString()
  name!: string;

  @IsOptional()
  @IsString()
  email?: string;

  @IsOptional()
  @IsString()
  phone_number?: string;

  @IsOptional()
  @IsString()
  identifier?: string; // Zalo sender_id

  @IsOptional()
  @IsString()
  avatar_url?: string;

  @IsOptional()
  @IsObject()
  custom_attributes?: Record<string, any>;
}

export class ChatwootAttachmentDto {
  @IsNumber()
  id!: number;

  @IsString()
  data_url!: string;

  @IsOptional()
  @IsString()
  thumb_url?: string;

  @IsOptional()
  @IsString()
  file_name?: string;

  @IsString()
  file_type!: string;

  @IsOptional()
  @IsNumber()
  file_size?: number;
}

export class ChatwootMessageDto {
  @IsNumber()
  id!: number;

  @IsString()
  content!: string;

  @IsString()
  message_type!: string; // incoming, outgoing, activity

  @IsOptional()
  @IsString()
  content_type?: string; // text, input_select, cards, form, article

  @IsString()
  sender_type!: string; // contact, agent, bot, system

  @IsOptional()
  @IsNumber()
  sender_id?: number;

  @IsOptional()
  @IsString()
  sender_name?: string;

  @IsOptional()
  @IsBoolean()
  private?: boolean;

  @IsOptional()
  @IsArray()
  attachments?: ChatwootAttachmentDto[];

  @IsNumber()
  created_at!: number; // Unix timestamp
}

export class ChatwootConversationDto {
  @IsNumber()
  id!: number;

  @IsString()
  status!: string; // open, resolved, pending, snoozed

  @IsNumber()
  inbox_id!: number;

  @IsNumber()
  account_id!: number;

  @IsOptional()
  @IsNumber()
  assignee_id?: number;

  @IsOptional()
  @IsNumber()
  team_id?: number;

  @IsOptional()
  @IsString()
  priority?: string;

  @IsObject()
  contact!: ChatwootContactDto;

  @IsOptional()
  @IsArray()
  messages?: ChatwootMessageDto[];

  @IsOptional()
  @IsObject()
  custom_attributes?: Record<string, any>;
}

export class ChatwootWebhookEventDto {
  // Accept ANY event string (not just the 4 we act on). Real Chatwoot payloads
  // send many event types and extra top-level fields; rejecting them with 400 would
  // drop webhooks. Unknown events are simply ignored downstream (handler returns 200).
  @IsString()
  event!: string;

  @IsOptional()
  @IsObject()
  message?: ChatwootMessageDto;

  // Optional: some events (e.g. contact_updated) arrive without a full conversation.
  @IsOptional()
  @IsObject()
  conversation?: ChatwootConversationDto;

  @IsOptional()
  @IsNumber()
  account_id?: number;

  @IsOptional()
  @IsNumber()
  inbox_id?: number;
}
