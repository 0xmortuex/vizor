# Code signing

Vizor's installer is unsigned today. That has two effects:

- Windows SmartScreen shows "Windows protected your PC / Unknown publisher" on the installer.
- The in-app updater (`src/main/updates/`) can only check the installer's SHA-512 from `latest.yml`. It cannot
  check who made the installer.

The build is ready for a certificate. Signing is driven only by environment variables. Nothing is committed and
nothing has been bought or requested.

## Options for an individual developer in Turkey (checked December 2026)

| Option | Cost | Who can get it | Name shown as publisher | What it needs | Fits Vizor? |
| --- | --- | --- | --- | --- | --- |
| **Azure Artifact Signing** (formerly Trusted Signing) | Basic tier, monthly fee (Microsoft listed $9.99/month in 2025; the pricing page showed no figures when checked; confirm in the Azure calculator). 5,000 signatures/month. | Public trust: organizations in the US, Canada, EU, UK, Australia, NZ, Japan, South Korea, Singapore, Switzerland, Norway, Israel. **Individuals: US and Canada only.** | Your validated legal name | Paid Azure subscription, identity validation in the portal (Verified ID + government ID) | **No.** An individual in Turkey cannot get a public-trust profile. |
| **SignPath Foundation** (free for open source) | Free | Open-source projects that SignPath accepts | **"SignPath Foundation"**, not you | Builds in CI (GitHub Actions) from the public repo, manual approval of every release, MFA, a "Code signing policy" section on the project page, only open-source components, at least one existing release | **Probably not.** Their terms exclude software that "circumvents security measures" (Bypass/Zapret). The engines are built from other repositories, and PresentMon is Intel's binary. |
| **Certum Open Source Code Signing in the Cloud** (OV level, for individuals) | €49 per year (Certum shop) | Individuals who publish open-source software. The page lists no country limits. | "Open Source Developer" + your name | ID verification (automatic, notary, partner point or photos of you holding your ID), a utility bill, a public open-source project that shows you are its author. SimplySign app on a phone plus SimplySign Desktop on the PC. | **Yes.** Vizor is GPL-3.0 and free. The certificate is revoked if it is used for commercially distributed software. |
| **Commercial OV certificate** (Certum Standard, SSL.com, Sectigo resellers) | About €100–300 per year. Not checked one by one; compare before buying. | Individuals and companies, most countries | Your name | ID verification. Since June 2023 the key must be on a hardware token or a cloud HSM, so there is no .pfx file any more. | Works, but costs more than Certum Open Source and gives the same result. |
| **EV certificate** | About €300–600 per year | **Organizations only** (a registered company) | The company | Company verification, hardware token or cloud HSM | No. You are not a company, and since 2024 EV no longer skips SmartScreen. |

SmartScreen still warns about a newly signed file at first, whatever certificate you use, EV included (Microsoft removed
the EV shortcut in 2024). The warning goes away as downloads of the signed files build reputation. A signature
makes that reputation attach to your name rather than to one file hash. It also shows a real publisher in the
UAC prompt, and it lets the updater check the publisher.

## Recommendation

**Certum Open Source Code Signing in the Cloud.** It is the only option that is open to an individual in Turkey,
puts your own name on Vizor, and costs little. Use it with the "certificate in the Windows store" way below.

Things to know:
- SimplySign asks for a one-time code from the phone app each session. Signing therefore happens on your PC,
  not in unattended CI. That matches how Vizor is built today.
- Microsoft does not plan to offer Azure Artifact Signing to individuals in Turkey. If you ever register a company
  in a supported country, it becomes an option. Switching certificates changes the publisher name; see
  "Changing the publisher name".

## Setup for the recommended option (Certum Open Source, cloud)

1. **Buy**: shop.certum.eu → "Open Source Code Signing in the Cloud". Activate it with the code you receive.
2. **Verify identity**: follow Certum's "code signing required documents" page. Choose automatic identity
   verification, and give the project URL (`https://github.com/0xmortuex/game-control-center`). The README must
   show that you are its author.
3. **SimplySign**: install the SimplySign mobile app and log in with the token from the activation email. Install
   **SimplySign Desktop** on the build PC and connect (Tray icon → Connect, enter the code from the phone). The
   certificate now appears in the Windows certificate store (`certmgr.msc` → Personal → Certificates).
4. **Find the thumbprint and the exact name**, in PowerShell:
   ```powershell
   Get-ChildItem Cert:\CurrentUser\My -CodeSigningCert | Format-List Subject, Thumbprint, NotAfter
   ```
   The CN in `Subject` is the publisher name (Certum writes it as "Open Source Developer, <your name>").
5. **Build signed**, in the same PowerShell window:
   ```powershell
   $env:VIZOR_SIGN_CERT_SHA1 = '<Thumbprint>'
   $env:VIZOR_SIGN_PUBLISHER = '<the CN exactly, without "CN=">'
   $env:VIZOR_SIGN_TIMESTAMP_URL = 'http://time.certum.pl'
   pnpm build:signed
   ```
   The log prints `SIGNED BUILD: certificate ... publisher "..."`. A file that cannot be signed fails the build.
6. **Check the result**:
   ```powershell
   Get-AuthenticodeSignature 'dist\vizor\Vizor-Setup-<version>.exe' | Format-List Status, SignerCertificate
   Get-AuthenticodeSignature 'dist\vizor\win-unpacked\Vizor.exe' | Format-List Status
   Get-Content 'dist\vizor\win-unpacked\resources\app-update.yml'   # must list publisherName
   ```
   After installing, Settings › Updates (Debug on) must show "This build: Signed by ..." and
   "Publisher check of updates: On".

## Environment variables

`pnpm build` uses `electron-builder.config.ts`, which reads `electron-builder.yml` and adds signing from
`scripts/signing.mts`.

| Way | Variables (all required) |
| --- | --- |
| Certificate in the Windows store (Certum SimplySign, hardware tokens, other cloud HSMs with a Windows KSP) | `VIZOR_SIGN_CERT_SHA1`, `VIZOR_SIGN_PUBLISHER`; optional `VIZOR_SIGN_TIMESTAMP_URL` |
| Azure Artifact Signing | `VIZOR_AZURE_SIGNING_ENDPOINT` (for example `https://weu.codesigning.azure.net`), `VIZOR_AZURE_SIGNING_ACCOUNT`, `VIZOR_AZURE_SIGNING_PROFILE`, `VIZOR_SIGN_PUBLISHER`, and the app registration's `AZURE_TENANT_ID`, `AZURE_CLIENT_ID`, `AZURE_CLIENT_SECRET` |
| A .pfx file (electron-builder's own variables) | `WIN_CSC_LINK` or `CSC_LINK`, `WIN_CSC_KEY_PASSWORD` or `CSC_KEY_PASSWORD`; optional `VIZOR_SIGN_PUBLISHER` (otherwise the certificate's CN) |

- **None set**: `pnpm build` makes an unsigned build and prints `UNSIGNED BUILD: ...`. `pnpm build:signed` stops with
  an error.
- **Some set, or two ways at once**: both commands stop and name the missing or conflicting variables. A
  half-configured setup never quietly produces an unsigned build.
- Signing uses SHA-256 only. A signed build sets `forceCodeSigning`, so an unsigned file fails the build.

## What gets signed

| File | Signed? |
| --- | --- |
| `Vizor-Setup-<version>.exe` (installer) and the uninstaller | Yes |
| `Vizor.exe`, which is also the admin helper (the elevated scheduled task starts `Vizor.exe` with the helper flag) | Yes |
| `resources\engine\micboost-engine.exe`, `vizor-filter-engine.exe`, `vizor-voice-engine.exe` | **No, on purpose** |
| `resources\presentmon\PresentMon.exe` | **No, on purpose**: it keeps Intel's signature |

The engines and PresentMon are pinned by SHA-256 in the app (`KNOWN_ENGINE_SHA256`,
`KNOWN_FILTER_ENGINE_SHA256`, `KNOWN_VOICE_ENGINE_SHA256`, `PRESENTMON_SHA256`). Signing changes a file's
bytes, so the app would refuse a re-signed engine. PresentMon is also required to be signed by Intel.
`scripts/signing.mts` (`UNSIGNED_SHIPPED_EXES`, `win.signExts` exclusions) keeps electron-builder from
touching them.

To sign the engines too, sign each engine once in its own repository's release build. Then put the new
SHA-256 into the matching `KNOWN_*_SHA256`, re-test, and remove the engine from `UNSIGNED_SHIPPED_EXES`. Sign
the engine once and pin that result. Signing during every Vizor build would give a new hash each time,
because the timestamp changes.

## The updater

- electron-builder writes `publisherName` into `resources\app-update.yml` only for a signed build. With a
  publisher present, electron-updater checks every downloaded installer with Windows (`Get-AuthenticodeSignature`).
  It refuses the installer unless the signature is valid and its signer matches the name: the CN, or every
  part of a full DN. An unsigned build has no publisher, so only the SHA-512 is checked.
- The app logs the result of every publisher check, and logs at startup whether the build is signed. Settings ›
  Updates › Debug shows both:
  - **This build**: Signed by …, Not signed, Signature not accepted, or Unknown (the check failed).
  - **Publisher check of updates**: On (names), Off, or a warning when the required name does not match the
    certificate of this build. That case means updates signed like this build would be refused, so fix
    `VIZOR_SIGN_PUBLISHER` and release again.

### First signed release

Installed unsigned versions have no publisher, so they accept the first signed update on its SHA-512 alone.
From that version on, every update must be signed by the same publisher.

### Changing the publisher name

The installed app accepts only the names in its own `app-update.yml`. Renewing a certificate with the same name
changes nothing. When the name changes, for example a new CA or a company:
1. Release one version still signed with the old certificate, with both names:
   `VIZOR_SIGN_PUBLISHER = 'Old Name | New Name'`. The store and pfx ways accept several names; Azure accepts
   one.
2. Sign the following releases with the new certificate.

If this step is skipped, installed copies refuse the update ("not signed by the application owner") and must be
updated by hand with the new installer.

## Sources

- Azure Artifact Signing quickstart (eligibility, regions): https://learn.microsoft.com/azure/artifact-signing/quickstart
- Azure Artifact Signing FAQ: https://learn.microsoft.com/azure/artifact-signing/faq
- Azure Artifact Signing pricing: https://azure.microsoft.com/pricing/details/artifact-signing/
- SignPath Foundation conditions: https://signpath.org/terms
- Certum Open Source Code Signing in the Cloud: https://shop.certum.eu/open-source-code-signing-on-simplysign.html
- Certum required documents: https://support.certum.eu/en/code-signing-required-documents/
- SmartScreen reputation (EV no longer bypasses): https://learn.microsoft.com/windows/apps/package-and-deploy/smartscreen-reputation
