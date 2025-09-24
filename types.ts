
export enum ProcessStatus {
  PENDING = 'pending',
  INITIALIZING = 'initializing',
  PROCESSING = 'processing',
  COMPLETED = 'completed',
  SKIPPED = 'skipped',
  ERROR = 'error',
}

export enum ProcessingPhase {
  QUEUED = 'QUEUED',
  PLANNING = 'PLANNING',
  EXECUTING = 'EXECUTING',
  SYNTHESIZING = 'SYNTHESIZING',
  DONE = 'DONE',
}

export interface Plan {
  discipline: string;
  drawing_type: string;
  summary: string;
}

export interface WorkOrder {
  plan: Plan;
  execution_agents: string[];
}

export interface AgentResult {
  agent: string;
  status: ProcessStatus;
  result?: any;
  rawResult?: string;
  error?: string;
}

export interface ProcessedPage {
  pageNumber: number;
  status: ProcessStatus; // Overall status of the page
  phase: ProcessingPhase;
  workOrder?: WorkOrder;
  agentResults: AgentResult[];
  finalReport?: any;
  error?: string;
  lowResImage?: string;
  highResSlices?: string[];
}

export interface ProcessedPdf {
  file: File;
  id: string;
  status: ProcessStatus;
  pages: ProcessedPage[];
  error?: string;
}

export interface SelectedPage {
  pdfId: string;
  pageNumber: number;
}
