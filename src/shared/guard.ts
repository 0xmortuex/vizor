/**
 * guard: the Windows Security pages Doctor's rows open. Both routes are registered by Windows Security itself
 * (found in SecHealthUI.exe); Vizor only opens them and never changes Defender.
 */
export const GUARD_PAGES = ['threat', 'allowApp'] as const
export type GuardPage = (typeof GUARD_PAGES)[number]

export const GUARD_URIS: Record<GuardPage, string> = {
  /** Virus & threat protection (real-time protection is switched on there). */
  threat: 'windowsdefender://threat/',
  /** Ransomware protection › Allow an app through Controlled folder access. */
  allowApp: 'windowsdefender://allowappthroughfolder/'
}
