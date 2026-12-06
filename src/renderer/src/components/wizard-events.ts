/** Open the setup wizard from anywhere (Settings, the banner, the search). The host is components/Wizard.tsx. */
export const SHOW_WIZARD_EVENT = 'vizor:show-wizard'

export function showWizard(): void {
  window.dispatchEvent(new Event(SHOW_WIZARD_EVENT))
}
