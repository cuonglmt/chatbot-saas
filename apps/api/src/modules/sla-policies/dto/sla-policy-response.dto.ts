export class SlaPolicyResponseDto {
  id!: string;
  organizationId!: string;
  name!: string;
  isDefault!: boolean;
  frtCritical!: number;
  frtHigh!: number;
  frtMedium!: number;
  frtLow!: number;
  rtCritical!: number;
  rtHigh!: number;
  rtMedium!: number;
  rtLow!: number;
  agentResponseTime!: number;
  clockMode!: string;
  afterHoursTargets!: Record<string, any> | null;
  businessHours!: Record<string, any>;
  autoEscalateBeforeBreach!: boolean;
  escalateBufferMinutes!: number;
  alertConfig!: Record<string, any>;
  alertsEnabled!: boolean;
  createdAt!: Date;
  updatedAt!: Date;
}
