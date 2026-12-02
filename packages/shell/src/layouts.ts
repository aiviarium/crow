// The shell's layouts. A layout arranges the same navigation, pages and parts on the same backdrop and layers: the
// look is the theme's, the arrangement is the layout's. Immersive is the default and the phone's only one.

import type { Renderer } from '@crow/kit/root.js';

export type LayoutId = 'immersive' | 'workbench';

export interface LayoutDef {
  id: LayoutId;
  label: string;
  icon: string;
  /** How dense pages draw themselves in it (root.renderer), for modules that read it. */
  renderer: Renderer;
}

export const LAYOUTS: Record<LayoutId, LayoutDef> = {
  immersive: { id: 'immersive', label: 'Immersive', icon: 'expand', renderer: 'immersive' },
  workbench: { id: 'workbench', label: 'Workbench', icon: 'sidebar', renderer: 'console' },
};

export const LAYOUT_ORDER: readonly LayoutId[] = ['immersive', 'workbench'];

/** The layout after this one, for Ctrl+B. */
export const nextLayout = (id: LayoutId): LayoutId => LAYOUT_ORDER[(LAYOUT_ORDER.indexOf(id) + 1) % LAYOUT_ORDER.length]!;

/** A saved or asked-for layout. "console" is the workbench's old name. */
export function layoutOf(v: string | null | undefined): LayoutId | undefined {
  if (v === 'console') return 'workbench';
  return v === 'immersive' || v === 'workbench' ? v : undefined;
}
