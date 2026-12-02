// A menu of options, one of them chosen, behind a trigger of the caller's: the composer's model, mode and effort
// pickers are drawn with it. Built on Base UI's Menu with the kit's sp-menu classes, so on a phone it presents as a
// sheet like every kit menu.

import { Menu as MenuBase } from "@base-ui/react/menu"
import { Icon, positionerStyle, usePhone } from "@crow/kit"
import type { ReactElement, ReactNode } from "react"

export interface ChoiceOption {
  id: string
  label: string
  description?: string
  /** Drawn before the label, such as the effort meter. */
  leading?: ReactNode
}

export function ChoiceMenu(props: {
  /** The menu's accessible name: "Effort". */
  label: string
  options: ChoiceOption[]
  value: string | undefined
  onChange?: (id: string) => void
  /** Draws the trigger from Base UI's trigger props, which it must spread on its button. */
  trigger: (t: Record<string, unknown>) => ReactNode
}): ReactElement {
  const isPhone = usePhone()
  return (
    <MenuBase.Root>
      <MenuBase.Trigger render={(t) => props.trigger(t as Record<string, unknown>) as ReactElement} />
      <MenuBase.Portal>
        <MenuBase.Positioner sideOffset={4} side="top" align="start" collisionPadding={8} style={positionerStyle(isPhone)}>
          <MenuBase.Popup
            className="sp-ui sp-menu cr-choice"
            data-presentation={isPhone ? "sheet" : "popover"}
            aria-label={props.label}
          >
            <MenuBase.RadioGroup value={props.value ?? ""} onValueChange={(id) => props.onChange?.(String(id))}>
              {props.options.map((o) => (
                <MenuBase.RadioItem
                  key={o.id}
                  value={o.id}
                  label={o.label}
                  closeOnClick
                  className="sp-menu__item cr-choice__item"
                >
                  {o.leading}
                  <span className="cr-choice__text">
                    <span>{o.label}</span>
                    {o.description ? <span className="cr-choice__desc">{o.description}</span> : null}
                  </span>
                  <span className="cr-choice__check" aria-hidden="true">
                    {o.id === props.value ? <Icon name="check" size="sm" /> : null}
                  </span>
                </MenuBase.RadioItem>
              ))}
            </MenuBase.RadioGroup>
          </MenuBase.Popup>
        </MenuBase.Positioner>
      </MenuBase.Portal>
    </MenuBase.Root>
  )
}
