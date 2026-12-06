/** devices page settings. Anchors and levels follow the controls on the page. */
import { registerSearch } from './registry'

registerSearch([
  {
    "kind": "setting",
    "id": "p.devices.battery.battery.notices",
    "page": "battery",
    "anchor": "p.devices.battery.battery.notices",
    "title": "battery.notices",
    "crumbs": [],
    "keywords": "battery.notices",
    "min": "basic"
  },
  {
    "kind": "setting",
    "id": "p.devices.battery.battery.read.title",
    "page": "battery",
    "anchor": "p.devices.battery.battery.read.title",
    "title": "battery.read.title",
    "crumbs": [
      "battery.notices"
    ],
    "keywords": "battery.read.title",
    "min": "basic"
  },
  {
    "kind": "setting",
    "id": "p.devices.battery.battery.taskbar.title",
    "page": "battery",
    "anchor": "p.devices.battery.battery.taskbar.title",
    "title": "battery.taskbar.title",
    "crumbs": [
      "battery.notices"
    ],
    "keywords": "battery.taskbar.title",
    "min": "basic"
  },
  {
    "kind": "setting",
    "id": "p.devices.battery.battery.low.title",
    "page": "battery",
    "anchor": "p.devices.battery.battery.low.title",
    "title": "battery.low.title",
    "crumbs": [
      "battery.notices"
    ],
    "keywords": "battery.low.title",
    "min": "basic"
  },
  {
    "kind": "setting",
    "id": "p.devices.battery.battery.full.title",
    "page": "battery",
    "anchor": "p.devices.battery.battery.full.title",
    "title": "battery.full.title",
    "crumbs": [
      "battery.notices"
    ],
    "keywords": "battery.full.title",
    "min": "basic"
  },
  {
    "kind": "setting",
    "id": "p.devices.doctor.doctor.page.result",
    "page": "doctor",
    "anchor": "p.devices.doctor.doctor.page.result",
    "title": "doctor.page.result",
    "crumbs": [],
    "keywords": "doctor.page.result",
    "min": "basic",
    "tab": "checks"
  },
  {
    "kind": "setting",
    "id": "p.devices.sessions.sessions.playingNow",
    "page": "sessions",
    "anchor": "p.devices.sessions.sessions.playingNow",
    "title": "sessions.playingNow",
    "crumbs": [],
    "keywords": "sessions.playingNow",
    "min": "advanced"
  },
  {
    "kind": "setting",
    "id": "p.devices.sessions.sessions.timePerGame",
    "page": "sessions",
    "anchor": "p.devices.sessions.sessions.timePerGame",
    "title": "sessions.timePerGame",
    "crumbs": [],
    "keywords": "sessions.timePerGame",
    "min": "advanced"
  },
  {
    "kind": "setting",
    "id": "p.devices.sessions.sessions.longestTitle",
    "page": "sessions",
    "anchor": "p.devices.sessions.sessions.longestTitle",
    "title": "sessions.longestTitle",
    "crumbs": [],
    "keywords": "sessions.longestTitle",
    "min": "advanced"
  },
  {
    "kind": "setting",
    "id": "p.devices.sessions.sessions.historyTitle",
    "page": "sessions",
    "anchor": "p.devices.sessions.sessions.historyTitle",
    "title": "sessions.historyTitle",
    "crumbs": [],
    "keywords": "sessions.historyTitle",
    "min": "advanced"
  },
  {
    "kind": "setting",
    "id": "p.devices.sessions.sessions.filterGame",
    "page": "sessions",
    "anchor": "p.devices.sessions.sessions.filterGame",
    "title": "sessions.filterGame",
    "crumbs": [
      "sessions.historyTitle"
    ],
    "keywords": "sessions.filterGame",
    "min": "advanced"
  },
  {
    "kind": "setting",
    "id": "p.devices.sessions.sessions.filterWhen",
    "page": "sessions",
    "anchor": "p.devices.sessions.sessions.filterWhen",
    "title": "sessions.filterWhen",
    "crumbs": [
      "sessions.historyTitle"
    ],
    "keywords": "sessions.filterWhen",
    "min": "advanced"
  },
  {
    "kind": "setting",
    "id": "p.devices.sessions.sessions.filterRestore",
    "page": "sessions",
    "anchor": "p.devices.sessions.sessions.filterRestore",
    "title": "sessions.filterRestore",
    "crumbs": [
      "sessions.historyTitle"
    ],
    "keywords": "sessions.filterRestore",
    "min": "advanced"
  },
  {
    "kind": "setting",
    "id": "p.devices.sessions.sessions.whatWasOn",
    "page": "sessions",
    "anchor": "p.devices.sessions.sessions.whatWasOn",
    "title": "sessions.whatWasOn",
    "crumbs": [
      "sessions.historyTitle"
    ],
    "keywords": "sessions.whatWasOn",
    "min": "advanced"
  },
  {
    "kind": "setting",
    "id": "p.devices.toolscleaner.tools.clean.junkTitle",
    "page": "tools",
    "anchor": "p.devices.toolscleaner.tools.clean.junkTitle",
    "title": "tools.clean.junkTitle",
    "crumbs": [],
    "keywords": "tools.clean.junkTitle",
    "min": "advanced",
    "tab": "cleaner"
  },
  {
    "kind": "setting",
    "id": "p.devices.toolscleaner.tools.bin.title",
    "page": "tools",
    "anchor": "p.devices.toolscleaner.tools.bin.title",
    "title": "tools.bin.title",
    "crumbs": [],
    "keywords": "tools.bin.title",
    "min": "advanced",
    "tab": "cleaner"
  },
  {
    "kind": "setting",
    "id": "p.devices.toolscleaner.tools.log.title",
    "page": "tools",
    "anchor": "p.devices.toolscleaner.tools.log.title",
    "title": "tools.log.title",
    "crumbs": [],
    "keywords": "tools.log.title",
    "min": "debug",
    "tab": "cleaner"
  },
  {
    "kind": "setting",
    "id": "p.devices.toolsspace.space.chooseTitle",
    "page": "tools",
    "anchor": "p.devices.toolsspace.space.chooseTitle",
    "title": "space.chooseTitle",
    "crumbs": [],
    "keywords": "space.chooseTitle",
    "min": "advanced",
    "tab": "space"
  },
  {
    "kind": "setting",
    "id": "p.devices.toolsspace.space.foldersTitle",
    "page": "tools",
    "anchor": "p.devices.toolsspace.space.foldersTitle",
    "title": "space.foldersTitle",
    "crumbs": [],
    "keywords": "space.foldersTitle",
    "min": "advanced",
    "tab": "space"
  },
  {
    "kind": "setting",
    "id": "p.devices.toolsspace.space.contentsTitle",
    "page": "tools",
    "anchor": "p.devices.toolsspace.space.contentsTitle",
    "title": "space.contentsTitle",
    "crumbs": [],
    "keywords": "space.contentsTitle",
    "min": "advanced",
    "tab": "space"
  },
  {
    "kind": "setting",
    "id": "p.devices.toolsspace.space.largestTitle",
    "page": "tools",
    "anchor": "p.devices.toolsspace.space.largestTitle",
    "title": "space.largestTitle",
    "crumbs": [],
    "keywords": "space.largestTitle",
    "min": "advanced",
    "tab": "space"
  },
  {
    "kind": "setting",
    "id": "p.devices.toolsmemory.tools.mem.nowTitle",
    "page": "tools",
    "anchor": "p.devices.toolsmemory.tools.mem.nowTitle",
    "title": "tools.mem.nowTitle",
    "crumbs": [],
    "keywords": "tools.mem.nowTitle",
    "min": "advanced",
    "tab": "memory"
  },
  {
    "kind": "setting",
    "id": "p.devices.toolsmemory.tools.mem.listTitle",
    "page": "tools",
    "anchor": "p.devices.toolsmemory.tools.mem.listTitle",
    "title": "tools.mem.listTitle",
    "crumbs": [],
    "keywords": "tools.mem.listTitle",
    "min": "advanced",
    "tab": "memory"
  },
  {
    "kind": "setting",
    "id": "p.devices.toolsstartup.tools.startup.recentTitle",
    "page": "tools",
    "anchor": "p.devices.toolsstartup.tools.startup.recentTitle",
    "title": "tools.startup.recentTitle",
    "crumbs": [],
    "keywords": "tools.startup.recentTitle",
    "min": "advanced",
    "tab": "startup"
  },
  {
    "kind": "setting",
    "id": "p.devices.toolssaferun.saferun.page.featureTitle",
    "page": "tools",
    "anchor": "p.devices.toolssaferun.saferun.page.featureTitle",
    "title": "saferun.page.featureTitle",
    "crumbs": [],
    "keywords": "saferun.page.featureTitle",
    "min": "advanced",
    "tab": "saferun"
  },
  {
    "kind": "setting",
    "id": "p.devices.toolssaferun.saferun.page.tryTitle",
    "page": "tools",
    "anchor": "p.devices.toolssaferun.saferun.page.tryTitle",
    "title": "saferun.page.tryTitle",
    "crumbs": [],
    "keywords": "saferun.page.tryTitle",
    "min": "advanced",
    "tab": "saferun"
  }
])
