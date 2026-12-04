export interface Finding {
  file: string;
  line: number;
  column: number;
  rule: 'colour' | 'radius' | 'font-size' | 'tint' | 'title';
  message: string;
  snippet: string;
}
export const DEFAULT_EXCLUDES: string[];
export function lintSource(file: string, text: string): Finding[];
export function lintGreys(file: string, text: string): Finding[];
export function lintPaths(paths: string[], exclude?: string[]): Finding[];
