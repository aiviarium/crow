// The playground's pages for the widget board's parts: a column and a bar, a grid zone, a whole dashboard, rows that
// grow, the grid on its own, and the board's actions. The demo widgets read a made-up session.

import { type ReactNode, useState } from 'react';
import {
  Button,
  Gauge,
  Icon,
  Meters,
  Ring,
  Sparkline,
  Uptime,
  WidgetBoard,
  WidgetBoardActions,
  WidgetCard,
  WidgetDashboard,
  WidgetGrid,
  WidgetRows,
  WidgetZone,
  createWidgetBoard,
  useVersion,
  type GridItem,
  type Widget,
  type WidgetArea,
  type WidgetForm,
} from '@crow/kit';
import type { Page } from './pages.js';

const SPARK = [12, 18, 15, 22, 30, 26, 34, 29, 41, 38, 45, 40];
const DAYS: ('up' | 'down' | 'none')[] = [...Array.from({ length: 24 }, () => 'up' as const), 'down', ...Array.from({ length: 5 }, () => 'up' as const)];

/** One of the demo's readings in a form: a pill in a bar, one line, or the kit's card. */
function reading(form: WidgetForm, title: string, value: string, chip: ReactNode, card: () => ReactNode) {
  if (form === 'chip' || form === 'tile')
    return (
      <span className="sp-wchip">
        {chip}
        {value}
      </span>
    );
  if (form === 'line' || form === 'row') return <WidgetCard title={title} value={value} size="row" />;
  return card();
}

interface Session {
  context: number;
  cost: string;
  tests: number;
  waiting: boolean;
}

const SESSION: Session = { context: 42, cost: '$1.84', tests: 96, waiting: true };

const WIDGETS: Widget<Session>[] = [
  {
    id: 'context',
    label: 'Context',
    icon: 'activity',
    description: 'How full the conversation is',
    fits: ['chat', 'dashboard'],
    needs: ['session'],
    heights: [180],
    size: { w: 4, h: 2, minW: 3 },
    render: ({ context: s, form }) =>
      reading(form, 'Context', `${s.context}%`, <Ring value={s.context} label="Context" />, () => (
        <WidgetCard title="Context" value={`${s.context}%`}>
          <Gauge value={s.context} label="Context used" />
        </WidgetCard>
      )),
  },
  {
    id: 'cost',
    label: 'Cost',
    icon: 'trending-up',
    description: 'Spend in this session',
    fits: ['chat', 'dashboard'],
    needs: ['session'],
    size: { w: 4, h: 2, minW: 3 },
    render: ({ context: s, form }) =>
      reading(form, 'Cost', s.cost, <Icon name="trending-up" size="sm" />, () => (
        <WidgetCard title="Cost" figure={s.cost} axis={['-1h', 'now']}>
          <Sparkline values={SPARK} label="Cost, last hour" />
        </WidgetCard>
      )),
  },
  {
    id: 'tests',
    label: 'Tests',
    icon: 'circle-check',
    description: 'The last run',
    fits: ['chat', 'dashboard'],
    size: { w: 4, h: 2, minW: 3 },
    mark: (s) => (s.tests < 100 ? 'warn' : undefined),
    settings: [{ key: 'failing', kind: 'boolean', title: 'Failing only', default: false }],
    render: ({ context: s, form, config }) =>
      reading(form, 'Tests', `${s.tests}%`, <Icon name="circle-check" size="sm" />, () => (
        <WidgetCard title={config.failing ? 'Failing tests' : 'Tests'} value={`${s.tests}%`} hue="warn">
          <Meters
            label="Test suites"
            items={[
              { label: 'Unit', value: 100, display: '412' },
              { label: 'Browser', value: 88, display: '31' },
            ]}
          />
        </WidgetCard>
      )),
  },
  {
    id: 'uptime',
    label: 'Uptime',
    icon: 'server',
    description: 'The dev server, by day',
    multiple: true,
    size: { w: 6, h: 2, minW: 4 },
    settings: [{ key: 'server', kind: 'enum', title: 'Server', options: [{ value: 'dev', label: 'Dev' }, { value: 'staging', label: 'Staging' }], default: 'dev', required: true }],
    render: ({ form, config }) =>
      reading(form, 'Uptime', '99.7%', <Icon name="server" size="sm" />, () => (
        <WidgetCard title={`Uptime · ${String(config.server)}`} value="99.7%" hue="ok" axis={['30d', 'today']}>
          <Uptime days={DAYS} label="Uptime, last 30 days" />
        </WidgetCard>
      )),
  },
  {
    id: 'build',
    label: 'Build',
    icon: 'zap',
    description: 'The last build, as a pill',
    fits: ['chat'],
    forms: ['chip'],
    render: () => (
      <span className="sp-wchip">
        <Icon name="zap" size="sm" />
        Passing
      </span>
    ),
  },
  {
    id: 'approval',
    label: 'Approval',
    icon: 'shield-check',
    description: 'A step waiting for you',
    fits: ['chat'],
    forms: ['chip', 'row'],
    expands: (s) => s.waiting,
    render: ({ form }) =>
      form === 'row' ? (
        <WidgetCard title="Run the migration?" value="Waiting" size="row" />
      ) : (
        <span className="sp-wchip">
          <Icon name="shield-check" size="sm" />
          Approval
        </span>
      ),
  },
];

const CHAT: WidgetArea = {
  id: 'playground.chat',
  label: 'Session',
  accepts: ['chat'],
  provides: ['session'],
  zones: [
    { id: 'side', label: 'Column', forms: ['card', 'line'], layout: 'column' },
    { id: 'bar', label: 'Bar', forms: ['chip', 'line'], layout: 'row', grow: true },
  ],
};

const DASHBOARD: WidgetArea = {
  id: 'playground.dashboard',
  label: 'Dashboard',
  provides: ['session'],
  zones: [{ id: 'grid', label: 'Dashboard', forms: ['card'], layout: 'grid' }],
};

function ColumnBarDemo() {
  const [board] = useState(() =>
    createWidgetBoard<Session>({
      area: CHAT,
      widgets: () => WIDGETS,
      initial: [
        { id: 'context', zone: 'side' },
        { id: 'cost', zone: 'side' },
        { id: 'tests', zone: 'bar' },
        { id: 'build', zone: 'bar' },
      ],
      context: () => SESSION,
    }),
  );
  return (
    <WidgetBoard board={board}>
      <div className="pg-wdemo" data-demo="column-bar">
        <div className="pg-wdemo__head">
          <h3 className="pg-wdemo__title">Session</h3>
          <WidgetBoardActions board={board} />
        </div>
        <div className="pg-wdemo__split">
          <WidgetZone board={board} zone="side" />
          <div className="pg-wdemo__main">
            <WidgetZone board={board} zone="bar" />
            <div className="pg-wdemo__chat">The conversation</div>
          </div>
        </div>
      </div>
    </WidgetBoard>
  );
}

function DashboardDemo(p: { start?: GridItem[] }) {
  const [board] = useState(() =>
    createWidgetBoard<Session>({
      area: DASHBOARD,
      widgets: () => WIDGETS,
      initial: (p.start ?? [
        { id: 'context', x: 0, y: 0, w: 4, h: 2 },
        { id: 'cost', x: 4, y: 0, w: 4, h: 2 },
        { id: 'tests', x: 8, y: 0, w: 4, h: 2 },
      ]).map((g) => ({ ...g, zone: 'grid' })),
      context: () => SESSION,
    }),
  );
  // The head offers Edit widgets only outside editing: while editing the dashboard's own bar has Reset and Done.
  useVersion(board);
  return (
    <div className="pg-wdemo" data-demo={p.start?.length === 0 ? 'empty-dashboard' : 'dashboard'}>
      <div className="pg-wdemo__head">
        <h3 className="pg-wdemo__title">Dashboard</h3>
        {!board.editing() ? <WidgetBoardActions board={board} /> : null}
      </div>
      <WidgetDashboard board={board} rowHeight={72} />
    </div>
  );
}

function RowsDemo() {
  const [board] = useState(() =>
    createWidgetBoard<Session>({ area: CHAT, widgets: () => WIDGETS, initial: [{ id: 'approval', zone: 'bar' }, { id: 'cost', zone: 'bar' }], context: () => SESSION }),
  );
  return (
    <WidgetBoard board={board}>
      <div className="pg-wdemo" data-demo="rows">
        <WidgetRows board={board} zones={['bar']} />
        <WidgetZone board={board} zone="bar" />
      </div>
    </WidgetBoard>
  );
}

const START: GridItem[] = [
  { id: 'context', x: 0, y: 0, w: 4, h: 2, minW: 3 },
  { id: 'cost', x: 4, y: 0, w: 4, h: 2, minW: 3 },
  { id: 'tests', x: 8, y: 0, w: 4, h: 2, minW: 3 },
  { id: 'uptime', x: 0, y: 2, w: 6, h: 2, minW: 4 },
];

function GridDemo(props: { stacked?: boolean }) {
  const [items, setItems] = useState<GridItem[]>(START);
  const [editing, setEditing] = useState(!!props.stacked);
  return (
    <div className="pg-wdemo" data-demo={props.stacked ? 'stacked' : 'grid'}>
      <div className="pg-wdemo__head">
        <h3 className="pg-wdemo__title">Overview</h3>
        <Button icon={editing ? undefined : 'layout-dashboard'} variant={editing ? 'primary' : 'default'} onClick={() => setEditing(!editing)}>
          {editing ? 'Done' : 'Edit widgets'}
        </Button>
      </div>
      <WidgetGrid
        label="Overview"
        items={items}
        editing={editing}
        {...(props.stacked ? { stacked: true } : {})}
        rowHeight={72}
        itemLabel={(i) => WIDGETS.find((w) => w.id === i.id)?.label ?? i.id}
        onChange={setItems}
      >
        {(item) => {
          const W = WIDGETS.find((w) => w.id === item.id)!.render;
          return <W form="card" config={{ server: 'dev' }} context={SESSION} />;
        }}
      </WidgetGrid>
    </div>
  );
}

type WidgetPart = 'sparrow.widget-board@1' | 'sparrow.widget-board-actions@1' | 'sparrow.widget-zone@1' | 'sparrow.widget-rows@1' | 'sparrow.widget-dashboard@1' | 'sparrow.widget-grid@1';

export const WIDGET_PAGES: Record<WidgetPart, Page> = {
  'sparrow.widget-dashboard@1': {
    group: 'Widgets',
    about: 'A whole widget area as one view, as Home and a project’s overview have it: edited in place, each zone a well to drop in with an Add of the widgets that fit it.',
    demos: [
      { title: 'Dashboard', note: 'Edit widgets, then drag a widget or its corner, press it for its settings, or use its menu. The grid’s Add offers only what fits.', render: () => <DashboardDemo /> },
      { title: 'Empty', render: () => <DashboardDemo start={[]} /> },
    ],
  },
  'sparrow.widget-board@1': {
    group: 'Widgets',
    about: 'A board hosted around a view, whose zones sit where the view puts them: a column beside the content and a bar over it.',
    demos: [{ title: 'Column and bar', note: 'The bar draws a widget as a chip that opens its card. A zone that can’t take a widget fades while it is dragged.', render: () => <ColumnBarDemo /> }],
  },
  'sparrow.widget-zone@1': {
    group: 'Widgets',
    about: 'The widgets of one zone of a board: a column, a bar or a grid, each drawing its widgets in its own form.',
    demos: [{ title: 'In a view', render: () => <ColumnBarDemo /> }],
  },
  'sparrow.widget-rows@1': {
    group: 'Widgets',
    about: 'The widgets of some zones that grew to a full row while they have something to act on, drawn over the zones so they never move.',
    demos: [{ title: 'An approval over the bar', render: () => <RowsDemo /> }],
  },
  'sparrow.widget-board-actions@1': {
    group: 'Widgets',
    about: 'The board’s actions as buttons for a view without a head of its own: Edit widgets, then Reset and Done.',
    demos: [{ title: 'Beside a view', render: () => <ColumnBarDemo /> }],
  },
  'sparrow.widget-grid@1': {
    group: 'Widgets',
    about: 'Widgets on 12 columns. Moving one pushes what is in its way down and closes the gaps; below 640px it stacks, one to a row.',
    demos: [
      { title: 'Dashboard', note: 'Edit, then drag a widget or its corner, or focus it and use the arrow keys (Shift resizes).', render: () => <GridDemo /> },
      { title: 'Stacked', note: 'As on a phone: one column in reading order, reordered with the arrow keys or each widget’s Move buttons.', render: () => <GridDemo stacked /> },
    ],
  },
};
