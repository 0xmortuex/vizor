// Entry used only by tests/helper-integration.test.ts: the real helper entry point (runHelper),
// bundled and started as its own process, exactly as src/main/index.ts does under Electron.
// This bundle lives in a temp folder, which the install-folder check rightly refuses; that check runs
// only when VIZOR_TEST_INSTALL_CHECK=1 (the pipe-server check always runs for real).
import { runHelper } from '../../src/helper/main'

void runHelper(process.argv, (code) => process.exit(code), process.env['VIZOR_TEST_INSTALL_CHECK'] === '1' ? {} : { installProblem: () => null })
