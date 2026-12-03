// The shell's layouts. A layout arranges the same navigation, pages and parts on the same backdrop and layers: the
// look is the theme's, the arrangement is the layout's. The workbench is the shell; immersive is what a phone shows,
// and what a mount asks for by name.

import type { Renderer } from '@crow/kit/root.js';

export type LayoutId = 'immersive' | 'workbench';

export interface LayoutDef {
  id: LayoutId;
  label: string;
  /** How dense pages draw themselves in it (root.renderer), for modules that read it. */
  renderer: Renderer;
}

export const LAYOUTS: Record<LayoutId, LayoutDef> = {
  immersive: { id: 'immersive', label: 'Immersive', renderer: 'immersive' },
  workbench: { id: 'workbench', label: 'Workbench', renderer: 'console' },
};

/** An asked-for layout. "console" is the workbench's old name. */
export function layoutOf(v: string | null | undefined): LayoutId | undefined {
  if (v === 'console') return 'workbench';
  return v === 'immersive' || v === 'workbench' ? v : undefined;
}
