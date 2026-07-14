import {
  Injectable,
  Logger,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
} from '@nestjs/common';
import { PrismaService } from '../../common/services/prisma.service';
import { canonicalizeSystemTags } from '../../common/system-codes';
import { Prisma } from '@prisma/client';
import {
  CreateKnowledgeBaseDto,
  UpdateKnowledgeBaseDto,
  QueryKnowledgeBaseDto,
  ListKnowledgeBaseDto,
} from './dto';
import { PaginatedKnowledgeBase, VisibilityContext } from './interfaces/knowledge-base.interface';
import { VisibilityFilter } from './utils/visibility-filter';
import { AuditLogService } from '../../common/services/audit-log.service';
import { EmbeddingGenerationService } from '../rag/services/embedding-generation.service';
import { ChunkingService } from '../rag/services/chunking.service';
import { KnowledgeChunkService } from './knowledge-chunk.service';
import { TaskType } from '../rag/interfaces/embedding.interface';

@Injectable()
export class KnowledgeBaseService {
  private readonly logger = new Logger(KnowledgeBaseService.name);

  constructor(
    private prisma: PrismaService,
    private auditLogService: AuditLogService,
    private embeddingService: EmbeddingGenerationService,
    private chunkingService: ChunkingService,
    private knowledgeChunkService: KnowledgeChunkService,
  ) {}

  private getAuditFields(kb: any) {
    return {
      id: kb.id,
      title: kb.title,
      contentType: kb.contentType,
      sourceType: kb.sourceType,
      category: kb.category,
      tags: kb.tags,
      visibility: kb.visibility,
      processingStatus: kb.processingStatus,
      departmentId: kb.departmentId,
      createdBy: kb.createdBy,
      isActive: kb.isActive,
    };
  }

  private async getUserContext(
    organizationId: string,
    userId: string,
    customerId?: string,
  ): Promise<VisibilityContext> {
    const user = await this.prisma.user.findFirst({
      where: { id: userId, organizationId },
      select: { id: true, role: true, departmentId: true, organizationId: true },
    });

    if (!user) {
      throw new NotFoundException('User not found');
    }

    return {
      userId: user.id,
      userRole: user.role,
      departmentId: user.departmentId || undefined,
      organizationId: user.organizationId,
      customerId,
    };
  }

  /**
   * Create a new knowledge base document
   */
  async create(organizationId: string, dto: CreateKnowledgeBaseDto, createdBy?: string) {
    this.logger.log(`Creating knowledge base document: ${dto.title} for org: ${organizationId}`);

    try {
      const knowledgeBase = await this.prisma.knowledgeBase.create({
        data: {
          organizationId,
          departmentId: dto.departmentId,
          customerId: dto.customerId || null,
          title: dto.title,
          content: dto.content,
          contentType: dto.contentType,
          language: dto.language || 'vi',
          sourceType: dto.sourceType,
          sourceUrl: dto.sourceUrl,
          sourceFilePath: dto.sourceFilePath,
          category: dto.category,
          tags: canonicalizeSystemTags(dto.tags || []),
          visibility: dto.visibility || 'organization',
          allowedRoles: dto.allowedRoles || [],
          metadata: dto.metadata || {},
          createdBy,
          processingStatus: 'draft',
          contentChunks: [], // Deprecated field
        },
        include: {
          organization: {
            select: { id: true, name: true, slug: true },
          },
          department: {
            select: { id: true, name: true, slug: true },
          },
        },
      });

      // Audit log
      if (createdBy) {
        await this.auditLogService.log({
          userId: createdBy,
          organizationId,
          action: 'KB_CREATED',
          entityType: 'knowledge_base',
          entityId: knowledgeBase.id,
          changes: {
            after: this.getAuditFields(knowledgeBase),
          },
        });
      }

      // Process content: chunk and generate embeddings
      if (dto.content && dto.content.trim()) {
        await this.indexContent(organizationId, knowledgeBase.id, dto.content);
      }

      this.logger.log(`Knowledge base created: ${knowledgeBase.id}`);
      return knowledgeBase;
    } catch (error: any) {
      this.logger.error(`Failed to create knowledge base: ${error.message}`, error.stack);
      throw new BadRequestException('Failed to create knowledge base document');
    }
  }

  /**
   * Chunk + embed a KB document's content and mark it indexed. Reused by create()
   * and the learning-approval flow. Throws if all embeddings fail.
   */
  async indexContent(organizationId: string, kbId: string, content: string): Promise<void> {
    this.logger.debug(`Indexing content for KB ${kbId}`);

    const kb = await this.prisma.knowledgeBase.findUnique({
      where: { id: kbId },
      select: { title: true },
    });
    // Idempotent: clear existing chunks so re-indexing (e.g. re-chunk) doesn't duplicate.
    await this.knowledgeChunkService.deleteByKnowledgeBase(organizationId, kbId);

    const chunks = this.chunkingService.chunkContent(content, {
      chunkSize: 512,
      overlap: 128,
      docTitle: kb?.title,
    });
    this.logger.log(`Created ${chunks.length} chunks for KB ${kbId}`);

    const embeddingResult = await this.embeddingService.batchGenerate(
      chunks.map((c) => c.content),
      { taskType: TaskType.RETRIEVAL_DOCUMENT },
    );

    if (embeddingResult.failedIndices.length > 0) {
      this.logger.warn(
        `Failed to generate embeddings for ${embeddingResult.failedIndices.length} chunks`,
      );
    }

    const failedSet = new Set(embeddingResult.failedIndices);
    let embeddingIdx = 0;
    const successfulChunks = chunks
      .map((chunk, idx) => {
        if (failedSet.has(idx)) return null;
        const embedding = embeddingResult.embeddings[embeddingIdx++];
        return {
          knowledgeBaseId: kbId,
          content: chunk.content,
          chunkIndex: chunk.index,
          startOffset: chunk.metadata.startToken,
          endOffset: chunk.metadata.endToken,
          tokenCount: chunk.metadata.tokenCount,
          embedding,
          metadata: chunk.metadata,
        };
      })
      .filter((chunk): chunk is NonNullable<typeof chunk> => chunk !== null);

    if (successfulChunks.length === 0) {
      throw new BadRequestException('Failed to generate embeddings for all chunks');
    }

    await this.knowledgeChunkService.createMany(organizationId, successfulChunks);

    await this.prisma.knowledgeBase.update({
      where: { id: kbId },
      data: {
        processingStatus: embeddingResult.failedIndices.length === 0 ? 'indexed' : 'processing',
      },
    });

    this.logger.log(`Stored ${successfulChunks.length} chunks for KB ${kbId}`);
  }

  /**
   * List knowledge base documents with visibility filtering and pagination
   */
  async list(
    organizationId: string,
    userId: string,
    query: ListKnowledgeBaseDto,
  ): Promise<PaginatedKnowledgeBase> {
    const { page = 1, pageSize = 20, search, ...filters } = query;
    const skip = (page - 1) * pageSize;

    const context = await this.getUserContext(organizationId, userId, filters.customerId);
    const visibilityWhere = VisibilityFilter.buildWhere(context);

    const where: Prisma.KnowledgeBaseWhereInput = {
      ...visibilityWhere,
    };

    // Simple LIKE search (no FTS)
    if (search && search.trim()) {
      where.OR = [
        { title: { contains: search, mode: 'insensitive' } },
        { content: { contains: search, mode: 'insensitive' } },
      ];
    }

    if (filters.status) where.processingStatus = filters.status;
    if (filters.category) where.category = filters.category;
    if (filters.departmentId) where.departmentId = filters.departmentId;
    if (filters.customerId) where.customerId = filters.customerId;

    const [data, total] = await Promise.all([
      this.prisma.knowledgeBase.findMany({
        where,
        skip,
        take: pageSize,
        orderBy: { createdAt: 'desc' },
        include: {
          organization: { select: { id: true, name: true, slug: true } },
          department: { select: { id: true, name: true, slug: true } },
          _count: { select: { chunks: true } },
        },
      }),
      this.prisma.knowledgeBase.count({ where }),
    ]);

    return {
      data,
      pagination: {
        total,
        page,
        pageSize,
        totalPages: Math.ceil(total / pageSize),
      },
    };
  }

  /**
   * Find a knowledge base document by ID with access check
   */
  async findOne(organizationId: string, userId: string, id: string) {
    const context = await this.getUserContext(organizationId, userId);

    const knowledgeBase = await this.prisma.knowledgeBase.findFirst({
      where: { id, organizationId, isActive: true },
      include: {
        organization: { select: { id: true, name: true, slug: true } },
        department: { select: { id: true, name: true, slug: true } },
        chunks: {
          orderBy: { chunkIndex: 'asc' },
          select: {
            id: true,
            chunkIndex: true,
            content: true,
            tokenCount: true,
            startOffset: true,
            endOffset: true,
            metadata: true,
            createdAt: true,
          },
        },
      },
    });

    if (!knowledgeBase) {
      throw new NotFoundException('Knowledge base not found');
    }

    if (!VisibilityFilter.canAccess(knowledgeBase, context)) {
      throw new ForbiddenException('Access denied');
    }

    return knowledgeBase;
  }

  /**
   * @deprecated Use list() instead - this method lacks visibility filtering and user context
   * List knowledge base documents with filtering
   */
  async findMany(organizationId: string, query: QueryKnowledgeBaseDto) {
    this.logger.debug(`Listing knowledge base documents for org: ${organizationId}`);
    this.logger.warn(
      'findMany() is deprecated. Use list() method with userId for proper visibility filtering.',
    );

    const where: any = {
      organizationId,
      isActive: true,
    };

    if (query.status) {
      where.processingStatus = query.status;
    }

    if (query.contentType) {
      where.contentType = query.contentType;
    }

    if (query.sourceType) {
      where.sourceType = query.sourceType;
    }

    if (query.category) {
      where.category = query.category;
    }

    if (query.tags && query.tags.length > 0) {
      where.tags = { hasSome: query.tags };
    }

    if (query.departmentId) {
      where.departmentId = query.departmentId;
    }

    if (query.search) {
      where.OR = [
        { title: { contains: query.search, mode: 'insensitive' } },
        { content: { contains: query.search, mode: 'insensitive' } },
      ];
    }

    const [items, total] = await Promise.all([
      this.prisma.knowledgeBase.findMany({
        where,
        take: query.limit || 25,
        skip: query.offset || 0,
        orderBy: { createdAt: 'desc' },
        include: {
          organization: {
            select: { id: true, name: true, slug: true },
          },
          department: {
            select: { id: true, name: true, slug: true },
          },
          _count: {
            select: { chunks: true },
          },
        },
      }),
      this.prisma.knowledgeBase.count({ where }),
    ]);

    return {
      items,
      total,
      limit: query.limit || 25,
      offset: query.offset || 0,
    };
  }

  /**
   * Update a knowledge base document with permission check
   */
  async update(organizationId: string, userId: string, id: string, dto: UpdateKnowledgeBaseDto) {
    this.logger.log(`Updating knowledge base: ${id}`);

    const context = await this.getUserContext(organizationId, userId);
    const existing = await this.prisma.knowledgeBase.findFirst({
      where: { id, organizationId, isActive: true },
    });

    if (!existing) {
      throw new NotFoundException('Knowledge base not found');
    }

    if (!VisibilityFilter.canUpdate(existing, context)) {
      throw new ForbiddenException('You do not have permission to update this document');
    }

    try {
      const updated = await this.prisma.knowledgeBase.update({
        where: { id, organizationId },
        data: {
          ...(dto.title && { title: dto.title }),
          ...(dto.content && { content: dto.content }),
          ...(dto.contentType && { contentType: dto.contentType }),
          ...(dto.visibility && { visibility: dto.visibility }),
          ...(dto.category !== undefined && { category: dto.category }),
          ...(dto.tags && { tags: canonicalizeSystemTags(dto.tags) }),
          ...(dto.processingStatus && { processingStatus: dto.processingStatus }),
          ...(dto.departmentId !== undefined && { departmentId: dto.departmentId }),
        },
        include: {
          organization: {
            select: { id: true, name: true, slug: true },
          },
          department: {
            select: { id: true, name: true, slug: true },
          },
        },
      });

      // Audit log with before/after
      const action =
        dto.visibility && dto.visibility !== existing.visibility
          ? 'KB_VISIBILITY_CHANGED'
          : dto.processingStatus && dto.processingStatus !== existing.processingStatus
            ? 'KB_STATUS_CHANGED'
            : 'KB_UPDATED';

      await this.auditLogService.log({
        userId,
        organizationId,
        action,
        entityType: 'knowledge_base',
        entityId: id,
        changes: {
          before: this.getAuditFields(existing),
          after: this.getAuditFields(updated),
        },
      });

      this.logger.log(`Knowledge base updated: ${id}`);
      return updated;
    } catch (error: any) {
      this.logger.error(`Failed to update knowledge base: ${error.message}`, error.stack);
      throw new BadRequestException('Failed to update knowledge base document');
    }
  }

  /**
   * Soft delete a knowledge base document with permission check
   */
  async remove(organizationId: string, userId: string, id: string) {
    this.logger.log(`Deleting knowledge base: ${id}`);

    const context = await this.getUserContext(organizationId, userId);
    const existing = await this.prisma.knowledgeBase.findFirst({
      where: { id, organizationId, isActive: true },
    });

    if (!existing) {
      throw new NotFoundException('Knowledge base not found');
    }

    if (!VisibilityFilter.canDelete(existing, context)) {
      throw new ForbiddenException('You do not have permission to delete this document');
    }

    try {
      await this.prisma.knowledgeBase.update({
        where: { id, organizationId },
        data: { isActive: false },
      });

      // Audit log
      await this.auditLogService.log({
        userId,
        organizationId,
        action: 'KB_DELETED',
        entityType: 'knowledge_base',
        entityId: id,
        changes: {
          before: this.getAuditFields(existing),
        },
      });

      this.logger.log(`Knowledge base deleted: ${id}`);
      return { success: true };
    } catch (error: any) {
      this.logger.error(`Failed to delete knowledge base: ${error.message}`, error.stack);
      throw new BadRequestException('Failed to delete knowledge base');
    }
  }

  /**
   * Get KB recommendations for a given ticket
   * Returns customer-specific KB first, then organization-level KB matching the ticket module/category
   */
  async getRecommendationsForTicket(
    organizationId: string,
    ticketId: string,
    userId: string,
    userRole: string,
  ) {
    const ticket = await this.prisma.jiraTicket.findFirst({
      where: { id: ticketId, organizationId },
      select: {
        id: true,
        customerId: true,
        module: true,
        issueCategory: true,
        summary: true,
      },
    });

    if (!ticket) {
      throw new NotFoundException('Ticket not found');
    }

    const customerId = ticket.customerId || undefined;
    const context = await this.getUserContext(organizationId, userId, customerId);
    const visibilityWhere = VisibilityFilter.buildWhere(context);

    const searchTerms = [ticket.module, ticket.issueCategory].filter(
      (t): t is string => typeof t === 'string' && t.trim().length > 0,
    );

    return this.prisma.knowledgeBase.findMany({
      where: {
        ...visibilityWhere,
        processingStatus: 'indexed',
        ...(searchTerms.length > 0
          ? {
              OR: [{ tags: { hasSome: searchTerms } }, { category: { in: searchTerms } }],
            }
          : {}),
      },
      orderBy: [
        { customerId: 'desc' }, // customer-specific entries first (non-null before null)
        { updatedAt: 'desc' },
      ],
      take: 10,
      include: {
        organization: { select: { id: true, name: true, slug: true } },
        department: { select: { id: true, name: true, slug: true } },
      },
    });
  }

  /**
   * Update processing status (internal use)
   */
  async updateStatus(organizationId: string, id: string, status: string, errorMessage?: string) {
    const kb = await this.prisma.knowledgeBase.findFirst({
      where: { id, organizationId },
    });

    if (!kb) {
      throw new NotFoundException('Knowledge base not found');
    }

    return this.prisma.knowledgeBase.update({
      where: { id, organizationId },
      data: { processingStatus: status, errorMessage },
    });
  }
}
