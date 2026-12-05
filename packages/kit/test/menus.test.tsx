// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { ListRow, LONG_PRESS_MS, NavEntry, SettingRow, Tree, Tabs, WithMenu, bindContextMenus, closeMenu, editableAt, itemMenu, openMenu, setSpellChecker, submenu, textMenuEntries, wordAt, type MenuItem, type SpellChecker } from '../src/index.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const cleanups: (() => void)[] = [];
afterEach(async () => {
  act(() => {
    closeMenu();
  });
  cleanups.splice(0).forEach((c) => c());
  await tick();
});

function mount(view: () => ReactNode): HTMLElement {
  const el = document.createElement('div');
  el.className = 'sp-ui';
  document.body.appendChild(el);
  const root = createRoot(el);
  const Host = () => view();
  act(() => {
    root.render(<Host />);
  });
  cleanups.push(() => {
    act(() => {
      root.unmount();
    });
    el.remove();
  });
  return el;
}

const tick = async () => {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
};

const shell = () => cleanups.push(bindContextMenus());

const rightClick = (el: Element, x = 30, y = 30) => {
  // A mouse's button goes down before the browser sends contextmenu.
  let ev!: MouseEvent;
  act(() => {
    el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'mouse', button: 2, clientX: x, clientY: y }));
    ev = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 2 });
    el.dispatchEvent(ev);
  });
  return ev;
};

const menu = () => document.querySelector<HTMLElement>('[data-part="context-menu"][role="menu"]');
const entries = () => Array.from(menu()?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []);
const labels = () => entries().map((e) => e.textContent);

const actions = (ran: (l: string) => void): MenuItem[] => [
  { label: 'Delete', danger: true, run: () => ran('Delete') },
  { label: 'Open', run: () => ran('Open') },
];

describe('item menus', () => {
  it('opens an element’s actions on a right-click, in order, and runs the chosen one', async () => {
    const ran = vi.fn();
    const el = mount(() => (
      <div ref={itemMenu(() => actions(ran), { label: 'Machine actions' })}>
        <span>build-01</span>
      </div>
    ));
    const ev = rightClick(el.querySelector('span')!);
    expect(ev.defaultPrevented).toBe(true);
    await tick();
    expect(menu()?.getAttribute('aria-label')).toBe('Machine actions');
    expect(labels()).toEqual(['Open', 'Delete']);
    act(() => {
      entries()[0]!.click();
    });
    await tick();
    expect(ran).toHaveBeenCalledWith('Open');
  });

  it('lets the innermost item answer, and one with no actions now passes to the item around it', async () => {
    const el = mount(() => (
      <div ref={itemMenu([{ label: 'Outer', run: () => {} }])}>
        <p ref={itemMenu([{ label: 'Inner', run: () => {} }])}>inner</p>
        <p ref={itemMenu([])}>empty</p>
      </div>
    ));
    rightClick(el.querySelectorAll('p')[0]!);
    await tick();
    expect(labels()).toEqual(['Inner']);
    act(() => {
      closeMenu();
    });
    await tick();
    rightClick(el.querySelectorAll('p')[1]!);
    await tick();
    expect(labels()).toEqual(['Outer']);
  });

  it('leaves an event a handler claimed with preventDefault alone', async () => {
    const el = mount(() => (
      <div ref={itemMenu([{ label: 'Open', run: () => {} }])}>
        <canvas onContextMenu={(e) => e.preventDefault()} />
      </div>
    ));
    rightClick(el.querySelector('canvas')!);
    await tick();
    expect(menu()).toBeNull();
  });

  it('opens from Shift+F10 and the menu key on anything focused in the item', async () => {
    const el = mount(() => (
      <div ref={itemMenu([{ label: 'Open', run: () => {} }])}>
        <button type="button">build-01</button>
      </div>
    ));
    const btn = el.querySelector('button')!;
    const ev = new KeyboardEvent('keydown', { key: 'F10', shiftKey: true, bubbles: true, cancelable: true });
    act(() => {
      btn.focus();
      btn.dispatchEvent(ev);
    });
    expect(ev.defaultPrevented).toBe(true);
    await tick();
    expect(labels()).toEqual(['Open']);
    act(() => {
      closeMenu();
    });
    await tick();
    act(() => {
      btn.dispatchEvent(new KeyboardEvent('keydown', { key: 'ContextMenu', bubbles: true, cancelable: true }));
    });
    await tick();
    expect(labels()).toEqual(['Open']);
  });

  it('opens on a long press by a finger, and swallows the click that ends it', async () => {
    vi.useFakeTimers();
    try {
      const open = vi.fn();
      const el = mount(() => (
        <div ref={itemMenu([{ label: 'Open', run: () => {} }])}>
          <button type="button" onClick={open}>
            build-01
          </button>
        </div>
      ));
      const btn = el.querySelector('button')!;
      act(() => {
        btn.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch', isPrimary: true, clientX: 10, clientY: 10 }));
        vi.advanceTimersByTime(LONG_PRESS_MS + 10);
      });
      act(() => {
        btn.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerType: 'touch' }));
        btn.click();
      });
      expect(open).not.toHaveBeenCalled();
      vi.useRealTimers();
      await tick();
      expect(labels()).toEqual(['Open']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not open when the finger moves, as a scroll does', async () => {
    vi.useFakeTimers();
    try {
      const el = mount(() => <div ref={itemMenu([{ label: 'Open', run: () => {} }])}>row</div>);
      const row = el.firstElementChild!;
      act(() => {
        row.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch', isPrimary: true, clientX: 10, clientY: 10 }));
        row.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerType: 'touch', clientX: 10, clientY: 40 }));
        vi.advanceTimersByTime(LONG_PRESS_MS + 10);
      });
      vi.useRealTimers();
      await tick();
      expect(menu()).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('gives list rows, tabs and WithMenu the same menus', async () => {
    const el = mount(() => (
      <>
        <ListRow id="a" label="build-01" menu={[{ label: 'Restart', run: () => {} }]} />
        <Tabs
          label="Files"
          tabs={[
            { id: 'a', label: 'a.ts' },
            { id: 'b', label: 'b.ts' },
          ]}
          onClose={() => {}}
          menu={() => [{ label: 'Copy path', run: () => {} }]}
        />
        <WithMenu items={[{ label: 'Pin', run: () => {} }]}>
          <button type="button" data-tile>
            tile
          </button>
        </WithMenu>
      </>
    ));
    rightClick(el.querySelector('[data-part="list-row"] .sp-list__name')!);
    await tick();
    expect(labels()).toEqual(['Restart']);
    act(() => {
      closeMenu();
    });
    await tick();
    rightClick(el.querySelector('[role="tab"]')!);
    await tick();
    expect(labels()).toEqual(['Copy path', 'Close', 'Close others']);
    expect(menu()!.querySelector('[role="separator"]')).not.toBeNull();
    act(() => {
      closeMenu();
    });
    await tick();
    rightClick(el.querySelector('[data-tile]')!);
    await tick();
    expect(labels()).toEqual(['Pin']);
  });

  it('opens a nav entry’s actions in the sidebar', async () => {
    const el = mount(() => (
      <NavEntry
        form="sidebar"
        entry={{ kind: 'page', id: 'm', label: 'Machines', current: false, within: false, open: () => {}, menu: [{ label: 'Make a machine', run: () => {} }] }}
      />
    ));
    rightClick(el.querySelector('.sp-side__label')!);
    await tick();
    expect(menu()?.getAttribute('aria-label')).toBe('Machines actions');
    expect(labels()).toEqual(['Make a machine']);
  });

  it('opens a tree node’s actions, found from where the menu opened', async () => {
    const el = mount(() => (
      <Tree
        label="Files"
        items={[{ id: 'src', label: 'src', children: [] }, { id: 'readme', label: 'README.md' }]}
        menu={(n: { label: string }) => [{ label: `Rename ${n.label}`, run: () => {} }]}
      />
    ));
    rightClick(Array.from(el.querySelectorAll('.sp-tree__label')).find((l) => l.textContent === 'README.md')!);
    await tick();
    expect(labels()).toEqual(['Rename README.md']);
  });

  it('opens a menu from code at a point', async () => {
    act(() => {
      openMenu({ x: 10, y: 10 }, [{ label: 'Here', run: () => {} }], { label: 'Point' });
    });
    await tick();
    expect(menu()?.getAttribute('aria-label')).toBe('Point');
  });

  it('opens a submenu from its item, runs what is picked in it, and checks the choice that holds', async () => {
    const ran = vi.fn();
    act(() => {
      openMenu({ x: 10, y: 10 }, [
        { label: 'You', checked: true, run: () => ran('You') },
        submenu('Hosts', [
          { label: 'box1', run: () => ran('box1') },
          { label: 'hetzner', run: () => ran('hetzner') },
        ]),
      ]);
    });
    await tick();
    expect(entries()[0]!.getAttribute('aria-checked')).toBe('true');
    const hosts = entries().find((e) => e.textContent === 'Hosts')!;
    expect(hosts.getAttribute('aria-haspopup')).toBe('menu');
    act(() => hosts.click());
    await tick();
    const sub = Array.from(document.querySelectorAll<HTMLElement>('[role="menu"][aria-label="Hosts"] [role="menuitem"]'));
    expect(sub.map((e) => e.textContent)).toEqual(['box1', 'hetzner']);
    act(() => sub[1]!.click());
    await tick();
    expect(ran).toHaveBeenCalledWith('hetzner');
  });

  it('gives a setting row its menu on a right-click, and marks one set here with a dot', async () => {
    shell();
    const ran = vi.fn();
    const el = mount(() => (
      <SettingRow label="Time zone" stack modified menu={[{ label: 'Reset', run: () => ran('Reset') }]}>
        <input />
      </SettingRow>
    ));
    expect(el.querySelector('.sp-setting-row__modified')?.getAttribute('aria-label')).toBe('Modified');
    rightClick(el.querySelector('.sp-setting-row__label')!);
    await tick();
    expect(labels()).toEqual(['Reset']);
  });
});

describe('focus and Escape', () => {
  it('takes focus from a text field into a menu opened from code, and stops Escape at the menu', async () => {
    const field = document.createElement('input');
    document.body.append(field);
    cleanups.push(() => field.remove());
    act(() => {
      field.focus();
      openMenu({ x: 10, y: 10 }, [{ label: 'Here', run: () => {} }], { label: 'Point' });
    });
    await tick();
    await tick();
    expect(menu()?.contains(document.activeElement)).toBe(true);
    const seen = vi.fn();
    window.addEventListener('keydown', seen);
    cleanups.push(() => window.removeEventListener('keydown', seen));
    const ev = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    act(() => {
      (document.activeElement as HTMLElement).dispatchEvent(ev);
    });
    await tick();
    expect(ev.defaultPrevented).toBe(true);
    expect(seen).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(field);
  });
});

describe('under a shell', () => {
  it('suppresses the browser’s menu where there is no item', async () => {
    const el = mount(() => <p>Plain text</p>);
    expect(rightClick(el.querySelector('p')!).defaultPrevented).toBe(false);
    shell();
    expect(rightClick(el.querySelector('p')!).defaultPrevented).toBe(true);
    await tick();
    expect(menu()).toBeNull();
  });

  it('keeps the browser’s menu under data-browser-menu', () => {
    shell();
    const el = mount(() => (
      <div data-browser-menu>
        <p>frame</p>
      </div>
    ));
    expect(rightClick(el.querySelector('p')!).defaultPrevented).toBe(false);
  });

  it('gives a text field Cut, Copy, Paste and Select all, by its state', async () => {
    shell();
    const el = mount(() => (
      <>
        <input defaultValue="build-01" />
        <input defaultValue="secret" readOnly />
      </>
    ));
    const [field, ro] = Array.from(el.querySelectorAll('input'));
    act(() => {
      field!.focus();
      field!.setSelectionRange(0, 5);
    });
    rightClick(field!);
    await tick();
    expect(menu()?.getAttribute('aria-label')).toBe('Edit');
    expect(labels()).toEqual(['Cut', 'Copy', 'Paste', 'Select all']);
    expect(entries().map((e) => e.getAttribute('aria-disabled') === 'true')).toEqual([false, false, false, false]);
    act(() => {
      closeMenu();
    });
    await tick();
    ro!.setSelectionRange(0, 0);
    rightClick(ro!);
    await tick();
    expect(labels()).toEqual(['Copy', 'Select all']);
    expect(entries()[0]!.getAttribute('aria-disabled')).toBe('true');
  });

  it('pastes from the clipboard into the field where it was, and selects all', async () => {
    shell();
    const readText = vi.fn(async () => 'XY');
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { readText, writeText: vi.fn(async () => {}) } });
    let value = '';
    const el = mount(() => <input defaultValue="ab" onInput={(e) => (value = e.currentTarget.value)} />);
    const field = el.querySelector('input')!;
    act(() => {
      field.focus();
      field.setSelectionRange(1, 1);
    });
    rightClick(field);
    await tick();
    act(() => {
      entries().find((e) => e.textContent === 'Paste')!.click();
    });
    await tick();
    await tick();
    expect(readText).toHaveBeenCalled();
    expect(field.value).toBe('aXYb');
    expect(value).toBe('aXYb');
    rightClick(field);
    await tick();
    act(() => {
      entries().find((e) => e.textContent === 'Select all')!.click();
    });
    await tick();
    expect([field.selectionStart, field.selectionEnd]).toEqual([0, 4]);
  });

  it('wins over the row in a text field inside an item', async () => {
    shell();
    const el = mount(() => (
      <div ref={itemMenu([{ label: 'Open', run: () => {} }])}>
        <textarea defaultValue="note" />
      </div>
    ));
    rightClick(el.querySelector('textarea')!);
    await tick();
    expect(labels()).toContain('Paste');
  });

  it('leaves a long press on a text field to the system', () => {
    shell();
    const el = mount(() => <input defaultValue="x" />);
    const field = el.querySelector('input')!;
    field.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch', isPrimary: true }));
    const ev = new PointerEvent('contextmenu', { bubbles: true, cancelable: true, pointerType: 'touch' });
    field.dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(false);
  });
});

describe('text menu', () => {
  it('shows what can be done and enables what has something to act on', () => {
    expect(textMenuEntries({ editable: true, selected: false, text: true })).toEqual([
      { id: 'cut', label: 'Cut', disabled: true },
      { id: 'copy', label: 'Copy', disabled: true },
      { id: 'paste', label: 'Paste', disabled: false },
      { id: 'select-all', label: 'Select all', disabled: false },
    ]);
    expect(textMenuEntries({ editable: false, selected: true, text: true }).map((e) => e.id)).toEqual(['copy', 'select-all']);
    expect(textMenuEntries({ editable: true, selected: true, text: true, secret: true }).map((e) => e.id)).toEqual(['paste', 'select-all']);
    expect(textMenuEntries({ editable: true, selected: false, text: false }).find((e) => e.id === 'select-all')!.disabled).toBe(true);
  });

  it('finds the text field or the editable root at a target', () => {
    const box = document.createElement('div');
    box.innerHTML = '<input type="checkbox"><input type="search"><div contenteditable="true"><b>bold</b></div><p>text</p>';
    document.body.append(box);
    cleanups.push(() => box.remove());
    expect(editableAt(box.querySelector('[type="checkbox"]'))).toBeUndefined();
    expect(editableAt(box.querySelector('[type="search"]'))?.tagName).toBe('INPUT');
    expect(editableAt(box.querySelector('b'))).toBe(box.querySelector('[contenteditable]'));
    expect(editableAt(box.querySelector('p'))).toBeUndefined();
  });
});

describe('spelling', () => {
  const fake = (): SpellChecker & { added: string[] } => {
    const added: string[] = [];
    return {
      added,
      misspelled: (w) => ['helo', 'wrld'].includes(w),
      suggest: (w) => (w === 'helo' ? ['hello', 'help', 'halo', 'hero', 'held', 'helot'] : []),
      add: (w) => void added.push(w),
    };
  };
  const withChecker = (c: SpellChecker) => cleanups.push(setSpellChecker(c));
  const field = (value: string, caret: number, end = caret, type: 'text' | 'password' = 'text') => {
    const el = document.createElement('input');
    el.type = type;
    el.value = value;
    document.body.append(el);
    cleanups.push(() => el.remove());
    el.setSelectionRange(caret, end);
    return el;
  };

  it('finds the word at an offset', () => {
    expect(wordAt('hello wrld', 0)).toEqual({ start: 0, end: 5 });
    expect(wordAt('hello wrld', 5)).toEqual({ start: 0, end: 5 });
    expect(wordAt('hello  wrld', 6)).toBeUndefined();
    expect(wordAt("it's “fine”", 3)).toEqual({ start: 0, end: 4 });
    expect(wordAt('(naïve)', 3)).toEqual({ start: 1, end: 6 });
    expect(wordAt('', 0)).toBeUndefined();
  });

  it('offers corrections and Add to dictionary on a misspelt word in a field', async () => {
    shell();
    const c = fake();
    withChecker(c);
    const el = field('helo wrld', 2);
    rightClick(el);
    await tick();
    expect(labels().slice(0, 6)).toEqual(['hello', 'help', 'halo', 'hero', 'held', 'Add to dictionary']);
    act(() => entries()[1]!.click());
    await tick();
    expect(el.value).toBe('help wrld');
  });

  it('adds the word to the dictionary', async () => {
    shell();
    const c = fake();
    withChecker(c);
    rightClick(field('helo wrld', 7));
    await tick();
    expect(labels().slice(0, 2)).toEqual(['No suggestions', 'Add to dictionary']);
    expect(entries()[0]!.getAttribute('aria-disabled')).toBe('true');
    act(() => entries()[1]!.click());
    await tick();
    expect(c.added).toEqual(['wrld']);
  });

  it('takes a selected word, but not a selection that is more', async () => {
    shell();
    withChecker(fake());
    rightClick(field('helo wrld', 0, 4));
    await tick();
    expect(labels()[0]).toBe('hello');
    act(() => closeMenu());
    await tick();
    rightClick(field('helo wrld', 0, 9));
    await tick();
    expect(labels()[0]).toBe('Cut');
  });

  it('stays quiet for a correct word, a password, a read-only field and no checker', async () => {
    shell();
    const off = setSpellChecker(fake());
    cleanups.push(off);
    for (const el of [field('hello helo', 2), field('helo', 2, 2, 'password'), Object.assign(field('helo', 2), { readOnly: true })]) {
      rightClick(el);
      await tick();
      expect(labels()).toEqual(el.type === 'password' ? ['Paste', 'Select all'] : el.readOnly ? ['Copy', 'Select all'] : expect.arrayContaining(['Cut']));
      expect(labels()).not.toContain('Add to dictionary');
      act(() => closeMenu());
      await tick();
    }
    off();
    rightClick(field('helo', 2));
    await tick();
    expect(labels()).not.toContain('Add to dictionary');
  });

  it('corrects a word in an editable', async () => {
    shell();
    withChecker(fake());
    const div = document.createElement('div');
    div.contentEditable = 'true';
    div.textContent = 'say helo now';
    document.body.append(div);
    cleanups.push(() => div.remove());
    const text = div.firstChild!;
    const r = document.createRange();
    r.setStart(text, 6);
    r.collapse(true);
    document.getSelection()!.removeAllRanges();
    document.getSelection()!.addRange(r);
    rightClick(div);
    await tick();
    expect(labels()[0]).toBe('hello');
    expect(labels()).toContain('Add to dictionary');
  });
});
