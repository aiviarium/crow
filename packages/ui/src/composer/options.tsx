// The composer's choices, as the phone's one options sheet and as the desktop's separate pickers.

import { Icon, RadioGroup, Sheet, usePhone } from "@crow/kit"
import { type ReactNode, useId, useState } from "react"
import { ComposerChoice, type ComposerOption } from "../chat/EffortMenu"
import { part } from "../part"
import { ensureCrowStyles } from "../styles"

/** One choice of the phone's options sheet: a heading and the kit's radio group. */
export function OptionGroup(props: {
  title: string
  value: string | undefined
  options: ComposerOption[]
  onChange: (id: string) => void
}): ReactNode {
  const id = useId()
  return (
    <section className="cr-composer__sheet-group">
      <h3 className="cr-composer__sheet-title" id={id}>
        {props.title}
      </h3>
      <RadioGroup
        labelledBy={id}
        value={props.value}
        options={props.options.map((o) => ({ value: o.id, label: o.label, help: o.description }))}
        onChange={(v) => props.onChange(v)}
      />
    </section>
  )
}

/** One setting of a session or a draft: what it is called, what it offers and what is chosen. */
export interface ComposerSetting {
  /** The heading and the picker's name: "Model". */
  label: string
  options: ComposerOption[]
  /** The chosen id. Default the first option. */
  value?: string
  onChange?: (id: string) => void
}

export interface ComposerOptionsProps {
  /** The settings, in the order they show. Without any the part draws nothing. */
  settings: ComposerSetting[]
}

const chosen = (s: ComposerSetting) => s.options.find((o) => o.id === s.value) ?? s.options[0]

/**
 * crow.composer-options@1: a composer's settings (model, effort, mode) for its bottom row. Each is a picker of its own
 * where there is room. On a phone they are one button that shows the first setting's choice and opens a sheet with
 * them all, so the row never outgrows the screen.
 */
export const ComposerOptions = part<ComposerOptionsProps>("crow.composer-options@1", (props) => {
  ensureCrowStyles()
  const phone = usePhone()
  const [open, setOpen] = useState(false)
  const settings = props.settings.filter((s) => s.options.length > 0)
  if (!settings.length) return null
  if (!phone)
    return (
      <>
        {settings.map((s) => (
          <ComposerChoice key={s.label} label={s.label} options={s.options} value={s.value} onChange={s.onChange} />
        ))}
      </>
    )
  const summary = settings.map((s) => `${s.label} ${chosen(s)?.label ?? ""}`).join(", ")
  return (
    <>
      <button
        type="button"
        className="cr-composer__options"
        data-part="composer-options"
        aria-label={`Options: ${summary}`}
        aria-haspopup="dialog"
        aria-expanded={open ? "true" : "false"}
        onClick={() => setOpen(true)}
      >
        <Icon name="sliders-horizontal" size="sm" />
        <span className="cr-composer__options-text">{chosen(settings[0]!)?.label}</span>
      </button>
      <Sheet open={open} title="Options" onClose={() => setOpen(false)}>
        <div className="cr-composer__sheet">
          {settings.map((s) => (
            <OptionGroup
              key={s.label}
              title={s.label}
              value={chosen(s)?.id}
              options={s.options}
              onChange={(id) => s.onChange?.(id)}
            />
          ))}
        </div>
      </Sheet>
    </>
  )
})
