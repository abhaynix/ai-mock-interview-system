import { createContext, useContext } from 'react'

/**
 * Where drawers, dialogs, sheets, alert dialogs and popovers render. ui-sdk renders a popup
 * where it's used (Base UI moved them to the end of <body>), so one opened inside a <form>
 * would put its own <form> inside that one: its submit button then submits the outer form
 * natively and reloads the page. ui-sdk's advice
 * (docs/popups.md, "Mounting and Containers") is to move such content with `container`.
 */
export function popupContainer() {
  return typeof document === 'undefined' ? null : document.body
}

/**
 * Set by a themed area: a layer at the end of <body> that carries its look, so a
 * popup opened inside a themed area keeps that look though it leaves the area.
 */
export const PopupContainerContext = createContext(null)

/** The element popups render into here: the nearest theme scope's layer, or <body>. */
export function usePopupContainer() {
  return useContext(PopupContainerContext) ?? popupContainer()
}
