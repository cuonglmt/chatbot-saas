export interface TriggerConfig {
  enabled: boolean;
  conditions: {
    lowConfidence?: { threshold: number; enabled: boolean };
    escalatedStatus?: boolean;
    manualTrigger?: boolean;
    unresolved?: { hoursThreshold: number; enabled: boolean };
  };
  ticketDefaults: {
    priority: string;
    issueType: string;
    picIdJira: string;
    labels: string[];
  };
}
