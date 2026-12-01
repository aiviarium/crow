// Live widgets beside a chat, on the kit's WidgetCard: crow.context-widget@1 (an agent's context window, from a ring to
// the full account of what fills it) and crow.rate-widget@1 (a rate, such as output in tokens per second).

import { Progress, Ring, Sparkline, WidgetCard, type WidgetHue } from "@aiviarium/sparrow-client/ui"
import type { JSX } from "@solidjs/web"
import { For, Match, Show, Switch } from "solid-js"
import { part } from "../part"
import { ensureCrowStyles } from "../styles"
import { type ContextPart, compactCount, type DrawnPart, drawnParts, sharePercent } from "./live"

const LABEL_HUES = ["accent", "sky", "orchid", "amber", "teal", "ember", "rose", "mint"] as const
const partColour = (p: DrawnPart, i: number): string | undefined => {
  if (p.free) return undefined
  const hue = p.hue ?? LABEL_HUES[i % LABEL_HUES.length]
  return hue === "accent" ? "var(--sp-accent-text)" : `var(--sp-hue-${hue})`
}

/** A bar split into the parts of one whole, the free rest as the track, with the names as a legend or a list. */
function Segments(props: {
  parts: DrawnPart[]
  label: string
  /** none: the bar alone; legend: names under it in a line; list: a row per part with its size and share. */
  labels: "none" | "legend" | "list"
}): JSX.Element {
  const name = () => `${props.label}: ${props.parts.map((p) => `${p.label} ${p.display}`).join(", ")}`
  const style = (p: DrawnPart, i: number) => {
    const c = partColour(p, i)
    return c ? { "--cr-part": c } : undefined
  }
  return (
    <div class="cr-segments" data-part="context-segments" data-labels={props.labels} role="img" aria-label={name()}>
      <div class="cr-segments__bar">
        <For each={props.parts}>
          {(p, i) => (
            <span
              class="cr-segments__part"
              data-free={p.free ? "" : undefined}
              style={{ "flex-grow": p.fraction, ...style(p, i()) }}
            />
          )}
        </For>
      </div>
      <Show when={props.labels === "legend"}>
        <div class="cr-segments__legend" aria-hidden="true">
          <For each={props.parts}>
            {(p, i) => (
              <span class="cr-segments__key" data-free={p.free ? "" : undefined} style={style(p, i())}>
                <span class="cr-segments__swatch" />
                {p.label} <span class="cr-segments__value">{p.display}</span>
              </span>
            )}
          </For>
        </div>
      </Show>
      <Show when={props.labels === "list"}>
        <div class="cr-segments__list" aria-hidden="true">
          <For each={props.parts}>
            {(p, i) => (
              <div class="cr-segments__item" data-free={p.free ? "" : undefined} style={style(p, i())}>
                <span class="cr-segments__swatch" />
                <span class="cr-segments__name">{p.label}</span>
                <span class="cr-segments__value">{p.display}</span>
                <span class="cr-segments__share">{p.share}</span>
              </div>
            )}
          </For>
        </div>
      </Show>
    </div>
  )
}

export interface ContextWidgetProps {
  /** Tokens in the context window now. */
  used: number
  /** The window's size in tokens. */
  total: number
  /** What fills it, each in its own colour: system prompt, tools, files, the conversation. */
  parts?: ContextPart[]
  /**
   * `row`: a ring and the share. `sm`: the share over one bar. `md` (default): used of total over the bar and a legend
   * of the parts. `lg`: the share large, used of total, the bar, and a row per part with its size and share.
   */
  size?: "row" | "sm" | "md" | "lg"
  /** Default "Context". */
  title?: string
  /** How a number of tokens is shown. Default `compactCount`. */
  format?: (n: number) => string
  /** Default accent; warn or danger as the window fills. */
  hue?: WidgetHue
}

export const ContextWidget = part<ContextWidgetProps>("crow.context-widget@1", (props) => {
  ensureCrowStyles()
  const title = () => props.title ?? "Context"
  const fmt = (n: number) => (props.format ?? compactCount)(n)
  const share = () => sharePercent(props.used, props.total)
  const ofTotal = () => `${fmt(props.used)} / ${fmt(props.total)}`
  const bar = (labels: "none" | "legend" | "list") => (
    <Show
      when={props.parts?.length}
      fallback={
        <div class="cr-live__progress">
          <Progress value={share()} />
        </div>
      }
    >
      <Segments parts={drawnParts(props.parts ?? [], props.total, fmt)} label={title()} labels={labels} />
    </Show>
  )
  return (
    <div class="cr-live" data-part="context-widget" data-size={props.size ?? "md"}>
      <Switch>
        <Match when={props.size === "row"}>
          <WidgetCard size="row" hue={props.hue} title={title()} value={`${share()}%`} label={title()}>
            <Ring value={share()} label={`${title()} used`} />
          </WidgetCard>
        </Match>
        <Match when={props.size === "sm"}>
          <WidgetCard size="sm" hue={props.hue} title={title()} value={`${share()}%`} label={title()}>
            {bar("none")}
          </WidgetCard>
        </Match>
        <Match when={props.size === "lg"}>
          <WidgetCard size="lg" hue={props.hue} title={title()} figure={share()} unit="%" value={ofTotal()} label={title()}>
            {bar("list")}
          </WidgetCard>
        </Match>
        <Match when={true}>
          <WidgetCard size="md" hue={props.hue} title={title()} value={ofTotal()} label={title()}>
            {bar("legend")}
          </WidgetCard>
        </Match>
      </Switch>
    </div>
  )
})

/** One reading of a rate: "p50" and "41". */
export interface RateStat {
  label: string
  value: string
}

export interface RateWidgetProps {
  /** The current rate: "48". */
  value: JSX.Element
  /** Its unit: "tok/s", "req/min". */
  unit: string
  /** Recent rates, oldest first, for the chart. */
  values: number[]
  /** What it measures: "Output". */
  title: string
  /** Readings: the first at the end of the head at md, all of them at the foot at lg (p50, peak). */
  stats?: RateStat[]
  /** Labels under the chart at md and lg: ["-5m", "now"]. */
  axis?: string[]
  /**
   * `row`: a small wave, the title and the rate. `md` (default): the rate and one reading over the wave. `lg`: the
   * title, the rate, a tall wave with its axis, and the readings.
   */
  size?: "row" | "md" | "lg"
  hue?: WidgetHue
}

export const RateWidget = part<RateWidgetProps>("crow.rate-widget@1", (props) => {
  ensureCrowStyles()
  const chart = (values: number[]) => <Sparkline variant="wave" values={values} label={`${props.title}, recent ${props.unit}`} />
  const first = () => props.stats?.[0]
  return (
    <div class="cr-live" data-part="rate-widget" data-size={props.size ?? "md"}>
      <Switch>
        <Match when={props.size === "row"}>
          <WidgetCard size="row" hue={props.hue} title={props.title} value={props.value} unit={props.unit} label={props.title}>
            {chart(props.values.slice(-12))}
          </WidgetCard>
        </Match>
        <Match when={props.size === "lg"}>
          <WidgetCard
            size="lg"
            hue={props.hue}
            title={props.title}
            figure={props.value}
            unit={props.unit}
            axis={props.axis}
            label={props.title}
            foot={
              props.stats?.length ? (
                <dl class="cr-live__stats">
                  <For each={props.stats}>
                    {(s) => (
                      <div class="cr-live__stat">
                        <dt>{s.label}</dt>
                        <dd>{s.value}</dd>
                      </div>
                    )}
                  </For>
                </dl>
              ) : undefined
            }
          >
            {chart(props.values)}
          </WidgetCard>
        </Match>
        <Match when={true}>
          <WidgetCard
            size="md"
            hue={props.hue}
            figure={props.value}
            unit={props.unit}
            value={first() ? `${first()?.label} ${first()?.value}` : undefined}
            axis={props.axis}
            label={props.title}
          >
            {chart(props.values)}
          </WidgetCard>
        </Match>
      </Switch>
    </div>
  )
})
