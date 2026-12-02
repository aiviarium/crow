// Registers a kit default: the part at default rank, owned by sparrow, and the component that draws its top layer.

import { createElement, type ComponentType } from 'react';
import { root } from './root.js';
import type { KitParts } from './types.js';

export function def<N extends keyof KitParts>(name: N, impl: ComponentType<KitParts[N]>): ComponentType<KitParts[N]> {
  root.parts.add<KitParts[N]>(name, 'default', 'sparrow', (p) => createElement(impl, p));
  return root.parts.component<KitParts[N]>(name);
}
