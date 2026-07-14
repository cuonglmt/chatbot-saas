# Phase 02: Predictive SLA Breach Detection

**Priority**: P0 - Critical
**Status**: Pending
**Estimated Effort**: 2-3 days
**Dependencies**: Phase 01 (Business Hours SLA)

## Context

Chi co Zendesk co tinh nang nay. Day la "huge differentiator" - du doan ticket nao se breach SLA TRUOC khi no xay ra, cho phep can thiep som.

**Market Reference**: Zendesk Intelligent Triage - predictive SLA alerts.

## Key Insights

- Hien tai chi co "at_risk" khi < 2h remaining - reactive, khong predictive
- Can: ML model don gian dua tren historical data de predict breach probability
- Approach: Statistical model (khong can deep learning) - su dung historical resolution times per tier/category/ASM

## Requirements

### Functional
1. Predict probability of SLA breach for each open ticket (0-100%)
2. Alert when breach probability > 70% (configurable threshold)
3. Show predicted resolution time vs SLA target
4. Factor in: tier, category, ASM workload, time of day, historical performance
5. Dashboard widget: "Tickets at risk of breach in next 2h/4h/8h"

### Non-Functional
- Prediction refresh: every 10 minutes (alongside SLA updater)
- Latency: < 100ms per ticket batch prediction
- Accuracy: > 70% precision after 30 days of data

## Architecture

### Prediction Model (Statistical, not ML)
```
Input Features:
1. elapsed_pct = businessMinutesElapsed / tierTargetMinutes (0.0 - 1.0+)
2. category_avg_rt = avg resolution time for this issueCategory (minutes)
3. asm_avg_rt = avg resolution time for this ASM (minutes)
4. asm_current_load = open tickets count for ASM
5. hour_of_day = current hour (business hours context)
6. is_escalated = boolean
7. pending_duration = minutes in pending status

Output:
- breachProbability: 0.0 - 1.0
- predictedResolutionMinutes: estimated time to resolve
- riskFactors: string[] (reasons for high probability)
```

### Algorithm (Weighted Score)
```
base_risk = elapsed_pct * 0.4
category_risk = (category_avg_rt > tierTarget) ? 0.2 : 0
asm_risk = (asm_avg_rt > tierTarget) ? 0.15 : 0
load_risk = min(asm_current_load / 10, 0.15)
pending_risk = min(pending_duration / tierTarget, 0.1)

breachProbability = clamp(base_risk + category_risk + asm_risk + load_risk + pending_risk, 0, 1)
```

## Related Code Files

### Files to Modify
- `apps/api/src/modules/sla-risk/sla-risk.service.ts` - Add predictBreachProbability()
- `apps/api/src/modules/sla-risk/sla-risk.controller.ts` - Add prediction endpoint
- `apps/api/src/modules/sla-risk/sla-breach-updater.service.ts` - Store predictions
- `apps/api/prisma/schema.prisma` - Add prediction fields to JiraTicket

### Files to Create
- `apps/api/src/modules/sla-risk/sla-predictor.service.ts` - Prediction logic
- `apps/web/src/components/sla/breach-prediction-panel.tsx` - Frontend widget

## Implementation Steps

### Step 1: Add prediction fields to JiraTicket
```prisma
// In JiraTicket model:
breachProbability  Float?   @map("breach_probability")  // 0.0-1.0
predictedResolveAt DateTime? @map("predicted_resolve_at")
riskFactors        String[] @map("risk_factors")         // array of risk reason strings
```

### Step 2: Create SlaPredictor service
```typescript
@Injectable()
export class SlaPredictorService {
  // Cache historical averages (refresh every hour)
  private categoryAvgCache: Map<string, number>;
  private asmAvgCache: Map<string, number>;

  async refreshHistoricalAverages(orgId: string): Promise<void>;
  async predictBreach(ticket: JiraTicket, tier: string, config: BusinessHoursConfig): Promise<PredictionResult>;
  async batchPredict(orgId: string): Promise<{ updated: number }>;
}
```

### Step 3: Integrate into SlaBreachUpdater cron
- After updating risk levels, run batch prediction
- Store breachProbability, predictedResolveAt, riskFactors

### Step 4: Add API endpoints
```
GET /api/v1/sla-risk/predictions          - All open tickets with breach probability
GET /api/v1/sla-risk/predictions/summary  - Counts by probability bucket (high/medium/low)
```

### Step 5: Frontend - Prediction Panel
- Dashboard widget: tickets predicted to breach in next 2h/4h/8h
- Color coding: >80% red, >50% orange, >30% yellow
- Risk factors tooltip
- Link to ticket detail

### Step 6: Analytics integration
- Add prediction accuracy tracking
- Compare predicted vs actual breach outcomes
- Weekly accuracy report

## Todo List

- [ ] Add breachProbability, predictedResolveAt, riskFactors to JiraTicket schema
- [ ] Run prisma migrate
- [ ] Create SlaPredictorService with weighted scoring algorithm
- [ ] Implement historical average caching (category, ASM)
- [ ] Integrate batch prediction into SlaBreachUpdater cron
- [ ] Add prediction API endpoints
- [ ] Create BreachPredictionPanel frontend component
- [ ] Add prediction accuracy tracking in analytics
- [ ] Test: verify predictions correlate with actual outcomes
- [ ] Test: performance < 100ms for 100 tickets

## Success Criteria
- Each open ticket has breachProbability (0-1)
- Predictions refresh every 10 minutes
- Dashboard shows "at risk" tickets before they breach
- Risk factors explain WHY ticket may breach
- >70% precision after 30 days calibration

## Risk Assessment
- **Medium Risk**: Cold start - no historical data initially, need bootstrapping
- **Mitigation**: Start with simple elapsed_pct heuristic, add features over time
- **Data**: Need at least 50+ resolved tickets per category for reliable averages
