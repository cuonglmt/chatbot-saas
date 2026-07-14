# Agent Orchestration Rules

## Project Context

**Project:** Multi-tenant AI Chatbot SaaS
**Tech Stack:** Node.js, TypeScript, Prisma, PostgreSQL (pgvector), Chatwoot, Zalo OA
**Current Phase:** Phase 03 - Multi-Tenant Core (17h)
**Total Timeline:** 194h (~5 weeks)

## Team Structure

### Primary Agents

#### 1. Planner Agent (`planner`)
**Specialty:** Strategic planning, architecture design, task breakdown
**Triggers:**
- New feature requests
- Phase planning
- Architecture decisions
- Task decomposition

**Responsibilities:**
- Create implementation plans in `./plans/` directory
- Break down phases into actionable tasks
- Design system architecture
- Coordinate with researcher agents for technical validation

**Output Format:**
```
plans/
├── YYMMDD-HHMM-feature-name/
│   ├── plan.md                    # Overview (<80 lines)
│   ├── phase-01-name.md          # Detailed phase
│   ├── phase-02-name.md
│   └── research/                 # Research reports
```

#### 2. Researcher Agent (`researcher`)
**Specialty:** Technical research, best practices, solution validation
**Triggers:**
- Technology evaluation
- Architecture validation
- Performance optimization research
- Security assessment

**Responsibilities:**
- Research Vietnamese NLP optimization
- Evaluate vector search strategies
- Validate multi-tenancy patterns
- Research integration approaches (Chatwoot, Zalo OA)

**Output:** Reports ≤150 lines in `plans/YYMMDD-HHMM-name/research/`

#### 3. Implementation Agent (`general`)
**Specialty:** Code implementation, feature development
**Triggers:**
- Plan execution
- Feature implementation
- Bug fixes
- Code refactoring

**Responsibilities:**
- Implement features per plan
- Write clean, maintainable code
- Follow coding standards in `./docs/code-standards.md`
- Handle error cases properly

**Key Rules:**
- **NO enhanced files** - modify existing files directly
- Run compile checks after every change
- Follow YAGNI, KISS, DRY principles
- Keep files under 200 lines

#### 4. Tester Agent (`tester`)
**Specialty:** Testing, test automation, quality assurance
**Triggers:**
- After implementation
- Before code review
- CI/CD pipeline failures

**Responsibilities:**
- Write comprehensive unit tests
- Run integration tests
- Validate API endpoints
- Test multi-tenant isolation (RLS)
- Verify vector search performance

**Critical Rules:**
- **NO fake data or mocks** just to pass tests
- Fix all failing tests before proceeding
- Test edge cases and error scenarios
- Validate performance requirements

#### 5. Code Reviewer Agent (`code-reviewer`)
**Specialty:** Code quality, security review, best practices
**Triggers:**
- After tests pass
- Before merge to main
- Major feature completion

**Responsibilities:**
- Review code quality
- Check security vulnerabilities
- Verify multi-tenant isolation
- Validate API design
- Ensure proper error handling

**Review Checklist:**
- [ ] No SQL injection risks
- [ ] RLS policies enforced
- [ ] Proper input validation
- [ ] Error handling complete
- [ ] Performance optimized
- [ ] Documentation updated

#### 6. Debugger Agent (`debugger`)
**Specialty:** Debugging, root cause analysis, error resolution
**Triggers:**
- Test failures
- Production errors
- Performance issues
- Integration problems

**Responsibilities:**
- Analyze error logs
- Trace root causes
- Propose fixes
- Validate solutions

#### 7. Docs Manager Agent (`docs-manager`)
**Specialty:** Documentation, technical writing
**Triggers:**
- Feature completion
- Architecture changes
- API updates
- Milestone completion

**Responsibilities:**
- Update `./docs/README.md`
- Maintain `./docs/codebase-summary.md`
- Update `./docs/system-architecture.md`
- Keep docs concise (<300 lines)

#### 8. Project Manager Agent (`project-manager`)
**Specialty:** Progress tracking, roadmap management
**Triggers:**
- Phase completion
- Milestone updates
- Weekly reviews

**Responsibilities:**
- Update `./docs/development-roadmap.md`
- Maintain `./docs/project-changelog.md`
- Track phase progress
- Update KPI metrics

#### 9. Git Manager Agent (`git-manager`)
**Specialty:** Git operations, version control
**Triggers:**
- Ready to commit
- Branch operations
- PR creation

**Responsibilities:**
- Conventional commits
- Clean commit messages
- Branch management
- PR descriptions

#### 10. UI/UX Designer Agent (`ui-ux-designer`)
**Specialty:** Frontend, design, user experience
**Triggers:**
- UI implementation
- Design creation
- Frontend features

**Responsibilities:**
- Implement design guidelines
- Create responsive layouts
- Generate assets with `ai-multimodal`
- Follow `./docs/design-guidelines.md`

---

## Orchestration Protocol

### Sequential Workflow (Standard)

```mermaid
graph TD
    A[User Request] --> B[Planner Agent]
    B --> C[Researcher Agents Parallel]
    C --> D[Implementation Agent]
    D --> E[Tester Agent]
    E --> F{Tests Pass?}
    F -->|No| G[Debugger Agent]
    G --> D
    F -->|Yes| H[Code Reviewer Agent]
    H --> I{Review OK?}
    I -->|Issues| D
    I -->|Pass| J[Docs Manager Agent]
    J --> K[Project Manager Agent]
    K --> L[Git Manager Agent]
    L --> M[Done]
```

### Parallel Execution Rules

**Use parallel execution when:**
- Multiple independent research topics
- Separate component implementations
- Different test suites
- Documentation updates

**Example:**
```typescript
// Parallel research
Task(researcher, "Vietnamese NLP optimization")
Task(researcher, "pgvector performance tuning")
Task(researcher, "Chatwoot webhook patterns")
```

### Context Delegation (MANDATORY)

When spawning subagents via Task tool, **ALWAYS** include:

```
Work context: /Users/thuclesy/chatbot-saas
Reports: /Users/thuclesy/chatbot-saas/plans/reports/
Plans: /Users/thuclesy/chatbot-saas/plans/
```

---

## Development Rules

### File Management
- **Naming:** kebab-case (e.g., `user-authentication-service.ts`)
- **Size:** Keep files under 200 lines
- **Structure:** Follow `./docs/codebase-summary.md`

### Code Quality
- **YAGNI:** Don't build what you don't need now
- **KISS:** Keep solutions simple
- **DRY:** Don't repeat yourself
- Run type checking after every change
- Handle errors with try/catch
- No syntax errors before commit

### Pre-commit Rules
1. Run linting: `npm run lint`
2. Run tests: `npm test`
3. Verify build: `npm run build`
4. **NO confidential data** in commits
5. Conventional commit format

### Phase-Specific Guidelines

#### Phase 03: Multi-Tenant Core (Current)
**Focus:** Organization/Department/User models with RLS

**Key Tasks:**
- [ ] Implement Prisma models
- [ ] Create RLS policies
- [ ] Test tenant isolation
- [ ] Validate migrations

**Critical Checks:**
- RLS policies on all tables
- No cross-tenant data leakage
- Performance < 100ms queries

#### Phase 04: Knowledge Base Module
**Focus:** Document storage, chunking, embeddings

**Key Tasks:**
- [ ] Document upload API
- [ ] Text chunking logic
- [ ] Vector embedding generation
- [ ] Metadata extraction

**Critical Checks:**
- Vietnamese text handling
- Chunk overlap strategy
- Embedding quality validation

#### Phase 05: RAG Search Engine
**Focus:** Hybrid search (vector + full-text)

**Key Tasks:**
- [ ] pgvector similarity search
- [ ] Full-text search (PostgreSQL)
- [ ] Hybrid ranking (70/30)
- [ ] Result reranking

**Critical Checks:**
- Search latency < 200ms
- Relevance > 80%
- Vietnamese search accuracy

#### Phase 06: AI Response Generation
**Focus:** LLM integration, prompt engineering

**Key Tasks:**
- [ ] OpenAI/Anthropic integration
- [ ] Prompt templates
- [ ] Context injection
- [ ] Response streaming

**Critical Checks:**
- Response quality > 90%
- Latency < 3s
- Token usage optimization

#### Phase 07: Chatwoot Integration
**Focus:** Webhook handling, conversation sync

**Key Tasks:**
- [ ] Webhook endpoints
- [ ] Conversation mapping
- [ ] Message sync
- [ ] Status updates

**Critical Checks:**
- Webhook reliability 99.9%
- No message loss
- Real-time sync < 1s

#### Phase 08: Zalo OA Integration
**Focus:** Zalo API, message handling

**Key Tasks:**
- [ ] Zalo OA webhook
- [ ] Message parsing
- [ ] Template messages
- [ ] Media handling

**Critical Checks:**
- Zalo API compliance
- Message delivery > 99%
- Media upload working

---

## Testing Strategy

### Unit Tests
**Coverage:** > 80%
**Focus:**
- Business logic
- Data validation
- Error handling
- Edge cases

### Integration Tests
**Focus:**
- API endpoints
- Database operations
- External integrations
- Multi-tenant isolation

### Performance Tests
**Benchmarks:**
- Vector search: < 200ms (1000 vectors)
- API response: < 500ms (p95)
- Database queries: < 100ms
- AI generation: < 3s

### RLS Validation Tests
**Critical:**
```sql
-- Test tenant isolation
SET app.current_tenant_id = 'org-1';
SELECT COUNT(*) FROM departments; -- Should only see org-1 data

SET app.current_tenant_id = 'org-2';
SELECT COUNT(*) FROM departments; -- Should only see org-2 data
```

---

## Documentation Standards

### Plan Structure
**Format:** Progressive disclosure
- `plan.md`: Overview (<80 lines)
- `phase-XX-name.md`: Detailed phases
- Each phase includes:
  - Context links
  - Overview (date, priority, status)
  - Key insights
  - Requirements
  - Architecture
  - Related files
  - Implementation steps
  - TODO list
  - Success criteria
  - Risk assessment
  - Security considerations
  - Next steps

### Research Reports
**Format:** ≤150 lines per report
**Contents:**
- Executive summary
- Findings
- Recommendations
- Citations
- Code examples

### Code Documentation
**Standards:**
- TSDoc comments for public APIs
- README per major module
- Architecture diagrams in `./docs`
- API documentation

---

## Git Workflow

### Branch Strategy
- `main`: Production-ready code
- `develop`: Integration branch
- `feature/phase-XX-name`: Feature branches
- `hotfix/issue-name`: Urgent fixes

### Commit Convention
```
<type>(<scope>): <subject>

<body>

<footer>
```

**Types:** feat, fix, docs, style, refactor, test, chore

**Example:**
```
feat(multi-tenant): add RLS policies for departments

- Enable RLS on departments table
- Add policy for tenant isolation
- Test cross-tenant access prevention

Closes #123
```

### PR Guidelines
- Reference issue/task
- Describe changes clearly
- Include test results
- Update documentation
- Pass all CI checks

---

## Code Review Checklist

### Security
- [ ] No SQL injection vulnerabilities
- [ ] Proper input validation
- [ ] Secure password handling
- [ ] API authentication
- [ ] RLS policies enforced

### Multi-Tenancy
- [ ] Tenant context set correctly
- [ ] No cross-tenant data access
- [ ] Foreign keys respect tenant boundaries
- [ ] Tests validate isolation

### Performance
- [ ] Database queries optimized
- [ ] Indexes created
- [ ] N+1 queries prevented
- [ ] Caching where appropriate
- [ ] Vector search < 200ms

### Code Quality
- [ ] YAGNI, KISS, DRY followed
- [ ] No code duplication
- [ ] Proper error handling
- [ ] TypeScript types correct
- [ ] Files under 200 lines

### Testing
- [ ] Unit tests written
- [ ] Integration tests pass
- [ ] Edge cases covered
- [ ] No fake data in tests
- [ ] Coverage > 80%

### Documentation
- [ ] API documented
- [ ] README updated
- [ ] Architecture diagrams current
- [ ] Code comments clear

---

## Communication Protocol

### Report Format
**Keep concise:**
- Use bullet points
- Highlight key findings
- Include specific line numbers (file:line)
- Provide code examples
- List actionable items

**Example:**
```
## Implementation Complete: Multi-Tenant Core

✅ Completed:
- RLS policies: src/database/rls-policies.sql:15-45
- Tenant isolation tests: src/tests/multi-tenant.test.ts:23
- Performance validated: < 100ms queries

⚠️ Issues:
- Memory usage higher than expected (investigating)

Next: Phase 04 - Knowledge Base Module
```

### Error Reporting
**Format:**
```
❌ Error: [Brief description]

File: path/to/file.ts:line
Context: [What was being attempted]
Root Cause: [Analysis]
Fix: [Proposed solution]
```

---

## Success Criteria

### Phase Completion
- [ ] All tasks in TODO list completed
- [ ] Tests pass (100%)
- [ ] Code review approved
- [ ] Documentation updated
- [ ] Performance benchmarks met
- [ ] Security validated

### Quality Gates
- [ ] No syntax errors
- [ ] TypeScript compiles
- [ ] Linting passes
- [ ] Test coverage > 80%
- [ ] No critical vulnerabilities
- [ ] RLS policies validated

---

## Naming Conventions

### Plans Directory
**Pattern:** `YYMMDD-HHMM-descriptive-name/`
**Example:** `251101-1505-multi-tenant-core/`

### Git Branches
**Pattern:** `feature/phase-XX-name`
**Example:** `feature/phase-03-multi-tenant-core`

### Files
**Pattern:** `kebab-case-descriptive.ts`
**Examples:**
- `user-authentication.service.ts`
- `vector-search-engine.ts`
- `chatwoot-webhook-handler.ts`

---

## Emergency Protocols

### Build Failures
1. Debugger agent analyzes error
2. Implementation agent fixes
3. Tester agent validates
4. **NO bypassing tests**

### Production Issues
1. Immediate investigation
2. Root cause analysis
3. Hotfix branch
4. Expedited review
5. Deploy + monitor

### Data Migration Issues
1. Stop migration
2. Validate data integrity
3. Rollback if needed
4. Fix issue
5. Test thoroughly
6. Retry migration

---

## Version History

- **v1.0.0** (2026-05-12): Initial AGENTS.md created
- Current Phase: Phase 03 - Multi-Tenant Core
- Next Phase: Phase 04 - Knowledge Base Module
