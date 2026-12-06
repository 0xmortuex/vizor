/**
 * The build configuration used by `pnpm build` and `pnpm build:signed`: electron-builder.yml plus code
 * signing from environment variables (scripts/signing.mts, docs/CODE-SIGNING.md). Without signing variables
 * the build is unsigned and says so; half-set variables stop the build.
 */
import { signingPlan } from './scripts/signing.mjs'

const plan = signingPlan(process.env)
console.log(`\n  ${plan.banner}\n`)

export default {
  extends: 'file:electron-builder.yml',
  forceCodeSigning: plan.config.forceCodeSigning,
  win: plan.config.win
}
