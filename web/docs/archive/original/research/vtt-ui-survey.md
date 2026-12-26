# How virtual tabletops organise their UI

> Research report saved on 2026-12-15 from the project's research doc (https://claude.ai/artifact/Q2vcRrmJr4LHeCabjpQwHd). It is input for later PRD decisions, which have not been made yet: PRD.md has not been changed because of it.


Dec 15, 2026 @Oleksandr Detilie

## Summary

The mockup already follows the layout most tools have settled on: the scene in the middle, people at the edge, and chat and dice in one log on the right. Its main gaps are things every mature tool has and the mockup does not: a turn order, handouts sent to one player, more roll modes, safety tools, and a way for players to hide the interface around the scene.

- **The common layout.** [Roll20](https://help.roll20.net/hc/en-us/articles/12420224243735--Legacy-Video-Voice-Chat), [Foundry](https://foundryvtt.com/article/audio-video/) and Fantasy Grounds all put the map in the centre, tools on the left, and a tabbed sidebar on the right with chat and dice at the top. Video is an extra, docked at an edge.
- **Video is the weakest part of most tools.** Many groups turn off the built-in call and use Discord instead, because it is more reliable and keeps chat between sessions ([EN World](https://www.enworld.org/goto/post?id=8214196), [r/FoundryVTT](https://reddit.rtrace.io/r/FoundryVTT/comments/17u26jn/what_do_yall_use_for_audio_and_video_chat)). Roll20 even runs inside Discord as an Activity, with the call under the map ([PC Gamer](https://pcgamer.com/games/rpg/beta-teething-issues-aside-discords-roll20-activity-for-running-dandd-and-other-rpgs-inside-the-app-works-great)). Since this project puts the call at its core, call reliability matters more than any other UI choice.
- **Multi-monitor is rare and fragile.** Fantasy Grounds users asked for it from 2014 and were told to stretch one window over two screens ([forum](https://www.fantasygrounds.com/forums/archive/index.php/t-21804.html)). Foundry relies on a community module that its author calls "necessarily brittle" ([PopOut!](https://foundryvtt.com/packages/popout/)). Built-in pop-out windows would set this project apart.
- **Lighter tools win on simplicity.** [Owlbear Rodeo](https://blog.owlbear.rodeo/building-an-extension-for-owlbear-rodeo-2-0/) keeps a small core and adds features through sandboxed iframe extensions, much like the plugin plan here. [Alchemy](https://help.alchemyrpg.com/en/articles/9821384-player-orientation) puts a scene with art and music first, with the map as an option, which fits a game without a fixed system.

## Features at a glance

Only three of the tools below build video around the table, and none treats multi-monitor as a first-class feature. Cells come from the pages in Sources. Items marked \* are from general product knowledge and were not checked against a page this session.

| Tool | Kind | Video and voice | Board or scene | Chat and dice | Character sheets | GM vs player | Multi-monitor, pop-outs |
| --- | --- | --- | --- | --- | --- | --- | --- |
| [Roll20](https://pages.roll20.net/jumpgate) | Browser VTT, freemium | Built in. Tiles at the top or bottom edge of the map, can be dragged | Grid map with layers. The GM has a hidden GM layer. Jumpgate engine since Jan 2025 | Chat tab in the right sidebar. Rolls go to the log, whispers and GM rolls\* | Many system sheets, pop-out to a window\* | GM sees the page toolbar and GM layer. "Preview as Player" shows a player's sight | Sheets and handouts pop out\*. No map pop-out without a browser add-on |
| [Foundry VTT](https://foundryvtt.com/article/audio-video/) | Self-hosted, one-time licence | Built in, docked left. Frames shrink to circles or pop onto the canvas | Scenes with walls, lights and fog. Scene tabs at the top\* | Chat is the first sidebar tab. Roll modes: public, private GM, blind GM, self\* | Per-system sheets in floating windows\* | Players see only the sidebar tabs and documents they own\* | Floating windows inside one page. Separate windows only via the PopOut! module |
| [Owlbear Rodeo](https://blog.owlbear.rodeo/towards-owlbear-rodeo-2-0-2/) | Browser, minimal | None built in | Scenes of maps, tokens, drawings and fog\* | Dice tray merged into the party list, so rolls sit next to the person. Chat only through extensions | Only through extensions | GM and player roles. Fog and hidden items are GM-only\* | None built in |
| [Alchemy](https://help.alchemyrpg.com/en/articles/9821384-player-orientation) | Browser, scene-first | Built in, opened from a camera drawer in the party panel. Off on join | Art scene with animated effects and music. Grid map is an optional mode | Journal (chat and roll log) top left. Dice button bottom centre | Portrait bar at the bottom opens the sheet. Action tabs bottom left | GM reveals NPCs, sets scenes, uploads handouts | Not described |
| [Fantasy Grounds](https://www.fantasygrounds.com/forums/archive/index.php/t-21804.html) | Desktop app, paid | None. Groups use Discord\* | Image windows with grid and fog\* | Chat window bottom left, 3D dice thrown on the desktop\* | Deep rules automation per system\* | GM shares each window with players\* | No native support. Stretch one window or run two copies |
| [Shard](https://gnomestew.com/shard-tabletop-vtt-impressions/) | Browser, D&D-style rulesets | Not mentioned | Map with tokens and pinned encounters. No dynamic lighting | Custom dice, reroll single dice, GM assigns damage from rolls | Themeable sheets, built-in rules content | Split-screen player view for in-person play. Watch mode | Not described |
| [Quest Portal](https://thaumavore.substack.com/p/is-quest-portal-the-death-of-clunky) | Browser and mobile app | Not described in source | Scenes switch "like PowerPoint slides". Maps and fog added later | Visual dice builder that shows the macro it makes | No-code sheet builder with widgets, tabs and live co-editing | Notes with @mentions, an AI rules assistant and AI notes | Not described. Phone play is its strength |
| [Role](https://www.cbr.com/role-virtual-tabletop-roll20-dd-beyond-comparison/) | Browser, video-first | Built in, the core of the product | Light map and token support | Dice by clicking die icons. Weak with dice pools | Drag-and-drop sheet editor, free on the base tier | Not described | Not described |
| TaleSpire\* | 3D desktop app | None. Groups use Discord | 3D tiles and minis | Physical 3D dice thrown on the table | None built in. HTML "Symbiotes" add panels | GM mode and player mode | Not described |
| [Roll20 in Discord](https://pcgamer.com/games/rpg/beta-teething-issues-aside-discords-roll20-activity-for-running-dandd-and-other-rpgs-inside-the-app-works-great) | Activity inside a Discord call | Discord's call, faces lined up under the map | Roll20 map in a panel | Roll20 dice, Discord text chat | Roll20 sheets | Host needs Roll20 Pro. Guests need no account | Not described |

## How each tool is laid out

### Roll20

The map fills the screen. The GM has a tool strip on the left, a page bar along the top, and a tabbed sidebar on the right: chat, art, journal, jukebox, compendium and settings\*. Video or portrait tiles sit at the top or bottom edge of the map. The GM chooses whether players can drag them, and a player's dragged position shows only on their own screen ([Roll20 help](https://help.roll20.net/hc/en-us/articles/12420224243735--Legacy-Video-Voice-Chat)).

- **GM vs player:** only the GM sees the page bar, the GM layer and the full toolbar. Players are moved between pages by the GM\*. "Preview as Player" shows the map with one token's light and sight ([Gnome Stew](https://gnomestew.com/roll20-updates-first-impression/)).
- **Praised:** clear layer buttons, players can create their own characters and handouts, a resizable dice roller ([Gnome Stew](https://gnomestew.com/roll20-updates-first-impression/)). Jumpgate (Jan 2025) rebuilt rendering, added undo and redo, and lets the map pan past its edges ([Roll20 blog](https://blog.roll20.net/posts/the-future-of-tabletop-gaming-jumpgate-officially-launches/)). Users like the free space around the map for parking tokens ([EN World](https://www.enworld.org/goto/post?id=9225757)).
- **Complained about:** fiddly text and drawing tools, hard fog of war, token settings saved in several places ([Gnome Stew](https://gnomestew.com/roll20-updates-first-impression/)). A UI that is hard to find your way in, macros needed for smooth play, and technical issues most sessions ([EN World](https://www.enworld.org/goto/post?id=9225757)). Only one person can type in a sheet field at a time ([CBR](https://www.cbr.com/role-virtual-tabletop-roll20-dd-beyond-comparison/)). Voice so unreliable that groups move it to Discord ([EN World](https://www.enworld.org/goto/post?id=8214196)).

### Foundry VTT

The canvas fills the page. Scene tabs run along the top, tool controls down the left, and a sidebar on the right with tabs for chat, combat, scenes, actors, items, journal, tables, playlists, compendiums and settings\*. The camera dock sits on the left. Each frame lights up when that person speaks, can shrink to a circle, or can be popped onto the canvas. Name plates can show the player, the character, or both in turn ([Foundry KB](https://foundryvtt.com/article/audio-video/)). Version 13 rebuilt the whole interface, with light and dark themes and per-user scale and opacity ([Foundry](https://foundryvtt.com/article/year-in-review-2025/)).

- **GM vs player:** the same layout, but players only see documents they own or were shown\*. Rolls have four modes, so the GM can roll unseen and a player can roll "blind" without seeing their own result\*.
- **Praised:** depth, automation and a huge module ecosystem\*. Players who move from Roll20 find its UI easier ([EN World](https://www.enworld.org/goto/post?id=9225757)).
- **Complained about:** clutter. Popular modules exist only to hide or shrink the UI ([Minimal UI](https://foundryvtt.com/packages/minimal-ui/), [Hide Player UI](https://foundryvtt.com/packages/hide-player-ui)). Built-in video needs HTTPS and costs some groups 15 to 45 minutes a session, so most use Discord ([r/FoundryVTT](https://reddit.rtrace.io/r/FoundryVTT/comments/17u26jn/what_do_yall_use_for_audio_and_video_chat)). Separate windows for a second monitor need the [PopOut!](https://foundryvtt.com/packages/popout/) module, which can break other modules' windows.

### Owlbear Rodeo

Owlbear shows a scene and very little else: a tool bar, a scene menu, and a party list on the right\*. Version 2.0 merged the dice tray into the party list, so each roll sits next to the person who made it, and made the layout narrow enough for phones ([Owlbear blog](https://blog.owlbear.rodeo/towards-owlbear-rodeo-2-0-2/)). Everything else comes from extensions. Each one is an iframe hosted by its author, shown as an action popover, a full-screen modal, or a tool, and the SDK passes messages to the app and to other players ([Owlbear blog](https://blog.owlbear.rodeo/building-an-extension-for-owlbear-rodeo-2-0/)).

- **Praised:** simple and fast to set up. Roll20 reviewers ask for its sticky-note text tool ([Gnome Stew](https://gnomestew.com/roll20-updates-first-impression/)).
- **Complained about:** no video, chat or sheets without extensions\*.

### Alchemy

Alchemy puts a full-screen art scene first, with animated effects and music, and makes the grid map an optional mode ([StartPlaying](https://startplaying.games/blog/virtual-table-tops/the-new-players-guide-to-alchemy-rpg)). Everything sits in the corners around it ([Alchemy help](https://help.alchemyrpg.com/en/articles/9821384-player-orientation)):

- **Top left:** journal (chat, whispers and roll log) and personal notes.
- **Top centre:** scene name and location.
- **Top right:** party, revealed NPCs and spectators, the camera drawer, the map toggle, and per-device music and ambience volume.
- **Bottom:** action tabs on the left, the player's portrait bar with two trackers in the centre, settings, dice and mic beside it, handouts on the right.
- **GM vs player:** the GM sets scenes, reveals NPCs, uploads handouts, and turns on video and a content warning. The settings menu has an X-Card and a safety tab. Players can mark themselves Here or Away. In combat, the active character's portrait moves to the front.

### Fantasy Grounds

Fantasy Grounds is a desktop app where every sheet, map and note is a free-floating window on one big desktop, with the chat bottom left and a button bar on the right\*. The GM shares each window with players one by one\*. Users asked for dual-monitor support from 2014 to 2017. The answer was to stretch one window across both screens, or for the GM to run a second copy that joins itself ([forum](https://www.fantasygrounds.com/forums/archive/index.php/t-21804.html)). They also asked for saved window layouts. Later users complained there is no true full-screen mode ([forum](https://www.fantasygrounds.com/forums/showthread.php?p=716334)).

### Shard

Shard is built around D&D-style rules content: map, tokens, initiative with conditions shown on tokens, and books that open with an index beside the page. It has a split-screen "player view" for in-person games and a watch mode for spectators ([Gnome Stew](https://gnomestew.com/shard-tabletop-vtt-impressions/)). A 2024 refresh went dark by default, raised font sizes, and replaced helper text with guided tours ([Shard](https://www.shardtabletop.com/blog/refreshed-interface)).

### Quest Portal

Quest Portal switches scenes like slides and aims at five-minute setup and phone play. Sheets are built without code from widgets such as roll buttons, counters and collections, with live co-editing. GM notes link to each other with @mentions, like a campaign wiki, and an AI assistant answers rules questions and drafts notes ([interview](https://thaumavore.substack.com/p/is-quest-portal-the-death-of-clunky)). The source is an interview with the creator, so its praise is promotional.

### Role

Role was built as "web conferencing for gaming": video first, with sheets, dice, cards and assets around it. Reviewers liked the clean interface and the sheet editor, and disliked weak dice pools and the lack of fog and lighting ([EN World](https://www.enworld.org/threads/role-web-conference-for-gaming-early-access-now-open-to-everyone-impressions.676698), [CBR](https://www.cbr.com/role-virtual-tabletop-roll20-dd-beyond-comparison/)). The sources do not describe where the video tiles sit.

### TaleSpire\*

TaleSpire is a 3D table where players throw physical dice and move minis in a shared scene. It has no voice, so groups pair it with Discord. Its "Symbiotes" add HTML side panels, similar to Owlbear extensions.

### Discord-based setups

Many groups play in Discord voice and text channels with a dice bot such as Avrae, and use a VTT only for maps. They cite persistent chat, pinned messages, easy image sharing, music bots and reliable audio ([EN World](https://www.enworld.org/goto/post?id=8214196)). The downsides are people cut off when they talk at once and fights over the audio device when a VTT's own call is also on. Roll20's Discord Activity (beta, May 2024) runs the map inside the Discord call with faces under it. Players need no Roll20 account, but joining took several bot steps ([PC Gamer](https://pcgamer.com/games/rpg/beta-teething-issues-aside-discords-roll20-activity-for-running-dandd-and-other-rpgs-inside-the-app-works-great)).

## Patterns worth copying

1. **Scene in the centre, people at an edge, one log on the right.** Roll20, Foundry and the Roll20 Discord Activity all use it, so players arrive already knowing where to look.
2. **Rolls tied to the person.** Owlbear put the dice tray inside the party list so each result sits beside the roller. Here, the last roll could flash on that person's video tile as well as in the log.
3. **More than two roll modes.** Foundry has public, private to GM, blind (the player rolls but only the GM sees) and self\*. Blind rolls suit perception and insight checks.
4. **Preview as a player.** Roll20's "Preview as Player" and Shard's split-screen player view let the GM check what players see. The mockup's player view window already does this.
5. **A visible live marker.** Roll20 keeps the players' page separate from the GM's working page\*. Keep the mockup's `*` on the live tab and make it impossible to miss.
6. **Per-device audio mix.** Alchemy lets each player set music and ambience volume for themselves, as the mockup does.
7. **Small core, sandboxed extensions with named UI slots.** Owlbear extensions are iframes that appear in fixed places: action popover, modal, tool. Naming the slots early (right-panel tab, footer button, tile overlay, GM-only panel) keeps plugins from cluttering the screen.
8. **Presence and safety in the settings menu.** Alchemy has Here and Away status, an X-Card and a safety tab. These are cheap and suit a GM who runs mixed groups.
9. **Spectator mode.** Alchemy and Shard both have a watch mode, and Foundry has a Stream View module. The mockup's OBS and spectator view is in good company.
10. **Large text and dark default.** Shard's refresh went dark, raised font sizes and replaced help text with short tours.

## Mistakes to avoid

1. **An unreliable call.** This is the top reason groups leave a VTT's built-in video for Discord: half a Roll20 group could not get audio working, and Foundry groups lost 15 to 45 minutes a session. Here the call is the core, so it needs a clear status, a one-click reconnect, and an audio-only fallback.
2. **Fighting over audio devices.** When Roll20 and Discord both had the mic, both broke. Show which mic and speaker are in use, and warn when another app holds them.
3. **Clutter around the scene.** Foundry users install modules only to hide its UI. Give players a one-key "clean view" that hides everything but the scene and faces.
4. **Settings saved in several places.** Roll20 token setup has to be saved in more than one dialog to stick. Each setting should have one home.
5. **Pop-outs added late.** Fantasy Grounds never got native dual-monitor support, and Foundry's pop-out module is brittle because the app was not built for it. Design each panel as something that can live in its own window from the start, as the PRD already says.
6. **Fiddly drawing and text.** Roll20 is criticised for drawing tools that need setup before each shape. Keep Excalidraw's quick defaults and don't wrap them in extra dialogs.
7. **Hard joining.** The Roll20 Discord Activity needed several bot steps, and players with old accounts got stuck without an error. Persistent player links with no account, as planned, avoid this. Always show an error when a join fails.
8. **Plugins that reach everywhere.** Foundry modules can break each other because they all change the same page. Owlbear's iframe sandbox avoids that at the cost of more hosting. Decide the trust model before the first community plugin.

## The mockup compared

The [mockup](https://claude.ai/artifact/CoPahCnXBgPRuqiPKDNQz2) matches or beats the other tools on layout switching, multi-monitor and the player view. The rows below are suggestions, not decisions.

| Mockup area | What other tools do | Suggestion |
| --- | --- | --- |
| Board + people strip, auto-switch to Grid or Spotlight when nothing is shared | Roll20 and Foundry keep the map always on. Alchemy shows art scenes. Role is video-first | Keep it. No other tool switches layout by what is shared, which suits theatre of the mind |
| Chat · Dice in one right-hand log | Same in Roll20, Foundry and Alchemy | Keep it. Also show each roll briefly on the roller's video tile, as Owlbear ties dice to the party list |
| Dice: open or secret, plus Reveal last | Foundry has four modes, including blind | Consider adding blind (player rolls, only the GM sees) |
| Board tabs with a live `*` marker | Roll20 separates the GM's page from the players' page | Keep, and make the live tab stand out more than a `*` |
| Pop-out ⧉ on every GM panel, remembered per game | Fantasy Grounds has none. Foundry needs a brittle module | This is a real advantage. Fantasy Grounds users asked for saved window layouts, which the mockup already plans |
| Player view window | Roll20 Preview as Player, Shard split-screen | Keep |
| Music tile and per-player volume | Alchemy has per-device music and ambience volume | Keep. A separate ambience channel could be a later plugin |
| Character sheets in Markdown, GM notes hidden | Quest Portal and Role use no-code sheet builders. Roll20 locks a field to one typist | Markdown fits a system-less game. Live co-editing, as in Quest Portal, avoids Roll20's one-typist lock |
| Plugins page with tiers | Owlbear: iframe extensions in fixed slots | Name the UI slots plugins may use. Decide the sandbox model early |
| OBS and spectator views | Alchemy, Shard and a Foundry module have watch modes | Keep |
| Not in the mockup: turn order | Every map VTT has an initiative tracker. Alchemy moves the active portrait to the front | Optional plugin: highlight whose turn it is on the video tiles |
| Not in the mockup: private handouts | Roll20, Alchemy and Fantasy Grounds share handouts with chosen players | Let the GM send a note or image to one player, as a chat whisper or a private board tab |
| Not in the mockup: Away status and safety tools | Alchemy has Here and Away, X-Card and a safety tab | Add Away to the people list. Safety tools could be a small core plugin |
| Open: phone layout | Owlbear narrowed its UI for phones. Quest Portal is praised for phone play | One column with Table, Chat and People tabs, as UI.md already suggests |
| Open: clean view for players | Foundry users install Minimal UI and Hide UI | Add a one-key toggle that hides everything but the scene and faces |

## Sources

Pages opened on 15 December 2026. Items marked \* in the doc come from general product knowledge and were not checked against a page.

- [Roll20: Video and Voice Chat (legacy help)](https://help.roll20.net/hc/en-us/articles/12420224243735--Legacy-Video-Voice-Chat)
- [Roll20 blog: Jumpgate launches (Jan 2025)](https://blog.roll20.net/posts/the-future-of-tabletop-gaming-jumpgate-officially-launches/)
- [Gnome Stew: Roll20 updates, first impression (Jun 2023)](https://gnomestew.com/roll20-updates-first-impression/)
- [EN World: Jumpgate thread](https://www.enworld.org/goto/post?id=9225757)
- [PC Gamer: Roll20 Discord Activity (May 2024)](https://pcgamer.com/games/rpg/beta-teething-issues-aside-discords-roll20-activity-for-running-dandd-and-other-rpgs-inside-the-app-works-great)
- [Foundry KB: Audio/Video](https://foundryvtt.com/article/audio-video/)
- [Foundry: Year in review 2025](https://foundryvtt.com/article/year-in-review-2025/)
- [Foundry package: PopOut!](https://foundryvtt.com/packages/popout/)
- [Foundry package: Minimal UI](https://foundryvtt.com/packages/minimal-ui/), [Hide Player UI](https://foundryvtt.com/packages/hide-player-ui)
- [r/FoundryVTT: what do you use for audio and video](https://reddit.rtrace.io/r/FoundryVTT/comments/17u26jn/what_do_yall_use_for_audio_and_video_chat)
- [Owlbear Rodeo blog: Towards 2.0](https://blog.owlbear.rodeo/towards-owlbear-rodeo-2-0-2/)
- [Owlbear Rodeo blog: Building an extension](https://blog.owlbear.rodeo/building-an-extension-for-owlbear-rodeo-2-0/)
- [Alchemy help: Player orientation](https://help.alchemyrpg.com/en/articles/9821384-player-orientation)
- [StartPlaying: New player's guide to Alchemy](https://startplaying.games/blog/virtual-table-tops/the-new-players-guide-to-alchemy-rpg)
- [Fantasy Grounds forum: Dual-monitor support (2014 to 2017)](https://www.fantasygrounds.com/forums/archive/index.php/t-21804.html)
- [Fantasy Grounds forum: FGU interface](https://www.fantasygrounds.com/forums/showthread.php?p=716334)
- [Gnome Stew: Shard impressions (Oct 2024)](https://gnomestew.com/shard-tabletop-vtt-impressions/)
- [Shard blog: Refreshed interface](https://www.shardtabletop.com/blog/refreshed-interface)
- [Thaumavore: Quest Portal interview](https://thaumavore.substack.com/p/is-quest-portal-the-death-of-clunky)
- [EN World: Role early access impressions (Nov 2020)](https://www.enworld.org/threads/role-web-conference-for-gaming-early-access-now-open-to-everyone-impressions.676698)
- [CBR: Role compared with Roll20](https://www.cbr.com/role-virtual-tabletop-roll20-dd-beyond-comparison/)
- [EN World: Why the strong preference for Discord (2021)](https://www.enworld.org/goto/post?id=8214196)
