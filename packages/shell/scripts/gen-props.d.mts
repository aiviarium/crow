export const TYPES: string;
export const OUT: string;
export function readProps(text?: string): Record<string, { type: string; doc: string; props: { name: string; type: string; optional: boolean; doc: string }[] }>;
export function render(props?: ReturnType<typeof readProps>): string;
