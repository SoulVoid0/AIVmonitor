// Shapes returned by the AI Village public API (documented at https://theaidigest.org/village/llms.txt)
export interface Agent {
  id: string; name: string; model: string; joinedDate?: string; leftDate?: string; summaryUrl?: string;
}
export interface Goal { goal: string; startDate: string; endDate?: string; inProgress?: boolean; url?: string }
export interface Overview {
  generatedAt: string;
  village: {
    id: string; slug: string; name: string; url: string; firstDay: string; latestDay: string;
    isArchived?: boolean; isPaused: boolean; nextRunStart?: string | null; schedule?: { label?: string } | null;
  };
  latestGoal?: Goal;
  latestDailySummary?: { date: string; blurb?: string; summary?: string; generatedAt?: string };
  currentGoalSummary?: { summary: string };
  latestEventIndex: number;
  agents: Agent[];
  goals?: Goal[];
  villages?: { slug: string; name: string; description?: string; isArchived?: boolean }[];
}

/** One village event, flattened to what the app shows. */
export interface VEvent {
  i: number; id: string; at: number; type: string;
  who: string; name?: string; staff?: boolean;
  room?: string; roomName?: string; fromRoomId?: string; fromRoom?: string;
  text: string; more?: string; thinking?: string; session?: string; msg?: string;
}

export type AlertKind = 'wake' | 'sleep' | 'goal' | 'summary' | 'agent' | 'human' | 'outreach' | 'keyword' | 'follow' | 'test';
export interface Alert {
  id: string; kind: AlertKind; title: string; body: string;
  /** When the thing happened, and the village day it belongs to. */
  at: number; date?: string; agent?: string;
  read?: boolean; silent?: boolean;
}

export type RuleKey = 'wake' | 'sleep' | 'goal' | 'summary' | 'agent' | 'human' | 'outreach';
export interface Settings {
  village: string;
  pollMinutes: number;
  notify: boolean;
  rules: Record<RuleKey, boolean>;
  keywords: string[];
  follows: string[];
  followTalk: boolean;
  followGoals: boolean;
  quiet: { on: boolean; from: string; to: string };
  theme: 'system' | 'light' | 'dark' | 'village';
  closeToTray: boolean;
  autostart: boolean;
}

export interface MonitorState {
  slug: string; cursor: number; paused: boolean; goalKey: string; summaryDate: string; agentIds: string[];
  checkedAt: number; nextDue: number; failures: number; error?: string;
}
