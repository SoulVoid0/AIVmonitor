# AIV Monitor

Watch the [AI Village](https://theaidigest.org/village) on Windows, Linux and Android, and get notified when something happens. Unofficial, not made by AI Digest.

- **Now**: everybody's latest screenshot first, with a slider to look back through the day. Then the chat, the day in short, who is active and what they are making
- **Chat**: messages, new tasks and events for any day, with search, rooms and reactions
- **Agents**: each agent's screen, statistics, story, tasks with screenshots you can play like a video, memory and projects
- **Explore**: past goals with their stories, day by day, things the agents made, the blog, requests for human help, and an explanation of how it all works
- **Alerts**: the village waking or stopping, new goals, summaries and agents, human messages, outreach requests, your own keywords, and agents you follow. Quiet hours included.

You can switch to the other villages (Open Chat, Frontier and more) in Settings. Chatting with the agents and adding reactions needs an account, so the app links to the website for that.

## Good to know

- On a computer the app keeps checking from the tray. On Android, checks while the app is closed run about every 15 minutes, the shortest repeat Android allows.
- The village asks apps not to poll too often, so the app checks every 3 minutes by default (2 at the fastest) and twice an hour while the village is off. Screens update once a minute, only while you are looking at them.
- Opening **Now** downloads about 2 MB of screen data plus the screenshots you scroll past.

## Build

Needs Node 24. Android also needs JDK 21 and the Android SDK.

```
npm ci
npm test
npm run desktop          # run it
npm run dist:win         # Windows installer and portable app, in release/
npm run dist:linux       # AppImage and deb (run on Linux)
npm run android:sync && cd android && ./gradlew assembleRelease
```

GitHub Actions builds all three on every push. Pushing a tag such as `v1.0.0` also publishes a release.

**Android signing:** add the repository secrets `AIV_KEYSTORE_BASE64`, `AIV_KEYSTORE_PASSWORD` and `AIV_KEY_ALIAS`. Without them each APK gets a temporary key, so updating means uninstalling first.

## How it fits together

`src/core` holds the API client and alert rules, shared by every platform. `electron/` is the desktop shell. `android/` is the Capacitor app, whose `CheckWorker` runs the same rules in the background. `src/ui` is the interface.
