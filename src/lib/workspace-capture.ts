export type CaptureSummary = {
  point_id: string;
  unit_key: string;
  execution_generation: number;
  backend: string;
  boundary: string;
  recorded_at: string;
  file_count: number;
  complete: boolean;
};

export type CaptureFile = {
  path: string;
  size_bytes: number;
  digest: string;
  body_state: string;
};

export type WorkspaceCapture = {
  files: CaptureFile[];
  roots: string[];
  limits: { applied: string[]; omitted_files: number };
};
