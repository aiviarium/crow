// The board's playground page: the issue board (drag, keys, the card's menu), the card's states, and the same board
// in a narrow frame, where its lanes stack as grouped lists.

import { Avatar, Badge } from "@aiviarium/sparrow-client/ui"
import { createSignal } from "solid-js"
import { page } from "../playground/demo"
import { Board, BoardCard, type BoardLaneData } from "./Board"
import { moveBoardCard } from "./move"

/** The issue board the demos share: lanes by state, cards with a key, an assignee, a title and labels. */
export function sampleBoardLanes(): BoardLaneData[] {
  return [
    {
      id: "todo",
      name: "Todo",
      hue: "neutral",
      cards: [
        {
          id: "web-137",
          key: "WEB-137",
          title: "Contrast of muted labels in light mode",
          labels: [{ label: "Design" }],
        },
        {
          id: "web-133",
          key: "WEB-133",
          title: "Move the read replicas behind the shared load balancer",
          person: "Jonas Lindqvist",
          labels: [{ label: "Infra" }],
        },
        { id: "web-131", key: "WEB-131", title: "Keyboard shortcut sheet", person: "Sarah Chen" },
      ],
    },
    {
      id: "progress",
      name: "In progress",
      hue: "sky",
      cards: [
        {
          id: "web-141",
          key: "WEB-141",
          title: "Empty state for the activity feed",
          person: "Jonas Lindqvist",
          labels: [{ label: "Feature" }],
        },
        { id: "web-140", key: "WEB-140", title: "Paginate the audit log", person: "Mira Okonkwo" },
      ],
    },
    {
      id: "review",
      name: "In review",
      hue: "amber",
      cards: [
        {
          id: "web-139",
          key: "WEB-139",
          title: "Sign-in loops behind a path-prefixed proxy when the cookie path is the proxy's own prefix",
          person: "Sarah Chen",
          labels: [{ label: "Bug", tone: "danger" }, { label: "Auth" }],
        },
      ],
    },
    {
      id: "blocked",
      name: "Blocked",
      hue: "rose",
      cards: [
        {
          id: "web-142",
          key: "WEB-142",
          title: "Flaky deploy test on the arm64 runner",
          person: "Mira Okonkwo",
          labels: [{ label: "Bug", tone: "danger" }],
        },
      ],
    },
    { id: "done", name: "Done", hue: "mint", cards: [] },
  ]
}

function IssueBoard(props: { narrow?: boolean }) {
  const [lanes, setLanes] = createSignal(sampleBoardLanes())
  const [selected, setSelected] = createSignal<string | null>(null)
  return (
    <div class={props.narrow ? "cr-board-demo--narrow" : undefined} data-board-demo={props.narrow ? "narrow" : "lanes"}>
      <Board
        label="Issues"
        lanes={lanes()}
        onMove={(m) => setLanes((l) => moveBoardCard(l, m))}
        onAdd={() => {}}
        selected={selected()}
        onSelect={setSelected}
        actions={(card) => [
          { label: "Copy key", icon: "copy", run: () => navigator.clipboard?.writeText(card.key ?? card.id) },
          {
            label: "Delete",
            icon: "trash-2",
            danger: true,
            run: () => setLanes((l) => l.map((x) => ({ ...x, cards: x.cards.filter((c) => c.id !== card.id) }))),
          },
        ]}
      />
    </div>
  )
}

page({
  id: "board",
  title: "Board",
  about:
    "Lanes side by side that scroll sideways when they don't fit. Drag a card with the mouse, or focus one and press Space, the arrows and Space again. Each card's menu moves it too; a long press opens it on a touch screen.",
  demos: [
    { title: "Lanes", render: () => <IssueBoard /> },
    {
      title: "Cards",
      render: () => (
        <div class="cr-board-demo__cards">
          <BoardCard
            top={
              <>
                <span class="cr-board-card__key">WEB-139</span>
                <Avatar size="sm" name="Sarah Chen" />
              </>
            }
            title="Sign-in loops behind a path-prefixed proxy when the cookie path is the proxy's own prefix"
            meta={
              <>
                <Badge tone="danger">Bug</Badge>
                <Badge>Auth</Badge>
              </>
            }
            menu={[{ label: "Open", icon: "arrow-up-right", run: () => {} }]}
          />
          <BoardCard
            top={<span class="cr-board-card__key">WEB-137</span>}
            title="Contrast of muted labels"
            meta={<Badge>Design</Badge>}
          />
          <BoardCard selected top={<span class="cr-board-card__key">WEB-130</span>} title="Selected" />
        </div>
      ),
    },
    {
      title: "In a narrow frame",
      note: "Narrower than 560px the lanes stack as grouped lists, as on a phone.",
      render: () => <IssueBoard narrow />,
    },
  ],
})
