// The code area's playground pages: diffs and the code editor.

import { createSignal, Show } from "solid-js"
import { page } from "../playground/demo"
import { CodeEditor } from "./CodeEditor"
import { DiffFiles, type DiffMode, DiffView } from "./DiffView"
import type { DiffLine } from "./diff"

const BEFORE = `export function useTasks(filter: Filter) {
  return store.tasks.filter((task) => {
    if (filter === "all") return true
    if (filter === "done") return task.done
    return !task.done
  })
}

export const TASK_LIMIT = 50
export const PAGE_SIZE = 25
export const DEFAULT_FILTER = "all"
export const SORT_KEY = "date"
export const GROUP_BY = "none"
export const VIEW = "list"
export const THEME = "dark"
export const LOCALE = "en"
`

const AFTER = `export function useTasks(filter: Filter) {
  const visible = store.tasks.filter((task) => {
    if (filter === "all") return true
    if (filter === "done") return task.done
    return !task.done
  })
  return sortByDate(visible)
}

export const TASK_LIMIT = 50
export const PAGE_SIZE = 25
export const DEFAULT_FILTER = "all"
export const SORT_KEY = "date"
export const GROUP_BY = "none"
export const VIEW = "board"
export const THEME = "dark"
export const LOCALE = "en"
`

const PATCH = `diff --git a/src/server.rs b/src/server.rs
--- a/src/server.rs
+++ b/src/server.rs
@@ -12,7 +12,8 @@ impl Server {
     pub fn listen(&self) -> Result<()> {
-        let addr = "0.0.0.0:4790";
+        let addr = self.config.listen.as_str();
+        tracing::info!(%addr, "listening on the configured address and port, with the server's name in the span");
         let socket = TcpListener::bind(addr)?;
         for stream in socket.incoming() {
             self.handle(stream?)?;
         }
@@ -40,3 +41,3 @@ impl Server {
     fn handle(&self, stream: TcpStream) -> Result<()> {
-        Ok(())
+        self.router.serve(stream)
     }
diff --git a/src/config.rs b/src/config.rs
--- a/src/config.rs
+++ b/src/config.rs
@@ -1,4 +1,5 @@
 pub struct Config {
     pub name: String,
+    pub listen: String,
     pub workers: usize,
 }
diff --git a/README.md b/README.md
--- a/README.md
+++ b/README.md
@@ -3,2 +3,2 @@
-Listens on port 4790.
+Listens where the config says.
 See docs/ for more.
`

page({
  id: "diff",
  title: "Diff",
  about:
    "A file's changes, unified or side by side, with the changed words marked. Folded lines open on a tap. On a phone it is always unified and scrolls sideways.",
  demos: [
    {
      title: "From two strings",
      note: "Accept and Reject in the header; select lines from their numbers, shift to extend.",
      render: () => {
        const [state, setState] = createSignal<"open" | "accepted" | "rejected">("open")
        const [picked, setPicked] = createSignal<DiffLine[]>([])
        return (
          <div class="cr-code-demo" data-demo="strings">
            <DiffView
              path="src/hooks/useTasks.ts"
              before={BEFORE}
              after={AFTER}
              context={2}
              selectable
              onSelect={setPicked}
              onAccept={state() === "open" ? () => setState("accepted") : undefined}
              onReject={state() === "open" ? () => setState("rejected") : undefined}
            />
            <span class="cr-pg__note" data-out="picked">
              {picked().length ? `${picked().length} selected` : "Nothing selected"}
            </span>
            <Show when={state() !== "open"}>
              <span class="cr-pg__note" data-out="state">
                {state() === "accepted" ? "Accepted" : "Rejected"}
              </span>
            </Show>
          </div>
        )
      },
    },
    {
      title: "A patch of several files",
      render: () => {
        const [mode, setMode] = createSignal<DiffMode>("split")
        return (
          <div data-demo="files">
            <DiffFiles patch={PATCH} mode={mode()} onModeChange={setMode} />
          </div>
        )
      },
    },
    {
      title: "Bare, no changes",
      render: () => <DiffView before={"same\n"} after={"same\n"} bare />,
    },
  ],
})

const SAMPLE = `import { createSignal } from "solid-js"

export function Counter(props: { start?: number }) {
  const [count, setCount] = createSignal(props.start ?? 0)
  // Counts up on each press.
  return <button onClick={() => setCount(count() + 1)}>{count()}</button>
}
`

page({
  id: "code-editor",
  title: "Code editor",
  about:
    "A small code editor on a textarea, highlighted with the kit's code block. Tab and Shift+Tab indent, Enter keeps the indentation, undo is the browser's. Escape then Tab leaves it.",
  demos: [
    {
      title: "TypeScript",
      render: () => {
        const [code, setCode] = createSignal(SAMPLE)
        return (
          <div class="cr-code-demo" data-demo="editor">
            <CodeEditor title="Counter.tsx" language="tsx" value={code()} onChange={setCode} />
            <span class="cr-pg__note" data-out="lines">
              {code().split("\n").length} lines
            </span>
          </div>
        )
      },
    },
    {
      title: "Read-only, no line numbers",
      render: () => (
        <div data-demo="readonly">
          <CodeEditor language="sh" readOnly lineNumbers={false} defaultValue={"bun install\nbun run test\n"} />
        </div>
      ),
    },
    {
      title: "Empty, with a placeholder",
      render: () => (
        <div data-demo="empty">
          <CodeEditor language="json" placeholder='{ "name": "crow" }' maxHeight="200px" label="Settings JSON" />
        </div>
      ),
    },
  ],
})
