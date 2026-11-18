// Shared types mirroring the backend Pydantic schemas and WebSocket events.

export type AgentStateName =
  | "IDLE"
  | "WAITING_FOR_WAKE_WORD"
  | "RECORDING"
  | "TRANSCRIBING"
  | "CAPTURING_SCREEN"
  | "ANALYZING_SCREEN"
  | "ANNOTATING"
  | "AWAITING_CONFIRMATION"
  | "SAVING_REPORT"
  | "COMPLETED"
  | "ERROR";

export type AnnotationType = "circle" | "rectangle" | "arrow" | "callout" | "highlight" | "marker";
export const ANNOTATION_TYPES: AnnotationType[] = ["rectangle", "circle", "arrow", "callout", "highlight", "marker"];

export interface Annotation {
  id?: number;
  element_name: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  annotation_type: AnnotationType;
  comment: string;
  confidence: number | null;
  color: string;
  source: "ai" | "ocr" | "manual";
}

export interface Report {
  id: string;
  title: string;
  transcription: string;
  command_intent: string;
  requested_change: string;
  target_description: string;
  status: "draft" | "saved";
  source: string;
  image_width: number;
  image_height: number;
  vision_provider: string;
  vision_model: string;
  vision_status: string;
  vision_message: string;
  created_at: string;
  updated_at: string;
  annotations: Annotation[];
  original_url: string;
  annotated_url: string;
}

export interface ReportSummary {
  id: string;
  title: string;
  status: "draft" | "saved";
  command_intent: string;
  requested_change: string;
  transcription?: string;
  created_at: string;
  annotation_count: number;
  annotated_url: string;
  original_url: string;
  /** small image zoomed onto the marks, for list rows */
  thumb_url?: string;
}

export interface ReportList {
  items: ReportSummary[];
  total: number;
}

export interface ReportStats {
  total_reports: number;
  drafts: number;
  last_7_days: number;
  total_annotations: number;
}

export interface BBox {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface VisionElement {
  element: string;
  bbox: BBox;
  shape: AnnotationType;
  comment: string;
  confidence: number;
  source: string;
}

export interface Analysis {
  status: "success" | "ambiguous" | "not_found" | "invalid_coordinates" | "error" | "skipped";
  message: string;
  elements: VisionElement[];
  candidates: VisionElement[];
  provider: string;
  model: string;
}

export interface ParsedCommand {
  intent: string;
  target: string | null;
  requested_change: string | null;
  annotation_type: AnnotationType;
  shape_explicit: boolean;
  comment: string | null;
  requires_capture: boolean;
  deictic: boolean;
  raw_text: string;
}

export interface VisionStatusInfo {
  provider: string;
  model: string;
  is_cloud: boolean;
  available: boolean;
  reason: string;
  requires_consent: boolean;
  ocr_fallback: { enabled: boolean; available: boolean; reason: string };
}

export interface PublicConfig {
  wake_phrase: string;
  wake_engines: string[];
  wake_models: string[];
  whisper_model: string;
  stt?: { provider: "groq" | "local"; model: string };
  tts?: { provider: "groq" | "browser" | "off"; model: string; voice: string; available: boolean; reason: string };
  whisper_language: string;
  vision: VisionStatusInfo;
  max_image_bytes: number;
  sample_rate: number;
  retain_audio: boolean;
}

export type ModelStatus = Record<string, { ready?: boolean; error?: string | null; [k: string]: unknown }> & {
  loading?: boolean;
};

// ----------------------------------------------------------------- server -> client
export type ServerEvent =
  | { type: "session.ready"; session_id: string; config: PublicConfig; models: ModelStatus }
  | { type: "models.status"; models: ModelStatus }
  | { type: "agent.state"; state: AgentStateName; detail: string; listening: boolean; draft_id: string | null }
  | { type: "wake.detected"; engine: string; phrase: string; score: number }
  | { type: "vad.speech"; active: boolean }
  | { type: "recording.started"; utterance_id: string; manual: boolean; followup?: boolean }
  | { type: "recording.ended"; utterance_id: string; duration: number; reason: string }
  | {
      type: "transcription.result";
      utterance_id: string;
      text: string;
      language: string;
      duration: number;
      processing_seconds: number;
      provider?: "groq" | "local";
    }
  | { type: "command.parsed"; utterance_id: string; command: ParsedCommand }
  | { type: "screenshot.request"; request_id: string; utterance_id: string; timeout_seconds: number }
  | { type: "screenshot.captured"; request_id: string; utterance_id: string; width: number; height: number }
  | { type: "draft.ready"; report: Report; appended: boolean; analysis: Analysis | null }
  | { type: "draft.discarded"; report_id: string }
  | { type: "report.status"; report_id: string; status: "saved" | "discarded" }
  | { type: "report.save_requested"; report_id: string }
  | { type: "agent.say"; text: string; audio_url: string | null; expects_reply: boolean }
  | { type: "notice"; level: "info" | "warning"; message: string }
  | { type: "error"; code: string; message: string; recoverable: boolean }
  | { type: "pong"; t: number | null };

// ----------------------------------------------------------------- client -> server
export type ClientEvent =
  | { type: "session.start"; cloud_consent: boolean; wake_word_enabled: boolean; screen_sharing: boolean }
  | { type: "session.update"; cloud_consent?: boolean; wake_word_enabled?: boolean; screen_sharing?: boolean }
  | { type: "record.start" }
  | { type: "record.stop" }
  | { type: "command.text"; text: string }
  | { type: "capture.manual" }
  | { type: "screenshot.unavailable"; request_id: string; reason: string }
  | { type: "draft.attach"; report_id: string | null }
  | { type: "report.saving"; report_id: string }
  | { type: "report.saved"; report_id: string }
  | { type: "report.save_failed"; report_id: string; message: string }
  | { type: "draft.discarded"; report_id: string }
  | { type: "agent.cancel" }
  | { type: "playback"; playing: boolean }
  | { type: "ping"; t: number };
