import { Module } from '@nestjs/common';
import { AiEngineModule } from '../ai-engine/ai-engine.module';
import { ProblemsModule } from '../modules/problems/problems.module';
import { JiraModule } from '../integrations/jira/jira.module';
import { ChatwootModule } from '../integrations/chatwoot/chatwoot.module';
import { KnowledgeGapModule } from '../modules/relearning/knowledge-gap.module';
import { ZaloModule } from '../integrations/zalo/zalo.module';
import { OrchestratorService } from './services/orchestrator.service';
import { TicketAgentService } from './services/ticket-agent.service';
import { RouterAgentService } from './services/router-agent.service';
import { OrchestratorTraceService } from './services/orchestrator-trace.service';
import { DraftReviewService } from './services/draft-review.service';
import { TicketConfirmationService } from './services/ticket-confirmation.service';
import { TicketConfirmationTimeoutService } from './services/ticket-confirmation-timeout.service';
import { ImageAgentService } from './services/image-agent.service';
import { ContextAgentService } from './services/context-agent.service';
import { EmailIntakeAgentService } from './services/email-intake-agent.service';
import { OrchestratorController } from './orchestrator.controller';
import { AttachmentController } from './attachment.controller';

/**
 * Tier-1 orchestrator (Phase 3). Wires Segmentation (AiEngine), ProblemMatch
 * (Problems), TicketAgent (Jira) and reply delivery (Chatwoot). Imported by
 * QueueModule so AiMessageProcessor can delegate to it. Does NOT import
 * QueueModule — no cycle.
 */
@Module({
  imports: [AiEngineModule, ProblemsModule, JiraModule, ChatwootModule, KnowledgeGapModule, ZaloModule],
  controllers: [OrchestratorController, AttachmentController],
  providers: [
    OrchestratorService,
    TicketAgentService,
    RouterAgentService,
    OrchestratorTraceService,
    DraftReviewService,
    TicketConfirmationService,
    TicketConfirmationTimeoutService,
    ImageAgentService,
    ContextAgentService,
    EmailIntakeAgentService,
  ],
  exports: [OrchestratorService],
})
export class OrchestratorModule {}
