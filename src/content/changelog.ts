// Patch notes shown on #news and in the once-per-version "What's new" card.
// Newest first. Keep entries plain: what changed for players.
export type ChangelogEntry = { version: string; date: string; title: string; sections: { heading: string; items: string[] }[] };

export const changelog: ChangelogEntry[] = [
  {
    version: "6.8.0",
    date: "2026-12-16",
    title: "Iron Yard: Kasbah and the Hop Yard",
    sections: [
      { heading: "Maps", items: [
        "Kasbah: a second full-size bomb map. A walled old quarter with a long A main, mid into the connector, and a B lane with a wooden balcony. Same scale and timings as Sandstone. Online too.",
        "Hop Yard (Bhop Course mode): a bunny-hop run over a sand pit. Hold jump to hop, checkpoints every few pads, touch the sand and you're back at the last one. Your best time is saved. It's bhop only: there are no surf ramps.",
        "Aim Yard (from 6.5) is the aim map for 1v1 duels.",
      ] },
    ],
  },
  {
    version: "6.7.0",
    date: "2026-12-16",
    title: "Iron Yard: clip your killcam, invite friends",
    sections: [
      { heading: "Iron Yard", items: [
        "Killcam and round replay have a CLIP IT button (C, or X on a controller): the replay restarts and is saved as a local clip you can download or share. Clips never leave your device unless you share them.",
        "Online rooms have an INVITE FRIENDS button: it opens your friends list, where each online friend gets an invite to your room.",
      ] },
    ],
  },
  {
    version: "6.6.0",
    date: "2026-12-16",
    title: "Iron Yard: a proper scoreboard",
    sections: [
      { heading: "Scoreboard", items: [
        "Tab and the end-of-match board now show K / A / D, headshot %, ADR (average damage per round) and round MVP stars.",
        "Round MVP goes to the defuser, the planter on a bomb win, or the winner with the most kills that round. The final board names the match MVP.",
        "Ranked matches end with your rank badge, the rating change and a link to the ranked ladder.",
      ] },
    ],
  },
  {
    version: "6.5.0",
    date: "2026-12-16",
    title: "Iron Yard: Wingman and Aim Duels",
    sections: [
      { heading: "New modes", items: [
        "Wingman: 2v2 bomb defusal on the new Cistern map, one bombsite by the pump house, first to 9 rounds.",
        "Aim Duel: 1v1 against a bot on the new Aim Yard. Same guns for both, rotating every 3 rounds (rifles, Ranger .50, Lonestar, Yardline, SMGs, Kestrel), instant rounds, first to 10.",
        "Cistern can also be picked for online rooms.",
      ] },
    ],
  },
  {
    version: "6.4.0",
    date: "2026-12-16",
    title: "Iron Yard: firebombs and grenade lineups",
    sections: [
      { heading: "Grenades", items: [
        "New: Firebomb ($400, key 8). Breaks on the floor and burns a 5 m patch for 7 seconds; a smoke puts it out, and a firebomb thrown into a smoke fizzles.",
        "Grenades fly further and arc like CS (lower grenade gravity), so long smokes are possible.",
        "Lineups: press L (or LINEUPS in the pause menu) to see throw spots on Sandstone and Iron Yard. Stand in a ring, stand still, put the crosshair on the marker and throw: it lands on the target ring every time. Spots are solved with the game's own grenade physics.",
      ] },
    ],
  },
  {
    version: "6.3.0",
    date: "2026-12-16",
    title: "Iron Yard: bot takeover, spray patterns, damage numbers",
    sections: [
      { heading: "Bot takeover", items: [
        "Dead and spectating a bot teammate? Press E (X / Square on a controller, TAKE CONTROL on phones) to take it over for the rest of the round: its health, armor, guns, ammo and money. Once per round, not during buy time and not while the bot is planting or defusing.",
        "Kills you make as a bot count for you and show in the feed as \"You (BOT Name)\". Works online too.",
        "Team orders now open while you're dead and spectating.",
      ] },
      { heading: "Feel", items: [
        "Every automatic gun has a fixed spray pattern you can learn: the Bramble-47 climbs, hooks left, then swings right. The Spray control drill shows the raw pattern in grey.",
        "Damage numbers float over whoever you hit; the kill feed shows weapon tags, a headshot icon and assists.",
        "Footsteps sound like what they're on (metal containers, wooden crates and floors, sand, concrete), come from the right direction in headphones, and are muffled through walls.",
      ] },
    ],
  },
  {
    version: "6.2.0",
    date: "2026-12-16",
    title: "Iron Yard: Steam Deck controls, knife run, team orders",
    sections: [
      { heading: "Controllers", items: [
        "Controllers now work on Steam Deck and other setups that show the browser more than one pad: the game follows the pad you're actually pressing.",
        "Pads that report a raw Linux layout (common in Firefox) are remapped, so triggers, the right stick and the d-pad work.",
        "Touchscreen laptops and the Deck no longer get the phone thumbsticks over the HUD.",
      ] },
      { heading: "Iron Yard", items: [
        "Knife out is now clearly the fastest way to run (260 u/s): about 8% quicker than a pistol, 21% quicker than the Bramble-47.",
        "Team orders for your bot teammates: Follow me, Hold this position, Take A, Take B, Push them, or Play your own game. Z then 1-6 on keyboard, d-pad up on a controller, ORDERS on phones. Orders last until the round ends.",
      ] },
    ],
  },
  {
    version: "6.1.1",
    date: "2026-12-15",
    title: "Bottle Shot, fixed and rebuilt",
    sections: [
      { heading: "Bottle Shot", items: [
        "Fixed shots at bottles that sometimes didn't count (mostly taps and quick clicks, and shots right as a new wave went up).",
        "New range: hand-drawn bottles on three shelves, a sundown town behind the fence, glass that really shatters, bullet holes and dust on a miss.",
        "Streak, accuracy and your best score on screen; slightly more forgiving hitboxes, especially on phones.",
        "Its own saloon tune, plus ricochet and reload sounds.",
      ] },
    ],
  },
  {
    version: "6.1.0",
    date: "2026-11-30",
    title: "Iron Yard, accounts and leaderboards",
    sections: [
      { heading: "Iron Yard", items: [
        "Rebuilt as a 5v5 bomb defusal shooter: buy menu and round economy, nav-mesh bots, gamepad and touch controls.",
        "Sandstone map: tighter corridors, raised long and pit, smaller sites, warm desert lighting.",
        "New modes: Deathmatch, Arms Race and an Aim Trainer on its own range map.",
        "Online rooms: server-run 2v2 / 5v5 bomb and team deathmatch with bot fill, invite links that open straight into the lobby.",
        "Damage model with range falloff and armor, teammate name tags, raw mouse input, landing slowdown and jump stamina.",
        "Weapon finishes earned from free crates (one every 3 matches, one per win), killcam and round replay.",
      ] },
      { heading: "Site", items: [
        "Optional accounts with cloud save; your guest record merges in when you sign in.",
        "Leaderboards (weekly and all-time), a Daily Challenge with a shareable result, and Iron Yard ranked rating.",
        "Install as an app and play offline; Iron Yard now loads only when you open it.",
        "Privacy-friendly visit counts: no cookies, no IP addresses.",
        "This patch notes page and a What's new card once per version; anonymous crash reports (no personal data) so bugs get fixed faster.",
      ] },
      { heading: "Fixes", items: [
        "Space no longer double-triggers a rematch; rematch is debounced.",
        "Clearer Trail Trace message for an invalid attempt; 'no shot' readout when Ash fires first.",
        "Phone layout no longer overflows during the screen shake.",
      ] },
    ],
  },
  {
    version: "6.0.0",
    date: "2026-11-28",
    title: "A new title screen and redesigned duels",
    sections: [
      { heading: "Look and feel", items: [
        "New title screen with a hand-drawn SVG sunset street, duelists, windmill and tumbleweed.",
        "Muzzle flashes, shattering bottles, screen shake and on-screen control hints.",
      ] },
      { heading: "Duels", items: [
        "Redesigned modes: Quick Draw, Beat Your Ghost, Word Duel, Trail Trace, Bottle Shot, Rock Paper Scissors and Showdown Series.",
        "Online duels with room codes.",
      ] },
      { heading: "Controls", items: [
        "Touch support for phones and tablets.",
        "Controller support (Gamepad API) with button glyphs, menu navigation and rumble.",
      ] },
    ],
  },
];

export const latestVersion = changelog[0]!.version;
