import { ExtractedError } from './extracted-error-interface';

export interface ProblemDetails {
  status: number;
  title: string;
  detail: string;
  instance: string;
  extensions: ExtractedError;
}
