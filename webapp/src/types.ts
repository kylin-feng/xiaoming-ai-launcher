export interface StepInfo {
  stepId?: string;
  kind?: string;
  title?: string;
  detail?: string;
  ms?: number;
  ok?: boolean;
  running?: boolean;
}

export interface Msg {
  role: 'user' | 'assistant';
  content: string;
  steps?: StepInfo[];
  skills?: string[];
}

export interface Conversation {
  id: string;
  title: string;
  folder: string;
  messages: Msg[];
  updatedAt: number;
  employee?: { id: string; name: string; emoji: string };
}

export interface Skill {
  id: string;
  name: string;
  zhName?: string;
  description: string;
  whenToUse?: string;
  category?: string;
  custom?: boolean;
  bundled?: boolean;
}

export interface AgentInfo {
  id: string;
  name: string;
  zh: string;
  icon: string;
  installed: boolean;
  version: string;
  note?: string;
  winAlt?: string;
  serviceUp?: boolean;
  serviceUrl?: string;
  serviceName?: string;
  local?: boolean;
  localDir?: string;
}

export interface AppConfig {
  provider?: string;
  baseURL?: string;
  apiKey?: string;
  model?: string;
  temperature?: number;
  customInstructions?: string;
  relay?: { enabled?: boolean; baseURL?: string; model?: string; activated?: boolean; inviteCodes?: string[]; balance?: number };
  feishu?: { appId?: string; appSecret?: string };
  [k: string]: unknown;
}
