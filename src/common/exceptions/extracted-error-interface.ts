export interface ExtractedError {
  message: string;
  code?: string;
  errors?: Record<string, string[]>;
}
