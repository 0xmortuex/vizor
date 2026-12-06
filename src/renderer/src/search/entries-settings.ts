/** settings page settings. Anchors and levels follow the controls on the page. */
import { registerSearch } from './registry'

registerSearch([
  {
    "kind": "setting",
    "id": "p.settings.settings.settings.appearance.title",
    "page": "settings",
    "anchor": "p.settings.settings.settings.appearance.title",
    "title": "settings.appearance.title",
    "crumbs": [],
    "keywords": "settings.appearance.title",
    "min": "basic"
  },
  {
    "kind": "setting",
    "id": "p.settings.settings.settings.appearance.startMinimized",
    "page": "settings",
    "anchor": "p.settings.settings.settings.appearance.startMinimized",
    "title": "settings.appearance.startMinimized",
    "crumbs": [
      "settings.appearance.title"
    ],
    "keywords": "settings.appearance.startMinimized",
    "min": "basic"
  },
  {
    "kind": "setting",
    "id": "p.settings.settings.settings.hotkeys.overlay",
    "page": "settings",
    "anchor": "p.settings.settings.settings.hotkeys.overlay",
    "title": "settings.hotkeys.overlay",
    "crumbs": [
      "settings.hotkeys.title"
    ],
    "keywords": "settings.hotkeys.overlay",
    "min": "basic"
  },
  {
    "kind": "setting",
    "id": "p.settings.settings.settings.hotkeys.gamma",
    "page": "settings",
    "anchor": "p.settings.settings.settings.hotkeys.gamma",
    "title": "settings.hotkeys.gamma",
    "crumbs": [
      "settings.hotkeys.title"
    ],
    "keywords": "settings.hotkeys.gamma",
    "min": "basic"
  },
  {
    "kind": "setting",
    "id": "p.settings.settings.settings.hotkeys.crosshair",
    "page": "settings",
    "anchor": "p.settings.settings.settings.hotkeys.crosshair",
    "title": "settings.hotkeys.crosshair",
    "crumbs": [
      "settings.hotkeys.title"
    ],
    "keywords": "settings.hotkeys.crosshair",
    "min": "basic"
  },
  {
    "kind": "setting",
    "id": "p.settings.settings.settings.history.title",
    "page": "settings",
    "anchor": "p.settings.settings.settings.history.title",
    "title": "settings.history.title",
    "crumbs": [],
    "keywords": "settings.history.title",
    "min": "advanced"
  },
  {
    "kind": "setting",
    "id": "p.settings.settings.settings.zapret.folder",
    "page": "settings",
    "anchor": "p.settings.settings.settings.zapret.folder",
    "title": "settings.zapret.folder",
    "crumbs": [
      "settings.zapret.title"
    ],
    "keywords": "settings.zapret.folder",
    "min": "advanced"
  },
  {
    "kind": "setting",
    "id": "p.settings.lookcard.settings.look.title",
    "page": "settings",
    "anchor": "p.settings.lookcard.settings.look.title",
    "title": "settings.look.title",
    "crumbs": [],
    "keywords": "settings.look.title",
    "min": "basic"
  }
])
