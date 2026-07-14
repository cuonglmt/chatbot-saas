import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  Logger,
  UseGuards,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiBearerAuth,
  ApiQuery,
  ApiParam,
} from '@nestjs/swagger';
import { KnowledgeBaseService } from './knowledge-base.service';
import { KnowledgeChunkService } from './knowledge-chunk.service';
import {
  CreateKnowledgeBaseDto,
  UpdateKnowledgeBaseDto,
  ListKnowledgeBaseDto,
  CreateKnowledgeChunkDto,
} from './dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { CurrentOrganization } from '../../common/decorators/tenant.decorator';
import { UserPayload } from '../users/interfaces/user.interface';
import { PaginatedKnowledgeBase } from './interfaces/knowledge-base.interface';

@ApiTags('Knowledge Base')
@ApiBearerAuth()
@Controller('knowledge-base')
@UseGuards(JwtAuthGuard, RolesGuard)
export class KnowledgeBaseController {
  private readonly logger = new Logger(KnowledgeBaseController.name);

  constructor(
    private readonly knowledgeBaseService: KnowledgeBaseService,
    private readonly knowledgeChunkService: KnowledgeChunkService,
  ) {}

  @Post()
  @Roles('admin', 'agent')
  @ApiOperation({ summary: 'Create knowledge base document' })
  @ApiResponse({ status: 201, description: 'Document created' })
  async create(
    @CurrentOrganization() orgId: string,
    @CurrentUser() user: UserPayload,
    @Body() createDto: CreateKnowledgeBaseDto,
  ) {
    const result = await this.knowledgeBaseService.create(orgId, createDto, user.userId);
    return { success: true, data: result };
  }

  @Get()
  @Roles('admin', 'agent', 'viewer')
  @ApiOperation({
    summary: 'List knowledge base documents',
    description: 'List KB with pagination, filters, visibility enforcement',
  })
  @ApiQuery({ name: 'page', required: false, type: Number, example: 1, description: 'Page number' })
  @ApiQuery({
    name: 'pageSize',
    required: false,
    type: Number,
    example: 20,
    description: 'Items per page (max 100)',
  })
  @ApiQuery({
    name: 'search',
    required: false,
    type: String,
    description: 'Search in title and content',
  })
  @ApiQuery({
    name: 'status',
    required: false,
    enum: ['draft', 'processing', 'indexed', 'failed'],
    description: 'Processing status',
  })
  @ApiQuery({ name: 'category', required: false, type: String, description: 'Filter by category' })
  @ApiQuery({
    name: 'departmentId',
    required: false,
    type: String,
    description: 'Filter by department',
  })
  @ApiQuery({
    name: 'customerId',
    required: false,
    type: String,
    description: 'Filter by customer ID (also enables customer-visibility KB)',
  })
  @ApiResponse({
    status: 200,
    description: 'Documents retrieved',
    schema: {
      example: {
        data: [],
        pagination: {
          total: 100,
          page: 1,
          pageSize: 20,
          totalPages: 5,
        },
      },
    },
  })
  async list(
    @CurrentOrganization() orgId: string,
    @CurrentUser() user: UserPayload,
    @Query() query: ListKnowledgeBaseDto,
  ): Promise<PaginatedKnowledgeBase> {
    return this.knowledgeBaseService.list(orgId, user.userId, query);
  }

  @Get('recommendations/ticket/:ticketId')
  @Roles('admin', 'agent')
  @ApiOperation({
    summary: 'Get KB recommendations for a ticket',
    description:
      'Returns relevant KB articles for the ticket module/category, customer-specific first',
  })
  @ApiParam({ name: 'ticketId', description: 'Jira ticket ID (UUID)', type: String })
  @ApiResponse({ status: 200, description: 'Recommendations retrieved' })
  @ApiResponse({ status: 404, description: 'Ticket not found' })
  async getRecommendationsForTicket(
    @CurrentOrganization() orgId: string,
    @CurrentUser() user: UserPayload,
    @Param('ticketId') ticketId: string,
  ) {
    const results = await this.knowledgeBaseService.getRecommendationsForTicket(
      orgId,
      ticketId,
      user.userId,
      user.role,
    );
    return { success: true, data: results };
  }

  @Get(':id')
  @Roles('admin', 'agent', 'viewer')
  @ApiOperation({
    summary: 'Get knowledge base document',
    description: 'Get KB document by ID with chunks included',
  })
  @ApiParam({ name: 'id', description: 'KB document ID (UUID)', type: String })
  @ApiResponse({ status: 200, description: 'Document retrieved' })
  @ApiResponse({ status: 404, description: 'Document not found' })
  @ApiResponse({ status: 403, description: 'Access denied (visibility check)' })
  async findOne(
    @CurrentOrganization() orgId: string,
    @CurrentUser() user: UserPayload,
    @Param('id') id: string,
  ) {
    const result = await this.knowledgeBaseService.findOne(orgId, user.userId, id);
    return { success: true, data: result };
  }

  @Patch(':id')
  @Roles('admin', 'agent')
  @ApiOperation({ summary: 'Update knowledge base document' })
  @ApiResponse({ status: 200, description: 'Document updated' })
  async update(
    @CurrentOrganization() orgId: string,
    @CurrentUser() user: UserPayload,
    @Param('id') id: string,
    @Body() updateDto: UpdateKnowledgeBaseDto,
  ) {
    const result = await this.knowledgeBaseService.update(orgId, user.userId, id, updateDto);
    return { success: true, data: result };
  }

  @Delete(':id')
  @Roles('admin')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Delete knowledge base document' })
  @ApiResponse({ status: 204, description: 'Document deleted' })
  async remove(
    @CurrentOrganization() orgId: string,
    @CurrentUser() user: UserPayload,
    @Param('id') id: string,
  ) {
    await this.knowledgeBaseService.remove(orgId, user.userId, id);
  }

  @Post(':id/chunks')
  @Roles('admin', 'agent')
  @ApiOperation({ summary: 'Create chunks for KB document' })
  @ApiResponse({ status: 201, description: 'Chunks created' })
  async createChunks(
    @CurrentOrganization() orgId: string,
    @CurrentUser() user: UserPayload,
    @Param('id') id: string,
    @Body() chunks: CreateKnowledgeChunkDto[],
  ) {
    await this.knowledgeBaseService.findOne(orgId, user.userId, id);

    const chunksWithKbId = chunks.map((chunk) => ({
      ...chunk,
      knowledgeBaseId: id,
    }));

    const results = await this.knowledgeChunkService.createMany(orgId, chunksWithKbId);
    return { success: true, data: results, message: `${results.length} chunks created` };
  }

  @Get(':id/chunks')
  @Roles('admin', 'agent', 'viewer')
  @ApiOperation({ summary: 'List chunks for KB document' })
  @ApiResponse({ status: 200, description: 'Chunks retrieved' })
  async listChunks(
    @CurrentOrganization() orgId: string,
    @CurrentUser() user: UserPayload,
    @Param('id') id: string,
  ) {
    await this.knowledgeBaseService.findOne(orgId, user.userId, id);
    const chunks = await this.knowledgeChunkService.findByKnowledgeBase(orgId, id);
    return { success: true, data: chunks };
  }
}
