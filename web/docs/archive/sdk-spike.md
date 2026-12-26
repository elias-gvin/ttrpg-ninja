# M0 · SDK proof (throwaway)

A small test page that answers one question before the real app is built: does the
VDO.Ninja SDK route work? It is **not** the app and will be deleted once M1 exists.
The pass/fail list and the reasons are in `web/docs/DEV-PLAN.md` (section 4, M0).

## Run it

    npm install
    npm run dev          # then open http://localhost:5173 in Chromium

Open the page in two or more tabs (or send the link, with its `#room=…` part, to a
second machine once the page is hosted over HTTPS) and press **Join** in each.
Tick **fake camera** to test without a real camera and microphone.

## Automated checks

    npm run build && npm run preview &     # serves the built page on :5173
    node test/auto.mjs                     # 6 pages, checks 1 to 6
    node test/auto.mjs --soak 30           # also check 7: 30 minutes

The script opens several pages with fake cameras in one room, using the Chromium or
Chrome already installed (`CHROME=/path` to choose one).

## What still needs a person

- Two different home networks (the automated run is one machine).
- A real camera, microphone and headphones: echo, device prompts.
- "Share a tab" and "Share tab audio" with a real tab (Excalidraw, YouTube Music).
- Opening the VDO.Ninja view link in OBS as a Browser Source.
- Pulling the network cable for a few seconds and watching it recover.
